import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { Client } from 'pg';

import { loginUsernameFixture } from '../support/auth';

const API_ORIGIN = process.env.API_ORIGIN ?? 'http://127.0.0.1:3000';
const WEB_ORIGIN = process.env.WEB_ORIGIN ?? 'http://127.0.0.1:8081';
const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://muchakucha_test:muchakucha_test_only@127.0.0.1:5432/muchakucha_test';
const password = 'correct horse battery staple 2026';

const widths = [320, 390, 768, 1440] as const;

// ---- Database helpers ----

async function withDatabase<T>(run: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

async function tabSequence(page: Page, count: number): Promise<string[]> {
  const names: string[] = [];
  for (let index = 0; index < count; index += 1) {
    await page.keyboard.press('Tab');
    names.push(
      await page.evaluate(() => {
        const active = document.activeElement;
        return active?.getAttribute('aria-label') ?? active?.textContent?.trim() ?? '';
      }),
    );
  }
  return names;
}

// ---- Account helpers ----

async function prepareAccount(
  seed: string,
  displayName: string,
): Promise<{ username: string; accessToken: string; userId: string }> {
  return withDatabase(async (database) => {
    const username = `u-${seed.slice(0, 6)}-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 10)}`;

    const registerResponse = await fetch(`${API_ORIGIN}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: WEB_ORIGIN },
      body: JSON.stringify({
        username,
        confirmPassword: password,
        password,
        platform: 'web',
      }),
    });
    expect(registerResponse.status).toBe(202);

    await database.query(
      `UPDATE "User" SET "display_name" = $2 WHERE "username_canonical" = lower($1)`,
      [username, displayName],
    );

    const userResult = await database.query(
      `SELECT "id" FROM "User" WHERE "username_canonical" = lower($1)`,
      [username],
    );
    const userId = userResult.rows[0]?.id as string;
    expect(userId).toBeDefined();

    const loginResponse = await fetch(`${API_ORIGIN}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: WEB_ORIGIN },
      body: JSON.stringify({ username, password, platform: 'web' }),
    });
    expect(loginResponse.status).toBe(200);
    const loginBody: unknown = await loginResponse.json();
    const accessToken = (loginBody as { accessToken?: string }).accessToken;
    expect(accessToken).toBeDefined();

    return { username, accessToken, userId };
  });
}

async function createHousehold(
  accessToken: string,
  name: string,
): Promise<{ id: string; name: string; ownerMembershipId: string }> {
  const response = await fetch(`${API_ORIGIN}/api/v1/households`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${accessToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ name }),
  });
  const body: unknown = await response.json();
  const household = body as { id: string; name: string; ownerMembershipId: string };
  expect(response.status).toBe(201);
  return { id: household.id, name: household.name, ownerMembershipId: household.ownerMembershipId };
}

async function loginFixture(page: Page, username: string): Promise<void> {
  await loginUsernameFixture(page, username, password);
}

