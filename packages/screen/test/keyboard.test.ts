import { describe, expect, test, vi } from 'vitest';
import { BUY_LIFE, emptyInput } from '@horizon/sim/protocol';

// TC-014 (пункт 1.1-22): запасне життя купується з клавіатури — п'ята клавіша покупок.
const handlers = new Map<string, (e: { code: string; preventDefault(): void }) => void>();
vi.stubGlobal('window', {
  addEventListener: (t: string, h: (e: { code: string; preventDefault(): void }) => void) =>
    handlers.set(t, h),
});
const { KeyboardInput, LAYOUT_ARROWS, LAYOUT_WASD } = await import('../src/input/keyboard');

const press = (code: string) => handlers.get('keydown')!({ code, preventDefault() {} });
const release = (code: string) => handlers.get('keyup')!({ code, preventDefault() {} });

describe('клавіші покупок', () => {
  test('5 і Numpad 5 — запасне життя', () => {
    const out = emptyInput();
    const p1 = new KeyboardInput(LAYOUT_WASD);
    const p2 = new KeyboardInput(LAYOUT_ARROWS);
    press('Digit5');
    p1.read(out);
    expect(out.buy).toBe(BUY_LIFE);
    release('Digit5');
    press('Numpad5');
    p2.read(out);
    expect(out.buy).toBe(BUY_LIFE);
    p1.read(out);
    expect(out.buy).toBe(0);
    release('Numpad5');
  });
});
