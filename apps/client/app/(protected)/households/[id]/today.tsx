import { useTranslation } from '../../../../src/i18n';
import { useContentChanges } from '../../../../src/features/content/content-changes';
import { useResourceNavigation } from '../../../../src/ui/use-resource-navigation';
import { todayNotePaneWidth, useDesktop } from '../../../../src/ui/use-desktop';
import { useSidebarRail } from '../../../../src/ui/sidebar-rail';
import {
  countCalendarItemsByDate,
  DesktopToday,
} from '../../../../src/features/events/desktop-today';
import { useTodayCalendar } from '../../../../src/features/events/use-today-calendar';
import { useOpenWindowItem } from '../../../../src/ui/route-window';
import { FloatingCreateButton } from '../../../../src/ui/floating-create-button';
import {
  useContentDelete,
  useContentEdit,
} from '../../../../src/features/content/use-content-delete';
import { rememberRouteTrigger } from '../../../../src/platform/overlays/route-trigger';
import { useWorkspaceState } from '../../../../src/ui/workspace-state';
import { PageIntro } from '../../../../src/ui/page-intro';
import { formatDate, formatWeekday, toTimeValue } from '../../../../src/ui/date-values';
import { GroupLabel, ListGroup, NowMarker } from '../../../../src/ui/list-group';
import { useFocusEffect, useLocalSearchParams, useRouter, usePathname } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { useMinuteClock } from '../../../../src/ui/use-minute-clock';
import type {
  EventResponseDto,
  TaskResponseDto,
  GetHouseholdMemberDto,
} from '@muchakucha/api-client';

import { sessionApiClient, sessionTransport } from '../../../../src/features/auth/session-runtime';
import { useTaskCompletion } from '../../../../src/features/tasks/use-task-completion';
import { useHouseholdContext } from '../../../../src/features/households/household-context';
import { HouseholdScreen } from '../../../../src/features/households/household-screen';
import { EventCard } from '../../../../src/features/events/event-card';
import { TaskCard } from '../../../../src/features/tasks/task-card';
import { toDateIso } from '../../../../src/features/events/calendar-utils';
import { lunarDateOn, useLunarCalendar } from '../../../../src/features/lunar/lunar-calendar';
import {
  holidayNameOn,
  useJapaneseCalendar,
} from '../../../../src/features/wareki/japanese-calendar';
import { partitionTodayTasks } from '../../../../src/features/tasks/today-tasks';
import { Button, EmptyState, LoadError, Stack, Text } from '../../../../src/ui/primitives';
import { TodaySkeleton } from '../../../../src/ui/skeleton';
import { useCurrentUser } from '../../../../src/features/auth/use-current-user';
import {
  overviewHouseholds,
  useHouseholdMarks,
} from '../../../../src/features/households/household-marks';
import { householdClashes, overviewTasks } from '../../../../src/features/overview/overview-items';
import {
  NotIncludedNote,
  OthersHiddenNote,
  OverviewLegend,
} from '../../../../src/features/overview/overview-legend';
import { theme } from '../../../../src/ui/theme';

function todayIso(): string {
  return toDateIso(new Date());
}

export default function TodayRoute() {
  return <TodayScreen />;
}

/**
 * Today for one household, or with `overview` for every household in the
 * 总览: there each row carries its household's seal, tasks are the person's
 * own and the unassigned ones, and events that overlap across households say so.
 */
