import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { EventResponseDto } from '@muchakucha/api-client';

const householdId = '11111111-1111-4111-8111-111111111111';
const otherHouseholdId = '22222222-2222-4222-8222-222222222222';
const eventId = '33333333-3333-4333-8333-333333333333';
const newEventId = '44444444-4444-4444-8444-444444444444';
const base = `/households/${householdId}`;
const initialEvent: EventResponseDto = {
  id: eventId,
  householdId,
  title: '和家人一起准备周末聚餐，提前确认每个人的时间',
  description: '带上想分享的食物。\n'.repeat(35),
  location: '家里的餐厅',
  allDay: false,
  startTime: '2030-06-15T09:00:00.000Z',
  endTime: '2030-06-15T10:00:00.000Z',
  labels: [],
  recurrence: null,
  recurrenceRuleId: null,
  occurrenceDate: null,
  cancelledAt: null,
  createdBy: 'user',
  createdAt: '2030-06-01T00:00:00.000Z',
  updatedAt: '2030-06-01T00:00:00.000Z',
};
async function setup(page: Page, includeOtherHousehold = false) {
  const events = new Map<string, EventResponseDto>([[eventId, { ...initialEvent }]]);
  await page.clock.setFixedTime(new Date('2030-06-15T04:00:00Z'));
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    const household = {
      id: householdId,
      name: '周末的家',
      role: 'OWNER',
      memberCount: 1,
      ownerMembershipId: 'member',
      inOverview: true,
    };
    const otherHousehold = { ...household, id: otherHouseholdId, name: '另一个家' };
    let body: unknown = {};
    if (path.endsWith('/auth/refresh')) body = { accessToken: 'mock-only' };
    else if (path.endsWith('/users/me'))
      body = { id: 'user', username: 'review', displayName: '小林' };
    else if (path.endsWith('/users/me/reminder-settings'))
      body = {
        taskMinutesBefore: 0,
        eventMinutesBefore: 15,
        dateOnlyTime: '09:00',
        alarm: false,
        households: [],
      };
    else if (path === '/api/v1/households')
      body = includeOtherHousehold ? [household, otherHousehold] : [household];
    else if (path.endsWith('/' + householdId) || path.endsWith('/' + otherHouseholdId))
      body = {
        ...(path.endsWith(otherHouseholdId) ? otherHousehold : household),
        members: [
          {
            membershipId: 'member',
            userId: 'user',
            displayName: '小林',
            username: 'review',
            role: 'OWNER',
            isCurrentUser: true,
          },
        ],
      };
    else if (path.endsWith('/events')) {
      if (method === 'POST') {
        const event = {
          ...initialEvent,
          ...route.request().postDataJSON(),
          id: newEventId,
          householdId: path.split('/').at(-2),
        };
        events.set(newEventId, event);
        body = event;
      } else body = { events: [...events.values()] };
    } else if (path.includes('/events/') && !path.endsWith('/labels')) {
      const id = path.split('/').at(-1)!;
      if (method === 'PUT')
        events.set(id, {
          ...events.get(id)!,
          ...route.request().postDataJSON(),
          updatedAt: '2030-06-15T04:01:00Z',
        });
      if (method === 'DELETE') events.delete(id);
      body = events.get(id) ?? {};
    } else if (path.endsWith('/labels')) body = { labels: [] };
    else if (path.endsWith('/tasks')) body = { tasks: [] };
    else if (path.endsWith('/invitations/inbox')) body = { invitations: [] };
    else throw new Error(`Unexpected API ${method} ${path}`);
    await route.fulfill({ json: body });
  });
  return events;
}

