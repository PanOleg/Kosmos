import { expect, test } from '@playwright/test';
import { simPhase } from './helpers';

// TC-131: решта наскрізних тестів іде з ?render=off, тож справжній рендер перевіряємо окремо:
// матч стартує, кадр не порожній, помилок немає.
test('TC-131: матч малюється у WebGL', async ({ page, browserName }) => {
  test.skip(browserName === 'firefox', 'Firefox на машині CI без відеокарти не дає WebGL');
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Програмний рендер повільний: мале вікно й без постобробки.
  await page.setViewportSize({ width: 640, height: 360 });
  await page.goto('/?quick&bots=1&seed=1&net=local&debug&lowfx');
  await expect.poll(() => simPhase(page), { timeout: 60_000 }).toBe('playing');
  const brightest = await page.evaluate(async () => {
    const img = new Image();
    img.src = (window as unknown as { topShot: (size: number) => string }).topShot(128);
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, 128, 128).data;
    let max = 0;
    for (let i = 0; i < px.length; i += 4) max = Math.max(max, px[i]!, px[i + 1]!, px[i + 2]!);
    return max;
  });
  expect(brightest).toBeGreaterThan(40);
  expect(errors).toEqual([]);
});
