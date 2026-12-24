import { fixtureEditPayload } from '../../scripts/test-edit-version';
import { expect, test } from '@playwright/test';
import { Client } from 'pg';

import { loginUsernameFixture } from '../support/auth';

const API_ORIGIN = process.env.API_ORIGIN ?? 'http://127.0.0.1:3000';
const WEB_ORIGIN = process.env.WEB_ORIGIN ?? 'http://127.0.0.1:8081';
const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://muchakucha_test:muchakucha_test_only@127.0.0.1:5432/muchakucha_test';
const password = 'correct horse battery staple 2026';

async function prepareAccount(seed: string): Promise<{ username: string; accessToken: string }> {
  const database = new Client({ connectionString: DATABASE_URL });
  await database.connect();
  try {
    const username = `u-${seed.slice(0, 6)}-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 10)}`;
    const registerResponse = await fetch(`${API_ORIGIN}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: WEB_ORIGIN },
      body: JSON.stringify({ username, confirmPassword: password, password, platform: 'web' }),
    });
    expect(registerResponse.status).toBe(202);

    await database.query(
      `UPDATE "User" SET "display_name" = $2 WHERE "username_canonical" = lower($1)`,
      [username, '待安排测试'],
    );

    const loginResponse = await fetch(`${API_ORIGIN}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: WEB_ORIGIN },
      body: JSON.stringify({ username, password, platform: 'web' }),
    });
    expect(loginResponse.status).toBe(200);
    const { accessToken } = (await loginResponse.json()) as { accessToken: string };
    return { username, accessToken };
  } finally {
    await database.end();
  }
}