test.describe('calendar date actions', () => {
  test.use({ timezoneId: 'Asia/Shanghai' });

  for (const width of [390, 1440]) {
    test(`starts a new event on the overview date at ${width}px`, async ({ page }) => {
      const events = await setup(page, true);
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/overview/events');
      await showMonth(page);
      await page.getByRole('button', { name: /^2030年6月20日/ }).click();
      await page
        .getByRole('button', {
          name: width >= 1024 ? '在6月20日创建日程' : '创建日程',
          exact: true,
        })
        .click();
      const form = page.getByRole(width >= 1024 ? 'region' : 'dialog', {
        name: '创建日程',
        exact: true,
      });
      await expect(form.getByRole('button', { name: /^开始日期，2030年6月20日/ })).toBeVisible();
      await expect(form.getByRole('button', { name: /^结束日期，2030年6月20日/ })).toBeVisible();
      await form.getByLabel('日程标题', { exact: true }).fill('总览的新日程');

      const target = form.getByRole('button', { name: /^保存到：/ });
      const otherName = (await target.getAttribute('aria-label'))?.endsWith('另一个家')
        ? '周末的家'
        : '另一个家';
      await target.click();
      await page.getByRole('radio', { name: otherName, exact: true }).click();
      await expect(target).toHaveAccessibleName(`保存到：${otherName}`);
      await expect(form.getByRole('button', { name: /^开始日期，2030年6月20日/ })).toBeVisible();
      await expect(form.getByLabel('日程标题', { exact: true })).toHaveValue('总览的新日程');
      await form.getByRole('button', { name: '创建', exact: true }).click();
      await expect(page).toHaveURL('/overview/events');
      await expect(
        page
          .getByTestId('calendar-agenda-pane')
          .getByRole('button', { name: /^日程：总览的新日程/ }),
      ).toBeVisible();
      expect(events.get(newEventId)).toMatchObject({
        householdId: otherName === '周末的家' ? householdId : otherHouseholdId,
        startTime: '2030-06-20T01:00:00.000Z',
        endTime: '2030-06-20T02:00:00.000Z',
      });
    });
  }

  test('reopens a new draft on its original date and carries its date span to another day', async ({
    page,
  }) => {
    await setup(page);
    // Drafts saved before the form remembered the calendar date they opened from.
    await page.addInitScript(
      ({ key }) => {
        localStorage.setItem(
          'muchakucha:drafts:v1:user',
          JSON.stringify({
            version: 1,
            drafts: {
              [key]: {
                title: '跨日草稿',
                description: '',
                location: '',
                allDay: false,
                recurrence: null,
                startDate: '2030-06-13',
                endDate: '2030-06-13',
                startTime: '09:00',
                endTime: '10:00',
              },
            },
          }),
        );
      },
      { key: `draft:${householdId}:events:new:form` },
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${base}/events`);
    const form = page.getByRole('region', { name: '创建日程', exact: true });
    const end = form.getByRole('button', { name: /^结束日期，/ });
    const title = form.getByLabel('日程标题', { exact: true });
    const create = page.getByRole('button', { name: '创建日程', exact: true });
    await create.click();
    await expect(title).toHaveValue('跨日草稿');
    await expect(form.getByRole('button', { name: /^开始日期，2030年6月15日/ })).toBeVisible();
    await end.click();
    const picker = page.getByRole('dialog', { name: '选择日期', exact: true });
    await picker.getByRole('button', { name: '2030年6月16日', exact: true }).click();
    await picker.getByRole('button', { name: '确定', exact: true }).click();
    await form.getByRole('button', { name: '关闭创建日程', exact: true }).click();

    await create.click();
    await expect(end).toHaveAccessibleName(/^结束日期，2030年6月16日/);
    await form.getByRole('button', { name: '关闭创建日程', exact: true }).click();
    await page.getByRole('button', { name: /^2030年6月20日/ }).click();
    await create.click();
    await expect(title).toHaveValue('跨日草稿');
    await expect(form.getByRole('button', { name: /^开始日期，2030年6月20日/ })).toBeVisible();
    await expect(end).toHaveAccessibleName(/^结束日期，2030年6月21日/);
  });

  for (const path of [`${base}/events`, '/overview/events']) {
    test(`switches calendar days from the event pane on ${path}`, async ({ page }) => {
      const events = await setup(page, path === '/overview/events');
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(path);
      const agenda = page.getByTestId('calendar-agenda-pane');
      const eventRow = agenda.getByRole('button', { name: /^日程：/ });
      const oldDay = page.getByRole('button', { name: /^2030年6月15日/ });
      const newDay = page.getByRole('button', { name: /^2030年6月20日/ });
      const detail = page.getByRole('region', { name: '日程详情', exact: true });
      const edit = page.getByRole('region', { name: '编辑日程', exact: true });

      await eventRow.click();
      await expect(detail).toBeVisible();
      await newDay.press('Enter', { timeout: 3000 });
      await expect(page).toHaveURL(path, { timeout: 3000 });
      await expect(
        agenda.getByRole('button', { name: '在6月20日创建日程', exact: true }),
      ).toBeVisible();
      await expect(newDay).toBeFocused();

      await oldDay.click();
      await eventRow.click();
      await detail.getByRole('button', { name: '编辑日程', exact: true }).click();
      await newDay.click();
      await expect(page).toHaveURL(path);
      await expect(agenda).toBeVisible();

      await oldDay.click();
      await eventRow.click();
      await detail.getByRole('button', { name: '编辑日程', exact: true }).click();
      const title = edit.getByRole('textbox', { name: '日程标题', exact: true });
      await title.fill('尚未保存的标题');
      await newDay.click();
      const confirm = page.getByRole('dialog', { name: '修改还没有保存', exact: true });
      await expect(confirm).toBeVisible();
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      await confirm.getByRole('button', { name: '继续编辑', exact: true }).click();
      await expect(edit).toBeVisible();
      await expect(oldDay).toHaveAttribute('aria-pressed', 'true');
      await expect(title).toHaveValue('尚未保存的标题');
      await newDay.click();
      await confirm.getByRole('button', { name: '保留草稿并切换', exact: true }).click();
      await expect(page).toHaveURL(path);
      await expect(newDay).toHaveAttribute('aria-pressed', 'true');
      await expect(newDay).toBeFocused();
      expect(events.get(eventId)?.title).toBe(initialEvent.title);

      await oldDay.click();
      await eventRow.click();
      await detail.getByRole('button', { name: '编辑日程', exact: true }).click();
      await expect(title).toHaveValue('尚未保存的标题');
    });
  }

  test('chooses a calendar day after editing an event opened from a direct link', async ({
    page,
  }) => {
    await setup(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${base}/events/${eventId}`);
    const detail = page.getByRole('region', { name: '日程详情', exact: true });
    await detail.getByRole('button', { name: '编辑日程', exact: true }).click();
    const edit = page.getByRole('region', { name: '编辑日程', exact: true });
    await expect(edit.getByRole('textbox', { name: '日程标题', exact: true })).toHaveValue(
      initialEvent.title,
    );
    const day = page.getByRole('button', { name: /^2030年7月1日/ });
    await day.click();
    await expect(page).toHaveURL(`${base}/events`);
    await expect(
      page
        .getByTestId('calendar-agenda-pane')
        .getByRole('button', { name: '在7月1日创建日程', exact: true }),
    ).toBeVisible();
    await expect(day).toBeFocused();
  });
});

