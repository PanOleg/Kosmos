import { describe, expect, test } from 'vitest';
import {
  CLASSES,
  PRESETS,
  THREAT_BEYOND,
  THREAT_HARD_LEVEL,
  THREAT_LEVELS,
  buildConfig,
  threatMods,
  type DifficultyMods,
} from '../src/config';
import { ENEMIES } from '../src/config/enemies';
import { incomeMul, partsBeforeCore } from '../src/economy';

// Пункт 2-06 (P-02, R178–R187, D-010): драбина рівнів загрози.
const FIELDS: (keyof DifficultyMods)[] = [
  'enemyHp',
  'aggression',
  'enemyCount',
  'enemyDamage',
  'droneRate',
  'swarmSize',
  'enemySpeed',
];

describe('рівні загрози', () => {
  test('рівень 0 — «Нормально»; «Важко» — рядок hardPresetLevel (R133)', () => {
    expect(threatMods(0)).toEqual(PRESETS.normal);
    expect(threatMods(THREAT_HARD_LEVEL)).toEqual(PRESETS.hard);
  });

  test('жоден множник із рівнем не спадає; кожен рівень таблиці щось додає (R181)', () => {
    for (let l = 1; l <= 30; l++) {
      const a = threatMods(l - 1);
      const b = threatMods(l);
      for (const f of FIELDS) expect(b[f]).toBeGreaterThanOrEqual(a[f]);
      if (l <= THREAT_LEVELS.length) expect(FIELDS.some((f) => b[f] > a[f])).toBe(true);
    }
  });

  test("понад таблицю здоров'я росте без межі, решта — до стель (R182)", () => {
    const far = threatMods(200);
    expect(far.enemyHp).toBeGreaterThan(5);
    for (const [k, cap] of Object.entries(THREAT_BEYOND.caps))
      expect(far[k as keyof DifficultyMods]).toBeCloseTo(cap, 9);
  });

  test("жодна атака не вбиває бійця з повного здоров'я на будь-якому рівні (R183)", () => {
    const dmg: number[] = [];
    const walk = (v: unknown, key = '') => {
      if (typeof v === 'number' && /damage/i.test(key)) dmg.push(v);
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k);
    };
    walk(ENEMIES);
    const maxDmg = Math.max(...dmg);
    const minHp = Math.min(
      ...Object.entries(CLASSES)
        .filter(([id]) => id !== 'kid')
        .map(([, c]) => c.hp),
    );
    for (const l of [1, 10, 50, 500])
      expect(maxDmg * threatMods(l).enemyDamage).toBeLessThan(minHp);
  });

  test('налаштування з рівнем: пресет і повзунки не діють, дохід до Ядра як на «Нормально» (R179, R184)', () => {
    const c = buildConfig({ preset: 'easy', custom: { enemyHp: 0.5 }, waves: 9, threat: 4 });
    expect(c.mods).toEqual(threatMods(4));
    expect(c.threat).toBe(4);
    for (const n of [1, 2, 4]) {
      const here = partsBeforeCore(c.mods, c.waves, n) * incomeMul(c.mods, c.waves, n);
      expect(here).toBeCloseTo(partsBeforeCore(PRESETS.normal, c.waves, n), 6);
    }
    expect(buildConfig({ preset: 'hard', custom: null, waves: 9 }).threat).toBe(0);
  });
});
