import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  View,
  useWindowDimensions,
  type DimensionValue,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { prefersReducedMotion } from './motion';
import { Stack } from './primitives';
import { theme, type Theme } from './theme';
import { useDesktop, useDesktopDensity } from './use-desktop';

const WEB_STYLE_ATTR = 'data-muchakucha-skeleton-style';
const WEB_KEYFRAME_NAME = 'muchakucha-skeleton-pulse';
const PULSE_MIN_OPACITY = 0.45;
const TITLE_WIDTHS: readonly DimensionValue[] = ['58%', '74%', '46%', '68%', '52%', '64%'];
const SUBTITLE_WIDTHS: readonly DimensionValue[] = ['34%', '44%', '28%', '38%', '32%', '40%'];
const FIELD_VALUE_WIDTHS: readonly DimensionValue[] = ['56%', '42%', '68%', '38%', '50%'];
const NOTE_PARAGRAPH_ONE: readonly DimensionValue[] = ['92%', '86%', '64%'];
const NOTE_PARAGRAPH_TWO: readonly DimensionValue[] = ['88%', '78%', '46%'];

let webStyleInjected = false;

function ensureWebPulseStyle(): void {
  if (Platform.OS !== 'web' || webStyleInjected || typeof document === 'undefined') return;
  if (document.head.querySelector(`style[${WEB_STYLE_ATTR}]`)) {
    webStyleInjected = true;
    return;
  }
  const style = document.createElement('style');
  style.setAttribute(WEB_STYLE_ATTR, 'true');
  style.textContent = [
    `@keyframes ${WEB_KEYFRAME_NAME} { 0%, 100% { opacity: 1; } 50% { opacity: ${PULSE_MIN_OPACITY}; } }`,
    `@media (prefers-reduced-motion: reduce) { [data-skeleton-pulse="true"] { animation: none !important; opacity: 1 !important; } }`,
  ].join('\n');
  document.head.appendChild(style);
  webStyleInjected = true;
}

function useNativeReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) setReduced(enabled);
      })
      .catch(() => {
        /* Keep default animation when the platform does not report it. */
      });
    const subscription = AccessibilityInfo.addEventListener?.('reduceMotionChanged', setReduced);
    return () => {
      active = false;
      subscription?.remove();
    };
  }, []);
  return reduced;
}

function useNativePulseOpacity(disabled: boolean): Animated.Value {
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (Platform.OS === 'web' || disabled || process.env.NODE_ENV === 'test') {
      opacity.setValue(1);
      return undefined;
    }
    const half = theme.motion.skeletonPulseMs / 2;
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: PULSE_MIN_OPACITY,
          duration: half,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: half,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    animation.start();
    return () => {
      animation.stop();
      opacity.setValue(1);
    };
  }, [disabled, opacity]);
  return opacity;
}

/**
 * Accessible progress container for skeleton placeholders: screen readers
 * announce one loading status and skip the decorative blocks inside.
 */
function SkeletonRegion({
  label,
  children,
  style,
}: {
  label: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityState={{ busy: true }}
      style={style}
    >
      <View
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        {...(Platform.OS === 'web' ? { 'aria-hidden': true } : {})}
        style={style ? { flex: 1, minHeight: 0 } : undefined}
      >
        {children}
      </View>
    </View>
  );
}

/** A single quiet paper-toned placeholder block. */
export function SkeletonBlock({
  width = '100%',
  height,
  radius = 'xs',
  tone = 'muted',
  style,
}: {
  width?: DimensionValue;
  height: number;
  radius?: keyof Theme['borderRadii'] | 'xs';
  tone?: 'muted' | 'subtle';
  style?: StyleProp<ViewStyle>;
}) {
  const nativeReduced = useNativeReducedMotion();
  const opacity = useNativePulseOpacity(nativeReduced);
  const borderRadius = radius === 'xs' ? theme.borderRadii.sm / 2 : theme.borderRadii[radius];
  const backgroundColor =
    tone === 'subtle' ? theme.colors.surfaceSubtle : theme.colors.surfaceMuted;

  if (Platform.OS === 'web') {
    ensureWebPulseStyle();
    const reduced = prefersReducedMotion();
    return (
      <View
        {...(!reduced ? { dataSet: { skeletonPulse: 'true' } } : {})}
        style={[
          {
            width,
            height,
            borderRadius,
            backgroundColor,
            ...(!reduced
              ? ({
                  animationName: WEB_KEYFRAME_NAME,
                  animationDuration: `${theme.motion.skeletonPulseMs}ms`,
                  animationTimingFunction: 'ease-in-out',
                  animationIterationCount: 'infinite',
                } as ViewStyle)
              : {}),
          },
          style,
        ]}
      />
    );
  }

  return (
    <Animated.View
      style={[
        {
          width,
          height,
          borderRadius,
          backgroundColor,
          opacity,
        },
        style,
      ]}
    />
  );
}

