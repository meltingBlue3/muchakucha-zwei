import { draftWorkspace } from '../../ui/workspace-runtime';
import type { ListMyHouseholdsItemDto } from '@muchakucha/api-client';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import type { HouseholdApi } from './household-api';
import { fetchHouseholds } from './household-api';
import {
  createCurrentHouseholdStore,
  type CurrentHouseholdStore,
  type TimeScope,
} from '../../platform/household/current-household';

export type HouseholdViewState =
  'resolving' | 'ready' | 'noHousehold' | 'offlineRetained' | 'accessChanged';

export interface HouseholdContextValue {
  viewState: HouseholdViewState;
  households: ListMyHouseholdsItemDto[];
  currentHouseholdId: string | null;
  accessChangedHouseholdName: string | undefined;
  switchHousehold: (householdId: string) => Promise<boolean>;
  refreshHouseholds: (preferredHouseholdId?: string) => Promise<boolean>;
  /** Applies a rename the server confirmed, so every header shows it without a refetch. */
  applyHouseholdName: (householdId: string, name: string) => void;
  /**
   * Remembers a joined household that a page opened by link or refresh, so
   * `/households` and the next launch return to it rather than to the old one.
   */
  rememberHousehold: (householdId: string) => void;
  enterAccessChanged: (lostHouseholdName?: string, lostHouseholdId?: string) => void;
  resolve: () => Promise<void>;
  /** The 总览 exists once the person belongs to two households or more. */
  overviewAvailable: boolean;
  /**
   * What 今日, 日历 and 任务 show: the 总览 or the current household. It
   * follows the last of those pages the person opened, and starts on the
   * 总览 for someone with several households.
   */
  scope: TimeScope;
  setScope: (scope: TimeScope) => void;
  /** Saves which households the 总览 shows; false when the server refused or could not be reached. */
  setOverviewHouseholds: (householdIds: string[]) => Promise<boolean>;
}

const HouseholdContext = createContext<HouseholdContextValue | null>(null);

export function useHouseholdContext(): HouseholdContextValue {
  const context = useContext(HouseholdContext);
  if (context === null) {
    throw new Error('useHouseholdContext must be used within a HouseholdProvider.');
  }
  return context;
}

function sortHouseholds(
  items: ListMyHouseholdsItemDto[],
  currentId: string | null,
  timestamps: Record<string, number>,
): ListMyHouseholdsItemDto[] {
  const sorted = [...items];
  sorted.sort((a, b) => {
    // Current household first.
    const aCurrent = a.id === currentId ? 0 : 1;
    const bCurrent = b.id === currentId ? 0 : 1;
    if (aCurrent !== bCurrent) return aCurrent - bCurrent;

    // Then descending successful access UTC epoch ms.
    const aTs = timestamps[a.id] ?? 0;
    const bTs = timestamps[b.id] ?? 0;
    if (aTs !== bTs) return bTs - aTs;

    // Then NFC locale/name ascending.
    const nameCompare = a.name.localeCompare(b.name, 'zh-CN-u-co-phonebk', {
      sensitivity: 'base',
    });
    if (nameCompare !== 0) return nameCompare;

    // Then stable household UUID code-point ascending.
    return a.id.localeCompare(b.id);
  });
  return sorted;
}

export interface HouseholdProviderProps {
  householdApi: HouseholdApi;
  getAccessToken: () => string | null;
  store?: CurrentHouseholdStore | undefined;
  children: ReactNode;
}