async function apiCall(accessToken: string, method: string, path: string, body?: unknown) {
  body = await fixtureEditPayload(method, path, body, async (readPath) => {
    const snapshot = await fetch(`${API_ORIGIN}/api/v1${readPath}`, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    return snapshot.json();
  });
  const response = await fetch(`${API_ORIGIN}/api/v1${path}`, {
    method,
    headers: {
      authorization: `Bearer ${accessToken}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: text === '' ? null : JSON.parse(text) };
}

function todayAtNoonIso(): string {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  return date.toISOString();
}

/** The calendar date `offset` days from today where the browser runs; `toISOString` would give the UTC date, a day early before 08:00 in Shanghai. */
function localDate(offset = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
const localTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

test('undated tasks appear under 待安排 instead of inflating today', async ({ page }) => {
  const owner = await prepareAccount('owner');
  const household = await apiCall(owner.accessToken, 'POST', '/households', { name: '待安排之家' });
  expect(household.status).toBe(201);
  const householdId = household.body.id as string;

  const dueToday = await apiCall(owner.accessToken, 'POST', `/households/${householdId}/tasks`, {
    title: '今天要买菜',
    dueDate: todayAtNoonIso(),
  });
  expect(dueToday.status).toBe(201);

  for (const title of ['修水龙头', '整理阳台']) {
    const undated = await apiCall(owner.accessToken, 'POST', `/households/${householdId}/tasks`, {
      title,
    });
    expect(undated.status).toBe(201);
  }

  // These sections and the 后续安排 toggle are the phone's Today; the wide Today has its own columns, covered in desktop-redesign.spec.ts.
  await page.setViewportSize({ width: 390, height: 844 });
  await loginUsernameFixture(
    page,
    owner.username,
    password,
    `/households/${encodeURIComponent(householdId)}/today`,
  );

  // Only work actually due today runs in the timeline; a noon due time places it there.
  await expect(page.getByRole('heading', { name: '时间线（1）' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '待安排（2）' })).toBeVisible();

  // Splitting the group must not hide the undated work, only relabel it.
  await expect(page.getByRole('button', { name: /^任务：修水龙头/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^任务：整理阳台/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^任务：今天要买菜/ })).toBeVisible();

  // Nothing is due later, so there is no upcoming toggle that would reveal zero items.
  await expect(page.getByRole('button', { name: /^查看后续安排/ })).toHaveCount(0);
});

for (const recurring of [false, true])
  for (const width of [390, 1280]) {
    test(`completing a task is one tap and stays undoable${recurring ? ' (recurring)' : ''} at ${width}px`, async ({
      page,
    }) => {
      const owner = await prepareAccount('complete');
      const household = await apiCall(owner.accessToken, 'POST', '/households', {
        name: '完成之家',
      });
      expect(household.status).toBe(201);
      const householdId = household.body.id as string;

      const created = await apiCall(owner.accessToken, 'POST', `/households/${householdId}/tasks`, {
        title: '洗碗',
        ...(!recurring ? { dueDate: todayAtNoonIso() } : {}),
        ...(recurring
          ? {
              recurrence: {
                freq: 'daily',
                startsOn: localDate(),
                timezone: localTimezone,
                count: 1,
              },
            }
          : {}),
      });
      expect(created.status).toBe(201);
      const taskId = created.body.id as string;

      // Start it, so undo has a non-default status to restore.
      const started = await apiCall(
        owner.accessToken,
        'PUT',
        `/households/${householdId}/tasks/${taskId}`,
        {
          title: '洗碗',
          status: 'in_progress',
          priority: 'medium',
        },
      );
      expect(started.status).toBe(200);

      // The check is on the phone's Today card, and on a wide screen on the timeline marker of a timed task or
      // the 待办 row of an all-day one. The marker has no room for a status, so there the check itself stands in for 进行中.
      await page.setViewportSize({ width, height: width < 1024 ? 844 : 720 });
      const inProgress =
        width >= 1024 && !recurring
          ? page.getByRole('button', { name: '完成任务' })
          : page.getByText('进行中');
      await loginUsernameFixture(
        page,
        owner.username,
        password,
        `/households/${encodeURIComponent(householdId)}/today`,
      );
      await expect(inProgress).toBeVisible();

      // One tap finishes it — the old rotation needed two from here.
      await page.getByRole('button', { name: '完成任务' }).click();
      await expect(page.getByRole('button', { name: '撤销完成：洗碗' })).toBeVisible();

      const afterComplete = await apiCall(
        owner.accessToken,
        'GET',
        `/households/${householdId}/tasks/${taskId}`,
      );
      expect(afterComplete.body.status).toBe('completed');

      // Undo from the top notice restores 进行中, not 待办.
      await page.getByRole('button', { name: '撤销完成：洗碗' }).click();
      await expect(inProgress).toBeVisible();

      const afterUndo = await apiCall(
        owner.accessToken,
        'GET',
        `/households/${householdId}/tasks/${taskId}`,
      );
      expect(afterUndo.body.status).toBe('in_progress');
    });
  }

for (const recurring of [false, true]) {
  test(`the detail page carries 进行中 as its own action${recurring ? ' (recurring)' : ''}`, async ({
    page,
  }) => {
    // On desktop the two open states are in the status menu.
    await page.setViewportSize({ width: 390, height: 844 });
    const owner = await prepareAccount('detail');
    const household = await apiCall(owner.accessToken, 'POST', '/households', { name: '详情之家' });
    expect(household.status).toBe(201);
    const householdId = household.body.id as string;

    const created = await apiCall(owner.accessToken, 'POST', `/households/${householdId}/tasks`, {
      title: '换灯泡',
      ...(!recurring ? { dueDate: todayAtNoonIso() } : {}),
      ...(recurring
        ? {
            recurrence: { freq: 'daily', startsOn: localDate(), timezone: localTimezone, count: 1 },
          }
        : {}),
    });
    expect(created.status).toBe(201);
    const taskId = created.body.id as string;

    await loginUsernameFixture(
      page,
      owner.username,
      password,
      `/households/${encodeURIComponent(householdId)}/tasks/${encodeURIComponent(taskId)}`,
    );

    await page.getByRole('button', { name: '标记为进行中' }).click();

    await expect(page.getByRole('button', { name: '退回待办' })).toBeVisible();
    const afterStart = await apiCall(
      owner.accessToken,
      'GET',
      `/households/${householdId}/tasks/${taskId}`,
    );
    expect(afterStart.body.status).toBe('in_progress');
  });
}

test('upcoming reminders show the nearest open occurrence per series', async ({ page }) => {
  const owner = await prepareAccount('nearest');
  const household = await apiCall(owner.accessToken, 'POST', '/households', {
    name: '重复提醒之家',
  });
  const householdId = household.body.id as string;
  // Several upcoming occurrences, all within the normal generation window. The series starts tomorrow
  // where the browser runs, so none of them is due today.
  const created = await apiCall(owner.accessToken, 'POST', `/households/${householdId}/tasks`, {
    title: '重复收拾',
    recurrence: {
      freq: 'weekly',
      startsOn: localDate(1),
      timezone: localTimezone,
      byWeekday: [0, 1, 2, 3, 4, 5, 6],
    },
  });
  expect(created.status).toBe(201);
  // These sections and the 后续安排 toggle are the phone's Today; the wide Today has its own columns, covered in desktop-redesign.spec.ts.
  await page.setViewportSize({ width: 390, height: 844 });
  await loginUsernameFixture(page, owner.username, password, `/households/${householdId}/today`);
  await page.getByRole('button', { name: /^查看后续安排/ }).click();
  await expect(page.getByRole('heading', { name: '临近截止日期（1）', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /^任务：重复收拾/ })).toHaveCount(1);
  const listed = await apiCall(owner.accessToken, 'GET', `/households/${householdId}/tasks`);
  const upcoming = listed.body.tasks.filter(
    (task: { recurrenceRuleId: string }) => task.recurrenceRuleId === created.body.recurrenceRuleId,
  );
  expect(upcoming.length).toBeGreaterThan(1);
  const nearest = [...upcoming].sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  await page.getByRole('button', { name: /^任务：重复收拾/ }).click();
  await expect(page).toHaveURL(new RegExp(`/tasks/${nearest.id}$`));
});
