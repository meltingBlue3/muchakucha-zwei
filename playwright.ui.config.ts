import { defineConfig } from '@playwright/test';

const previewUrl = process.env.UI_BASE_URL;

// UI-only checks intercept every API request; no database or API server is used.
export default defineConfig({
  testDir: './e2e',
  testMatch: [
    'account-experience.spec.ts',
    'ux-regressions.spec.ts',
    'task-windows.spec.ts',
    'event-windows.spec.ts',
    'third-batch.spec.ts',
    'session-expiry.spec.ts',
    'assistant.spec.ts',
    'reminders.spec.ts',
    'desktop-redesign.spec.ts',
    'note-phone.spec.ts',
  ],
  workers: 1,
  // Metro development bundles make multi-page checks slower than production builds.
  timeout: 60_000,
  // Panes and columns are measured at rest; desktop-redesign.spec.ts checks the motion itself.
  use: {
    baseURL: previewUrl ?? 'http://localhost:8081',
    viewport: { width: 390, height: 844 },
    contextOptions: { reducedMotion: 'reduce' },
    trace: 'retain-on-failure',
  },
  webServer: previewUrl
    ? undefined
    : {
        command: 'pnpm --filter client exec expo start --web --port 8081',
        url: 'http://localhost:8081',
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