export function HouseholdProvider({
  householdApi,
  getAccessToken,
  store: storeProp,
  children,
}: HouseholdProviderProps) {
  const [defaultStore] = useState<CurrentHouseholdStore>(
    () => storeProp ?? createCurrentHouseholdStore(),
  );
  const store = storeProp ?? defaultStore;
  const [viewState, setViewState] = useState<HouseholdViewState>('resolving');
  const [households, setHouseholds] = useState<ListMyHouseholdsItemDto[]>([]);
  const [currentHouseholdId, setCurrentHouseholdId] = useState<string | null>(null);
  const [accessChangedHouseholdName, setAccessChangedHouseholdName] = useState<string | undefined>(
    undefined,
  );
  const [storedScope, setStoredScope] = useState<TimeScope | null>(null);
  const resolvePromise = useRef<Promise<void> | null>(null);
  const mountedRef = useRef(true);

  const doResolve = useCallback(async (): Promise<void> => {
    await store.hydrate();
    if (mountedRef.current) setStoredScope(store.getScope());
    const accessToken = getAccessToken();
    if (accessToken === null) {
      if (mountedRef.current) {
        setViewState('noHousehold');
        setHouseholds([]);
        setCurrentHouseholdId(null);
      }
      return;
    }

    try {
      const result = await fetchHouseholds(householdApi, accessToken);
      const items = result.items;

      if (!mountedRef.current) return;
      draftWorkspace.retainHouseholds(items.map((item) => item.id));

      if (items.length === 0) {
        await store.clearAll();
        setHouseholds([]);
        setCurrentHouseholdId(null);
        setViewState('noHousehold');
        return;
      }

      // Restore device-local preference.
      const persistedId = store.getCurrentId();
      const timestamps = store.getAccessTimestamps();
      const validPersistedId =
        persistedId !== null && items.some((h) => h.id === persistedId) ? persistedId : null;

      const sorted = sortHouseholds(items, validPersistedId, timestamps);
      const activeId = validPersistedId ?? sorted[0]!.id;

      setHouseholds(sorted);
      setCurrentHouseholdId(activeId);

      if (validPersistedId === null) {
        await store.setCurrentId(activeId);
      }

      // Update the access timestamp for the current household.
      const now = Date.now();
      const updatedTimestamps = { ...timestamps, [activeId]: now };
      // Prune entries for households no longer joined.
      const joinedIds = new Set(items.map((h) => h.id));
      for (const id of Object.keys(updatedTimestamps)) {
        if (!joinedIds.has(id)) delete updatedTimestamps[id];
      }
      await store.setAccessTimestamps(updatedTimestamps);

      setViewState('ready');
    } catch {
      if (!mountedRef.current) return;

      // A failed request cannot establish that the account has no household.
      setViewState('offlineRetained');
    }
  }, [getAccessToken, householdApi, store]);

  const resolve = useCallback(async (): Promise<void> => {
    if (resolvePromise.current !== null) return resolvePromise.current;
    const promise = doResolve().finally(() => {
      resolvePromise.current = null;
    });
    resolvePromise.current = promise;
    return promise;
  }, [doResolve]);

  const applyHouseholdName = useCallback((householdId: string, name: string) => {
    setHouseholds((current) =>
      current.map((household) =>
        household.id === householdId ? { ...household, name } : household,
      ),
    );
  }, []);

  const rememberHousehold = useCallback(
    (householdId: string) => {
      if (householdId === currentHouseholdId || !households.some((h) => h.id === householdId))
        return;
      const timestamps = { ...store.getAccessTimestamps(), [householdId]: Date.now() };
      setCurrentHouseholdId(householdId);
      setHouseholds((current) => sortHouseholds(current, householdId, timestamps));
      void store
        .setCurrentId(householdId)
        .then(() => store.setAccessTimestamps(timestamps))
        .catch(() => undefined);
    },
    [currentHouseholdId, households, store],
  );

  const refreshHouseholds = useCallback(
    async (preferredHouseholdId?: string): Promise<boolean> => {
      setViewState('resolving');
      // Persist current selection during refresh.
      const priorId = preferredHouseholdId ?? currentHouseholdId;
      const accessToken = getAccessToken();
      if (accessToken === null) {
        setViewState('noHousehold');
        return false;
      }
      try {
        const result = await fetchHouseholds(householdApi, accessToken);
        if (!mountedRef.current) return false;
        draftWorkspace.retainHouseholds(result.items.map((item) => item.id));

        if (result.items.length === 0) {
          await store.clearAll();
          setHouseholds([]);
          setCurrentHouseholdId(null);
          setViewState('noHousehold');
          return preferredHouseholdId === undefined;
        }

        if (
          preferredHouseholdId !== undefined &&
          !result.items.some((h) => h.id === preferredHouseholdId)
        ) {
          setViewState('ready');
          return false;
        }
        const timestamps = store.getAccessTimestamps();
        const validId =
          priorId !== null && result.items.some((h) => h.id === priorId)
            ? priorId
            : result.items[0]!.id;
        await store.setCurrentId(validId);
        const sorted = sortHouseholds(result.items, validId, timestamps);
        setHouseholds(sorted);
        setCurrentHouseholdId(validId);
        setViewState('ready');

        const now = Date.now();
        const updatedTimestamps = { ...timestamps, [validId]: now };
        const joinedIds = new Set(result.items.map((h) => h.id));
        for (const id of Object.keys(updatedTimestamps)) {
          if (!joinedIds.has(id)) delete updatedTimestamps[id];
        }
        await store.setAccessTimestamps(updatedTimestamps);
        setAccessChangedHouseholdName(undefined);
        return true;
      } catch {
        if (mountedRef.current) {
          setViewState('offlineRetained');
        }
        return false;
      }
    },
    [currentHouseholdId, getAccessToken, householdApi, store],
  );

  const switchHousehold = useCallback(
    async (householdId: string): Promise<boolean> => {
      const membership = households.find((h) => h.id === householdId);
      if (membership === undefined) return false;

      setViewState('resolving');

      // Attempt authoritative membership query.
      const accessToken = getAccessToken();
      if (accessToken === null) {
        setViewState('ready');
        return false;
      }

      try {
        const result = await fetchHouseholds(householdApi, accessToken);
        if (!mountedRef.current) return false;
        draftWorkspace.retainHouseholds(result.items.map((item) => item.id));

        const confirmed = result.items.find((h) => h.id === householdId);
        if (confirmed === undefined) {
          await store.clearHouseholdData(householdId);
          setHouseholds(sortHouseholds(result.items, null, store.getAccessTimestamps()));
          setCurrentHouseholdId(null);
          setAccessChangedHouseholdName(membership.name);
          setViewState('accessChanged');
          return false;
        }

        // Update timestamps and current selection.
        const timestamps = store.getAccessTimestamps();
        const now = Date.now();
        const updatedTimestamps = { ...timestamps, [householdId]: now };
        await store.setAccessTimestamps(updatedTimestamps);
        await store.setCurrentId(householdId);

        const sorted = sortHouseholds(result.items, householdId, updatedTimestamps);
        setHouseholds(sorted);
        setCurrentHouseholdId(householdId);
        setAccessChangedHouseholdName(undefined);
        setViewState('ready');
        return true;
      } catch {
        if (mountedRef.current) {
          // Switch failure — retain prior household.
          setViewState('ready');
        }
        return false;
      }
    },
    [households, getAccessToken, householdApi, store],
  );

  const enterAccessChanged = useCallback(
    (lostHouseholdName?: string, lostHouseholdId?: string) => {
      setAccessChangedHouseholdName(lostHouseholdName);
      // Freeze actions by setting to accessChanged.
      // Clear lost household cache and persistence.
      const removedId = lostHouseholdId ?? currentHouseholdId;
      if (removedId !== null) {
        draftWorkspace.clearHousehold(removedId);
        store.clearHouseholdData(removedId).catch(() => undefined);
      }
      setCurrentHouseholdId(null);
      setViewState('accessChanged');
    },
    [currentHouseholdId, store],
  );

  useEffect(() => {
    mountedRef.current = true;
    void resolve();
    return () => {
      mountedRef.current = false;
    };
  }, [resolve]);

  const overviewAvailable = households.length >= 2;
  const scope: TimeScope = overviewAvailable ? (storedScope ?? 'overview') : 'household';

  const setScope = useCallback(
    (next: TimeScope) => {
      setStoredScope(next);
      void store.setScope(next).catch(() => undefined);
    },
    [store],
  );

  const setOverviewHouseholds = useCallback(
    async (householdIds: string[]): Promise<boolean> => {
      const accessToken = getAccessToken();
      if (accessToken === null || householdIds.length === 0) return false;
      try {
        const result = await householdApi.updateOverviewHouseholds(accessToken, { householdIds });
        if (!mountedRef.current) return true;
        const chosen = new Set(result.householdIds);
        setHouseholds((current) =>
          current.map((household) => ({ ...household, inOverview: chosen.has(household.id) })),
        );
        return true;
      } catch {
        return false;
      }
    },
    [getAccessToken, householdApi],
  );

  const value: HouseholdContextValue = {
    viewState,
    households,
    currentHouseholdId,
    accessChangedHouseholdName,
    switchHousehold,
    refreshHouseholds,
    applyHouseholdName,
    rememberHousehold,
    enterAccessChanged,
    resolve,
    overviewAvailable,
    scope,
    setScope,
    setOverviewHouseholds,
  };

  return <HouseholdContext.Provider value={value}>{children}</HouseholdContext.Provider>;
}

/**
 * Thin compatibility wrapper around `<HouseholdProvider>`. Prefer rendering
 * `<HouseholdProvider>` directly in JSX.
 */
export function createHouseholdProvider(
  householdApi: HouseholdApi,
  getAccessToken: () => string | null,
  store: CurrentHouseholdStore = createCurrentHouseholdStore(),
) {
  // biome-ignore lint/correctness/noComponentHookFactories: thin compatibility wrapper around HouseholdProvider for existing callers and tests
  return function BoundHouseholdProvider({ children }: { children: ReactNode }) {
    return (
      <HouseholdProvider householdApi={householdApi} getAccessToken={getAccessToken} store={store}>
        {children}
      </HouseholdProvider>
    );
  };
}
