import { describe, expect, test } from 'vitest';
import { buildConfig, createGame, spawnEnemy, FOREMAN, ENEMIES, type PresetId } from '../src/index';
import { killEnemy } from '../src/systems/damage';
import { incomeMul, partsBeforeCore } from '../src/economy';

// Пункт 1.1-08: вирівнювання доходу (R131) і стеля деталей зі Скаутів Прораба (R132, I-06).
const team = (n: number) =>
  (['assault', 'medic', 'engineer', 'tech'] as const).slice(0, n).map((c) => ({ classId: c }));
const cfg = (preset: PresetId, modifiers: ('rich' | 'drones')[] = []) =>
  buildConfig({ preset, custom: null, waves: 9, modifiers });

describe('вирівнювання доходу', () => {
  test('гра ставить множник деталей так, щоб дохід до Ядра дорівнював «Нормально»', () => {
    for (const preset of ['easy', 'hard'] as const)
      for (const n of [1, 2, 3, 4]) {
        const g = createGame(cfg(preset), 1, team(n));
        const got = partsBeforeCore(g.config.mods, g.config.waves, n) * g.config.rules.partsMul;
        const want = partsBeforeCore(cfg('normal').mods, g.config.waves, n);
        expect(got / want, `${preset}, ${n}`).toBeCloseTo(1, 6);
      }
  });

  test('на «Нормально» множник — рівно 1; «Улов ×2» подвоює вирівняний', () => {
    expect(createGame(cfg('normal'), 1, team(3)).config.rules.partsMul).toBe(1);
    const easy = createGame(cfg('easy'), 1, team(2)).config.rules.partsMul;
    expect(createGame(cfg('easy', ['rich']), 1, team(2)).config.rules.partsMul).toBeCloseTo(
      easy * 2,
      9,
    );
  });

  test('вирівнювання рахує ті хвилі, що в матчі (режим «лише дрони»)', () => {
    const c = cfg('hard', ['drones']);
    expect(incomeMul(c.mods, c.waves, 2)).toBeCloseTo(
      partsBeforeCore(cfg('normal').mods, c.waves, 2) / partsBeforeCore(c.mods, c.waves, 2),
      9,
    );
  });

  test('конфіг, переданий у createGame, не змінюється (другий екран бере той самий)', () => {
    const c = cfg('easy');
    createGame(c, 1, team(2));
    expect(c.rules.partsMul).toBe(1);
  });
});

describe('стеля деталей зі Скаутів Прораба (I-06)', () => {
  function dropped(summoned: boolean, kills: number) {
    const g = createGame(cfg('normal'), 1, team(1));
    const before = g.state.partsCarry;
    for (let k = 0; k < kills; k++) {
      const i = spawnEnemy(g, 'scout', 0, 3);
      const e = g.state.enemies[i]!;
      e.summoned = summoned;
      killEnemy(g, e, i, 0);
    }
    const onFloor = g.state.pickups.filter((p) => p.alive).length;
    return onFloor + g.state.partsCarry - before;
  }

  test('викликані Скаути дають деталі лише до стелі за хвилю', () => {
    const cap = FOREMAN.scoutPartsCap;
    expect(dropped(true, 100)).toBeCloseTo(cap, 6);
    expect(dropped(true, 3)).toBeCloseTo(3 * ENEMIES.scout.parts, 6);
  });

  test('звичайні Скаути хвилі стелі не мають', () => {
    expect(dropped(false, 40)).toBeCloseTo(40 * ENEMIES.scout.parts, 6);
  });

  test('нова хвиля — стеля знову повна', () => {
    const g = createGame(cfg('normal'), 1, team(1));
    expect(g.state.wave.summonedParts).toBe(0);
  });
});
