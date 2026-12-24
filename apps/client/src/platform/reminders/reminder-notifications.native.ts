import { currentLanguage, i18n, type Language } from '../../i18n';
import * as Notifications from './local-notifications';
import { Linking, Platform } from 'react-native';
import * as alarms from './reminder-alarm';
import {
  REMINDER_ID_PREFIX,
  type NotificationPermission,
  type ReminderNotification,
} from './reminder-types';

export {
  REMINDER_ID_PREFIX,
  type NotificationPermission,
  type ReminderNotification,
} from './reminder-types';

// Two channels, so either kind can be silenced in the system settings.
const CHANNELS = {
  task: 'task-reminders',
  event: 'event-reminders',
} as const;

// A reminder that comes due while the app is open is still shown.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

let channels: { language: Language; ready: Promise<void> } | null = null;
export function refreshReminderChannels(): Promise<void> {
  if (Platform.OS !== 'android') return Promise.resolve();
  const language = currentLanguage();
  if (channels?.language === language) return channels.ready;
  const update = () =>
    Promise.all(
      (['task', 'event'] as const).map((kind) =>
        Notifications.setNotificationChannelAsync(CHANNELS[kind], {
          name: i18n.t(`reminders:channel.${kind}`, { lng: language }),
          importance: Notifications.AndroidImportance.HIGH,
        }),
      ),
    );
  const ready = (channels?.ready.catch(() => undefined) ?? Promise.resolve()).then(update).then(
    () => undefined,
    (error: unknown) => {
      if (channels?.ready === ready) channels = null;
      throw error;
    },
  );
  channels = { language, ready };
  return ready;
}

function permissionOf(status: Notifications.NotificationPermissionsStatus): NotificationPermission {
  if (status.granted || status.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL)
    return 'granted';
  if (status.status === 'undetermined') return 'undetermined';
  return status.canAskAgain ? 'denied' : 'blocked';
}

export const remindersSupported = true;
export const localAlarmsSupported = alarms.alarmsSupported;
export const webReminderSupport = null;

export async function notificationPermission(): Promise<NotificationPermission> {
  return permissionOf(await Notifications.getPermissionsAsync());
}

export async function requestNotificationPermission(): Promise<NotificationPermission> {
  // Android 13 shows its permission prompt only once the app has a channel.
  await refreshReminderChannels();
  return permissionOf(await Notifications.requestPermissionsAsync());
}

export async function openNotificationSettings(): Promise<void> {
  await Linking.openSettings();
}

async function notificationIds(): Promise<string[]> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  return scheduled
    .map((request) => request.identifier)
    .filter((id) => id.startsWith(REMINDER_ID_PREFIX));
}

/** Notifications and alarms alike; an alarm's id never names a notification. */
export async function scheduledReminderIds(): Promise<string[]> {
  return [...(await notificationIds()), ...(await alarms.scheduledAlarmIds())];
}

export async function scheduleReminder(notification: ReminderNotification): Promise<void> {
  // A phone that cannot ring shows a reminder that should as a notification.
  if (notification.alarm && alarms.alarmsSupported) {
    await alarms.scheduleAlarm(notification);
    return;
  }
  await refreshReminderChannels();
  await Notifications.scheduleNotificationAsync({
    identifier: notification.id,
    content: {
      title: notification.title,
      body: notification.body,
      data: { url: notification.url },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: notification.fireAt,
      channelId: CHANNELS[notification.kind],
    },
  });
}

// Cancelling an id where nothing holds it does nothing, so both are asked.
export async function cancelReminder(id: string): Promise<void> {
  await Promise.all([Notifications.cancelScheduledNotificationAsync(id), alarms.cancelAlarm(id)]);
}

export async function cancelAllReminders(): Promise<void> {
  await Promise.all([cancelLocalReminderNotifications(), alarms.cancelAllAlarms()]);
}

export async function cancelLocalReminderNotifications(): Promise<void> {
  await Promise.all(
    (await notificationIds()).map((id) => Notifications.cancelScheduledNotificationAsync(id)),
  );
}

// A tap that launches the app can reach both the listener and the launch
// response; each notification opens its route once.
const opened = new Set<string>();
function openedUrl(response: Notifications.NotificationResponse | null): string | null {
  if (response === null || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER)
    return null;
  const { identifier, content } = response.notification.request;
  const url: unknown = content.data?.url;
  const key = `${identifier}@${response.notification.date}`;
  if (typeof url !== 'string' || opened.has(key)) return null;
  const remoteReminder =
    content.data?.reminderPush === true &&
    /^\/households\/[a-f0-9-]+\/(today|(?:tasks|events)\/[a-f0-9-]+)$/i.test(url);
  if (!identifier.startsWith(REMINDER_ID_PREFIX) && !remoteReminder) return null;
  opened.add(key);
  return url;
}

export function onReminderOpened(listener: (url: string) => void): () => void {
  const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
    const url = openedUrl(response);
    if (url !== null) listener(url);
  });
  return () => subscription.remove();
}

export async function takeLaunchReminderUrl(): Promise<string | null> {
  const response = await Notifications.getLastNotificationResponseAsync();
  if (response === null) return null;
  await Notifications.clearLastNotificationResponseAsync();
  return openedUrl(response);
}
