import { describe, expect, it } from 'vitest';
import type { PlayerInput } from '@horizon/sim/protocol';
import { InputThrottle, inputSignature } from '../src/inputThrottle';

const input = (over: Partial<PlayerInput> = {}): PlayerInput => ({
  move: { x: 0, y: 0 },
  ability: false,
  dash: false,
  buy: 0,
  ...over,
});

/** Програє такти 30 Гц і повертає номери тактів, на яких пакет пішов. */
function run(t: InputThrottle, sigs: number[]): number[] {
  const sent: number[] = [];
  sigs.forEach((s, i) => t.shouldSend(s) && sent.push(i));
  return sent;
}

describe('частота відправки вводу (п. 74)', () => {
  it('незмінний ввід: одразу, ще двічі, далі кожен третій такт (10 Гц)', () => {
    const t = new InputThrottle();
    const sent = run(t, new Array<number>(33).fill(inputSignature(input())));
    // Перший пакет — «зміна» відносно нічого: такти 0, 1, 2; далі 5, 8, 11, …
    expect(sent.slice(0, 6)).toEqual([0, 1, 2, 5, 8, 11]);
    // За секунду спокою після розгону — рівно 10 пакетів.
    expect(sent.filter((i) => i >= 3)).toHaveLength(10);
  });

  it('зміна йде одразу й ще двічі поспіль', () => {
    const t = new InputThrottle();
    const idle = inputSignature(input());
    const move = inputSignature(input({ move: { x: 1, y: 0 } }));
    const sigs = [...new Array<number>(10).fill(idle), ...new Array<number>(9).fill(move)];
    const sent = run(t, sigs).filter((i) => i >= 10);
    expect(sent).toEqual([10, 11, 12, 15, 18]);
  });

  it('ввід, що змінюється щотакту, йде щотакту (30 Гц)', () => {
    const t = new InputThrottle();
    const sigs = Array.from({ length: 30 }, (_, i) =>
      inputSignature(input({ move: { x: i / 30, y: 0 } })),
    );
    expect(run(t, sigs)).toHaveLength(30);
  });

  it('коротка зміна посеред повторів не губиться', () => {
    const t = new InputThrottle();
    const idle = inputSignature(input());
    const dash = inputSignature(input({ dash: true }));
    run(t, new Array<number>(10).fill(idle));
    expect(t.shouldSend(dash)).toBe(true);
    // Ривок відпущено вже наступного такту — це знову зміна, і вона теж іде одразу.
    expect(t.shouldSend(idle)).toBe(true);
    expect(t.shouldSend(idle)).toBe(true);
    expect(t.shouldSend(idle)).toBe(true);
    expect(t.shouldSend(idle)).toBe(false);
  });

  it('відбиток розрізняє рух, кнопки й покупку, але не тремтіння пальця', () => {
    const base = inputSignature(input({ move: { x: 0.5, y: -0.5 } }));
    expect(inputSignature(input({ move: { x: 0.505, y: -0.495 } }))).toBe(base);
    expect(inputSignature(input({ move: { x: 0.55, y: -0.5 } }))).not.toBe(base);
    expect(inputSignature(input({ move: { x: 0.5, y: -0.45 } }))).not.toBe(base);
    const zero = inputSignature(input());
    const all = [
      zero,
      inputSignature(input({ ability: true })),
      inputSignature(input({ dash: true })),
      inputSignature(input({ buy: 1 })),
      inputSignature(input({ buy: 2 })),
    ];
    expect(new Set(all).size).toBe(all.length);
  });
});