type SkeletonLeading = 'none' | 'circle' | 'dot' | 'time';

function SkeletonRow({
  index,
  flush,
  leading,
  subtitle,
  trailing,
}: {
  index: number;
  flush: boolean;
  leading: SkeletonLeading;
  subtitle: boolean;
  trailing: boolean;
}) {
  const dense = useDesktopDensity();
  const rowHeight = dense
    ? theme.layout.desktopRowHeight
    : theme.controlSizes.touchTarget + theme.spacing[2];
  const titleWidth = TITLE_WIDTHS[index % TITLE_WIDTHS.length] ?? '60%';
  const subtitleWidth = SUBTITLE_WIDTHS[index % SUBTITLE_WIDTHS.length] ?? '36%';

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: rowHeight,
        gap: theme.spacing[3],
        paddingHorizontal: flush ? theme.spacing[5] : theme.spacing[4],
        paddingVertical: dense ? theme.spacing[2] : theme.spacing[3],
      }}
    >
      {leading === 'circle' ? (
        <SkeletonBlock
          width={theme.controlSizes.checkbox}
          height={theme.controlSizes.checkbox}
          radius="full"
        />
      ) : leading === 'dot' ? (
        <SkeletonBlock width={theme.spacing[3]} height={theme.spacing[3]} radius="full" />
      ) : leading === 'time' ? (
        <SkeletonBlock
          width={theme.layout.timeColumn - theme.spacing[3]}
          height={theme.typography.time.fontSize}
        />
      ) : null}

      <Stack gap={dense ? 1 : 2} style={{ flex: 1, minWidth: 0 }}>
        <SkeletonBlock
          width={titleWidth}
          height={dense ? theme.typography.bodySm.fontSize : theme.typography.body.fontSize}
        />
        {subtitle ? (
          <SkeletonBlock
            width={subtitleWidth}
            height={theme.typography.caption.fontSize}
            tone="subtle"
          />
        ) : null}
      </Stack>

      {trailing ? (
        <SkeletonBlock
          width={theme.layout.fieldLabelColumn - theme.spacing[3]}
          height={theme.typography.meta.fontSize}
          tone="subtle"
        />
      ) : null}
    </View>
  );
}

function SkeletonListPanel({
  rows,
  flush,
  leading,
  subtitle,
  trailing,
  groupLabel,
}: {
  rows: number;
  flush: boolean;
  leading: SkeletonLeading;
  subtitle: boolean;
  trailing: boolean;
  groupLabel: boolean;
}) {
  const desktop = useDesktop();
  const bleed = flush && desktop;
  const hairline = (
    <View
      style={{
        height: theme.borderWidths.default,
        backgroundColor: theme.colors.separator,
        marginLeft: bleed ? 0 : theme.spacing[4],
      }}
    />
  );

  return (
    <View>
      {groupLabel ? (
        <View
          style={{
            justifyContent: 'center',
            minHeight: theme.spacing[6],
            paddingHorizontal: bleed ? 0 : theme.spacing[1],
            marginBottom: bleed ? theme.spacing[1] + 2 : theme.spacing[2],
            marginTop: bleed ? theme.spacing[1] : 0,
            ...(bleed
              ? { marginHorizontal: theme.spacing[5] - theme.layout.desktopColumnInset }
              : {}),
          }}
        >
          <SkeletonBlock
            width={theme.layout.fieldLabelColumn + theme.spacing[4]}
            height={theme.typography.caption.fontSize}
          />
        </View>
      ) : null}
      <View
        style={{
          backgroundColor: theme.colors.surface,
          borderRadius: desktop ? 0 : theme.borderRadii.lg,
          overflow: 'hidden',
          ...(bleed ? { marginHorizontal: -theme.layout.desktopColumnInset } : {}),
        }}
      >
        {Array.from({ length: rows }, (_, index) => (
          <View key={index}>
            {index > 0 ? hairline : null}
            <SkeletonRow
              index={index}
              flush={bleed}
              leading={leading}
              subtitle={subtitle}
              trailing={trailing}
            />
          </View>
        ))}
        {bleed ? hairline : null}
      </View>
    </View>
  );
}

