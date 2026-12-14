import { describe, expect, test } from 'vitest';
import { STAGES, stationStageOpen, pickStage, stationCalm } from '../src/meta/stages';
import { emptyProgress } from '../src/meta/progress';

// Пункт 3-01 (R214, D-004): стадії станції відкриває рівень екіпажу; лише вигляд.
describe('стадії станції', () => {
  test('пороги — рівні екіпажу 2, 4, 7, 11, 16 (D-004)', () => {
    expect(STAGES.station.levels).toEqual([0, 2, 4, 7, 11, 16]);
    const p = emptyProgress();
    const at = (level: number) => {
      p.crew.level = level;
      return stationStageOpen(p);
    };
    expect(at(1)).toBe(0);
    expect(at(2)).toBe(1);
    expect(at(6)).toBe(2);
    expect(at(7)).toBe(3);
    expect(at(15)).toBe(4);
    expect(at(30)).toBe(5);
  });

  test('у лобі можна вибрати будь-яку відкриту стадію, але не закриту', () => {
    expect(pickStage(3, undefined)).toBe(3);
    expect(pickStage(3, 1)).toBe(1);
    expect(pickStage(3, 0)).toBe(0);
    expect(pickStage(3, 5)).toBe(3);
    expect(pickStage(3, -2)).toBe(3);
  });

  test('рівне світло — лише в лобі й у паузах; хвиля й темрява боса — тривога', () => {
    expect(stationCalm(null, 0)).toBe(true);
    expect(stationCalm({ phase: 'pause' }, 0)).toBe(true);
    expect(stationCalm({ phase: 'active' }, 0)).toBe(false);
    expect(stationCalm({ phase: 'vacuum' }, 0)).toBe(false);
    expect(stationCalm({ phase: 'pause' }, 0.5)).toBe(false);
  });

  test('бюджет стадії — один виклик малювання й 3 тис. трикутників', () => {
    expect(STAGES.budget).toEqual({ drawCalls: 1, triangles: 3000 });
  });
});
