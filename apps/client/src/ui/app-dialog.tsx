import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { DialogBackdrop } from './dialog-backdrop';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { BlurTargetView } from 'expo-blur';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import X from 'lucide-react-native/icons/x';
import { useCoveredOverlay, useOverlayFocus } from '../platform/overlays/overlay-focus';
import { useSoftKeyboardShown } from '../platform/keyboard/soft-keyboard';
import { KeyboardArea, scrollKeyboardDismissMode } from './keyboard-area';
import { useTranslation } from '../i18n';
import { Button, ConfirmCancelFocus, Heading, Inline, Text } from './primitives';

/** Kept for screen readers and focus, out of sight. */
const visuallyHidden = {
  position: 'absolute' as const,
  width: 1,
  height: 1,
  overflow: 'hidden' as const,
  opacity: 0,
};
import { SheetActionSlot, type SheetAction } from './sheet-action';
import { theme } from './theme';
import { desktopDetailWidth, todayNotePaneWidth, useDesktop } from './use-desktop';
import { layoutTransition, usePaneEntrance } from './motion';
import { AnchoredPopover } from './anchored-popover';
import { holdsCommandKey, useCommandKeyLabel } from './command-key';
import { useSidebarRail } from './sidebar-rail';

/** True inside the wide reading pane beside the notes list, where a note is set in reading type. */
export const ReadingPane = createContext(false);

// React Native Web always renders Modal as a role="dialog" node, so on web that node carries
// the dialog name and the panel stays a plain container to avoid nested dialogs.
function webDialogName(title: string): object {
  return Platform.OS === 'web' ? { 'aria-label': title } : {};
}

