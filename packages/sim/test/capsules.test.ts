import { describe, expect, test } from 'vitest';
import { CAPSULES, buildConfig, createGame, emptyInput, step, type Game } from '../src';
import { killEnemy } from '../src/systems/damage';
import { spawnEnemy } from '../src/systems/enemies';
import { startWave } from '../src/systems/waves';
import { secToTicks } from '../src/math';

// Пункт 2-04 (P-14, R157–R164, D-003): капсули в центрі.
const cfg = () => buildConfig({ preset: 'normal', custom: null, waves: 9 });

function atWave(index: number, seed = 1): Game {
  const g = createGame(cfg(), seed);
  startWave(g, index);
  g.state.wave.phase = 'active';
  g.state.wave.timer = 0;
  return g;
}
const alivePickups = (g: Game) => g.state.pickups.filter((p) => p.alive);
const kill = (g: Game, type: 'scout' | 'gunner' = 'gunner') => {
  const i = spawnEnemy(g, type, 10, 10);
  killEnemy(g, g.state.enemies[i]!, i, 0);
};

describe('капсули в центрі', () => {
  test('у першій хвилі деталі падають, як раніше; з другої половина йде у вантаж', () => {
    const g1 = atWave(0);
    kill(g1);
    expect(g1.state.capsule.cargo).toBe(0);
    const g2 = atWave(CAPSULES.fromWave - 1);
    const before = alivePickups(g2).length;
    kill(g2);
    const dropped = alivePickups(g2).length - before;
    expect(g2.state.capsule.cargo).toBeGreaterThan(0);
    expect(dropped + g2.state.capsule.cargo).toBeCloseTo(dropped / (1 - CAPSULES.share), 0);
  });

  test('у хвилі-передиху у вантаж іде все', () => {
    const g = atWave(CAPSULES.fullShareWave - 1);
    const before = alivePickups(g).length;
    kill(g);
    expect(alivePickups(g).length).toBe(before);
    expect(g.state.capsule.cargo).toBeGreaterThan(0);
  });

  test('капсула попереджає тінню, падає в точку карти й несе весь вантаж', () => {
    const g = atWave(1);
    g.state.capsule.cargo = 9;
    const inp = [emptyInput()];
    const until = secToTicks(CAPSULES.firstAt);
    while (g.state.wave.timer < until) step(g, inp);
    const c = g.state.capsule;
    expect(c.warn).toBeGreaterThan(0);
    const pts = CAPSULES.points.station;
    expect(pts.some(([x, y]) => x === c.x && y === c.y)).toBe(true);
    // Гравець стріляє сам, тож вантаж ще росте; капсула забирає весь, що є в мить падіння.
    while (c.warn > 1) step(g, inp);
    const load = Math.floor(c.cargo);
    const before = alivePickups(g).filter((p) => p.capsule).length;
    step(g, inp);
    expect(load).toBeGreaterThanOrEqual(9);
    expect(alivePickups(g).filter((p) => p.capsule).length - before).toBe(load);
    expect(g.state.capsule.cargo).toBeLessThan(1);
  });

  test('мало вантажу — капсула не летить', () => {
    const g = atWave(1);
    const inp = [emptyInput()];
    while (g.state.wave.timer < secToTicks(CAPSULES.firstAt) + 1) {
      g.state.capsule.cargo = CAPSULES.minCargo - 1;
      step(g, inp);
    }
    expect(g.state.capsule.warn).toBe(0);
  });

  test('непідібрані деталі з капсули повертаються у вантаж', () => {
    const g = atWave(1);
    g.state.capsule.cargo = 5;
    const inp = [emptyInput()];
    g.state.players[0]!.x = -14; // далеко від центру
    while (g.state.wave.timer < secToTicks(CAPSULES.firstAt + CAPSULES.warn) + 2) step(g, inp);
    expect(g.state.capsule.cargo).toBeLessThan(1);
    for (let i = 0; i < secToTicks(CAPSULES.partsLife) + 2; i++) {
      g.state.players[0]!.x = -14;
      step(g, inp);
    }
    expect(g.state.capsule.cargo).toBeGreaterThanOrEqual(5);
  });

  test('наприкінці хвилі залишок приходить із множником unclaimedMul', () => {
    const g = atWave(1);
    g.state.capsule.cargo = 10;
    g.state.wave.nextGroup = 99;
    const p0 = g.state.players[0]!;
    const parts0 = p0.parts;
    const inp = [emptyInput()];
    for (let i = 0; i < 600 && g.state.wave.phase !== 'pause'; i++) step(g, inp);
    expect(p0.parts - parts0).toBe(Math.floor(10 * CAPSULES.unclaimedMul));
    expect(g.state.capsule.cargo).toBe(0);
  });

  test('у бою з головним босом падає ремонтна капсула й лікує', () => {
    const coreWave = cfg().waves.findIndex((w) => w.boss === 'core');
    const g = atWave(coreWave);
    const p = g.state.players[0]!;
    const inp = [emptyInput()];
    const limit = secToTicks(CAPSULES.repair.every + CAPSULES.warn) + 5;
    while (g.state.capsule.repair === 0 && g.state.wave.timer < limit) {
      p.hp = p.maxHp; // бос не має звалити бійця, поки чекаємо
      step(g, inp);
    }
    expect(g.state.capsule.repair).toBeGreaterThan(0);
    p.hp = 10;
    p.x = g.state.capsule.x;
    p.y = g.state.capsule.y;
    step(g, inp);
    expect(p.hp).toBeGreaterThanOrEqual(10 + CAPSULES.repair.heal - 1);
    expect(g.state.capsule.repair).toBe(0);
  });
});
