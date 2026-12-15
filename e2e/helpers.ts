import { expect, type BrowserContext, type Page } from '@playwright/test';

/** Екран відкриває кімнату в місцевому режимі, без малювання (?render=off); повертає сторінку й код кімнати. */
export async function openScreen(
  context: BrowserContext,
  extra = '',
): Promise<{ screen: Page; code: string }> {
  const screen = await context.newPage();
  await screen.goto(`/?net=local&debug&render=off${extra}`);
  const codeEl = screen.locator('.lobby .code');
  await expect(codeEl).toHaveText(/^[A-Z0-9]{4}$/, { timeout: 30_000 });
  return { screen, code: (await codeEl.textContent())!.trim() };
}

/** Пульт заходить у кімнату; чекає лобі пульта. */
export async function openController(context: BrowserContext, code: string): Promise<Page> {
  const pad = await context.newPage();
  await pad.setViewportSize({ width: 844, height: 390 });
  await pad.goto(`/controller/?room=${code}&net=local`);
  return pad;
}

/** Роль (екран призначає вільну сам, щойно пульт зайшов) і «Готовий». */
export async function pickAndReady(pad: Page): Promise<void> {
  await expect(pad.locator('#v-lobby')).toBeVisible({ timeout: 20_000 });
  // Дотик по своїй картці зняв би роль — тож лише чекаємо, поки екран її призначить.
  await expect(pad.locator('#lobby-title')).toContainText('торкніться ще раз');
  await expect(pad.locator('#ready')).toBeEnabled();
  await pad.locator('#ready').click();
  await expect(pad.locator('#ready')).toHaveClass(/on/);
}

/** Стан симуляції на екрані (`?debug` кладе гру у window.game). */
export function simPhase(screen: Page): Promise<string | null> {
  return screen.evaluate(
    () => (window as unknown as { game?: { state: { phase: string } } }).game?.state.phase ?? null,
  );
}
