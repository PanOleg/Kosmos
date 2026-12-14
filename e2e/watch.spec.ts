import { expect, test } from '@playwright/test';
import { openController, openScreen, pickAndReady, simPhase } from './helpers';

// Другий екран (план тестування, розділ 2.1, крок 2; TC-043): відтворює бій кімнати з
// вводів і хешів хоста й не розходиться з ним.
test('другий екран іде в ногу з головним без розбіжностей', async ({ context }) => {
  const { screen, code } = await openScreen(context);
  const watch = await context.newPage();
  await watch.goto(`/?watch=${code}&net=local&debug`);
  const pad = await openController(context, code);
  await pickAndReady(pad);
  await expect.poll(() => simPhase(screen), { timeout: 30_000 }).toBe('playing');
  await expect.poll(() => simPhase(watch), { timeout: 30_000 }).toBe('playing');

  const tick = (p: typeof screen) =>
    p.evaluate(() => (window as unknown as { game: { state: { tick: number } } }).game.state.tick);
  // Безголовий Chromium малює три вкладки програмно, ~35 тиків/с: п'ять секунд бою досить.
  await expect.poll(async () => (await tick(watch)) > 300, { timeout: 60_000 }).toBe(true);
  const mismatches = await watch.evaluate(
    () => (window as unknown as { mirror: { mismatches: number } }).mirror.mismatches,
  );
  expect(mismatches).toBe(0);
  expect(Math.abs((await tick(screen)) - (await tick(watch)))).toBeLessThan(120);
});
