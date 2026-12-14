import { describe, expect, test } from 'vitest';
import { buildConfig, createGame, emptyInput, type Game } from '@horizon/sim';
import { BotSource, PhoneSource, type SourceContext } from '../src/input/sources';
import type { Slot } from '../src/net/lobby';

// Пункт 2-15: джерела вводу винесено з main.ts — поведінка та сама.
function ctx(game: Game | null, over: Partial<SourceContext> = {}): SourceContext {
  return {
    game: () => game,
    rally: () => null,
    botControlled: () => false,
    now: () => 0,
    forceAbility: () => false,
    ...over,
  };
}
const slot = (index: number): Slot =>
  ({
    index,
    kind: 'phone',
    input: { ...emptyInput(), move: { x: 0.25, y: -0.5 }, dash: true, buy: 2 },
  }) as unknown as Slot;

describe('джерела вводу матчу', () => {
  const game = () =>
    createGame(buildConfig({ preset: 'normal', custom: null, waves: 9 }), 1, [
      { classId: 'assault' },
      { classId: 'medic' },
    ]);

  test('телефон на зв’язку — ввід пульта як є', () => {
    const out = emptyInput();
    new PhoneSource(slot(0), ctx(game())).read(out);
    expect(out.move).toEqual({ x: 0.25, y: -0.5 });
    expect(out.dash).toBe(true);
    expect(out.buy).toBe(2);
  });

  test('телефон без зв’язку — веде бот, а не застиглий ввід', () => {
    const g = game();
    const out = emptyInput();
    new PhoneSource(slot(1), ctx(g, { botControlled: () => true })).read(out);
    expect(out.buy).not.toBe(2);
  });

  test('без матчу бот нічого не пише', () => {
    const out = emptyInput();
    out.move.x = 0.7;
    new BotSource(0, ctx(null)).read(out);
    expect(out.move.x).toBe(0.7);
  });

  test('«Сюди!»: бот іде до того, хто кличе, поки заклик чинний', () => {
    const g = game();
    const caller = g.state.players[0]!;
    caller.x = 15;
    caller.y = 0;
    const me = g.state.players[1]!;
    me.x = 0;
    me.y = 0;
    const out = emptyInput();
    new BotSource(1, ctx(g, { rally: () => ({ slot: 0, until: 100 }), now: () => 50 })).read(out);
    expect(out.move.x).toBeGreaterThan(0);
  });
});
