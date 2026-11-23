import { describe, expect, test } from 'vitest';
import {
  createGame,
  step,
  botInput,
  emptyInput,
  UPGRADES,
  UPGRADE_ORDER,
  type ClassId,
  type Player,
} from '../src/index';

/**
 * Боти-напарники без безсмертя (DECISIONS.md, п. 57): четвірка має проходити «Нормально»
 * з босом. Якщо тест упав — бот розучився ухилятись (Камікадзе, зони ракет і кранів) або
 * змінився баланс.
 */
function play(classes: ClassId[], seed: number) {
  const g = createGame(
    undefined,
    seed,
    classes.map((c) => ({ classId: c })),
  );
  const inputs = g.state.players.map(() => emptyInput());
  let ticks = 0;
  while (g.state.phase === 'playing' && ticks < 60 * 60 * 30) {
    for (let i = 0; i < inputs.length; i++) botInput(g, i, inputs[i]!);
    step(g, inputs);
    ticks++;
  }
  return g;
}

/** Частка повного дерева покращень (за ціною), яку гравець купив. */
function treeBought(p: Player): number {
  let spent = 0;
  let total = 0;
  for (const id of UPGRADE_ORDER)
    UPGRADES[id].prices.forEach((price, lvl) => {
      total += price;
      if (lvl < p.upg[id]) spent += price;
    });
  return spent / total;
}

describe('teammate bots', () => {
  test('a bot comes to the rally point when called', () => {
    const run = (rally: { x: number; y: number } | null) => {
      const g = createGame(undefined, 1, [{ classId: 'assault' }]);
      const inputs = [emptyInput()];
      for (let t = 0; t < 300; t++) {
        botInput(g, 0, inputs[0]!, rally);
        step(g, inputs);
      }
      const p = g.state.players[0]!;
      return Math.hypot(p.x - 6, p.y + 5);
    };
    // Точка в реакторній залі, по той бік ядра від старту.
    expect(run({ x: 6, y: -5 })).toBeLessThan(4.5);
    expect(run(null)).toBeGreaterThan(9);
  });

  test.each([1, 2, 3])(
    'a full bot crew wins on normal with a fair, tight economy (seed %i)',
    (seed) => {
      const g = play(['assault', 'engineer', 'medic', 'tech'], seed);
      expect(g.state.phase).toBe('won');
      // Ціль балансу: до кінця матчу куплено близько 60–75% дерева (боти купують найдешевше
      // й лишають решту, тож межі ширші), і ніхто не «з'їдає» всі деталі.
      for (const p of g.state.players) {
        expect(treeBought(p)).toBeGreaterThanOrEqual(0.45);
        expect(treeBought(p)).toBeLessThanOrEqual(0.9);
      }
      const income = g.state.players.map((p) => p.parts + p.stats.partsSpent);
      expect(Math.max(...income) / Math.min(...income)).toBeLessThan(1.5);
    },
    300000,
  );

  test.each(['assault', 'engineer', 'medic', 'tech'] as const)(
    'a lone %s bot wins on normal without buying the whole tree',
    (classId) => {
      const g = play([classId], 1);
      expect(g.state.phase).toBe('won');
      const p = g.state.players[0]!;
      expect(treeBought(p)).toBeGreaterThanOrEqual(0.5);
      expect(treeBought(p)).toBeLessThanOrEqual(0.9);
    },
    300000,
  );
});