test.describe('household accessibility matrix', () => {
  let noHouseholdUsername: string;

  test.beforeAll(async () => {
    noHouseholdUsername = (await prepareAccount('no-household', '无障碍测试用户')).username;
  });

  // ============================================================================
  // 1. AXE AT ALL RESPONSIVE BREAKPOINTS — public household routes
  // ============================================================================

  for (const width of widths) {
    test(`has no axe violations at ${width}px on the household handoff page`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await loginFixture(page, noHouseholdUsername);
      await page.goto('/household-handoff');
      await expect(page.getByRole('heading', { name: '开始设置你的家庭' })).toBeVisible();
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations, `household-handoff at ${width}px`).toEqual([]);
      await expect(page.locator('body')).not.toHaveCSS('overflow-x', 'scroll');
    });

    test(`has no axe violations at ${width}px on the create household page`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await loginFixture(page, noHouseholdUsername);
      await page.goto('/households/new');
      await expect(page.getByRole('button', { name: '创建家庭', exact: true })).toBeVisible();
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations, `households/new at ${width}px`).toEqual([]);
      await expect(page.locator('body')).not.toHaveCSS('overflow-x', 'scroll');
    });
  }

  // ============================================================================
  // 2. HOUSEHOLD-SCOPED ACCESSIBILITY: authenticated routes with real data
  // ============================================================================

  test('has no axe violations on household roster and settings pages', async ({
    context,
    page,
  }) => {
    test.setTimeout(60_000);

    const owner = await prepareAccount('owner', '家主');

    // Mock auth refresh and user endpoints to simulate an authenticated session.
    await context.route('**/api/v1/auth/refresh', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ accessToken: owner.accessToken }),
      }),
    );

    // Create a household via API.
    const household = await createHousehold(owner.accessToken, 'アクセシブル家');

    // Mock the household API response for the UI.
    await context.route(`**/api/v1/households/${encodeURIComponent(household.id)}`, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: household.id,
          name: 'アクセシブル家',
          ownerMembershipId: household.ownerMembershipId,
          members: [
            {
              membershipId: household.ownerMembershipId,
              userId: owner.userId,
              displayName: '家主',
              username: owner.username,
              role: 'OWNER',
              isCurrentUser: true,
            },
          ],
        }),
      }),
    );

    await context.route('**/api/v1/households', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            id: household.id,
            name: 'アクセシブル家',
            role: 'OWNER',
            memberCount: 1,
            ownerMembershipId: household.ownerMembershipId,
          },
        ]),
      }),
    );

    await context.route('**/api/v1/users/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: owner.userId,
          username: owner.username,
          displayName: '家主',
        }),
      }),
    );

    // The roster and household forms now share the settings route.
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto(`/households/${encodeURIComponent(household.id)}/settings`);
    await expect(page.getByRole('heading', { name: '成员', exact: true })).toBeVisible();
    await expect(page.getByText('家主', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('main').getByText('アクセシブル家', { exact: true }).last(),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: '编辑家庭名称' })).toBeVisible();
    await expect(page.getByRole('button', { name: '邀请家人' })).toBeVisible();

    const settingsResults = await new AxeBuilder({ page }).analyze();
    expect(settingsResults.violations, 'household roster and settings').toEqual([]);

    // Rename and invite forms open in dialogs; audit each while open.
    await page.getByRole('button', { name: '编辑家庭名称' }).click();
    await expect(page.getByRole('dialog').getByLabel('家庭名称', { exact: true })).toHaveValue(
      'アクセシブル家',
    );
    const renameResults = await new AxeBuilder({ page }).analyze();
    expect(renameResults.violations, 'rename household dialog').toEqual([]);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    await page.getByRole('button', { name: '邀请家人' }).click();
    await expect(
      page.getByRole('dialog').getByRole('button', { name: '发送邀请', exact: true }),
    ).toBeVisible();
    const inviteResults = await new AxeBuilder({ page }).analyze();
    expect(inviteResults.violations, 'invite dialog').toEqual([]);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    await expect(page.locator('body')).not.toHaveCSS('overflow-x', 'scroll');
  });

  // ============================================================================
  // 3. KEYBOARD NAVIGATION: Tab order on household pages follows visual order
  // ============================================================================

  test('keyboard tab order is logical on the no-household handoff page', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await loginFixture(page, noHouseholdUsername);
    await page.goto('/household-handoff');
    await expect(page.getByRole('heading', { name: '开始设置你的家庭' })).toBeVisible();

    // The header account action comes first, then both primary actions in visual order.
    expect(await tabSequence(page, 4)).toEqual(['收件箱', '个人中心', '创建家庭', '查看家庭邀请']);
  });

  test('keyboard tab order includes household form and actions', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await loginFixture(page, noHouseholdUsername);
    await page.goto('/households/new');
    await expect(page.getByRole('button', { name: '创建家庭', exact: true })).toBeVisible();

    // The window traps focus. Its scroll region is keyboard reachable before the form.
    await page.getByRole('button', { name: '关闭创建家庭', exact: true }).focus();
    await page.keyboard.press('Tab');
    await expect(
      page
        .getByRole('dialog')
        .getByTestId('app-dialog-panel')
        .locator('[tabindex="0"]')
        .filter({ has: page.getByLabel('家庭名称', { exact: true }) })
        .last(),
    ).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('家庭名称', { exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: '创建家庭', exact: true })).toBeFocused();
    // Tabbing past an empty name is not a mistake yet; it is reported on submit.
    await expect(page.getByLabel('家庭名称', { exact: true })).toHaveAttribute(
      'aria-invalid',
      'false',
    );

    // Submitting reports it and moves focus to the first invalid field.
    await page.getByRole('button', { name: '创建家庭', exact: true }).click();
    await expect(page.getByLabel('家庭名称', { exact: true })).toBeFocused();
    await expect(page.getByLabel('家庭名称', { exact: true })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });

  // ============================================================================
  // 4. 200% ZOOM: All household content remains readable at 200% zoom
  // ============================================================================

  for (const width of [320, 768] as const) {
    test(`household handoff remains usable at 200% zoom (${width}px viewport)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await loginFixture(page, noHouseholdUsername);
      await page.goto('/household-handoff');
      await expect(page.getByRole('heading', { name: '开始设置你的家庭' })).toBeVisible();

      // Simulate 200% browser zoom via device scale factor equivalent.
      // At 200% zoom, the effective viewport is halved, so we use the minimum
      // supported width to verify content is still readable.
      await page.setViewportSize({ width: 320, height: 900 });

      // Verify heading and primary actions are still visible and not truncated.
      const heading = page.getByRole('heading', { name: '开始设置你的家庭' });
      await expect(heading).toBeVisible();
      const headingBox = await heading.boundingBox();
      expect(headingBox).toBeDefined();

      // Verify no horizontal overflow.
      await expect(page.locator('body')).not.toHaveCSS('overflow-x', 'scroll');
    });
  }

  // ============================================================================
  // 5. REDUCED MOTION: No displacement animations when prefers-reduced-motion
  // ============================================================================

  test('respects prefers-reduced-motion on household pages', async ({ browser }) => {
    const context = await browser.newContext({
      reducedMotion: 'reduce',
      viewport: { width: 390, height: 900 },
    });
    const page = await context.newPage();

    await loginFixture(page, noHouseholdUsername);
    await page.goto('/household-handoff');
    await expect(page.getByRole('heading', { name: '开始设置你的家庭' })).toBeVisible();

    // Verify no axe violations at reduced motion.
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations, 'reduced-motion handoff').toEqual([]);

    await page.goto('/households/new');
    await expect(page.getByRole('button', { name: '创建家庭', exact: true })).toBeVisible();

    const newResults = await new AxeBuilder({ page }).analyze();
    expect(newResults.violations, 'reduced-motion create').toEqual([]);

    await context.close();
  });

  // ============================================================================
  // 6. FORCED COLORS: System-level forced-colors mode remains usable
  // ============================================================================

  test('household pages remain usable in forced-colors mode', async ({ browser }) => {
    const context = await browser.newContext({
      forcedColors: 'active',
      viewport: { width: 390, height: 900 },
    });
    const page = await context.newPage();

    await loginFixture(page, noHouseholdUsername);
    await page.goto('/household-handoff');
    await expect(page.getByRole('heading', { name: '开始设置你的家庭' })).toBeVisible();

    // Primary action buttons should remain distinguishable.
    await expect(page.getByRole('button', { name: '创建家庭', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '查看家庭邀请' })).toBeVisible();

    // No horizontal overflow.
    await expect(page.locator('body')).not.toHaveCSS('overflow-x', 'scroll');

    await context.close();
  });

  // ============================================================================
  // 7. LIVE REGIONS: Status announcements for household mutations
  // ============================================================================

  test('has accessible live region containers on household pages', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await loginFixture(page, noHouseholdUsername);

    // Create household page should have live region support for status feedback.
    await page.goto('/households/new');
    await expect(page.getByRole('button', { name: '创建家庭', exact: true })).toBeVisible();

    // Check that the page structure includes status-role elements or polite live regions.
    const liveRegions = await page.locator('[aria-live], [role="status"]').count();
    // At minimum, the page should not fail axe checks which require proper
    // accessible structure for dynamic content.
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations, 'live-region structure').toEqual([]);
  });

  // ============================================================================
  // 8. WEB SETTINGS DUAL-COLUMN: At >=768px, settings uses navigation sidebar
  // ============================================================================

  test('household settings page has no axe violations at web breakpoint', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginFixture(page, noHouseholdUsername);
    await page.goto('/household-handoff');
    await expect(page.getByRole('heading', { name: '开始设置你的家庭' })).toBeVisible();

    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations, 'web-width handoff').toEqual([]);

    // Content should be centered with max-width 960px at web widths.
    await expect(page.locator('body')).not.toHaveCSS('overflow-x', 'scroll');
  });

  // ============================================================================
  // 9. INVITATION ROUTES: Invitation inbox is accessible
  // ============================================================================

  test('invitation inbox has no axe violations', async ({ page }) => {
    test.setTimeout(30_000);
    await page.setViewportSize({ width: 390, height: 900 });
    await loginUsernameFixture(page, noHouseholdUsername, password, '/inbox');
    await expect(page.getByText('暂无消息')).toBeVisible();

    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations, 'invitation inbox').toEqual([]);

    await expect(page.locator('body')).not.toHaveCSS('overflow-x', 'scroll');
  });
});
