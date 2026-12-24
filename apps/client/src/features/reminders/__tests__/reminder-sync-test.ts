import type { UpcomingReminderDto } from '@muchakucha/api-client';
import * as Notifications from '../../../platform/reminders/local-notifications';
import { act, render, waitFor } from '@testing-library/react-native';
import { createElement } from 'react';
import { setLanguageChoice } from '../../../i18n';
import { ReminderSync, syncReminders } from '../reminder-sync';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const mockListUpcomingReminders = jest.fn();
const mockRegisterReminderPush = jest.fn();
const mockUnregisterReminderPush = jest.fn();
const mockGetReminderPushToken = jest.fn();
let mockToken: string | null = 'access-token';
let mockPushProvider: 'expo' | 'web';
jest.mock('../../../platform/reminders/reminder-push', () => ({
  getReminderPushToken: () => mockGetReminderPushToken(),
  pushRegistrationEnabled: true,
  get reminderPushProvider() {
    return mockPushProvider;
  },
}));
jest.mock('../../auth/session-runtime', () => ({
  sessionApiClient: {
    listUpcomingReminders: (...args: unknown[]) => mockListUpcomingReminders(...args),
    registerReminderPush: (...args: unknown[]) => mockRegisterReminderPush(...args),
    unregisterReminderPush: (...args: unknown[]) => mockUnregisterReminderPush(...args),
  },
  sessionTransport: { getAccessToken: () => Promise.resolve(mockToken) },
}));
jest.mock('../../households/household-context', () => ({
  useHouseholdContext: () => ({ households: [] }),
}));

const notifications = Notifications as typeof Notifications & {
  __setPermission(next: { granted: boolean; status: string; canAskAgain: boolean }): void;
};

function upcoming(key: string, title: string, at: string): UpcomingReminderDto {
  return {
    key,
    kind: 'task',
    householdId: 'h1',
    householdName: '小林之家',
    itemId: key.split(':')[1] ?? null,
    occurrenceDate: null,
    title,
    at,
    dateOnly: false,
    fireAt: at,
    location: null,
    alarm: false,
  };
}

async function scheduled() {
  return (await Notifications.getAllScheduledNotificationsAsync()).map((request) => ({
    title: request.content.title,
    date: (request.trigger as { date: Date }).date.toISOString(),
    url: (request.content.data as { url: string }).url,
  }));
}

beforeEach(() => {
  mockToken = 'access-token';
  mockPushProvider = 'expo';
  mockListUpcomingReminders.mockReset();
  mockRegisterReminderPush.mockReset();
  mockUnregisterReminderPush.mockReset().mockResolvedValue(undefined);
  mockGetReminderPushToken.mockReset().mockResolvedValue(null);
});

test('schedules what the server lists and later drops what it no longer lists', async () => {
  const at = new Date(Date.now() + 3_600_000).toISOString();
  mockListUpcomingReminders.mockResolvedValueOnce({
    reminders: [upcoming('task:a', '交水费', at), upcoming('task:b', '取快递', at)],
  });
  await syncReminders();
  expect(mockListUpcomingReminders).toHaveBeenCalledWith('access-token', expect.any(String));
  expect((await scheduled()).map((item) => item.title).sort()).toEqual(['交水费', '取快递']);

  mockListUpcomingReminders.mockResolvedValueOnce({
    reminders: [upcoming('task:b', '取快递', at)],
  });
  await syncReminders();
  expect(await scheduled()).toEqual([{ title: '取快递', date: at, url: '/households/h1/tasks/b' }]);
});

test('leaves notifications alone that are not reminders', async () => {
  await Notifications.scheduleNotificationAsync({
    identifier: 'other',
    content: { title: '别的' },
    trigger: null,
  });
  mockListUpcomingReminders.mockResolvedValueOnce({ reminders: [] });
  await syncReminders();
  expect(
    (await Notifications.getAllScheduledNotificationsAsync()).map((request) => request.identifier),
  ).toEqual(['other']);
});

test('switches from local reminders to server push after successful registration', async () => {
  const at = new Date(Date.now() + 3_600_000).toISOString();
  mockListUpcomingReminders.mockResolvedValueOnce({
    reminders: [upcoming('task:a', '交水费', at)],
  });
  await syncReminders();
  expect(await scheduled()).toHaveLength(1);

  mockGetReminderPushToken.mockResolvedValue({ token: 'ExpoPushToken[device]' });
  mockRegisterReminderPush.mockResolvedValue({ active: true });
  await syncReminders();
  expect(mockRegisterReminderPush).toHaveBeenCalledWith('access-token', {
    token: 'ExpoPushToken[device]',
    provider: 'expo',
    timeZone: expect.any(String),
    language: 'zh',
    localAlarms: false,
  });
  expect(await scheduled()).toEqual([]);
  expect(mockListUpcomingReminders).toHaveBeenCalledTimes(1);
});