export function TodayScreen({ overview = false }: { overview?: boolean }) {
  const { t } = useTranslation([
    'today',
    'tasks',
    'events',
    'households',
    'auth',
    'navigation',
    'notes',
    'overview',
  ]);
  const params = useLocalSearchParams<{ id: string }>();
  const id = overview ? undefined : params.id;
  const router = useRouter();
  const desktop = useDesktop();
  // What the pane beside Today holds decides which of Today's columns stay.
  // A birthday's form folds Today as an event's does.
  const opened =
    /\/(tasks|events|notes|birthdays)\/[^/]+(?:\/edit)?$/.exec(usePathname())?.[1] ?? null;
  const detail = (opened === 'birthdays' ? 'events' : opened) as
    | 'tasks'
    | 'events'
    | 'notes'
    | null;
  const { rail } = useSidebarRail();
  const openResource = useResourceNavigation();
  const openTaskId = useOpenWindowItem('taskId');
  const openEventId = useOpenWindowItem('eventId');
  const deleteTask = useContentDelete('tasks');
  const editTask = useContentEdit('tasks');
  const deleteEvent = useContentDelete('events');
  const editEvent = useContentEdit('events');
  const { width } = useWindowDimensions();
  const { viewState, currentHouseholdId, households } = useHouseholdContext();
  const user = useCurrentUser();
  const marks = useHouseholdMarks();
  const includedIds = useMemo(() => overviewHouseholds(households).map((h) => h.id), [households]);
  // Workspace view state is kept apart for the 总览, as for each household.
  const viewKey = overview ? 'overview' : id;

  const [upcomingEvents, setUpcomingEvents] = useState<EventResponseDto[]>([]);
  const [events, setEvents] = useState<EventResponseDto[]>([]);
  const [tasks, setTasks] = useState<TaskResponseDto[]>([]);
  const [members, setMembers] = useState<
    Array<Pick<GetHouseholdMemberDto, 'userId' | 'displayName'>>
  >([]);
  const [loading, setLoading] = useState(true);
  const loadedDay = useRef<string | null>(null);
  const requestGeneration = useRef(0);
  const [error, setError] = useState<
    'auth:errors.sessionExpired' | 'loadError' | 'refreshError' | null
  >(null);
  const [refreshing, setRefreshing] = useState(false);
  const [, setCalendarDate] = useWorkspaceState<string | null>(
    `view:${viewKey}:events:selectedDateIso`,
    todayIso(),
  );
  const [showUpcoming, setShowUpcoming] = useWorkspaceState(
    `view:${viewKey}:today:upcoming`,
    false,
  );
  const [allOverdue, setAllOverdue] = useWorkspaceState(`view:${viewKey}:today:allOverdue`, false);
  const [allUnscheduled, setAllUnscheduled] = useWorkspaceState(
    `view:${viewKey}:today:allUnscheduled`,
    false,
  );
  const [showAllTasks, setShowAllTasks] = useWorkspaceState(
    `view:${viewKey}:today:allAssignees`,
    false,
  );
  const now = useMinuteClock();
  const currentDate = toDateIso(now.date);
  const lunarToday = useLunarCalendar() ? lunarDateOn(currentDate) : null;
  const holidayToday = useJapaneseCalendar() ? holidayNameOn(currentDate) : null;
  // The API pads its range for client time zones; only local dates belong here.
  const todayEvents = useMemo(
    () =>
      events.filter(
        (event) =>
          toDateIso(new Date(event.startTime)) <= currentDate &&
          toDateIso(new Date(event.endTime)) >= currentDate,
      ),
    [events, currentDate],
  );

  const householdId = id ?? currentHouseholdId;
  const dayKey = `${overview ? `overview:${includedIds.join(',')}` : householdId}:${currentDate}`;
  const ready = !loading && loadedDay.current === dayKey;
  // In the 总览 the mini calendar counts every included household, as the page does.
  const {
    month: calendarMonth,
    range: calendarRange,
    selectMonth,
    refresh: refreshCalendar,
    events: calendarEvents,
    status: calendarStatus,
  } = useTodayCalendar(
    overview ? { overview: includedIds } : { householdId },
    currentDate,
    desktop && viewState !== 'resolving',
  );

  const memberNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) {
      map.set(m.userId, m.displayName);
    }
    return map;
  }, [members]);

  const fetchData = useCallback(async () => {
    if (householdId === undefined || householdId === null || householdId === '') return;
    const request = ++requestGeneration.current;
    if (loadedDay.current !== dayKey) setLoading(true);
    setError(null);
    try {
      const token = await sessionTransport.getAccessToken();
      if (request !== requestGeneration.current) return;
      if (token === null) {
        setError('auth:errors.sessionExpired');
        return;
      }

      const nextDay = new Date(`${currentDate}T12:00:00`);
      nextDay.setDate(nextDay.getDate() + 1);
      const nextWeek = new Date(`${currentDate}T12:00:00`);
      nextWeek.setDate(nextWeek.getDate() + 7);
      if (overview) {
        const [eventsResult, tasksResult, upcomingResult] = await Promise.all([
          sessionApiClient.listOverviewEvents(token, currentDate, currentDate, true),
          sessionApiClient.listOverviewTasks(token),
          desktop
            ? sessionApiClient.listOverviewEvents(
                token,
                toDateIso(nextDay),
                toDateIso(nextWeek),
                true,
              )
            : Promise.resolve(null),
        ]);
        if (request !== requestGeneration.current) return;
        loadedDay.current = dayKey;
        setEvents(eventsResult.events);
        setUpcomingEvents(
          upcomingResult?.events.filter(
            (event) => toDateIso(new Date(event.startTime)) > currentDate,
          ) ?? [],
        );
        setMembers(tasksResult.members);
        setTasks(tasksResult.tasks);
        return;
      }
      const [eventsResult, tasksResult, householdResult, upcomingResult] = await Promise.all([
        // Use the calendar query so events spanning into today are included.
        sessionApiClient.listEvents(
          token,
          householdId,
          currentDate,
          currentDate,
          undefined,
          undefined,
          true,
        ),
        sessionApiClient.listTasks(token, householdId),
        sessionApiClient.getHousehold(token, householdId),
        desktop
          ? sessionApiClient.listEvents(
              token,
              householdId,
              toDateIso(nextDay),
              toDateIso(nextWeek),
              undefined,
              undefined,
              true,
            )
          : Promise.resolve(null),
      ]);

      if (request !== requestGeneration.current) return;
      loadedDay.current = dayKey;
      setEvents(eventsResult.events);
      setUpcomingEvents(
        upcomingResult?.events.filter(
          (event) => toDateIso(new Date(event.startTime)) > currentDate,
        ) ?? [],
      );
      setMembers(householdResult.members);
      setTasks(tasksResult.tasks);
    } catch {
      if (request === requestGeneration.current)
        setError(loadedDay.current === dayKey ? 'refreshError' : 'loadError');
    } finally {
      if (request === requestGeneration.current) setLoading(false);
    }
  }, [householdId, currentDate, dayKey, desktop, overview]);

  const completion = useTaskCompletion(householdId ?? undefined, fetchData);

  // The 总览 lists the person's own tasks and unassigned ones unless they ask for all.
  const { shown: listedTasks, othersOpen } = useMemo(
    () =>
      overview
        ? overviewTasks(tasks, user?.id ?? null, showAllTasks)
        : { shown: tasks, othersOpen: 0 },
    [overview, tasks, user?.id, showAllTasks],
  );
  const { overdueTasks, todayTasks, unscheduledTasks, approachingTasks, otherUpcomingTasks } =
    // biome-ignore lint/correctness/useExhaustiveDependencies: currentDate retriggers local-clock partitioning when the day changes
    useMemo(
      () => partitionTodayTasks(listedTasks, completion.undoTaskId),
      // The partitions read the local clock even when the task data is unchanged.
      [listedTasks, completion.undoTaskId, currentDate],
    );
  const day = useMemo(() => arrangeDay(todayEvents, todayTasks), [todayEvents, todayTasks]);
  const clashes = useMemo(
    () => (overview ? householdClashes(todayEvents) : new Map<string, EventResponseDto>()),
    [overview, todayEvents],
  );
  const markOf = useCallback(
    (itemHousehold: string) => (overview ? marks.get(itemHousehold) : undefined),
    [overview, marks],
  );
  const clashOf = useCallback(
    (event: EventResponseDto) => {
      const earlier = clashes.get(event.id);
      return earlier
        ? t('overview:clash', {
            household: marks.get(earlier.householdId)?.name ?? '',
            title: earlier.title,
          })
        : undefined;
    },
    [clashes, marks, t],
  );
  const othersNote = overview ? (
    <OthersHiddenNote
      count={othersOpen}
      showAll={showAllTasks}
      onToggle={() => setShowAllTasks((value) => !value)}
    />
  ) : null;
  const dayCounts = useMemo(
    () =>
      calendarEvents === null
        ? undefined
        : countCalendarItemsByDate(calendarEvents, listedTasks, calendarRange),
    [calendarEvents, listedTasks, calendarRange],
  );

  const previewTasks = (items: TaskResponseDto[], expanded: boolean) =>
    expanded
      ? items
      : items.filter((task, index) => index < 3 || task.id === completion.undoTaskId);

  const changeScope = overview ? includedIds : householdId;
  useContentChanges(changeScope, fetchData);
  useContentChanges(changeScope, refreshCalendar);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    void refreshCalendar();
    await fetchData();
    setRefreshing(false);
  }, [fetchData, refreshCalendar]);

  // Refetch whenever this screen regains focus (e.g. returning from a
  // task/event action elsewhere), not just on first mount — otherwise
  // Today shows stale data after a mutation elsewhere in the stack.
  // Leaving the page (a detail window, another tab) closes the undo notice.
  const { dismissUndo } = completion;
  useFocusEffect(useCallback(() => dismissUndo, [dismissUndo]));

  useFocusEffect(
    useCallback(() => {
      void fetchData();
      return () => {
        requestGeneration.current++;
      };
    }, [fetchData]),
  );

  const handleEventPress = useCallback(
    (event: EventResponseDto) => {
      rememberRouteTrigger();
      // Each item opens in its own household, which in the 总览 may not be the current one.
      openResource(
        `/households/${encodeURIComponent(event.householdId)}/events/${encodeURIComponent(event.id)}`,
      );
    },
    [openResource],
  );

  const handleTaskPress = useCallback(
    (task: TaskResponseDto) => {
      rememberRouteTrigger();
      openResource(
        `/households/${encodeURIComponent(task.householdId)}/tasks/${encodeURIComponent(task.id)}`,
      );
    },
    [openResource],
  );

  const create = (kind: 'events' | 'tasks' | 'notes' | 'birthdays') => () => {
    rememberRouteTrigger();
    // From the 总览 the form asks which household to save to, starting with the current one.
    openResource(
      `/households/${encodeURIComponent(householdId!)}/${kind}/new${overview && kind !== 'birthdays' ? '?overview=1' : ''}`,
    );
  };
  const calendarPath = overview
    ? ('/overview/events' as const)
    : (`/households/${encodeURIComponent(householdId ?? '')}/events` as const);
  const tasksPath = overview
    ? ('/overview/tasks' as const)
    : (`/households/${encodeURIComponent(householdId ?? '')}/tasks` as const);

  const taskRow = (task: TaskResponseDto, options: { time?: string; showDue?: boolean } = {}) => (
    <TaskCard
      key={task.id}
      task={task}
      assignees={(task.assigneeIds ?? []).map((uid) => ({
        id: uid,
        name: memberNameMap.get(uid) ?? t('tasks:unknownMember'),
      }))}
      mark={markOf(task.householdId)}
      onPress={handleTaskPress}
      onEdit={editTask(task)}
      onDelete={deleteTask(task)}
      {...(options.time === undefined ? {} : { time: options.time })}
      showDue={options.showDue ?? true}
      selected={task.id === openTaskId}
      {...completion.cardProps(task)}
    />
  );
  const eventRow = (event: EventResponseDto, timeColumn: boolean) => (
    <EventCard
      key={event.id}
      event={event}
      withinDay
      timeColumn={timeColumn}
      selected={event.id === openEventId}
      onPress={handleEventPress}
      onEdit={editEvent(event)}
      onDelete={deleteEvent(event)}
      mark={markOf(event.householdId)}
      note={overview ? clashOf(event) : undefined}
    />
  );

  const wide = width >= theme.layout.navigationBreakpoint;
  const nothingToday = todayEvents.length === 0 && todayTasks.length === 0;
  const upcomingCount = approachingTasks.length + otherUpcomingTasks.length;
  const nowIndex = day.timeline.findIndex((entry) => entry.at > now.minutes);

  const summary = (
    <Text variant="bodySm">
      {/* On a wide screen the sidebar names the page 今日, so the header carries the date in its summary. */}
      {desktop ? `${formatDate(now.date)} ${formatWeekday(now.date)}` : formatWeekday(now.date)}
      {holidayToday ? ` · ${holidayToday}` : ''}
      {lunarToday ? ` · ${lunarToday}` : ''}
      {ready
        ? ` · ${t('events:count', { count: todayEvents.length })} · ${t('taskCount', { count: todayTasks.length })}`
        : ''}
      {ready && overdueTasks.length > 0 ? (
        <Text
          variant="bodySm"
          color="accent"
        >{` · ${t('households:overdueCount', { count: overdueTasks.length })}`}</Text>
      ) : null}
    </Text>
  );

  const overdueGroup =
    overdueTasks.length > 0 ? (
      <View>
        <GroupLabel tone="accent">{t('overdueGroup', { count: overdueTasks.length })}</GroupLabel>
        <ListGroup>{previewTasks(overdueTasks, allOverdue).map((task) => taskRow(task))}</ListGroup>
        {overdueTasks.length > 3 ? (
          <MoreButton
            label={
              allOverdue ? t('collapseOverdue') : t('expandOverdue', { count: overdueTasks.length })
            }
            expanded={allOverdue}
            onPress={() => setAllOverdue((value) => !value)}
          />
        ) : null}
      </View>
    ) : null;

  const allDayGroup =
    day.allDay.length > 0 ? (
      <View>
        <GroupLabel>{t('allDayGroup', { count: day.allDay.length })}</GroupLabel>
        <ListGroup>
          {day.allDay.map((entry) =>
            entry.kind === 'event'
              ? eventRow(entry.event, false)
              : taskRow(entry.task, { showDue: false }),
          )}
        </ListGroup>
      </View>
    ) : null;

  const timelineGroup =
    day.timeline.length > 0 ? (
      <View>
        <GroupLabel>{t('timelineGroup', { count: day.timeline.length })}</GroupLabel>
        <ListGroup>
          {day.timeline.flatMap((entry, index) => [
            ...(index === nowIndex ? [<NowMarker key="now" time={toTimeValue(now.date)} />] : []),
            entry.kind === 'event'
              ? eventRow(entry.event, true)
              : taskRow(entry.task, {
                  time: toTimeValue(new Date(entry.task.dueDate!)),
                  showDue: false,
                }),
          ])}
          {nowIndex === -1 ? <NowMarker key="now" time={toTimeValue(now.date)} /> : null}
        </ListGroup>
      </View>
    ) : null;

  const unscheduledGroup =
    unscheduledTasks.length > 0 ? (
      <View>
        {/* A bounded preview keeps unscheduled work reachable without burying the day. */}
        <GroupLabel>{t('tasks:groups.undated', { count: unscheduledTasks.length })}</GroupLabel>
        <ListGroup>
          {previewTasks(unscheduledTasks, allUnscheduled).map((task) => taskRow(task))}
        </ListGroup>
        {unscheduledTasks.length > 3 ? (
          <MoreButton
            label={
              allUnscheduled
                ? t('collapseUnscheduled')
                : t('expandUnscheduled', { count: unscheduledTasks.length })
            }
            expanded={allUnscheduled}
            onPress={() => setAllUnscheduled((value) => !value)}
          />
        ) : null}
      </View>
    ) : null;

  // Hidden when nothing is coming up: a toggle that reveals zero items is noise.
  const upcomingGroup =
    upcomingCount > 0 ? (
      <Stack gap={4}>
        <MoreButton
          label={
            showUpcoming ? t('collapseUpcoming') : t('expandUpcoming', { count: upcomingCount })
          }
          expanded={showUpcoming}
          onPress={() => setShowUpcoming((value) => !value)}
        />
        {showUpcoming ? (
          <>
            <View>
              <GroupLabel>{t('approaching', { count: approachingTasks.length })}</GroupLabel>
              {approachingTasks.length === 0 ? (
                <Text variant="bodySm" style={{ paddingHorizontal: theme.spacing[1] }}>
                  {t('noApproaching')}
                </Text>
              ) : (
                <ListGroup>{approachingTasks.map((task) => taskRow(task))}</ListGroup>
              )}
            </View>
            {otherUpcomingTasks.length > 0 ? (
              <View>
                <GroupLabel>{t('otherUpcoming', { count: otherUpcomingTasks.length })}</GroupLabel>
                <ListGroup>{otherUpcomingTasks.map((task) => taskRow(task))}</ListGroup>
              </View>
            ) : null}
          </>
        ) : null}
      </Stack>
    ) : null;

  const primary = (
    <Stack gap={6}>
      {overdueGroup}
      {nothingToday ? <EmptyState title={t('emptyTitle')} message={t('emptyMessage')} /> : null}
      {allDayGroup}
      {timelineGroup}
    </Stack>
  );
  const secondary =
    unscheduledGroup || upcomingGroup || othersNote ? (
      <Stack gap={6}>
        {unscheduledGroup}
        {upcomingGroup}
        {othersNote}
      </Stack>
    ) : null;

  return (
    <HouseholdScreen
      overview={overview}
      active="today"
      accessibilityLabel={t('main')}
      layout={desktop ? 'workspace' : 'document'}
      paneWidth={desktop && detail === 'notes' ? todayNotePaneWidth(width, rail) : undefined}
      notice={completion.undoNotice}
      refreshing={refreshing}
      onRefresh={handleRefresh}
      floatingAction={
        <FloatingCreateButton
          actions={[
            { kind: 'events', label: t('events:create'), onPress: create('events') },
            { kind: 'tasks', label: t('tasks:create'), onPress: create('tasks') },
            { kind: 'notes', label: t('notes:create'), onPress: create('notes') },
            { kind: 'birthdays', label: t('createBirthday'), onPress: create('birthdays') },
          ]}
        />
      }
    >
      <Stack gap={desktop ? 0 : 6} style={desktop ? { flex: 1, minHeight: 0 } : undefined}>
        <PageIntro
          title={desktop ? t('navigation:pages.today') : formatDate(now.date)}
          subtitle={summary}
          {...(overview && desktop ? { action: <OverviewLegend /> } : {})}
        />
        {overview && !desktop ? <OverviewLegend /> : null}

        {loading ? <TodaySkeleton label={t('loading')} /> : null}
        {error !== null ? (
          <LoadError
            message={t(error)}
            onRetry={() => {
              void fetchData();
              void refreshCalendar();
            }}
            retryAccessibilityLabel={t('retryLoad')}
          />
        ) : null}

        {ready && viewState !== 'resolving' ? (
          desktop ? (
            <DesktopToday
              detail={detail}
              date={currentDate}
              nowMinutes={now.minutes}
              events={todayEvents}
              todayTasks={todayTasks}
              overdue={overdueTasks}
              unscheduled={unscheduledTasks}
              upcoming={approachingTasks}
              upcomingEvents={upcomingEvents}
              dayCounts={dayCounts}
              calendarMonth={calendarMonth}
              calendarStatus={calendarStatus}
              onCalendarMonthChange={selectMonth}
              onCalendarRetry={refreshCalendar}
              renderTask={taskRow}
              taskCompletion={completion.cardProps}
              onOpenEvent={handleEventPress}
              onOpenTask={handleTaskPress}
              onSelectDate={(date) => {
                setCalendarDate(date);
                router.push(calendarPath);
              }}
              onOpenCalendar={() => {
                setCalendarDate(currentDate);
                router.push(calendarPath);
              }}
              onOpenTasks={() => router.push(tasksPath)}
              onCreateTask={create('tasks')}
              {...(overview
                ? {
                    marks: { markOf, clashOf },
                    todoFooter: othersNote,
                    upcomingFooter: <NotIncludedNote />,
                  }
                : {})}
            />
          ) : wide && secondary ? (
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing[8] }}>
              <View style={{ flex: 3, minWidth: 0 }}>{primary}</View>
              <View style={{ flex: 2, minWidth: 0 }}>{secondary}</View>
            </View>
          ) : (
            <Stack gap={6}>
              {primary}
              {secondary}
            </Stack>
          )
        ) : null}
      </Stack>
    </HouseholdScreen>
  );
}

