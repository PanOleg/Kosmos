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

// Пункт 3-02 (R215, D-005; відповідь автора на Q-025): зірки карти відкривають її стадії.
import {
  MAP_STAGES,
  mapStars,
  mapStageOpen,
  mapVariantsOpen,
  pickVariant,
} from '../src/meta/stages';
import { MIGRATIONS, SAVE_VERSION } from '../src/meta/migrate';
import { recordMatch } from '../src/meta/progress';
import type { MatchSummary } from '@horizon/sim/protocol';

describe('стадії карт', () => {
  test('зірки: матч 1, перемога ще 2, нова знахідка чи схованка 1; пороги 3, 8, 15', () => {
    expect(MAP_STAGES.stars).toEqual({ match: 1, win: 2, find: 1 });
    expect(MAP_STAGES.thresholds).toEqual([0, 3, 8, 15]);
    const p = emptyProgress();
    p.mapPlays.desert = 2;
    p.records.mapWins.desert = 1;
    p.album.desert = { finds: 0b101, caches: 0b1 };
    expect(mapStars(p, 'desert')).toBe(2 + 2 + 3);
    expect(mapStageOpen(p, 'desert')).toBe(1);
    p.mapPlays.desert = 3;
    expect(mapStageOpen(p, 'desert')).toBe(2);
    expect(mapStageOpen(p, 'ice')).toBe(0);
    // У станції — свої стадії за рівнем екіпажу.
    expect(mapStageOpen(p, 'station')).toBe(0);
  });

  test('зіграний матч додає зірку карті, перемога — ще дві', () => {
    const p = emptyProgress();
    const s = {
      map: 'forest',
      won: true,
      beatCore: true,
      endless: false,
      wave: 9,
      seconds: 600,
      waves: 9,
      modifiers: [],
      players: [
        {
          classId: 'assault',
          kills: 10,
          revives: 0,
          parts: 0,
          downs: 0,
          damageDealt: 0,
          damageTaken: 0,
          awards: [],
        },
      ],
    } as unknown as MatchSummary;
    recordMatch(p, s, { preset: 'normal', foremanWave: 5, day: 20000 });
    expect(p.mapPlays.forest).toBe(1);
    expect(mapStars(p, 'forest')).toBe(3);
    expect(mapStageOpen(p, 'forest')).toBe(1);
  });

  test('варіанти часу доби відкриває стадія; чинний вигляд — завжди', () => {
    expect(mapVariantsOpen('desert', 0)).toEqual([0]);
    expect(mapVariantsOpen('desert', 1)).toEqual([0, 1]);
    expect(mapVariantsOpen('desert', 2)).toEqual([0, 1, 2, 4]);
    expect(mapVariantsOpen('desert', 3)).toEqual([0, 1, 2, 3, 4]);
    expect(mapVariantsOpen('ice', 2)).toEqual([0, 1, 2]);
    expect(mapVariantsOpen('forest', 2)).toEqual([0, 1, 2, 3]);
    // Вибір: -1 — випадково з відкритих (за сідом), закритий — чинний.
    expect(pickVariant([0, 1, 2], 2, 0.1)).toBe(2);
    expect(pickVariant([0, 1], 3, 0.1)).toBe(0);
    expect(pickVariant([0, 1, 2], -1, 0.5)).toBe(1);
  });

  test('міграція 8 → 9: зіграні матчі карт від перемог (нижня межа)', () => {
    expect(SAVE_VERSION).toBe(9);
    const v8 = { v: 8, records: { mapWins: { desert: 2 } } } as Record<string, unknown>;
    const v9 = MIGRATIONS[8]!(v8);
    expect(v9.v).toBe(9);
    expect(v9.mapPlays).toEqual({ desert: 2 });
  });
});
