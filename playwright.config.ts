import { defineConfig, devices } from '@playwright/test';

/**
 * Наскрізні тести (пункт 1.1-04): зібраний сайт, як на Vercel, роздає `vite preview`; екран,
 * пульти й другий екран бачать одне одного через `?net=local` (BroadcastChannel у межах
 * одного контексту браузера) — без PeerJS і без інтернету. Запуск: `pnpm e2e`.
 */
const PORT = 4317;

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    // Збірку робить CI окремим кроком (і `pnpm e2e` локально), тут — лише роздача.
    command: `pnpm --filter @horizon/screen exec vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