export function AppDialog({
  title,
  busy,
  onClose,
  trigger,
  children,
  size = 'standard',
  docked = false,
  footer,
  footerStart,
  headerActions,
  headerNote,
  reading = false,
  anchored = false,
  wide = false,
  fillContent = false,
  preferCancel = false,
  overlay = null,
}: {
  title: string;
  busy: boolean;
  onClose(): void;
  trigger: RefObject<View | null>;
  children: ReactNode;
  size?: 'standard' | 'editor' | 'sheet';
  /**
   * Desktop web presents a nonmodal resource pane below the workspace header.
   * Native wide windows use the docked modal presentation.
   */
  docked?: boolean;
  footer?: ReactNode;
  /**
   * Desktop pane only: an action at the left of the form's footer, such as 删除,
   * in place of the Ctrl + Enter hint. The shortcut keeps working.
   */
  footerStart?: ReactNode;
  headerActions?: ReactNode;
  /** Desktop pane only: shown in the header in place of the title, which stays as the pane's (visually hidden) heading. */
  headerNote?: string;
  reading?: boolean;
  anchored?: boolean;
  /** Desktop pane only: as wide as Today's 待办 and 接下来 together, for a note written beside Today. */
  wide?: boolean;
  /** The content fills the viewport and handles its own scrolling. */
  fillContent?: boolean;
  preferCancel?: boolean;
  /**
   * A step or confirmation presented centered above a phone's full-screen sheet,
   * keeping the sheet (and any WebView inside it) visible and blurred behind it.
   */
  overlay?: { title: string; content: ReactNode; preferCancel?: boolean } | null;
}) {
  const panel = useRef<View>(null);
  const sheetLayer = useRef<View>(null);
  const initial = useRef<View>(null);
  const cancel = useRef<View>(null);
  const [cancelReady, setCancelReady] = useState(false);
  const registerCancel = useCallback((control: View | null) => {
    cancel.current = control;
    setCancelReady(control !== null);
  }, []);
  const initialFocus = useMemo(
    () => ({
      get current() {
        return cancel.current ?? initial.current;
      },
    }),
    [],
  );
  const insets = useSafeAreaInsets();
  const frame = useSafeAreaFrame();
  // React Native Fabric on Android sizes a newly mounted Modal without vertical system-bar
  // insets until onSizeChanged runs, exposing a one-frame strip at the bottom. Pin the first
  // layout to the full Activity frame height already known from SafeAreaProvider.
  const androidModalFrame =
    Platform.OS === 'android' && frame.height > 0 ? { minHeight: frame.height } : undefined;
  // A phone's keyboard covers the home indicator or gesture bar, and the room kept
  // for the keyboard already reaches the screen's bottom: no inset above it.
  const keyboardUp = useSoftKeyboardShown() && Platform.OS !== 'web';
  const bottomInset = keyboardUp ? 0 : insets.bottom;
  const { width } = useWindowDimensions();
  const side = docked && width >= theme.layout.navigationBreakpoint;
  const desktop = useDesktop();
  const { rail } = useSidebarRail();
  const pane = desktop && docked;
  const popover = desktop && anchored;
  // On phones an editor fills the screen like a native compose sheet: close on
  // the left, the form's primary action on the right.
  const sheet = size === 'editor' && width < theme.layout.editorSheetBreakpoint;
  const sheetOverlay = sheet && overlay !== null;
  const activeTitle = sheetOverlay ? overlay.title : title;
  const activePreferCancel = sheetOverlay ? (overlay.preferCancel ?? false) : preferCancel;
  const bottomSheet = size === 'sheet' && width < theme.layout.editorSheetBreakpoint;
  const [sheetAction, setSheetAction] = useState<SheetAction | null>(null);
  const close = useCallback(() => {
    if (!busy) onClose();
  }, [busy, onClose]);
  const focus = useOverlayFocus({
    mode: popover ? 'closed' : pane ? 'pane' : 'dialog',
    panel,
    initial: initialFocus,
    trigger,
    onClose: close,
  });
  const previousTitle = useRef(activeTitle);
  const confirmationBusy = activePreferCancel && busy;
  // Let the focus outline extend beyond the scroll content without being clipped.
  const focusInset =
    activePreferCancel && Platform.OS === 'web' ? theme.focus.width + theme.focus.offset : 0;
  useCoveredOverlay(sheetLayer, sheetOverlay);
  // A dialog can replace its content with a confirmation step. Focus its safe
  // close action again; the element that opened that step may no longer exist.
  // biome-ignore lint/correctness/useExhaustiveDependencies: cancelReady retriggers focus once the cancel control mounts
  useEffect(() => {
    const changed = previousTitle.current !== activeTitle;
    previousTitle.current = activeTitle;
    if ((!pane && !popover && !confirmationBusy) || (pane && changed)) focus();
  }, [activeTitle, focus, pane, popover, cancelReady, confirmationBusy]);
  const commandKey = useCommandKeyLabel();
  const { t } = useTranslation();
  const entrance = usePaneEntrance(pane);
  // In a desktop pane, Ctrl+Enter (⌘+Enter on a Mac) submits the form from anywhere inside it.
  // Listened for while capturing: React Native Web's text fields stop key events from bubbling.
  useEffect(() => {
    if (!pane || !sheetAction || Platform.OS !== 'web' || typeof document === 'undefined')
      return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || !holdsCommandKey(event) || event.isComposing) return;
      const node = panel.current as unknown as HTMLElement | null;
      if (!node || !(event.target instanceof Node) || !node.contains(event.target)) return;
      event.preventDefault();
      if (!sheetAction.submitting && !sheetAction.disabled) sheetAction.onPress();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [pane, sheetAction]);
  if (popover)
    return (
      <AnchoredPopover scrollable title={title} trigger={trigger} onClose={close} busy={busy}>
        {children}
        {footer}
      </AnchoredPopover>
    );
  if (pane) {
    const sidebar = rail ? theme.layout.railWidth : theme.layout.navigationWidth;
    return (
      <View
        role="region"
        accessibilityLabel={title}
        pointerEvents="box-none"
        style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
      >
        <View
          ref={panel}
          testID="app-dialog-panel"
          style={{
            position: 'absolute',
            pointerEvents: 'auto',
            right: theme.layout.workspaceInset + theme.borderWidths.default,
            top:
              theme.layout.workspaceInset +
              theme.layout.pageHeaderHeight +
              theme.borderWidths.default,
            bottom: theme.layout.workspaceInset + theme.borderWidths.default,
            ...(reading
              ? { left: sidebar + theme.layout.notesListWidth + theme.borderWidths.default }
              : { width: wide ? todayNotePaneWidth(width, rail) : desktopDetailWidth(width) }),
            backgroundColor: theme.colors.surface,
            borderLeftWidth: theme.borderWidths.default,
            borderLeftColor: theme.colors.separator,
            borderBottomRightRadius: theme.layout.workspaceRadius,
            overflow: 'hidden',
            ...entrance,
          }}
        >
          <Inline
            gap={1}
            style={{
              height: theme.layout.paneHeaderHeight,
              paddingLeft: theme.spacing[6],
              paddingRight: theme.spacing[2] + 2,
              borderBottomWidth: theme.borderWidths.default,
              borderBottomColor: theme.colors.separator,
            }}
          >
            {/* A form names itself in the header; a detail keeps the header quiet, since its title follows in large type. */}
            <Heading
              ref={initial}
              tabIndex={-1}
              variant={sheetAction ? 'label' : 'meta'}
              color={sheetAction ? 'ink' : 'inkFaint'}
              level={2}
              numberOfLines={1}
              style={headerNote ? visuallyHidden : { flex: 1 }}
            >
              {title}
            </Heading>
            {headerNote ? (
              <Text
                variant="meta"
                color="inkFaint"
                numberOfLines={1}
                style={{ flex: 1, fontFamily: theme.fontFamilies.numeric }}
              >
                {headerNote}
              </Text>
            ) : null}
            {headerActions}
            {reading && sheetAction ? (
              <>
                <Button
                  label={t('cancel')}
                  tone="secondary"
                  disabled={sheetAction.submitting}
                  onPress={() => sheetAction.onCancel?.()}
                />
                <Button
                  label={sheetAction.label}
                  loading={sheetAction.submitting}
                  disabled={sheetAction.disabled ?? false}
                  onPress={sheetAction.onPress}
                />
              </>
            ) : null}
            {/* Round and filled, in ink, so it reads as the way out. */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('close', { title })}
              disabled={busy}
              accessibilityState={{ disabled: busy }}
              onPress={close}
              style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
                width: theme.layout.desktopControl,
                height: theme.layout.desktopControl,
                marginLeft: theme.spacing[1],
                borderRadius: theme.borderRadii.full,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: pressed
                  ? theme.colors.surfaceSelected
                  : hovered
                    ? theme.colors.surfaceSelected
                    : theme.colors.surfaceMuted,
                ...layoutTransition('background-color'),
              })}
            >
              <X
                size={theme.controlSizes.icon - 4}
                color={theme.colors.ink}
                strokeWidth={theme.focus.width}
              />
            </Pressable>
          </Inline>
          {reading && footer ? (
            <View
              style={{
                paddingVertical: theme.spacing[2],
                paddingHorizontal: fillContent ? theme.spacing[6] : theme.spacing[2],
                borderBottomWidth: theme.borderWidths.default,
                borderBottomColor: theme.colors.separator,
              }}
            >
              {footer}
            </View>
          ) : null}
          <ReadingPane.Provider value={reading}>
            <SheetActionSlot.Provider value={setSheetAction}>
              <ScrollView
                tabIndex={fillContent ? -1 : 0}
                style={{ flex: 1, minHeight: 0 }}
                keyboardShouldPersistTaps="handled"
                scrollEnabled={!fillContent}
                contentContainerStyle={[
                  { paddingVertical: theme.spacing[5], paddingHorizontal: theme.spacing[6] },
                  fillContent ? { flex: 1 } : undefined,
                  reading && !fillContent
                    ? {
                        width: '100%',
                        maxWidth: theme.layout.readingWidth + theme.spacing[6] * 2,
                        alignSelf: 'center',
                      }
                    : undefined,
                ]}
              >
                {children}
              </ScrollView>
            </SheetActionSlot.Provider>
          </ReadingPane.Provider>
          {!reading && (footer || sheetAction) ? (
            <View
              style={{
                padding: theme.spacing[4],
                borderTopWidth: theme.borderWidths.default,
                borderTopColor: theme.colors.separator,
              }}
            >
              {footer}
              {sheetAction ? (
                <Inline style={{ justifyContent: 'flex-end' }}>
                  {footerStart ? (
                    <>
                      {footerStart}
                      <View style={{ flex: 1 }} />
                    </>
                  ) : (
                    <Text
                      variant="meta"
                      color="inkFaint"
                      numberOfLines={1}
                      style={{
                        flex: 1,
                        paddingLeft: theme.spacing[2],
                        fontFamily: theme.fontFamilies.numeric,
                      }}
                    >{`${commandKey} + Enter ${sheetAction.label}`}</Text>
                  )}
                  <Button
                    label={t('cancel')}
                    tone="secondary"
                    disabled={sheetAction.submitting}
                    onPress={() => sheetAction.onCancel?.()}
                  />
                  <Button
                    label={sheetAction.label}
                    loading={sheetAction.submitting}
                    disabled={sheetAction.disabled ?? false}
                    onPress={sheetAction.onPress}
                  />
                </Inline>
              ) : null}
            </View>
          ) : null}
        </View>
      </View>
    );
  }
  const closeButton = (
    <Pressable
      ref={sheetOverlay ? undefined : initial}
      accessibilityRole="button"
      accessibilityLabel={t('close', { title })}
      disabled={busy}
      accessibilityState={{ disabled: busy }}
      onPress={close}
      style={({ pressed }) => ({
        minWidth: theme.controlSizes.touchTarget,
        minHeight: theme.controlSizes.touchTarget,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? theme.colors.surfaceMuted : theme.colors.transparent,
        borderRadius: theme.borderRadii.full,
      })}
    >
      <X
        size={sheet ? theme.controlSizes.icon + theme.spacing[1] : theme.controlSizes.icon}
        color={sheet ? theme.colors.ink : theme.colors.inkMuted}
        strokeWidth={theme.controlSizes.iconStroke}
      />
    </Pressable>
  );
  const baseBody = (
    <>
      <DialogBackdrop
        onPress={close}
        blur={!side && !sheetOverlay}
        testID={sheetOverlay ? 'app-dialog-underlay' : 'app-dialog'}
      />
      <KeyboardArea
        enabled={!sheetOverlay}
        pointerEvents="box-none"
        style={
          side
            ? {
                flex: 1,
                alignItems: 'flex-end',
                padding: theme.spacing[3],
                paddingTop: insets.top + theme.spacing[3],
                paddingBottom: bottomInset + theme.spacing[3],
              }
            : bottomSheet
              ? { flex: 1, justifyContent: 'flex-end', paddingTop: insets.top + theme.spacing[6] }
              : sheet
                ? { flex: 1, justifyContent: 'flex-end', paddingTop: insets.top + theme.spacing[2] }
                : {
                    flex: 1,
                    justifyContent: 'center',
                    alignItems: 'center',
                    paddingHorizontal: theme.spacing[5],
                    paddingTop: insets.top + theme.spacing[5],
                    paddingBottom: bottomInset + theme.spacing[5],
                  }
        }
      >
        <View
          ref={sheetOverlay ? undefined : panel}
          {...(sheetOverlay ? {} : { testID: 'app-dialog-panel' })}
          {...(Platform.OS === 'web' || sheetOverlay
            ? {}
            : { accessibilityViewIsModal: true, accessibilityLabel: title })}
          style={
            side
              ? {
                  width: theme.layout.dockedPanelWidth,
                  maxWidth: '100%',
                  height: '100%',
                  backgroundColor: theme.colors.surface,
                  borderRadius: theme.borderRadii.xl,
                  padding: theme.spacing[6],
                  gap: theme.spacing[4],
                  ...(Platform.OS === 'web' ? { boxShadow: theme.shadow.raised } : {}),
                }
              : bottomSheet
                ? {
                    width: '100%',
                    maxHeight: '100%',
                    backgroundColor: theme.colors.surface,
                    borderTopLeftRadius: theme.borderRadii.xl,
                    borderTopRightRadius: theme.borderRadii.xl,
                    padding: theme.spacing[5],
                    paddingBottom: bottomInset + theme.spacing[5],
                    gap: theme.spacing[4],
                  }
                : sheet
                  ? {
                      flex: 1,
                      width: '100%',
                      backgroundColor: theme.colors.surface,
                      borderTopLeftRadius: theme.borderRadii.xl,
                      borderTopRightRadius: theme.borderRadii.xl,
                      paddingTop: theme.spacing[2],
                      paddingHorizontal: theme.spacing[2],
                      paddingBottom: bottomInset + theme.spacing[2],
                      gap: theme.spacing[2],
                    }
                  : {
                      width: '100%',
                      maxWidth:
                        size === 'editor'
                          ? theme.layout.editorDialogMaxWidth
                          : theme.layout.dialogMaxWidth,
                      height: fillContent ? '100%' : undefined,
                      maxHeight: '100%',
                      backgroundColor: theme.colors.surface,
                      borderRadius: theme.borderRadii.xl,
                      padding: theme.spacing[6],
                      gap: theme.spacing[4],
                      ...(Platform.OS === 'web' ? { boxShadow: theme.shadow.raised } : {}),
                    }
          }
        >
          {sheet ? (
            <Inline gap={1} style={{ paddingRight: theme.spacing[2] }}>
              {closeButton}
              <Heading variant="section" level={1} numberOfLines={1} style={{ flex: 1 }}>
                {title}
              </Heading>
              {headerActions}
              {sheetAction ? (
                <Button
                  label={sheetAction.label}
                  loading={sheetAction.submitting}
                  disabled={sheetAction.disabled ?? false}
                  onPress={sheetAction.onPress}
                  style={{
                    minHeight: theme.controlSizes.touchTarget,
                    borderRadius: theme.borderRadii.full,
                    paddingHorizontal: theme.spacing[5],
                  }}
                />
              ) : null}
            </Inline>
          ) : (
            <Inline>
              <Heading style={{ flex: 1 }}>{title}</Heading>
              {headerActions}
              {closeButton}
            </Inline>
          )}
          <SheetActionSlot.Provider value={sheet ? setSheetAction : null}>
            <ScrollView
              {...(Platform.OS === 'web' && size === 'editor'
                ? { tabIndex: fillContent ? -1 : 0 }
                : {})}
              keyboardDismissMode={scrollKeyboardDismissMode}
              keyboardShouldPersistTaps="handled"
              scrollEnabled={!fillContent}
              scrollsChildToFocus={!fillContent}
              style={[
                side || fillContent ? { flex: 1 } : { flexShrink: 1 },
                !sheetOverlay && focusInset ? { marginHorizontal: -focusInset } : undefined,
              ]}
              contentContainerStyle={[
                sheet
                  ? {
                      paddingHorizontal: theme.spacing[3],
                      paddingBottom: fillContent ? 0 : theme.spacing[6],
                    }
                  : undefined,
                fillContent ? { flex: 1 } : undefined,
                !sheetOverlay && focusInset
                  ? { paddingHorizontal: focusInset, paddingBottom: focusInset }
                  : undefined,
              ]}
            >
              <ConfirmCancelFocus.Provider
                value={!sheetOverlay && preferCancel ? registerCancel : null}
              >
                {children}
              </ConfirmCancelFocus.Provider>
            </ScrollView>
          </SheetActionSlot.Provider>
          {footer ? (
            <View
              style={{
                borderTopWidth: theme.borderWidths.default,
                borderTopColor: theme.colors.separator,
                paddingTop: theme.spacing[4],
                ...(sheet ? { paddingHorizontal: theme.spacing[3] } : {}),
              }}
            >
              {footer}
            </View>
          ) : null}
        </View>
      </KeyboardArea>
    </>
  );
  const overlayCloseButton = sheetOverlay ? (
    <Pressable
      ref={initial}
      accessibilityRole="button"
      accessibilityLabel={t('close', { title: overlay.title })}
      disabled={busy}
      accessibilityState={{ disabled: busy }}
      onPress={close}
      style={({ pressed }) => ({
        minWidth: theme.controlSizes.touchTarget,
        minHeight: theme.controlSizes.touchTarget,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? theme.colors.surfaceMuted : theme.colors.transparent,
        borderRadius: theme.borderRadii.full,
      })}
    >
      <X
        size={theme.controlSizes.icon}
        color={theme.colors.inkMuted}
        strokeWidth={theme.controlSizes.iconStroke}
      />
    </Pressable>
  ) : null;
  return (
    <Modal
      {...webDialogName(activeTitle)}
      transparent
      visible
      animationType="none"
      onShow={focus}
      onRequestClose={Platform.OS === 'web' ? undefined : close}
      statusBarTranslucent
      navigationBarTranslucent
      style={androidModalFrame}
    >
      <View style={[{ flex: 1 }, androidModalFrame]}>
        {/* The sheet and centered editor share a parent so resizing keeps their content mounted. */}
        <BlurTargetView
          ref={sheetLayer}
          style={{ flex: 1 }}
          pointerEvents={sheetOverlay ? 'none' : 'auto'}
          accessibilityElementsHidden={sheetOverlay}
          importantForAccessibility={sheetOverlay ? 'no-hide-descendants' : 'auto'}
        >
          {baseBody}
        </BlurTargetView>
        {sheetOverlay ? (
          <View style={StyleSheet.absoluteFill}>
            <DialogBackdrop onPress={close} blur target={sheetLayer} />
            <KeyboardArea
              pointerEvents="box-none"
              style={{
                flex: 1,
                justifyContent: 'center',
                alignItems: 'center',
                paddingHorizontal: theme.spacing[5],
                paddingTop: insets.top + theme.spacing[5],
                paddingBottom: bottomInset + theme.spacing[5],
              }}
            >
              <View
                ref={panel}
                testID="app-dialog-panel"
                {...(Platform.OS === 'web'
                  ? {}
                  : { accessibilityViewIsModal: true, accessibilityLabel: overlay.title })}
                style={{
                  width: '100%',
                  maxWidth: theme.layout.dialogMaxWidth,
                  maxHeight: '100%',
                  backgroundColor: theme.colors.surface,
                  borderRadius: theme.borderRadii.xl,
                  padding: theme.spacing[6],
                  gap: theme.spacing[4],
                  ...(Platform.OS === 'web' ? { boxShadow: theme.shadow.raised } : {}),
                }}
              >
                <Inline>
                  <Heading style={{ flex: 1 }}>{overlay.title}</Heading>
                  {overlayCloseButton}
                </Inline>
                <ScrollView
                  keyboardDismissMode={scrollKeyboardDismissMode}
                  keyboardShouldPersistTaps="handled"
                  style={[
                    { flexShrink: 1 },
                    focusInset ? { marginHorizontal: -focusInset } : undefined,
                  ]}
                  contentContainerStyle={
                    focusInset
                      ? { paddingHorizontal: focusInset, paddingBottom: focusInset }
                      : undefined
                  }
                >
                  <ConfirmCancelFocus.Provider value={activePreferCancel ? registerCancel : null}>
                    {overlay.content}
                  </ConfirmCancelFocus.Provider>
                </ScrollView>
              </View>
            </KeyboardArea>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}
