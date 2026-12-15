import { expect, test } from '@playwright/test';
import { openController, openScreen, pickAndReady, simPhase } from './helpers';

// Другий екран (план тестування, розділ 2.1, крок 2; TC-043): відтворює бій кімнати з
// вводів і хешів хоста й не розходиться з ним.
test('другий екран іде в ногу з головним без розбіжностей', async ({ context }) => {
  const { screen, code } = await openScreen(context);
  const watch = await context.newPage();
  await watch.goto(`/?watch=${code}&net=local&debug&render=off`);
  const pad = await openController(context, code);
  await pickAndReady(pad);
  await expect.poll(() => simPhase(screen), { timeout: 30_000 }).toBe('playing');
  await expect.poll(() => simPhase(watch), { timeout: 30_000 }).toBe('playing');

  const tick = (p: typeof screen) =>
    p.evaluate(() => (window as unknown as { game: { state: { tick: number } } }).game.state.tick);
  // П'ять секунд бою: на машині CI три вкладки ділять два ядра, тож чекаємо із запасом.
  await expect.poll(async () => (await tick(watch)) > 300, { timeout: 60_000 }).toBe(true);
  const mismatches = await watch.evaluate(
    () => (window as unknown as { mirror: { mismatches: number } }).mirror.mismatches,
  );
  expect(mismatches).toBe(0);
  expect(Math.abs((await tick(screen)) - (await tick(watch)))).toBeLessThan(120);
});
