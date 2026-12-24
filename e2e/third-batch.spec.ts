import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const householdId = '11111111-1111-4111-8111-111111111111';
const noteId = '33333333-3333-4333-8333-333333333333';
const base = `/households/${householdId}`;
async function setup(page: Page, role = 'OWNER') {
  let note = {
    id: noteId,
    householdId,
    title: '暑假计划：和家人一起安排一个轻松的假期',
    body: '先商量每个人想去的地方。\n'.repeat(45),
    createdBy: 'user',
    updatedBy: 'user',
    createdAt: '2030-06-01T00:00:00Z',
    updatedAt: '2030-06-01T00:00:00Z',
    pinnedAt: null,
    labels: [],
  };
  let labels = [{ id: 'label', name: '家务', color: '#277A72' }];
  let failLabels = false;
  await page.clock.setFixedTime(new Date('2030-06-15T04:00:00Z'));
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    const household = {
      id: householdId,
      name: '周末的家',
      role,
      memberCount: 1,
      ownerMembershipId: 'member',
    };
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
    else if (path === '/api/v1/households') body = [household];
    else if (path.endsWith('/' + householdId))
      body = {
        ...household,
        members: [
          {
            membershipId: 'member',
            userId: 'user',
            displayName: '小林',
            role,
            isCurrentUser: true,
          },
        ],
      };
    else if (path.endsWith('/notes')) body = { notes: [note], total: 1 };
    else if (path.endsWith('/notes/' + noteId)) {
      if (method === 'PUT')
        note = { ...note, ...route.request().postDataJSON(), updatedAt: new Date().toISOString() };
      body = note;
    } else if (path.includes('/labels')) {
      if (method !== 'GET' && failLabels) {
        await route.fulfill({ status: 500, json: { error: { code: 'server_error' } } });
        return;
      }
      if (method === 'POST') {
        const created = { id: 'new-label', ...route.request().postDataJSON() };
        labels.push(created);
        body = created;
      } else if (method === 'PUT') {
        const updated = { id: 'label', ...route.request().postDataJSON() };
        labels = labels.map((label) => (label.id === updated.id ? updated : label));
        body = updated;
      } else if (method === 'DELETE') {
        labels = labels.filter((label) => !path.endsWith('/' + label.id));
      } else body = { labels };
    } else if (path.endsWith('/tasks'))
      body = {
        tasks: Array.from({ length: 10 }, (_, index) => ({
          id: `task-${index}`,
          householdId,
          title: `${index < 5 ? '逾期' : '待安排'}任务 ${index}`,
          status: 'pending',
          priority: 'medium',
          dueDate: index < 5 ? '2030-06-10T04:00:00Z' : null,
          assigneeIds: [],
          labels: [],
          recurrence: null,
          recurrenceRuleId: null,
          createdBy: 'user',
          updatedAt: '2030-06-01T00:00:00Z',
        })),
      };
    else if (path.endsWith('/events')) body = { events: [] };
    else if (path.endsWith('/invitations/inbox')) body = { invitations: [] };
    else throw new Error(`Unexpected API ${method} ${path}`);
    await route.fulfill({ json: body });
  });
  return {
    failLabels: (fail: boolean) => {
      failLabels = fail;
    },
  };
}

