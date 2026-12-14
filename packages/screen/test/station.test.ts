import { describe, expect, test } from 'vitest';
import {
  BESTIARY,
  CREW,
  WEEKLY,
  bestiaryTier,
  crewLevel,
  issueWeek,
  matchXp,
  weekOf,
  xpForLevel,
} from '../src/meta/station';
import {
  emptyProgress,
  normalizeProgress,
  recordMatch,
  type MatchContext,
} from '../src/meta/progress';

// Пункти 2-07 (P-03, R188–R195), 2-08 (P-04, R198–R199), 2-10 (P-09, R204–R208).
const pl = (classId = 'assault', o: Record<string, number> = {}) => ({
  classId: classId as 'assault',
  kills: 10,
  parts: 100,
  revives: 0,
  downs: 0,
  damageDealt: 0,
  damageTaken: 0,
  awards: [],
  partsLeft: 0,
  ...o,
});
const sum = (o: Record<string, unknown> = {}) => ({
  won: false,
  wave: 5,
  waves: 9,
  seconds: 300,
  players: [pl()],
  beatCore: false,
  endless: false,
  map: 'station',
  modifiers: [] as string[],
  enemies: {
    scout: { seen: 30, kills: 25, weakKills: 0 },
    shell: { seen: 2, kills: 2, weakKills: 2 },
  },
  ...o,
});
const ctx = (o: Partial<MatchContext> = {}): MatchContext => ({
  preset: 'normal',
  foremanWave: 3,
  day: 20500,
  ...o,
});

describe('рівень екіпажу (R188–R195)', () => {
  test('досвід на рівень росте до стелі, далі сталий', () => {
    expect(xpForLevel(1)).toBe(CREW.xpPerLevel.base);
    expect(xpForLevel(2)).toBe(CREW.xpPerLevel.base + CREW.xpPerLevel.step);
    expect(xpForLevel(CREW.xpPerLevel.capFromLevel)).toBe(CREW.xpPerLevel.cap);
    expect(xpForLevel(80)).toBe(CREW.xpPerLevel.cap);
    expect(crewLevel(0)).toEqual({ level: 1, into: 0, need: 60 });
    expect(crewLevel(60).level).toBe(2);
  });

  test("програний матч до п'ятої хвилі дає перший рівень (R190); пресет не впливає (R192)", () => {
    const s = sum({ wave: 5 });
    const a = matchXp(s, ctx(), {});
    expect(a).toBeGreaterThanOrEqual(xpForLevel(1));
    expect(matchXp(s, ctx({ preset: 'easy' }), {})).toBe(a);
  });

  test('перемога з усім іде до стелі за матч', () => {
    const s = sum({
      won: true,
      beatCore: true,
      wave: 9,
      players: [pl('assault', { partsLeft: 9999 })],
    });
    const big = matchXp(s, ctx({ threat: 20 }), {
      contractDone: true,
      weekly: 3,
      weeklyAll: true,
      tiers: [3, 3, 3],
      stars: 10,
      firstThreat: true,
    });
    expect(big).toBe(CREW.xpPerMatch.cap);
  });

  test('recordMatch нараховує досвід і повідомляє про новий рівень із нагородою', () => {
    const p = emptyProgress();
    const o = recordMatch(p, sum(), ctx());
    expect(p.crew.xp).toBe(o.crewXp);
    expect(o.crewXp).toBeGreaterThan(0);
    expect(o.levelUps).toEqual([2]);
    expect(o.rewards[0]).toMatch(/Станція/);
  });

  test('старі збереження отримують досвід за минулі матчі один раз', () => {
    const p = emptyProgress();
    p.records.matches = 10;
    p.records.wins = 2;
    p.crew.retro = false;
    const n = normalizeProgress(JSON.parse(JSON.stringify(p)));
    expect(n.crew.retro).toBe(true);
    expect(n.crew.xp).toBe(
      10 * CREW.xpPerMatch.base + 2 * (CREW.xpPerMatch.boss + CREW.xpPerMatch.win),
    );
    expect(normalizeProgress(JSON.parse(JSON.stringify(n))).crew.xp).toBe(n.crew.xp);
  });
});