test('registers a Web endpoint with its subscription keys', async () => {
  mockPushProvider = 'web';
  const subscription = {
    token: 'https://fcm.googleapis.com/fcm/send/mock',
    keys: { p256dh: 'subscription-public-key', auth: 'subscription-auth-secret' },
  };
  mockGetReminderPushToken.mockResolvedValue(subscription);
  mockRegisterReminderPush.mockResolvedValue({ active: true });
  await syncReminders();
  expect(mockRegisterReminderPush).toHaveBeenCalledWith('access-token', {
    ...subscription,
    provider: 'web',
    timeZone: expect.any(String),
    language: 'zh',
    localAlarms: false,
  });
  expect(mockListUpcomingReminders).not.toHaveBeenCalled();
});

test('continues local scheduling when the server has push disabled', async () => {
  const at = new Date(Date.now() + 3_600_000).toISOString();
  mockGetReminderPushToken.mockResolvedValue({ token: 'ExpoPushToken[device]' });
  mockRegisterReminderPush.mockResolvedValue({ active: false });
  mockListUpcomingReminders.mockResolvedValue({ reminders: [upcoming('task:a', '交水费', at)] });
  await syncReminders();
  expect(await scheduled()).toEqual([{ title: '交水费', date: at, url: '/households/h1/tasks/a' }]);
});

test('without permission or a session it neither asks the server nor schedules', async () => {
  notifications.__setPermission({ granted: false, status: 'denied', canAskAgain: true });
  await syncReminders();
  notifications.__setPermission({ granted: true, status: 'granted', canAskAgain: true });
  mockToken = null;
  await syncReminders();
  expect(mockListUpcomingReminders).not.toHaveBeenCalled();
  expect(mockUnregisterReminderPush).toHaveBeenCalledTimes(1);
  expect(mockUnregisterReminderPush).toHaveBeenCalledWith('access-token');
});

test('a failed request keeps the reminders already scheduled', async () => {
  const at = new Date(Date.now() + 3_600_000).toISOString();
  mockListUpcomingReminders.mockResolvedValueOnce({
    reminders: [upcoming('task:a', '交水费', at)],
  });
  await syncReminders();
  mockListUpcomingReminders.mockRejectedValueOnce(new Error('offline'));
  await syncReminders();
  expect((await scheduled()).map((item) => item.title)).toEqual(['交水费']);
});

test('a request during a run is served by one more run, not a parallel one', async () => {
  const at = new Date(Date.now() + 3_600_000).toISOString();
  let release: (value: { reminders: UpcomingReminderDto[] }) => void = () => undefined;
  mockListUpcomingReminders
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    )
    .mockResolvedValueOnce({ reminders: [upcoming('task:b', '取快递', at)] });
  const first = syncReminders();
  const second = syncReminders();
  const third = syncReminders();
  // The first run reaches the server only after reading the permission and token.
  while (mockListUpcomingReminders.mock.calls.length === 0)
    await new Promise((resolve) => setTimeout(resolve, 0));
  release({ reminders: [upcoming('task:a', '交水费', at)] });
  await Promise.all([first, second, third]);
  expect(mockListUpcomingReminders).toHaveBeenCalledTimes(2);
  expect((await scheduled()).map((item) => item.title)).toEqual(['取快递']);
});

test('changing the interface language replaces scheduled reminders with translated bodies', async () => {
  const at = new Date('2030-06-15T18:00:00').toISOString();
  const reminder = upcoming('task:a', '交水费', at);
  mockListUpcomingReminders.mockResolvedValue({ reminders: [reminder] });
  setLanguageChoice('zh');
  const view = await render(createElement(ReminderSync));
  try {
    await syncReminders();
    const [before] = await Notifications.getAllScheduledNotificationsAsync();
    expect(before?.content.body).toBe('今天 18:00 到期');

    await act(async () => {
      setLanguageChoice('ja');
    });
    await waitFor(async () => {
      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      expect(scheduled).toHaveLength(1);
      expect(scheduled[0]).toMatchObject({
        content: { title: '交水费', body: '今日 18:00 が期限' },
      });
      expect(scheduled[0]?.identifier).not.toBe(before?.identifier);
    });
  } finally {
    await view.unmount();
    setLanguageChoice('system');
  }
});
