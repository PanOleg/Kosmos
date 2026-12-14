import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

// TC-090 і пункт 1.1-02: startUpload на «сайті» (не localhost) з вимикачем і порціями.
const fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
const beacon = vi.fn(() => true);
const handlers: Record<string, () => void> = {};

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  fetchMock.mockClear();
  beacon.mockClear();
  vi.stubEnv('PROD', true);
  vi.stubGlobal('location', { hostname: 'game.example' });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('navigator', { sendBeacon: beacon, userAgent: 'test' });
  vi.stubGlobal('window', {
    setTimeout: (f: () => void, ms: number) => setTimeout(f, ms),
    clearTimeout: (id: number) => clearTimeout(id),
    addEventListener: (k: string, f: () => void) => (handlers[k] = f),
  });
  vi.spyOn(console, 'info').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function start(enabled: () => boolean) {
  const m = await import('../src/diag');
  m.startUpload('screen', () => 'AB12', enabled);
  return m;
}

const sentLines = (i: number): string[] =>
  (
    JSON.parse((fetchMock.mock.calls[i] as unknown as [string, { body: string }])[1].body) as {
      lines: string[];
    }
  ).lines;

describe('startUpload', () => {
  test('ввімкнено: початок сесії за 4 с, далі — порцією за 5 хв, помилка — за 2 с', async () => {
    const { diag, logNet, logErr } = await start(() => true);
    logNet('кімнату зареєстровано');
    await vi.advanceTimersByTimeAsync(4000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    logNet('трафік за хвилину 3 КБ');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    logErr('проміс', new Error('boom'));
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(diag.lines().length).toBeGreaterThan(0);
  });

  test('рядки йдуть без адрес і назв класів', async () => {
    const { diag } = await start(() => true);
    diag.add('лобі', 'P1: новий пульт, клас kid');
    diag.add('помилка', 'fetch http://192.168.1.5:5174 failed');
    await vi.advanceTimersByTimeAsync(4000);
    const body = sentLines(0).join('\n');
    expect(body).not.toMatch(/kid|192\.168/);
  });

  test('вимкнено: жодного запиту — ні порцією, ні при закритті сторінки (TC-090)', async () => {
    // Рядки, що вже були в журналі до запуску (відновлені після оновлення сторінки), теж не йдуть.
    const early = await import('../src/diag');
    early.logNet('рядок до запуску надсилання');
    const { logNet, logErr } = await start(() => false);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    handlers.pagehide?.();
    expect(fetchMock).not.toHaveBeenCalled();
    logNet('кімнату зареєстровано');
    logErr('проміс', new Error('boom'));
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    handlers.pagehide?.();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(beacon).not.toHaveBeenCalled();
  });

  test('ввімкнули знову — надсилається лише нове, накопичене за вимкнення не йде', async () => {
    let on = false;
    const { logNet } = await start(() => on);
    logNet('рядок, поки вимкнено');
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    on = true;
    logNet('рядок після ввімкнення');
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const lines = sentLines(0);
    expect(lines.some((l) => l.includes('після ввімкнення'))).toBe(true);
    expect(lines.some((l) => l.includes('поки вимкнено'))).toBe(false);
  });
});
