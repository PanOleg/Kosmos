import { describe, expect, test } from 'vitest';
import { emptyInput } from '@horizon/sim';
import { PAD, GamepadInput, PadWatcher, readPad, type PadLike } from '../src/input/gamepad';

// Пункт 1.1-23 (P-11, R137, TC-104): геймпад — той самий PlayerInput, що й пульт.
function pad(
  over: Partial<{ axes: number[]; down: number[]; index: number; connected: boolean }> = {},
): PadLike {
  const buttons = Array.from({ length: 17 }, (_, i) => ({
    pressed: (over.down ?? []).includes(i),
  }));
  return {
    index: over.index ?? 0,
    connected: over.connected ?? true,
    mapping: 'standard',
    axes: over.axes ?? [0, 0, 0, 0],
    buttons,
  };
}

describe('геймпад: розкладка', () => {
  test('лівий стік — рух; вгору стіка — північ (+y)', () => {
    const out = emptyInput();
    readPad(pad({ axes: [0, -1, 0, 0] }), out);
    expect(out.move.x).toBe(0);
    expect(out.move.y).toBeCloseTo(1, 5);
    // Після мертвої зони 0,2 відхилення 0,6 дає половину ходу.
    readPad(pad({ axes: [0.6, 0, 0, 0] }), out);
    expect(out.move.x).toBeCloseTo(0.5, 5);
  });

  test('мертва зона: дрейф стіка не рухає героя', () => {
    const out = emptyInput();
    readPad(pad({ axes: [0.12, -0.1, 0, 0] }), out);
    expect(out.move.x).toBe(0);
    expect(out.move.y).toBe(0);
  });

  test('довжина руху не більша за 1, як у пульта', () => {
    const out = emptyInput();
    readPad(pad({ axes: [1, 1, 0, 0] }), out);
    expect(Math.hypot(out.move.x, out.move.y)).toBeLessThanOrEqual(1 + 1e-9);
  });

  test('хрестовина теж рухає', () => {
    const out = emptyInput();
    readPad(pad({ down: [PAD.up, PAD.left] }), out);
    expect(out.move.y).toBeGreaterThan(0);
    expect(out.move.x).toBeLessThan(0);
  });

  test("A — здібність, B — ривок, X/Y/LB/LT/Back — п'ять покупок", () => {
    const out = emptyInput();
    readPad(pad({ down: [PAD.a] }), out);
    expect(out.ability).toBe(true);
    expect(out.dash).toBe(false);
    readPad(pad({ down: [PAD.b] }), out);
    expect(out.dash).toBe(true);
    expect(out.ability).toBe(false);
    const buys = [PAD.x, PAD.y, PAD.lb, PAD.lt, PAD.back];
    buys.forEach((b, i) => {
      readPad(pad({ down: [b] }), out);
      expect(out.buy).toBe(i + 1);
    });
  });
});

describe("геймпад: від'єднання", () => {
  test('без геймпада героя веде запасне джерело (бот), після повернення — знову гравець', () => {
    let pads: (PadLike | null)[] = [pad({ axes: [1, 0, 0, 0] })];
    let botCalls = 0;
    const src = new GamepadInput(
      0,
      {
        read: (o) => {
          botCalls++;
          o.move.x = -1;
        },
      },
      () => pads,
    );
    const out = emptyInput();
    src.read(out);
    expect(out.move.x).toBe(1);
    pads = [null];
    src.read(out);
    expect(botCalls).toBe(1);
    expect(out.move.x).toBe(-1);
    pads = [pad({ axes: [1, 0, 0, 0], connected: true })];
    src.read(out);
    expect(out.move.x).toBe(1);
  });
});

describe('геймпад: натискання в лобі', () => {
  test('натискання — лише фронт: утримана кнопка не повторюється', () => {
    const w = new PadWatcher();
    expect(w.poll([pad({ down: [PAD.a] })])).toEqual([{ index: 0, button: PAD.a }]);
    expect(w.poll([pad({ down: [PAD.a] })])).toEqual([]);
    expect(w.poll([pad()])).toEqual([]);
    expect(w.poll([pad({ down: [PAD.a] })])).toEqual([{ index: 0, button: PAD.a }]);
  });

  test('кілька геймпадів — окремо', () => {
    const w = new PadWatcher();
    const ev = w.poll([
      pad({ index: 0, down: [PAD.start] }),
      null,
      pad({ index: 2, down: [PAD.a] }),
    ]);
    expect(ev).toEqual([
      { index: 0, button: PAD.start },
      { index: 2, button: PAD.a },
    ]);
  });
});