for (const width of [320, 390, 1440]) {
  test(`notes, labels and family fit ${width}px with one window and accessible actions`, async ({
    page,
  }, testInfo) => {
    await setup(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${base}/notes`);
    await page.getByLabel('搜索笔记', { exact: true }).fill('暑假');
    await page.getByRole('button', { name: /^笔记：/ }).click();
    const note = page.getByRole((page.viewportSize()?.width ?? 0) >= 1024 ? 'region' : 'dialog', {
      name: '笔记',
      exact: true,
    });
    const editor = note.getByRole('textbox', { name: '笔记内容', exact: true });
    await expect(note.getByRole('button', { name: /^更多操作：笔记：/ })).toBeInViewport();
    await expect(note.getByTestId('note-save-state')).toHaveText('已保存');
    // The window keeps its whole name beside the header's buttons, down to 320.
    if (width < 1024)
      expect(
        await note
          .getByRole('heading', { name: '笔记', exact: true })
          .evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath(`note-detail-${width}.png`) });
    // The note is written where it is read: no 编辑 to press, and the change saves itself.
    await expect(page.getByRole('button', { name: /^编辑/ })).toHaveCount(0);
    // A triple click selects the whole title line, however it wraps.
    await editor.locator('h1.note-title').click({ clickCount: 3 });
    await page.keyboard.type('暑假改好的计划');
    await expect(note.getByTestId('note-save-state')).toHaveText('已保存');
    await expect(page.getByRole('button', { name: '丢弃草稿', exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByLabel('搜索笔记', { exact: true })).toHaveValue('暑假');
    await expect(
      page.getByRole('button', { name: '笔记：暑假改好的计划', exact: true }),
    ).toBeVisible();
    await page.goto(`${base}/more`);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath(`family-${width}.png`) });
    await page.getByRole('button', { name: '管理标签', exact: true }).click();
    await page.getByRole('button', { name: '创建标签', exact: true }).click();
    const create = page.getByRole((page.viewportSize()?.width ?? 0) >= 1024 ? 'region' : 'dialog', {
      name: '创建标签',
      exact: true,
    });
    await create.getByLabel('标签名称', { exact: true }).fill('旅行');
    const colors = create.getByRole('radio');
    for (const color of await colors.all()) {
      const box = await color.boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(48);
      expect(box!.height).toBeGreaterThanOrEqual(48);
    }
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath(`label-create-${width}.png`) });
    await create.getByRole('button', { name: '创建', exact: true }).click();
    await expect(page.getByLabel('标签：旅行', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.goto(`${base}/today`);
    if (width >= 1024) {
      await expect(page.getByRole('button', { name: /^任务：/ })).toHaveCount(10);
      await expect(page.getByRole('heading', { name: '逾期（5）', exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { name: '待安排（5）', exact: true })).toBeVisible();
    } else {
      await expect(page.getByRole('button', { name: /^任务：/ })).toHaveCount(6);
      await page.getByRole('button', { name: '查看全部逾期任务（5）' }).click();
      await page.getByRole('button', { name: '查看全部待安排（5）' }).click();
      await expect(page.getByRole('button', { name: /^任务：/ })).toHaveCount(10);
    }
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath(`today-${width}.png`) });
  });
}

test('an old edit link opens the note, whose unsaved draft survives a reload in one window', async ({
  page,
}) => {
  await setup(page);
  // Saves fail, so what is written stays on this device.
  await page.route(`**/api/v1/households/${householdId}/notes/${noteId}`, (route) =>
    route.request().method() === 'PUT'
      ? route.fulfill({ status: 503, json: {} })
      : route.fallback(),
  );
  await page.goto(`${base}/notes/${noteId}/edit`);
  await expect(page).toHaveURL(`${base}/notes/${noteId}`);
  const title = page
    .getByRole('textbox', { name: '笔记内容', exact: true })
    .locator('h1.note-title');
  await title.click({ clickCount: 3 });
  await page.keyboard.type('保存到设备的草稿');
  await expect(page.getByTestId('note-save-state')).toHaveText('未保存');
  await page.reload();
  await expect(title).toHaveText('保存到设备的草稿');
  await expect(page.getByTestId('note-save-state')).toHaveText('未保存');
  await expect(page.getByRole('button', { name: '丢弃草稿', exact: true })).toHaveCount(0);
  // One window and nothing stacked: a phone's single dialog, or the wide reading pane with no dialog at all.
  await expect(page.getByRole('dialog')).toHaveCount(
    (page.viewportSize()?.width ?? 0) >= 1024 ? 0 : 1,
  );
  await page.getByRole('button', { name: '关闭笔记', exact: true }).click();
  await expect(page).toHaveURL(`${base}/notes`);
});

test('Japanese label management and picker use localized controls', async ({ browser }) => {
  const context = await browser.newContext({
    locale: 'ja-JP',
    viewport: { width: 320, height: 900 },
  });
  try {
    const page = await context.newPage();
    await setup(page);
    await page.goto(`${base}/labels`);
    await page.getByRole('button', { name: 'ラベルを作成', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'ラベルを作成', exact: true });
    await dialog.getByRole('button', { name: '作成', exact: true }).click();
    await expect(dialog.getByText('ラベル名を入力してください。')).toBeVisible();
    await dialog.getByRole('textbox', { name: 'ラベル名', exact: true }).fill('旅行');
    await expect(dialog.getByRole('radiogroup', { name: 'ラベルの色', exact: true })).toBeVisible();
    const panel = dialog.getByTestId('app-dialog-panel');
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await dialog.getByRole('button', { name: '作成', exact: true }).click();
    await expect(page.getByLabel('ラベル：旅行', { exact: true })).toBeVisible();

    await page.goto(`${base}/tasks/new`);
    await page.getByRole('button', { name: 'ラベル「旅行」を選択', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'ラベル「旅行」の選択を解除', exact: true }),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});

test('label save and delete failures retain the form and offer retry', async ({ page }) => {
  const state = await setup(page);
  await page.goto(`${base}/labels`);
  await page.getByRole('button', { name: '更多操作：标签 家务', exact: true }).click();
  await page.getByRole('menuitem', { name: '编辑标签 家务', exact: true }).click();
  await page.getByLabel('编辑标签名称', { exact: true }).fill('清洁');
  state.failLabels(true);
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('保存失败');
  await expect(page.getByLabel('编辑标签名称')).toHaveValue('清洁');
  state.failLabels(false);
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await page.getByRole('button', { name: '更多操作：标签 清洁', exact: true }).click();
  await page.getByRole('menuitem', { name: '删除标签 清洁', exact: true }).click();
  state.failLabels(true);
  await page.getByRole('button', { name: '确认删除标签 清洁', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('删除失败');
  state.failLabels(false);
  await page.getByRole('button', { name: '确认删除标签 清洁', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByLabel('标签：清洁')).toHaveCount(0);
});

test('ordinary members can browse labels without mutation controls', async ({ page }) => {
  await setup(page, 'MEMBER');
  await page.goto(`${base}/labels`);
  await expect(page.getByLabel('标签：家务')).toBeVisible();
  await expect(page.getByRole('button', { name: /创建标签|编辑标签|删除标签/ })).toHaveCount(0);
});

test('a completed preview task keeps its undo action even if the server reorders it', async ({
  page,
}) => {
  await setup(page);
  let tasks = Array.from({ length: 5 }, (_, index) => ({
    id: `preview-${index}`,
    householdId,
    title: `预览任务 ${index}`,
    status: 'pending',
    priority: 'medium',
    dueDate: null,
    assigneeIds: [],
    labels: [],
    recurrence: null,
    recurrenceRuleId: null,
    createdBy: 'user',
    updatedAt: '2030-06-01T00:00:00Z',
  }));
  await page.route(`**/api/v1/households/${householdId}/tasks`, (route) =>
    route.fulfill({ json: { tasks } }),
  );
  await page.route(`**/api/v1/households/${householdId}/tasks/preview-0`, async (route) => {
    const task = {
      ...tasks.find((task) => task.id === 'preview-0')!,
      ...route.request().postDataJSON(),
    };
    tasks = [...tasks.filter((existing) => existing.id !== task.id), task];
    await route.fulfill({ json: task });
  });
  await page.goto(`${base}/today`);
  // A phone previews three undated tasks; the wide Today's 待办 column lists all five.
  await expect(page.getByRole('button', { name: /^任务：/ })).toHaveCount(
    (page.viewportSize()?.width ?? 0) >= 1024 ? 5 : 3,
  );
  await page.getByRole('button', { name: '完成任务', exact: true }).first().click();
  await expect(page.getByRole('button', { name: '撤销完成：预览任务 0' })).toBeVisible();
  await page.getByRole('button', { name: '撤销完成：预览任务 0' }).click();
  expect(tasks.find((task) => task.id === 'preview-0')?.status).toBe('pending');
});

for (const role of ['OWNER', 'ADMIN', 'MEMBER']) {
  test(`${role} uses the note card menu and failed deletion remains retryable`, async ({
    page,
  }) => {
    await setup(page, role);
    // A phone: a wide screen opens the note beside the list, with a 「…」 of its own.
    await page.setViewportSize({ width: 390, height: 844 });
    let deleted = false;
    let fail = true;
    const note = {
      id: noteId,
      householdId,
      title: '待删除笔记',
      body: null,
      createdBy: 'user',
      createdAt: '2030-06-01T00:00:00Z',
      updatedAt: '2030-06-01T00:00:00Z',
      pinnedAt: null,
      labels: [],
    };
    await page.route(`**/api/v1/households/${householdId}/notes`, (route) =>
      route.fulfill({ json: { notes: deleted ? [] : [note], total: deleted ? 0 : 1 } }),
    );
    // Matched on the path: a confirmed delete carries its version in the query string.
    await page.route(
      (url) => url.pathname === `/api/v1/households/${householdId}/notes/${noteId}`,
      async (route) => {
        if (route.request().method() === 'DELETE') {
          if (fail) {
            await route.fulfill({ status: 500, json: { error: { code: 'server_error' } } });
            return;
          }
          deleted = true;
        }
        await route.fulfill({ json: note });
      },
    );
    await page.goto(`${base}/notes`);
    const more = page.getByRole('button', { name: '更多操作：笔记：待删除笔记', exact: true });
    await expect(page.getByRole('menuitem')).toHaveCount(0);
    const card = await page
      .getByRole('button', { name: '笔记：待删除笔记', exact: true })
      .boundingBox();
    const action = await more.boundingBox();
    expect(action!.x).toBeGreaterThan(card!.x);
    expect(Math.abs(action!.y - card!.y)).toBeLessThan(10);
    await more.click();
    await page.getByRole('menuitem', { name: '删除笔记：待删除笔记', exact: true }).click();
    await expect(page).toHaveURL(`${base}/notes/${noteId}/delete`);
    await page.reload();
    await expect(page.getByRole('dialog', { name: '删除笔记', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '删除笔记', exact: true }).click();
    await expect(page.getByText('删除失败，请检查网络后重试。')).toBeVisible();
    expect(deleted).toBe(false);
    fail = false;
    await page.getByRole('button', { name: '删除笔记', exact: true }).click();
    await expect(page).toHaveURL(`${base}/notes`);
    await expect(more).toHaveCount(0);
    expect(deleted).toBe(true);
  });
}

// The deleted card cannot take focus back, so it falls to the page's create
// button, whatever language its label is in.
for (const [language, labels] of [
  [
    'zh',
    { more: '更多操作：笔记：待删除笔记', delete: '删除笔记：待删除笔记', confirm: '删除笔记' },
  ],
  [
    'ja',
    {
      more: 'ノート：待删除笔记の操作メニュー',
      delete: 'ノートを削除：待删除笔记',
      confirm: 'ノートを削除',
    },
  ],
] as const) {
  test.describe(`after deleting a note in ${language}`, () => {
    if (language === 'ja') test.use({ locale: 'ja-JP' });
    for (const width of [390, 1440]) {
      test(`focus returns to the create button at ${width}px`, async ({ page }) => {
        await setup(page);
        await page.setViewportSize({ width, height: 900 });
        let deleted = false;
        const note = {
          id: noteId,
          householdId,
          title: '待删除笔记',
          body: null,
          createdBy: 'user',
          createdAt: '2030-06-01T00:00:00Z',
          updatedAt: '2030-06-01T00:00:00Z',
          pinnedAt: null,
          labels: [],
        };
        await page.route(`**/api/v1/households/${householdId}/notes`, (route) =>
          route.fulfill({ json: { notes: deleted ? [] : [note], total: deleted ? 0 : 1 } }),
        );
        await page.route(
          (url) => url.pathname === `/api/v1/households/${householdId}/notes/${noteId}`,
          async (route) => {
            if (route.request().method() === 'DELETE') deleted = true;
            await route.fulfill({ json: note });
          },
        );
        await page.goto(`${base}/notes`);
        // A wide screen has opened the note beside the list, with a 「…」 of its own; this is the row's.
        await page.getByRole('button', { name: labels.more, exact: true }).first().click();
        await page.getByRole('menuitem', { name: labels.delete, exact: true }).click();
        await page.getByRole('button', { name: labels.confirm, exact: true }).click();
        await expect(page).toHaveURL(`${base}/notes`);
        expect(deleted).toBe(true);
        await expect(
          page.getByTestId(width >= 1024 ? 'header-create' : 'floating-create'),
        ).toBeFocused();
      });
    }
  });
}

test('member cannot delete another author note through the card or direct URL', async ({
  page,
}) => {
  await setup(page, 'MEMBER');
  // A phone: the note opens as a sheet, where a wide screen would open it beside the list unasked.
  await page.setViewportSize({ width: 390, height: 844 });
  const note = {
    id: noteId,
    householdId,
    title: '其他成员的笔记',
    body: null,
    createdBy: 'other-user',
    updatedBy: 'other-user',
    createdAt: '2030-06-01T00:00:00Z',
    updatedAt: '2030-06-01T00:00:00Z',
    pinnedAt: null,
    labels: [],
  };
  let writes = 0;
  await page.route(`**/api/v1/households/${householdId}/notes`, (route) =>
    route.fulfill({ json: { notes: [note], total: 1 } }),
  );
  await page.route(`**/api/v1/households/${householdId}/notes/${noteId}`, (route) => {
    if (route.request().method() !== 'GET') writes++;
    return route.fulfill({ json: note });
  });
  await page.goto(`${base}/notes`);
  await expect(
    page.getByRole('button', { name: '笔记：其他成员的笔记', exact: true }),
  ).toBeVisible();
  // Anyone may pin a note, so the card's menu is there, but it does not delete someone else's.
  await page.getByRole('button', { name: '更多操作：笔记：其他成员的笔记', exact: true }).click();
  await expect(
    page.getByRole('menuitem', { name: '置顶笔记：其他成员的笔记', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /^删除笔记：/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '笔记：其他成员的笔记', exact: true }).click();
  await page
    .getByRole('dialog', { name: '笔记', exact: true })
    .getByRole('button', { name: '更多操作：笔记：其他成员的笔记', exact: true })
    .click();
  await expect(page.getByRole('menuitem', { name: '复制为 Markdown', exact: true })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /^删除笔记：/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.goto(`${base}/notes/${noteId}/delete`);
  await expect(page.getByText('你没有删除这条笔记的权限。')).toBeVisible();
  await expect(page.getByRole('button', { name: '删除笔记', exact: true })).toHaveCount(0);
  expect(writes).toBe(0);
});
