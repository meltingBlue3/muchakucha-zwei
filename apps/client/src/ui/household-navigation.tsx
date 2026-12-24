import Cake from 'lucide-react-native/icons/cake';
import CalendarDays from 'lucide-react-native/icons/calendar-days';
import CircleCheck from 'lucide-react-native/icons/circle-check';
import NotebookText from 'lucide-react-native/icons/notebook-text';
import PanelLeft from 'lucide-react-native/icons/panel-left';
import Repeat from 'lucide-react-native/icons/repeat';
import Settings2 from 'lucide-react-native/icons/settings-2';
import Sparkles from 'lucide-react-native/icons/sparkles';
import Sun from 'lucide-react-native/icons/sun';
import Tag from 'lucide-react-native/icons/tag';
import { useId, type ComponentType, type ReactNode } from 'react';
import { useRouter } from 'expo-router';
import { Pressable, View, useWindowDimensions } from 'react-native';

import { useTranslation } from '../i18n';
import { Text } from './primitives';
import { theme } from './theme';
import { useDesktop, useDesktopDensity } from './use-desktop';
import { useSidebarRail } from './sidebar-rail';

/** A number beside a sidebar destination: quiet for a count, vermilion when something is late. */
export interface NavBadge {
  value: number;
  /** Read after the destination's name, such as 「2 件逾期」. */
  description: string;
  tone: 'muted' | 'accent';
}

/** Collapses the desktop sidebar to a rail of icons, or expands it again. */
export function SidebarToggle() {
  const { rail, toggle } = useSidebarRail();
  const { t } = useTranslation('navigation');
  const label = rail ? t('expandSidebar') : t('collapseSidebar');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded: !rail }}
      onPress={toggle}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
        width: theme.controlSizes.avatar,
        height: theme.controlSizes.avatar,
        borderRadius: theme.borderRadii.sm,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed || hovered ? theme.colors.surfaceMuted : theme.colors.transparent,
      })}
    >
      <PanelLeft
        size={theme.controlSizes.icon - 4}
        color={theme.colors.inkMuted}
        strokeWidth={theme.controlSizes.iconStroke}
      />
    </Pressable>
  );
}

/** Kept for screen readers, out of sight. */
const visuallyHidden = {
  position: 'absolute' as const,
  width: 1,
  height: 1,
  overflow: 'hidden' as const,
  opacity: 0,
};

/** The badge's number, and in full for screen readers; the row names it as its description so the tab keeps its plain name. */
function Badge({ id, badge }: { id: string; badge: NavBadge }) {
  return (
    <View nativeID={id} style={{ marginLeft: 'auto' }}>
      <Text
        aria-hidden
        variant="meta"
        color={badge.tone === 'accent' ? 'accent' : 'inkFaint'}
        style={{
          fontFamily:
            badge.tone === 'accent' ? theme.fontFamilies.numericStrong : theme.fontFamilies.numeric,
          fontWeight: badge.tone === 'accent' ? '600' : '400',
        }}
      >
        {badge.value}
      </Text>
      <Text style={visuallyHidden}>{badge.description}</Text>
    </View>
  );
}

type Icon = ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;

/**
 * The five daily destinations, in the order of the tab bar and the sidebar.
 * A page's name is `pages.<key>` in the navigation catalog.
 */
export const destinations: ReadonlyArray<{
  key: 'today' | 'events' | 'tasks' | 'notes' | 'assistant';
  icon: Icon;
}> = [
  { key: 'today', icon: Sun },
  { key: 'events', icon: CalendarDays },
  { key: 'tasks', icon: CircleCheck },
  { key: 'notes', icon: NotebookText },
  { key: 'assistant', icon: Sparkles },
];

/**
 * The household's maintenance pages. Phones reach them from the household
 * menu; wide screens list them in the sidebar under the main destinations.
 */
export const familyPages: ReadonlyArray<{
  key: 'settings' | 'labels' | 'recurrence-rules' | 'birthdays';
  icon: Icon;
}> = [
  { key: 'settings', icon: Settings2 },
  { key: 'labels', icon: Tag },
  { key: 'recurrence-rules', icon: Repeat },
  { key: 'birthdays', icon: Cake },
];