/** Phones open the calendar on one week; wide screens already show the month. */
async function showMonth(page: Page) {
  if ((page.viewportSize()?.width ?? 0) < 1024)
    await page.getByRole('button', { name: '展开月历', exact: true }).click();
}

for (const width of [320, 390, 1440]) {
  test(`calendar and event windows fit ${width}px and preserve the selected date`, async ({
    page,
  }, testInfo) => {
    const events = await setup(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${base}/events`);
    await expect(page.getByRole('button', { name: /^日程：/ })).toBeVisible();
    const month = await page.getByTestId('calendar-month-pane').boundingBox();
    const agenda = await page.getByTestId('calendar-agenda-pane').boundingBox();
    if (width === 1440) expect(agenda!.x).toBeGreaterThanOrEqual(month!.x + month!.width);
    else expect(agenda!.y).toBeGreaterThan(month!.y + month!.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath(`calendar-${width}.png`), fullPage: true });
    await page.getByRole('button', { name: /^日程：/ }).click();
    const detail = page.getByRole((page.viewportSize()?.width ?? 0) >= 1024 ? 'region' : 'dialog', {
      name: '日程详情',
      exact: true,
    });
    await expect(detail).toBeVisible();
    await expect(detail.getByRole('button', { name: '编辑日程', exact: true })).toBeInViewport();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath(`event-detail-${width}.png`) });
    await detail.getByRole('button', { name: '编辑日程', exact: true }).click();
    const edit = page.getByRole((page.viewportSize()?.width ?? 0) >= 1024 ? 'region' : 'dialog', {
      name: '编辑日程',
      exact: true,
    });
    await expect(page.getByRole('dialog')).toHaveCount(
      (page.viewportSize()?.width ?? 0) >= 1024 ? 0 : 1,
    );
    await edit.getByRole('textbox', { name: '日程标题', exact: true }).fill('已修改的日程');
    await expect(edit.getByRole('button', { name: '丢弃草稿', exact: true })).toHaveCount(0);
    await edit.getByRole('button', { name: '保存', exact: true }).click();
    await expect(detail.getByRole('heading', { name: '已修改的日程', exact: true })).toBeVisible();
    expect(events.get(eventId)!.title).toBe('已修改的日程');
    if (width >= 1024) {
      await detail.getByRole('button', { name: '关闭日程详情' }).focus();
      await expect(
        page.getByRole('button', { name: '查看月历日程：已修改的日程', exact: true }),
      ).toBeVisible();
    }
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(`${base}/events`);
    await expect(page.getByRole('button', { name: /^2030年6月15日/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // Phones show one week, and 6月20日 falls in the next one.
    if (width < 1024) await page.getByRole('button', { name: '下一周', exact: true }).click();
    await page.getByRole('button', { name: /^2030年6月20日/ }).click();
    await page.getByRole('button', { name: '创建日程', exact: true }).click();
    const create = page.getByRole((page.viewportSize()?.width ?? 0) >= 1024 ? 'region' : 'dialog', {
      name: '创建日程',
      exact: true,
    });
    await expect(
      create.getByRole('button', { name: '开始日期，2030年6月20日周四', exact: true }),
    ).toBeVisible();
    await expect(
      create.getByRole('button', { name: '结束日期，2030年6月20日周四', exact: true }),
    ).toBeVisible();
    await create.getByLabel('日程标题', { exact: true }).fill('选中日期的新日程');
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    const panel = await create.getByTestId('app-dialog-panel').boundingBox();
    expect(panel!.x + panel!.width).toBeLessThanOrEqual(width);
    await page.screenshot({ path: testInfo.outputPath(`event-create-${width}.png`) });
    await create.getByRole('button', { name: '创建', exact: true }).click();
    await expect(page).toHaveURL(`${base}/events`);
    await expect(
      page.getByRole('button', { name: '日程：选中日期的新日程', exact: true }),
    ).toBeVisible();
  });
}

test('Japanese Today, calendar and event forms use localized names and validation', async ({
  browser,
}) => {
  const context = await browser.newContext({
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
    viewport: { width: 320, height: 900 },
  });
  try {
    const page = await context.newPage();
    await setup(page);
    await page.goto(`${base}/today`);
    await expect(page.getByText('予定1件 · タスク0件', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: `予定：${initialEvent.title}`, exact: true }).click();
    const detail = page.getByRole('dialog', { name: '予定の詳細', exact: true });
    await detail.getByRole('button', { name: '予定を編集', exact: true }).click();
    const editor = page.getByRole('dialog', { name: '予定を編集', exact: true });
    await editor.getByRole('textbox', { name: '予定のタイトル', exact: true }).fill('');
    await editor.getByRole('button', { name: '保存', exact: true }).click();
    await expect(editor.getByText('予定のタイトルを入力してください。')).toBeVisible();
    const panel = await editor.getByTestId('app-dialog-panel').boundingBox();
    expect(panel!.x).toBeGreaterThanOrEqual(0);
    expect(panel!.x + panel!.width).toBeLessThanOrEqual(320);

    await page.goto(`${base}/events`);
    await expect(
      page.getByRole('button', { name: '2030年6月15日、今日、予定1件', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: '月表示に切り替え', exact: true }).click();
    await expect(page.getByRole('button', { name: '次の月', exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

for (const width of [320, 390, 1440]) {
  test(`a Japanese calendar marks holidays and names the era year at ${width}px`, async ({
    browser,
  }, testInfo) => {
    const context = await browser.newContext({
      locale: 'ja-JP',
      timezoneId: 'Asia/Tokyo',
      viewport: { width, height: 900 },
    });
    try {
      const page = await context.newPage();
      await setup(page);
      await page.goto(`${base}/events`);
      if (width < 1024) {
        await page.getByRole('button', { name: '月表示に切り替え', exact: true }).click();
        // With another day selected, today keeps a pale vermilion mark, apart from a holiday's vermilion number.
        await page.getByRole('button', { name: '2030年6月20日', exact: true }).click();
        const today = page
          .getByRole('button', { name: '2030年6月15日、今日、予定1件', exact: true })
          .getByText('15', { exact: true });
        await expect(today).toHaveCSS('color', 'rgb(158, 46, 22)');
        await expect(today.locator('..')).toHaveCSS('background-color', 'rgb(251, 232, 225)');
        await page.screenshot({ path: testInfo.outputPath('japanese-calendar-today.png') });
      }
      await page.getByRole('button', { name: '次の月', exact: true }).click();
      // 海の日 is the third Monday of July.
      const holiday = page.getByRole('button', { name: '2030年7月15日、海の日', exact: true });
      await expect(holiday).toBeVisible();
      await expect(page.getByText('令和12年', { exact: true })).toBeVisible();
      const vermilion = 'rgb(194, 56, 28)';
      await expect(holiday.getByText('15', { exact: true })).toHaveCSS('color', vermilion);
      await expect(holiday.getByText('海の日', { exact: true })).toHaveCSS('color', vermilion);
      await expect(
        page
          .getByRole('button', { name: '2030年7月16日', exact: true })
          .getByText('16', { exact: true }),
      ).not.toHaveCSS('color', vermilion);
      await holiday.click();
      // The day's summary names the holiday, then the lunar date as Japanese writes it.
      await expect(
        page
          .getByTestId('calendar-agenda-pane')
          .getByText('海の日 · 旧暦六月十五日', { exact: false }),
      ).toBeVisible();
      await expect(page.getByText('小暑', { exact: true })).toBeVisible();
      await expect(page.getByText(/^(初|廿)/)).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      await page.screenshot({
        path: testInfo.outputPath(`japanese-calendar-${width}.png`),
        fullPage: true,
      });
      // September has two holidays whose names fill the four characters a cell allows.
      await page.getByRole('button', { name: '次の月', exact: true }).click();
      await page.getByRole('button', { name: '次の月', exact: true }).click();
      for (const name of ['敬老の日', '秋分の日']) {
        const label = page.getByTestId('calendar-month-pane').getByText(name, { exact: true });
        expect(await label.evaluate((node) => node.scrollWidth <= node.clientWidth), name).toBe(
          true,
        );
      }
      await page.screenshot({
        path: testInfo.outputPath(`japanese-calendar-september-${width}.png`),
      });
    } finally {
      await context.close();
    }
  });
}

test('a Chinese calendar shows holidays in Japan once this device asks for them', async ({
  page,
}) => {
  await setup(page);
  await page.goto(`${base}/events`);
  await showMonth(page);
  await page.getByRole('button', { name: '下一个月', exact: true }).click();
  await expect(page.getByRole('button', { name: '2030年7月15日', exact: true })).toBeVisible();
  await expect(page.getByText('令和12年', { exact: true })).toHaveCount(0);
  await page.goto('/settings');
  await page.getByRole('switch', { name: '显示日本的祝日与和历' }).click();
  await page.goto(`${base}/events`);
  await showMonth(page);
  await page.getByRole('button', { name: '下一个月', exact: true }).click();
  await expect(
    page.getByRole('button', { name: '2030年7月15日，海の日', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('令和12年', { exact: true })).toBeVisible();
});

test('calendar filters have visible summaries and Today restores the current month', async ({
  page,
}) => {
  await setup(page);
  await page.goto(`${base}/events`);
  await showMonth(page);
  await page.getByRole('button', { name: '下一个月' }).click();
  await expect(page.getByText('2030年7月', { exact: true })).toBeVisible();
  const today = page.getByRole('button', { name: '回到今天' });
  // Title-row actions stay within the title line: on a phone the scroll area clips anything above it.
  // On a wide screen 今天 sits beside the title in the 56px header, centred on the same line.
  const [todayBox, titleBox] = await Promise.all([
    today.boundingBox(),
    page.getByRole('heading', { name: '日历', exact: true }).boundingBox(),
  ]);
  if ((page.viewportSize()?.width ?? 0) >= 1024)
    expect(
      Math.abs(todayBox!.y + todayBox!.height / 2 - titleBox!.y - titleBox!.height / 2),
    ).toBeLessThan(2);
  else expect(todayBox!.y).toBeGreaterThanOrEqual(titleBox!.y);
  await today.click();
  await expect(page.getByRole('button', { name: /^2030年6月15日/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: '筛选日程', exact: true }).click();
  const filter = page.getByRole('dialog', { name: '筛选日程', exact: true });
  await filter.getByRole('radio', { name: '重复筛选：仅看重复', exact: true }).click();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await filter.getByRole('button', { name: '完成', exact: true }).click();
  await expect(page.getByText('仅重复', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /^日程：/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^2030年6月15日/ })).not.toHaveAttribute(
    'aria-label',
    /个日程/,
  );
  await page.getByRole('button', { name: /^筛选日程/ }).click();
  await filter.getByRole('button', { name: '清除', exact: true }).click();
  await filter.getByRole('button', { name: '完成', exact: true }).click();
  await expect(page.getByRole('button', { name: /^日程：/ })).toBeVisible();
});

test('direct event edit links restore drafts and confirmation stays in one window', async ({
  page,
}) => {
  await setup(page);
  await page.goto(`${base}/events/${eventId}/edit`);
  await page.getByLabel('日程标题', { exact: true }).fill('保留修改');
  await page.reload();
  await expect(page.getByLabel('日程标题', { exact: true })).toHaveValue('保留修改');
  await expect(page.getByRole('button', { name: '删除事件', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '关闭编辑日程' }).click();
  await expect(
    page.getByRole((page.viewportSize()?.width ?? 0) >= 1024 ? 'region' : 'dialog', {
      name: '日程详情',
    }),
  ).toBeVisible();
  await page.getByRole('button', { name: '关闭日程详情' }).click();
  await expect(page).toHaveURL(`${base}/events`);
});

test('an event opened from Today closes back to Today with focus restored', async ({ page }) => {
  await setup(page);
  await page.goto(`${base}/today`);
  const item = page.getByRole('button', { name: /^日程：/ });
  await item.click();
  await expect(
    page.getByRole((page.viewportSize()?.width ?? 0) >= 1024 ? 'region' : 'dialog', {
      name: '日程详情',
    }),
  ).toBeVisible();
  await page.getByRole('button', { name: '编辑日程', exact: true }).click();
  await page.goBack();
  await expect(
    page.getByRole((page.viewportSize()?.width ?? 0) >= 1024 ? 'region' : 'dialog', {
      name: '日程详情',
    }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(`${base}/today`);
  await expect(item).toBeFocused();
});

test('a late response from the previous month cannot replace the selected month', async ({
  page,
}) => {
  await setup(page);
  let releaseJune!: () => void;
  const juneGate = new Promise<void>((resolve) => {
    releaseJune = resolve;
  });
  await page.route(`**/api/v1/households/${householdId}/events?**`, async (route) => {
    const start = new URL(route.request().url()).searchParams.get('startDate');
    if (start === '2030-06-01') await juneGate;
    await route.fulfill({
      json: {
        events:
          start === '2030-06-01'
            ? [initialEvent]
            : [
                {
                  ...initialEvent,
                  title: '七月安排',
                  startTime: '2030-07-01T09:00:00Z',
                  endTime: '2030-07-01T10:00:00Z',
                },
              ],
      },
    });
  });
  const juneRequest = page.waitForRequest((request) =>
    request.url().includes('startDate=2030-06-01'),
  );
  await page.goto(`${base}/events`);
  await juneRequest;
  await showMonth(page);
  await page.getByRole('button', { name: '下一个月' }).click();
  const july = page.getByRole('button', { name: '日程：七月安排', exact: true });
  await expect(july).toBeVisible();
  const juneResponse = page.waitForResponse((response) =>
    response.url().includes('startDate=2030-06-01'),
  );
  releaseJune();
  await (await juneResponse).finished();
  await page.getByRole('button', { name: '筛选日程', exact: true }).click();
  await page.getByRole('button', { name: '完成', exact: true }).click();
  await expect(july).toBeVisible();
  await expect(page.getByRole('button', { name: /^2030年7月1日/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('card deletion confirms, removes the event, and returns to Today', async ({ page }) => {
  const events = await setup(page);
  // Event cards with a 「⋯」 menu are the phone's Today; the wide Today draws events as timeline blocks.
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto(`${base}/today`);
  const more = page.getByRole('button', { name: /^更多操作：日程：/ });
  await more.click();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('menuitem', { name: /^删除日程：/ }).click();
  await page
    .getByRole('dialog', { name: '删除日程', exact: true })
    .getByRole('button', { name: '取消', exact: true })
    .click();
  await expect(more).toBeFocused();
  expect(events.has(eventId)).toBe(true);
  await more.click();
  await page.getByRole('menuitem', { name: /^删除日程：/ }).click();
  await page
    .getByRole('dialog', { name: '删除日程', exact: true })
    .getByRole('button', { name: '删除日程', exact: true })
    .click();
  await expect(page).toHaveURL(`${base}/today`);
  await expect(page.getByRole('button', { name: /^日程：/ })).toHaveCount(0);
  expect(events.has(eventId)).toBe(false);
});

test('recurring card deletion submits the selected series scope', async ({ page }, testInfo) => {
  await setup(page);
  await page.setViewportSize({ width: 320, height: 700 });
  const recurring = {
    ...initialEvent,
    recurrenceRuleId: 'rule',
    recurrence: { frequency: 'daily', interval: 1 },
  };
  await page.route(`**/api/v1/households/${householdId}/events/${eventId}`, (route) =>
    route.fulfill({ json: recurring }),
  );
  let selectedScope: string | null = null;
  await page.route(`**/api/v1/households/${householdId}/events/${eventId}/series?**`, (route) => {
    selectedScope = new URL(route.request().url()).searchParams.get('scope');
    return route.fulfill({ json: {} });
  });
  await page.goto(`${base}/events`);
  await page.getByRole('button', { name: /^更多操作：日程：/ }).click();
  await page.getByRole('menuitem', { name: /^删除日程：/ }).click();
  const dialog = page.getByRole('dialog', { name: '删除日程', exact: true });
  const panel = (await dialog.getByTestId('app-dialog-panel').boundingBox())!;
  expect(panel.x).toBeGreaterThan(0);
  expect(panel.x + panel.width).toBeLessThan(320);
  expect(Math.abs(panel.x + panel.width / 2 - 160)).toBeLessThan(2);
  expect(Math.abs(panel.y + panel.height / 2 - 350)).toBeLessThan(2);
  await expect(dialog.getByText(initialEvent.title, { exact: true })).toBeVisible();
  await expect(dialog.getByRole('radio', { name: '仅删除这一次', exact: true })).toBeChecked();
  await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath('delete-repeat-320.png') });
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: '删除日程', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: '关闭删除日程', exact: true })).toBeFocused();
  await dialog.getByRole('radio', { name: '删除这一次及之后的重复', exact: true }).click();
  expect(selectedScope).toBeNull();
  await dialog.getByRole('button', { name: '删除日程', exact: true }).click();
  await expect(page).toHaveURL(`${base}/events`);
  expect(selectedScope).toBe('this_and_following');
});

test('Today floating creation menu offers three destinations', async ({ page }) => {
  await setup(page);
  await page.goto(`${base}/today`);
  await page.getByRole('button', { name: '创建新内容', exact: true }).click();
  for (const name of ['创建日程', '创建任务', '创建笔记'])
    await expect(page.getByRole('menuitem', { name, exact: true })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('menuitem', { name: '创建日程', exact: true }).click();
  await expect(
    page.getByRole((page.viewportSize()?.width ?? 0) >= 1024 ? 'region' : 'dialog', {
      name: '创建日程',
      exact: true,
    }),
  ).toBeVisible();
});

for (const width of [320, 390, 1280, 1440]) {
  test(`Google-style pickers and repeat choices create the requested event at ${width}px`, async ({
    page,
  }, testInfo) => {
    const events = await setup(page);
    await page.setViewportSize({ width, height: width === 1280 ? 720 : 900 });
    await page.goto(`${base}/events/new`);
    const create = page.getByRole((page.viewportSize()?.width ?? 0) >= 1024 ? 'region' : 'dialog', {
      name: '创建日程',
      exact: true,
    });
    await create.getByLabel('日程标题', { exact: true }).fill('游泳课');

    await create.getByRole('button', { name: /^开始日期，/ }).click();
    const date = page.getByRole('dialog', { name: '选择日期', exact: true });
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(date.getByText('2030年6月15日', { exact: true })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath(`date-picker-${width}.png`) });
    await date.getByRole('button', { name: '2030年6月18日', exact: true }).click();
    await date.getByRole('button', { name: '确定', exact: true }).click();
    const startDate = create.getByRole('button', {
      name: '开始日期，2030年6月18日周二',
      exact: true,
    });
    await expect(startDate).toBeFocused();

    await create.getByRole('button', { name: /^结束日期，/ }).click();
    await date.getByRole('button', { name: '切换到键盘输入', exact: true }).click();
    await date.getByLabel('输入日期').fill('2030/6/18');
    await date.getByRole('button', { name: '确定', exact: true }).click();
    await expect(
      create.getByRole('button', { name: '结束日期，2030年6月18日周二', exact: true }),
    ).toBeVisible();

    await create.getByRole('button', { name: /^开始时间，/ }).click();
    const time = page.getByRole('dialog', { name: '选择时间', exact: true });
    await expect(time.getByRole('button', { name: '选择 09:00', exact: true })).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath(`time-picker-${width}.png`) });
    await time.getByRole('button', { name: '选择 14:30', exact: true }).click();
    await create.getByRole('button', { name: /^结束时间，/ }).click();
    await time.getByLabel('输入时间').fill('15:45');
    await time.getByRole('button', { name: '确定', exact: true }).click();
    await expect(
      create.getByRole('button', { name: '开始时间，14:30', exact: true }),
    ).toBeVisible();
    await expect(
      create.getByRole('button', { name: '结束时间，15:45', exact: true }),
    ).toBeVisible();

    const repeat = create.getByRole('button', { name: /^日程重复设置/ });
    await repeat.click();
    const options = page.getByRole('dialog', { name: '重复', exact: true });
    await expect(options.getByRole('radio')).toHaveText([
      '不重复',
      '每天',
      '每周',
      '每月',
      '每年',
      '每年农历五月十八',
      '自定义…',
    ]);
    await expect(options.getByRole('radio', { name: '不重复' })).toBeChecked();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath(`repeat-options-${width}.png`) });
    if (width >= 1024) {
      const title = create.getByLabel('日程标题', { exact: true });
      await expect(title).toBeVisible();
      await expect(title).toHaveValue('游泳课');
      await page.keyboard.press('Escape');
      await expect(options).toHaveCount(0);
      await expect(repeat).toBeFocused();
      await repeat.press('Enter');
    }
    await options.getByRole('radio', { name: '每周' }).click();
    await expect(repeat).toBeFocused();
    await expect(repeat).toHaveAccessibleName('日程重复设置，每周二重复');

    await repeat.click();
    await options.getByRole('radio', { name: '自定义…' }).click();
    const custom = page.getByRole('dialog', { name: '自定义重复', exact: true });
    const interval = custom.getByLabel('重复间隔', { exact: true });
    if (width >= 1024) {
      await expect(create.getByLabel('日程标题', { exact: true })).toBeVisible();
      await expect(custom.getByRole('heading', { name: '自定义重复' })).toBeFocused();
      const fieldBox = (await repeat.boundingBox())!;
      const cardBox = (await custom.boundingBox())!;
      expect(
        cardBox.y >= fieldBox.y + fieldBox.height || cardBox.y + cardBox.height <= fieldBox.y,
      ).toBe(true);
      expect(Math.abs(cardBox.x + cardBox.width - fieldBox.x - fieldBox.width)).toBeLessThan(2);
      await interval.fill('7');
      await custom.getByRole('button', { name: '取消', exact: true }).click();
      await expect(repeat).toBeFocused();
      await expect(repeat).toHaveAccessibleName('日程重复设置，每周二重复');
      await repeat.click();
      await options.getByRole('radio', { name: '自定义…' }).click();
      await expect(interval).toHaveValue('1');
    }
    await expect(custom.getByRole('radio', { name: '周', exact: true })).toBeChecked();
    await interval.fill('2');
    await custom.getByRole('checkbox', { name: '星期四' }).click();
    await custom.getByRole('radio', { name: '截止日期' }).click();
    const endsOn = custom.getByRole('button', { name: /^重复截止日期，/ });
    await expect(endsOn).toBeVisible();
    const panels = page.getByTestId('app-dialog-panel');
    const customPanel = panels.nth(width >= 1024 ? 1 : 0);
    const customBox = await customPanel.boundingBox();
    // The end date picker stacks above the custom page instead of expanding inside it;
    // the page underneath keeps its size and leaves the accessibility tree while covered.
    await endsOn.click();
    const endsOnPicker = page.getByRole('dialog', { name: '选择日期', exact: true });
    await expect(endsOnPicker).toBeVisible();
    // An empty end date opens at the start date (2030-06-18), not today (2030-06-15).
    await expect(endsOnPicker.getByText('2030年6月18日', { exact: true })).toBeVisible();
    await expect(endsOnPicker.getByText('2030年6月', { exact: true })).toBeVisible();
    await expect(panels).toHaveCount(width >= 1024 ? 3 : 2);
    await expect(page.getByRole('dialog')).toHaveCount(1);
    expect(await customPanel.boundingBox()).toEqual(customBox);
    await page.screenshot({ path: testInfo.outputPath(`repeat-ends-on-${width}.png`) });
    await page.keyboard.press('Escape');
    await expect(endsOnPicker).toHaveCount(0);
    await expect(custom).toBeVisible();
    await expect(endsOn).toBeFocused();
    await endsOn.click();
    await endsOnPicker.getByRole('button', { name: '切换到键盘输入', exact: true }).click();
    await endsOnPicker.getByLabel('输入日期').fill('2030-08-31');
    await endsOnPicker.getByRole('button', { name: '确定', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(
      custom.getByRole('button', { name: '重复截止日期，2030年8月31日周六', exact: true }),
    ).toBeFocused();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({
      path: testInfo.outputPath(`repeat-custom-${width}.png`),
      fullPage: true,
    });
    const done = custom.getByRole('button', { name: '完成', exact: true });
    if (width === 1280) {
      await expect(done).toBeInViewport({ ratio: 1 });
      const footerBox = await done.boundingBox();
      const lastOption = custom.getByRole('radio', { name: '重复次数', exact: true });
      await lastOption.scrollIntoViewIfNeeded();
      await expect(lastOption).toBeInViewport({ ratio: 0.99 });
      expect(await done.boundingBox()).toEqual(footerBox);
    }
    await done.click();
    await expect(repeat).toBeFocused();
    await expect(repeat).toHaveAccessibleName(
      '日程重复设置，每 2 周的周二、四重复，到 2030-08-31 为止',
    );

    await create.getByRole('button', { name: '创建', exact: true }).click();
    await expect(page).toHaveURL(`${base}/events`);
    const [startTime, endTime] = await page.evaluate(() => [
      new Date('2030-06-18T14:30:00').toISOString(),
      new Date('2030-06-18T15:45:00').toISOString(),
    ]);
    expect(events.get('44444444-4444-4444-8444-444444444444')).toMatchObject({
      title: '游泳课',
      startTime,
      endTime,
      recurrence: {
        freq: 'weekly',
        interval: 2,
        byWeekday: [2, 4],
        startsOn: '2030-06-18',
        endsOn: '2030-08-31',
      },
    });
  });
}