/** Placeholder matching a ListGroup of rows (tasks, notes, birthdays, recurrence, labels, inbox, agenda). */
export function ListSkeleton({
  label,
  rows = 5,
  flush = false,
  leading = 'none',
  subtitle = true,
  trailing = false,
  groupLabel = false,
}: {
  label: string;
  rows?: number;
  flush?: boolean;
  leading?: SkeletonLeading;
  subtitle?: boolean;
  trailing?: boolean;
  groupLabel?: boolean;
}) {
  return (
    <SkeletonRegion label={label}>
      <SkeletonListPanel
        rows={rows}
        flush={flush}
        leading={leading}
        subtitle={subtitle}
        trailing={trailing}
        groupLabel={groupLabel}
      />
    </SkeletonRegion>
  );
}

/** Placeholder matching a detail pane or detail screen (title + DetailPanel key-value fields). */
export function DetailSkeleton({ label, fields = 4 }: { label: string; fields?: number }) {
  const desktop = useDesktop();
  const rowHeight = desktop ? theme.layout.desktopField : theme.typography.body.lineHeight;

  return (
    <SkeletonRegion label={label}>
      <Stack gap={desktop ? 4 : 5}>
        <Stack gap={2}>
          <SkeletonBlock
            width="66%"
            height={
              desktop ? theme.typography.paneTitle.fontSize + 2 : theme.typography.heading.fontSize
            }
          />
          <SkeletonBlock width="32%" height={theme.typography.meta.fontSize} tone="subtle" />
        </Stack>

        <Stack
          gap={desktop ? 0 : 3}
          style={
            desktop
              ? undefined
              : {
                  backgroundColor: theme.colors.surfaceSubtle,
                  padding: theme.spacing[4],
                  borderRadius: theme.borderRadii.lg,
                }
          }
        >
          {Array.from({ length: fields }, (_, index) => (
            <View
              key={index}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: theme.spacing[3],
                minHeight: rowHeight,
              }}
            >
              <SkeletonBlock
                width={theme.layout.fieldLabelColumn - theme.spacing[3]}
                height={theme.typography.meta.fontSize}
                tone="subtle"
              />
              <View style={{ flex: 1, minWidth: 0 }}>
                <SkeletonBlock
                  width={FIELD_VALUE_WIDTHS[index % FIELD_VALUE_WIDTHS.length] ?? '52%'}
                  height={
                    desktop ? theme.typography.bodySm.fontSize : theme.typography.body.fontSize
                  }
                />
              </View>
            </View>
          ))}
        </Stack>
      </Stack>
    </SkeletonRegion>
  );
}

/** Placeholder matching the single-sheet note document (title, tag row, and reading paragraphs). */
export function NoteSkeleton({ label }: { label: string }) {
  const desktop = useDesktop();

  return (
    <SkeletonRegion label={label}>
      <Stack
        gap={5}
        style={{
          width: '100%',
          ...(desktop ? { maxWidth: theme.layout.readingWidth } : {}),
          paddingTop: theme.spacing[2],
        }}
      >
        <SkeletonBlock width="52%" height={theme.typography.readingTitle.fontSize} radius="sm" />
        <View style={{ flexDirection: 'row', gap: theme.spacing[2] }}>
          <SkeletonBlock
            width={theme.layout.fieldLabelColumn}
            height={theme.spacing[6]}
            radius="full"
            tone="subtle"
          />
          <SkeletonBlock
            width={theme.layout.fieldLabelColumn + theme.spacing[4]}
            height={theme.spacing[6]}
            radius="full"
            tone="subtle"
          />
        </View>
        <Stack gap={3}>
          {NOTE_PARAGRAPH_ONE.map((width, index) => (
            <SkeletonBlock
              key={`p1-${index}`}
              width={width}
              height={theme.typography.bodySm.fontSize}
            />
          ))}
        </Stack>
        <Stack gap={3}>
          {NOTE_PARAGRAPH_TWO.map((width, index) => (
            <SkeletonBlock
              key={`p2-${index}`}
              width={width}
              height={theme.typography.bodySm.fontSize}
            />
          ))}
        </Stack>
      </Stack>
    </SkeletonRegion>
  );
}

