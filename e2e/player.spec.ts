import { expect, test } from '@playwright/test';
import { openController, openScreen, pickAndReady, simPhase } from './helpers';

// Шлях гравця (план тестування, розділ 2.1, крок 1): лобі → матч → повернення в слот →
// результати → «Ще раз». Екран і пульт — у сусідніх вкладках, зв'язок через ?net=local.
test('пульт заходить, обирає роль, матч стартує, після оновлення — той самий слот', async ({
  context,
}) => {
  const { screen, code } = await openScreen(context);
  const pad = await openController(context, code);
  await pickAndReady(pad);

  // Усі готові — екран сам відлічує й починає матч.
  await expect(screen.locator('.lobby .start')).toContainText('Старт через');
  await expect.poll(() => simPhase(screen), { timeout: 30_000 }).toBe('playing');
  await expect(pad.locator('#v-match')).toBeVisible({ timeout: 20_000 });

  // TC-028: оновлення сторінки пульта посеред матчу — той самий гравець, нікого нового.
  const players = () =>
    screen.evaluate(
      () =>
        (window as unknown as { game: { state: { players: unknown[] } } }).game.state.players
          .length,
    );
  expect(await players()).toBe(1);
  await pad.reload();
  await expect(pad.locator('#v-match')).toBeVisible({ timeout: 20_000 });
  expect(await players()).toBe(1);

  // Кінець матчу → результати на пульті → «Ще раз» повертає в лобі.
  await screen.evaluate(() => {
    (window as unknown as { game: { state: { phase: string } } }).game.state.phase = 'lost';
  });
  await expect(pad.locator('#v-results')).toBeVisible({ timeout: 20_000 });
  await screen.keyboard.press('Enter');
  await expect(pad.locator('#v-lobby')).toBeVisible({ timeout: 20_000 });
});

test('TC-033: п’ятий телефон бачить «Місць немає»', async ({ context }) => {
  const { code } = await openScreen(context);
  const pads = [];
  for (let i = 0; i < 4; i++) {
    const pad = await openController(context, code);
    await expect(pad.locator('#v-lobby')).toBeVisible({ timeout: 20_000 });
    pads.push(pad);
  }
  const fifth = await openController(context, code);
  await expect(fifth.locator('#v-full')).toBeVisible({ timeout: 20_000 });
});