describe('бестіарій (R198–R199)', () => {
  test('ступені рахуються з вбивств; удар у слабке місце — за три', () => {
    expect(bestiaryTier('scout', { seen: 0, kills: 0, weak: 0 })).toBe(0);
    expect(bestiaryTier('scout', { seen: 1, kills: 0, weak: 0 })).toBe(1);
    expect(bestiaryTier('scout', { seen: 200, kills: 99, weak: 0 })).toBe(1);
    expect(bestiaryTier('scout', { seen: 200, kills: 100, weak: 0 })).toBe(2);
    expect(bestiaryTier('shell', { seen: 9, kills: 3, weak: 3 })).toBe(2); // 3 + 3 × 2 = 9 ≥ 8
    expect(Object.keys(BESTIARY.tiers)).toHaveLength(12);
  });

  test('матч оновлює картки карти й повідомляє про нові ступені', () => {
    const p = emptyProgress();
    const o = recordMatch(p, sum(), ctx());
    expect(p.bestiary['station/scout']).toEqual({ seen: 30, kills: 25, weak: 0 });
    expect(p.bestiary['station/shell']).toEqual({ seen: 2, kills: 2, weak: 2 });
    expect(o.bestiaryUps.sort()).toEqual(['station/scout/1', 'station/shell/1'].sort());
  });
});

describe('контракти тижня й зіграні дні (R204–R208)', () => {
  test('тиждень починається в понеділок', () => {
    // День 0 (01.01.1970) — четвер, тож день 20500 — понеділок, 20499 — неділя.
    expect(weekOf(20500)).toBe(weekOf(20499) + 1);
    expect(weekOf(20506)).toBe(weekOf(20500));
    expect(weekOf(20507)).toBe(weekOf(20500) + 1);
  });

  test('щотижня по одному контракту з кожної категорії; той самий тиждень — той самий набір', () => {
    const p = emptyProgress();
    issueWeek(p, 20501, 2);
    const cats = p.contracts.list.map((e) => WEEKLY.find((w) => w.id === e.id)!.category);
    expect(new Set(cats).size).toBe(3);
    const q = emptyProgress();
    issueWeek(q, 20503, 2);
    expect(q.contracts.list.map((e) => e.id)).toEqual(p.contracts.list.map((e) => e.id));
  });

  test('одинакові не видається контракт «не для одинака»', () => {
    for (let d = 20000; d < 21000; d += 7) {
      const p = emptyProgress();
      issueWeek(p, d, 1);
      for (const e of p.contracts.list) expect(WEEKLY.find((w) => w.id === e.id)!.solo).toBe(true);
    }
  });

  test('нічого не згоряє: невиконане переходить в архів і закривається пізніше', () => {
    const p = emptyProgress();
    issueWeek(p, 20501, 2);
    const first = p.contracts.list.map((e) => e.id);
    issueWeek(p, 20508, 2);
    expect(p.contracts.list.length).toBe(6);
    expect(p.contracts.list.filter((e) => first.includes(e.id)).length).toBeGreaterThanOrEqual(3);
  });

  test('зіграні дні не зменшуються після перерви', () => {
    const p = emptyProgress();
    recordMatch(p, sum(), ctx({ day: 20500 }));
    recordMatch(p, sum(), ctx({ day: 20500 }));
    recordMatch(p, sum(), ctx({ day: 20510 }));
    expect(p.contracts.daysPlayed).toBe(2);
  });

  test('поступ іде за всі матчі від видачі; виконаний контракт дає досвід', () => {
    const p = emptyProgress();
    issueWeek(p, 20501, 2);
    p.contracts.list = [{ id: 'W_SWEEP', week: weekOf(20501), progress: 590, done: false }];
    const o = recordMatch(p, sum(), ctx({ day: 20502 }));
    expect(p.contracts.list.find((e) => e.id === 'W_SWEEP')!.done).toBe(true);
    expect(o.weeklyDone).toContain('W_SWEEP');
  });
});