export type FamilyPage = (typeof familyPages)[number]['key'];
/**
 * `more` is the household page reached by link; it has no tab of its own.
 * `account` is a page of the person rather than the household (收件箱、个人中心)
 * shown inside the household frame on a wide screen.
 */
export type HouseholdTab = (typeof destinations)[number]['key'] | FamilyPage | 'more' | 'account';

export const householdPath = (householdId: string, page: string): `/households/${string}` =>
  `/households/${encodeURIComponent(householdId)}/${page}`;

/** 今日, 日历 and 任务: the pages the 总览 can show across households. */
export const timePages = ['today', 'events', 'tasks'] as const;
export type TimePage = (typeof timePages)[number];
export const isTimePage = (page: string): page is TimePage =>
  (timePages as readonly string[]).includes(page);
export const overviewPath = (page: TimePage): `/overview/${TimePage}` => `/overview/${page}`;

/**
 * Phones: a bottom tab bar of the five daily destinations. Wide screens: a
 * sidebar with the household switch on top (`header`), the destinations, the
 * family pages, any page-specific content (`children`, such as the assistant's
 * conversations) and the account at the bottom (`footer`).
 */
export function HouseholdNavigation({
  householdId,
  active,
  belowActive = false,
  children,
  header,
  footer,
  badges,
  timeScope = 'household',
  familyHeader,
}: {
  householdId: string;
  active: HouseholdTab;
  /** `overview`: 今日, 日历 and 任务 lead to the 总览, the other pages to the current household. */
  timeScope?: 'overview' | 'household';
  /** Wide screens in the 总览: names the household whose pages follow (笔记, 助手, 家庭设置 …). */
  familyHeader?: ReactNode;
  /** Desktop: numbers beside destinations, such as today's count and overdue tasks. */
  badges?: Partial<Record<HouseholdTab, NavBadge>>;
  /** The page sits below the selected destination (助手 › 模型配置), so selecting it again goes back up. */
  belowActive?: boolean;
  children?: ReactNode;
  header?: ReactNode;
  footer?: ReactNode;
}) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const wide = width >= theme.layout.navigationBreakpoint;
  const desktop = useDesktop();
  const dense = useDesktopDensity();
  const { rail } = useSidebarRail();
  const badgeId = useId();
  const { t } = useTranslation('navigation');
  const overview = timeScope === 'overview';
  const pathOf = (key: string) =>
    overview && isTimePage(key) ? overviewPath(key) : householdPath(householdId, key);
  const go = (key: string) => {
    if (active !== key || belowActive) router.replace(pathOf(key));
  };

  if (!wide) {
    return (
      <View
        accessibilityRole="tablist"
        accessibilityLabel={t('main')}
        style={{
          flexDirection: 'row',
          backgroundColor: theme.colors.canvas,
          borderTopWidth: theme.borderWidths.default,
          borderTopColor: theme.colors.separator,
          paddingHorizontal: theme.spacing[1],
          paddingTop: theme.spacing[1],
          paddingBottom: theme.spacing[1],
        }}
      >
        {destinations.map(({ key, icon: TabIcon }) => {
          const label = t(`pages.${key}`);
          const selected = active === key;
          return (
            <Pressable
              key={key}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected }}
              aria-selected={selected}
              onPress={() => go(key)}
              style={({ pressed }) => ({
                flex: 1,
                minHeight: theme.controlSizes.touchTarget + theme.spacing[1],
                alignItems: 'center',
                justifyContent: 'center',
                gap: theme.spacing[1] / 2,
                borderRadius: theme.borderRadii.md,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <TabIcon
                size={theme.controlSizes.icon + 2}
                color={selected ? theme.colors.ink : theme.colors.inkFaint}
                strokeWidth={selected ? theme.focus.width : theme.controlSizes.iconStroke}
              />
              <Text
                variant="caption"
                color={selected ? 'ink' : 'inkFaint'}
                style={{ fontWeight: selected ? '600' : '500' }}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    );
  }

  const item = (
    key: (typeof destinations)[number]['key'] | FamilyPage,
    ItemIcon: Icon,
    role: 'tab' | 'link',
  ) => {
    const label = t(`pages.${key}`);
    const selected = active === key;
    const badge = !rail && desktop ? badges?.[key] : undefined;
    const shown = badge && badge.value > 0 ? badge : undefined;
    return (
      <Pressable
        key={key}
        accessibilityRole={role}
        accessibilityLabel={label}
        {...(shown ? { 'aria-describedby': `${badgeId}-${key}` } : {})}
        {...(role === 'tab'
          ? { accessibilityState: { selected }, 'aria-selected': selected }
          : selected
            ? { 'aria-current': 'page' as const }
            : {})}
        onPress={() =>
          role === 'tab'
            ? go(key)
            : active === key
              ? undefined
              : router.push(householdPath(householdId, key))
        }
        {...(rail ? { title: label } : {})}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: rail ? 'center' : 'flex-start',
          gap: desktop ? theme.spacing[2] + 2 : theme.spacing[3],
          minHeight: dense ? theme.layout.desktopNavRow : theme.spacing[10],
          paddingHorizontal: rail
            ? theme.spacing[2]
            : desktop
              ? theme.spacing[2] + 2
              : theme.spacing[3],
          borderRadius: desktop ? theme.borderRadii.sm : theme.borderRadii.md,
          backgroundColor: selected
            ? theme.colors.surfaceSelected
            : pressed || hovered
              ? theme.colors.surfaceMuted
              : theme.colors.transparent,
        })}
      >
        <ItemIcon
          size={desktop ? theme.controlSizes.icon - 3 : theme.controlSizes.icon}
          color={selected ? theme.colors.ink : theme.colors.inkMuted}
          strokeWidth={theme.controlSizes.iconStroke}
        />
        {!rail ? (
          <Text
            variant="bodySm"
            color={selected ? 'ink' : 'inkMuted'}
            style={{ fontWeight: selected ? '600' : '400' }}
          >
            {label}
          </Text>
        ) : null}
        {shown ? <Badge id={`${badgeId}-${key}`} badge={shown} /> : null}
      </Pressable>
    );
  };

  // In the 总览 the household's own pages sit apart, under the household's
  // name, so it is clear the merged pages above are not theirs.
  const merged = overview ? destinations.filter(({ key }) => isTimePage(key)) : destinations;
  const ownPages = overview ? destinations.filter(({ key }) => !isTimePage(key)) : [];
  return (
    <View
      testID="global-sidebar"
      style={{
        width: rail ? theme.layout.railWidth : theme.layout.navigationWidth,
        backgroundColor: theme.colors.canvas,
        paddingHorizontal: rail ? theme.spacing[2] : theme.spacing[3],
        paddingTop: theme.spacing[3],
        paddingBottom: theme.spacing[2] + 2,
        gap: theme.spacing[4],
      }}
    >
      {header}
      <View
        accessibilityRole="tablist"
        accessibilityLabel={overview ? t('overviewPages') : t('main')}
        style={{ gap: theme.spacing[1] / 2 }}
      >
        {merged.map(({ key, icon }) => item(key, icon, 'tab'))}
      </View>
      {overview ? (
        <View
          style={{
            gap: theme.spacing[1] / 2,
            borderTopWidth: theme.borderWidths.default,
            borderTopColor: theme.colors.separator,
            paddingTop: theme.spacing[3],
          }}
        >
          {!rail ? familyHeader : null}
          <View
            accessibilityRole="tablist"
            accessibilityLabel={t('familyPages')}
            style={{ gap: theme.spacing[1] / 2 }}
          >
            {ownPages.map(({ key, icon }) => item(key, icon, 'tab'))}
          </View>
          {familyPages.map(({ key, icon }) => item(key, icon, 'link'))}
        </View>
      ) : (
        <View style={{ gap: theme.spacing[1] / 2 }}>
          {!rail ? (
            <Text
              variant="caption"
              color="inkFaint"
              style={{
                paddingHorizontal: desktop ? theme.spacing[2] + 2 : theme.spacing[3],
                marginTop: desktop ? theme.spacing[1] + 2 : 0,
                marginBottom: theme.spacing[1] + 2,
                fontWeight: '400',
              }}
            >
              {t('family')}
            </Text>
          ) : null}
          {familyPages.map(({ key, icon }) => item(key, icon, 'link'))}
        </View>
      )}
      {!desktop && children ? (
        <View style={{ flex: 1, minHeight: 0 }}>{children}</View>
      ) : (
        <View style={{ flex: 1 }} />
      )}
      {footer}
    </View>
  );
}
