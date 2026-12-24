import { useRef, type ReactNode } from 'react';
import { BlurTargetView } from 'expo-blur';
import { Stack } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { sessionApiClient, sessionTransport } from '../../src/features/auth/session-runtime';
import {
  HouseholdProvider,
  useHouseholdContext,
} from '../../src/features/households/household-context';
import { ReminderSync } from '../../src/features/reminders/reminder-sync';
import { useTranslation } from '../../src/i18n';
import { TRANSPARENT_MODAL_ROUTES } from '../../src/platform/layout/modal-routes';
import { RouteSurface } from '../../src/platform/layout/route-surface';
import { DialogBackground } from '../../src/ui/dialog-background';
import { AppShell } from '../../src/ui/household-components';
import { Spinner, Stack as UIStack, Text } from '../../src/ui/primitives';
import { theme } from '../../src/ui/theme';
import { useDesktop } from '../../src/ui/use-desktop';
import { draftWorkspace } from '../../src/ui/workspace-runtime';
import { WorkspaceStateProvider } from '../../src/ui/workspace-state';

/**
 * Renders children (the Stack navigator) at all times so the navigation
 * tree stays mounted. When household context is resolving, an opaque
 * overlay is shown on top — this prevents the Stack from unmounting and
 * losing navigation state during household switches.
 */
function ResolvingGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation('households');
  const { viewState } = useHouseholdContext();
  const blurTarget = useRef<View>(null);

  return (
    <DialogBackground.Provider value={blurTarget}>
      <BlurTargetView ref={blurTarget} style={styles.container}>
        {/* Always keep the Stack mounted so expo-router state survives
          household switches and refreshes. */}
        {children}
        {viewState === 'resolving' ? (
          <View style={styles.overlay}>
            <AppShell accessibilityLabel={t('loading')}>
              <UIStack
                accessibilityLabel={t('loadingList')}
                gap={6}
                style={styles.spinnerContainer}
              >
                <Spinner label={t('loading')} />
                <Text variant="bodySm">{t('loadingList')}</Text>
              </UIStack>
            </AppShell>
          </View>
        ) : null}
      </BlurTargetView>
    </DialogBackground.Provider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: theme.colors.canvas,
    zIndex: 10,
    elevation: 10,
  },
  spinnerContainer: {
    alignItems: 'center',
    paddingTop: 48,
  },
});

const TRANSPARENT_MODAL_OPTIONS = {
  presentation: 'transparentModal' as const,
  animation: 'none' as const,
  contentStyle: { backgroundColor: 'transparent' },
};

const CARD_SCREEN_OPTIONS = {
  presentation: 'card' as const,
  contentStyle: { backgroundColor: theme.colors.canvas },
};

const getAccessToken = () => sessionTransport.getAccessToken();

export default function ProtectedLayout() {
  // 模型配置 is a window above the assistant on desktop, and a subpage everywhere else.
  const desktop = useDesktop();

  return (
    <HouseholdProvider householdApi={sessionApiClient} getAccessToken={getAccessToken}>
      <ReminderSync />
      <ResolvingGate>
        <WorkspaceStateProvider store={draftWorkspace}>
          <Stack
            screenOptions={{ headerShown: false }}
            screenLayout={({ children }) => <RouteSurface>{children}</RouteSurface>}
          >
            {TRANSPARENT_MODAL_ROUTES.map((name) => (
              <Stack.Screen key={name} name={name} options={TRANSPARENT_MODAL_OPTIONS} />
            ))}
            <Stack.Screen
              name="households/[id]/assistant/providers/index"
              options={desktop ? TRANSPARENT_MODAL_OPTIONS : CARD_SCREEN_OPTIONS}
            />
          </Stack>
        </WorkspaceStateProvider>
      </ResolvingGate>
    </HouseholdProvider>
  );
}