/** A quiet compact toggle under a group, such as 「查看全部待安排（5）」. */
function MoreButton({
  label,
  expanded,
  onPress,
}: {
  label: string;
  expanded: boolean;
  onPress(): void;
}) {
  return (
    <Button
      label={label}
      tone="secondary"
      size="compact"
      expanded={expanded}
      onPress={onPress}
      style={{ marginTop: theme.spacing[2], alignSelf: 'flex-start' }}
    />
  );
}

type DayEntry =
  | { kind: 'event'; at: number; event: EventResponseDto }
  | { kind: 'task'; at: number; task: TaskResponseDto };

const minutesOf = (iso: string): number => {
  const date = new Date(iso);
  return date.getHours() * 60 + date.getMinutes();
};

/**
 * Lays out today: all-day events, events that began before today and tasks due
 * today without a clock time go under 全天; everything with a time today runs
 * in one timeline, events and tasks together, earliest first.
 */
export function arrangeDay(
  events: EventResponseDto[],
  todayTasks: TaskResponseDto[],
): { allDay: DayEntry[]; timeline: DayEntry[] } {
  const allDay: DayEntry[] = [];
  const timeline: DayEntry[] = [];
  for (const event of events) {
    const entry = { kind: 'event' as const, at: minutesOf(event.startTime), event };
    if (event.allDay || toDateIso(new Date(event.startTime)) !== todayIso()) allDay.push(entry);
    else timeline.push(entry);
  }
  for (const task of todayTasks) {
    const at = minutesOf(task.dueDate!);
    // A due date without a time is stored as local midnight.
    (at === 0 ? allDay : timeline).push({ kind: 'task', at, task });
  }
  timeline.sort((a, b) => a.at - b.at);
  return { allDay, timeline };
}
