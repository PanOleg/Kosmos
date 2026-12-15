import { expect, test, type Page } from '@playwright/test';
import { simPhase } from './helpers';

// Пункт 1.1-17 (технічний дизайн, розділ 7.3): після першого відкриття екран і пульт
// відкриваються без інтернету — service worker віддає сторінку й код із кешу.
const ready = (p: Page) =>
  p.evaluate(async () => {
    const r = await navigator.serviceWorker.ready;
    // Чекаємо, доки активний service worker візьме сторінку під контроль.
    if (!navigator.serviceWorker.controller)
      await new Promise((res) =>
        navigator.serviceWorker.addEventListener('controllerchange', res, { once: true }),
      );
    return r.scope;
  });

test('екран і пульт відкриваються без мережі після першого відкриття', async ({
  context,
  browserName,
}) => {
  test.skip(browserName === 'webkit', 'Playwright WebKit не підтримує service worker у тестах');
  const screen = await context.newPage();
  await screen.goto('/?net=local&render=off');
  await expect(screen.locator('.lobby')).toBeVisible({ timeout: 30_000 });
  expect(await ready(screen)).toMatch(/\/$/);

  const pad = await context.newPage();
  await pad.goto('/controller/?room=TEST&net=local');
  expect(await ready(pad)).toMatch(/\/controller\/$/);

  await context.setOffline(true);
  await screen.reload();
  await expect(screen.locator('.lobby')).toBeVisible({ timeout: 30_000 });
  // TC-039: без інтернету матч із ботами стартує — моделі вже в кеші з першого відкриття.
  await screen.goto('/?quick&bots=3&seed=1&net=local&debug&render=off');
  await expect.poll(() => simPhase(screen), { timeout: 30_000 }).toBe('playing');
  await pad.reload();
  await expect(pad.locator('body')).toContainText('TEST', { timeout: 15_000 });
  await context.setOffline(false);
});