/** Placeholder matching Today: three columns on wide screens, grouped lists on mobile. */
export function TodaySkeleton({ label }: { label: string }) {
  const desktop = useDesktop();
  const compact = useWindowDimensions().width < theme.layout.railBreakpoint;

  if (!desktop) {
    return (
      <SkeletonRegion label={label}>
        <Stack gap={6}>
          <SkeletonListPanel
            rows={3}
            flush={false}
            leading="time"
            subtitle
            trailing={false}
            groupLabel
          />
          <SkeletonListPanel
            rows={3}
            flush={false}
            leading="circle"
            subtitle
            trailing={false}
            groupLabel
          />
        </Stack>
      </SkeletonRegion>
    );
  }

  const todoWidth = compact
    ? theme.layout.todayTodoWidth - theme.spacing[10]
    : theme.layout.todayTodoWidth;

  return (
    <SkeletonRegion label={label} style={{ flex: 1, minHeight: 0 }}>
      <View style={{ flex: 1, minHeight: 0, flexDirection: 'row' }}>
        <View
          style={{
            flex: 1,
            minWidth: 0,
            paddingHorizontal: theme.spacing[5],
            paddingTop: theme.spacing[4],
          }}
        >
          <Stack gap={4}>
            <SkeletonBlock
              width={theme.layout.fieldLabelColumn + theme.spacing[4]}
              height={theme.typography.label.fontSize}
            />
            <SkeletonListPanel
              rows={5}
              flush={false}
              leading="time"
              subtitle
              trailing={false}
              groupLabel={false}
            />
          </Stack>
        </View>

        <View
          style={{
            width: todoWidth,
            borderLeftWidth: theme.borderWidths.default,
            borderLeftColor: theme.colors.separator,
            paddingHorizontal: theme.layout.desktopColumnInset,
            paddingTop: theme.spacing[4],
          }}
        >
          <Stack gap={4}>
            <SkeletonBlock
              width={theme.layout.fieldLabelColumn}
              height={theme.typography.label.fontSize}
            />
            <SkeletonListPanel
              rows={4}
              flush
              leading="circle"
              subtitle
              trailing={false}
              groupLabel={false}
            />
          </Stack>
        </View>

        {!compact ? (
          <View
            style={{
              width: theme.layout.todayUpcomingWidth,
              borderLeftWidth: theme.borderWidths.default,
              borderLeftColor: theme.colors.separator,
              paddingHorizontal: theme.spacing[5],
              paddingTop: theme.spacing[4],
            }}
          >
            <Stack gap={5}>
              <SkeletonBlock
                width={theme.layout.fieldLabelColumn + theme.spacing[4]}
                height={theme.typography.label.fontSize}
              />
              <SkeletonBlock height={theme.layout.desktopRowHeight * 5} radius="md" tone="subtle" />
              <View
                style={{
                  borderTopWidth: theme.borderWidths.default,
                  borderTopColor: theme.colors.separator,
                  paddingTop: theme.spacing[4],
                }}
              >
                <Stack gap={3}>
                  <SkeletonBlock
                    width={theme.layout.fieldLabelColumn + theme.spacing[4]}
                    height={theme.typography.label.fontSize}
                  />
                  <SkeletonBlock width="84%" height={theme.typography.bodySm.fontSize} />
                  <SkeletonBlock width="68%" height={theme.typography.bodySm.fontSize} />
                  <SkeletonBlock width="74%" height={theme.typography.bodySm.fontSize} />
                </Stack>
              </View>
            </Stack>
          </View>
        ) : null}
      </View>
    </SkeletonRegion>
  );
}
