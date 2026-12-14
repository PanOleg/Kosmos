import { describe, expect, test } from 'vitest';
import { createGame, step, emptyInput, buildConfig } from '../src';
import { damageEnemy } from '../src/systems/damage';
import { spawnEnemy } from '../src/systems/enemies';
import { matchSummary } from '../src/systems/summary';

// Пункт 2-08 (P-04, R198): облік ворогів за типом для бестіарію й контрактів тижня.
describe('облік ворогів за типом', () => {
  test('поява, знешкодження й удар у слабке місце рахуються; підсумок віддає лише ненульові', () => {
    const g = createGame(buildConfig({ preset: 'normal', custom: null, waves: 9 }), 1);
    const a = spawnEnemy(g, 'shell', 5, 5);
    const b = spawnEnemy(g, 'scout', -5, 5);
    expect(g.state.tally.shell.seen).toBe(1);
    damageEnemy(g, g.state.enemies[a]!, a, 9999, 1, 0, 0, 0, true);
    damageEnemy(g, g.state.enemies[b]!, b, 9999, 1, 0, 0, 0);
    expect(g.state.tally.shell).toEqual({ seen: 1, kills: 1, weakKills: 1 });
    expect(g.state.tally.scout).toEqual({ seen: 1, kills: 1, weakKills: 0 });
    const s = matchSummary(g);
    expect(s.enemies.shell).toEqual({ seen: 1, kills: 1, weakKills: 1 });
    expect(s.enemies.gunner).toBeUndefined();
  });

  test('у звичайному матчі хвилі наповнюють облік', () => {
    const g = createGame(buildConfig({ preset: 'normal', custom: null, waves: 9 }), 3);
    const inp = [emptyInput()];
    for (let i = 0; i < 60 * 40; i++) step(g, inp);
    const seen = Object.values(g.state.tally).reduce((n, t) => n + t.seen, 0);
    expect(seen).toBeGreaterThan(0);
  });
});
