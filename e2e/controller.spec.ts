import { expect, test } from '@playwright/test';
import { openController, openScreen, simPhase } from './helpers';

// TC-022 (пункт 1.1-11): Малюк не бачить кнопки здібності без дії.
// TC-070 (пункт 1.1-14): кнопки верхньої смужки пульта не менші за 48×48 px.
test('Малюк без кнопки здібності; кнопки смужки від 48 px', async ({ context }) => {
  const { screen, code } = await openScreen(context);
  const pad = await openController(context, code);
  await expect(pad.locator('#lobby-title')).toContainText('торкніться ще раз', { timeout: 20_000 });
  await pad.locator('#classes .cls[data-class="kid"]').click();
  await expect(pad.locator('#lobby-title')).toContainText('Малюк');
  await pad.locator('#ready').click();
  await expect.poll(() => simPhase(screen), { timeout: 30_000 }).toBe('playing');
  await expect(pad.locator('#v-match')).toBeVisible({ timeout: 20_000 });

  await expect(pad.locator('#ability')).toHaveClass(/none/);
  await expect(pad.locator('#ability')).not.toHaveClass(/ready/);
  await expect(pad.locator('#tip')).not.toContainText('тисніть');

  for (const id of ['#ping', '#pause']) {
    const box = (await pad.locator(id).boundingBox())!;
    expect(box.width, id).toBeGreaterThanOrEqual(48);
    expect(box.height, id).toBeGreaterThanOrEqual(48);
  }
  const ping = (await pad.locator('#ping').boundingBox())!;
  const pause = (await pad.locator('#pause').boundingBox())!;
  expect(pause.x - (ping.x + ping.width)).toBeGreaterThanOrEqual(16);
});
