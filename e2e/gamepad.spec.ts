import { expect, test, type Page } from '@playwright/test';
import { openScreen, simPhase } from './helpers';

// TC-104 (пункт 1.1-23): геймпад на екрані. Справжнього геймпада в тестовому браузері немає —
// navigator.getGamepads підмінено об'єктом зі стандартною розкладкою, яким керує тест.
const FAKE_PAD = () => {
  const pad = {
    index: 0,
    id: 'test-pad',
    connected: true,
    mapping: 'standard',
    timestamp: 0,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
  };
  (window as unknown as { __pad: typeof pad }).__pad = pad;
  Object.defineProperty(navigator, 'getGamepads', { value: () => [pad.connected ? pad : null] });
};

interface FakePad {
  connected: boolean;
  axes: number[];
  buttons: { pressed: boolean }[];
}

const setPad = (screen: Page, f: (p: FakePad) => void) =>
  screen.evaluate(`(${f.toString()})(window.__pad)`);

/** Тримає кнопку, доки екран не відреагує: кадр у тестовому браузері буває довшим за 250 мс. */
async function hold(screen: Page, button: number, until: () => Promise<unknown>): Promise<void> {
  await screen.evaluate(`window.__pad.buttons[${button}].pressed = true`);
  await until();
  await screen.evaluate(`window.__pad.buttons[${button}].pressed = false`);
}

const playerX = (screen: Page) =>
  screen.evaluate(
    () =>
      (window as unknown as { game: { state: { players: { x: number }[] } } }).game.state
        .players[0]!.x,
  );
const tick = (screen: Page) =>
  screen.evaluate(
    () => (window as unknown as { game: { state: { tick: number } } }).game.state.tick,
  );

test("TC-104: геймпад приєднується, грає, а після від'єднання героя веде бот", async ({
  context,
}) => {
  await context.addInitScript(FAKE_PAD);
  const { screen } = await openScreen(context);
  await hold(screen, 0, () =>
    expect(screen.locator('.lobby')).toContainText('🎮', { timeout: 20_000 }),
  );
  await hold(screen, 9, () =>
    expect.poll(() => simPhase(screen), { timeout: 30_000 }).toBe('playing'),
  );

  const x0 = await playerX(screen);
  await setPad(screen, (p) => (p.axes[0] = 1));
  await expect.poll(() => playerX(screen), { timeout: 10_000 }).toBeGreaterThan(x0 + 1);
  await setPad(screen, (p) => (p.axes[0] = 0));

  // Від'єднали: матч не стає на паузу, героя веде бот.
  await setPad(screen, (p) => (p.connected = false));
  const t0 = await tick(screen);
  await expect.poll(() => tick(screen), { timeout: 10_000 }).toBeGreaterThan(t0 + 60);
  expect(await simPhase(screen)).toBe('playing');
});
