import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { MIGRATIONS, SAVE_VERSION, migrate } from '../src/meta/migrate';
import { ProgressStore, emptyProgress, parseProfileFile, profileFile } from '../src/meta/progress';

// Пункт 2-01 (технічний дизайн, розділ 4.2): розділи версії 2 гри, кожен окремою міграцією.
const sample = (name: string) =>
  JSON.parse(readFileSync(resolve(__dirname, 'saves', name), 'utf8')) as Record<string, unknown>;

describe('розділи збереження версії 2 гри', () => {
  test('кожен розділ — окрема міграція: 2→3 загроза, 3→4 екіпаж, 4→5 бестіарій, 5→6 майстерність, 6→7 контракти, 7→8 альбом', () => {
    expect(SAVE_VERSION).toBe(9);
    const v2 = sample('v2.json');
    const v3 = MIGRATIONS[2]!(v2);
    expect(v3.v).toBe(3);
    // Перемога на карті вже була — перший рівень загрози там відкрито.
    expect(v3.threat).toEqual({ station: 1, desert: 1 });
    const v4 = MIGRATIONS[3]!(v3);
    expect(v4.crew).toEqual({ xp: 0, level: 1, retro: false });
    const v5 = MIGRATIONS[4]!(v4);
    expect(v5.bestiary).toEqual({});
    const v6 = MIGRATIONS[5]!(v5);
    expect(v6.mastery).toEqual({});
    expect(v6.kidStickers).toEqual({});
    const v7 = MIGRATIONS[6]!(v6);
    const c = v7.contracts as Record<string, unknown>;
    // Зіграні дні — нижня межа: різні дні досягнень і таблиці, а також дні серії контрактів.
    expect(c.daysPlayed).toBe(10);
    expect(c.streakLegacy).toBe(2);
    expect(c.week).toBe(-1);
    expect(c.list).toEqual([]);
    expect(c.seals).toEqual([]);
    // Старий щоденний контракт лишається поряд із тижневими.
    expect(v7.contractDay).toBe(20425);
    const v8 = MIGRATIONS[7]!(v7);
    expect(v8.v).toBe(8);
    expect(v8.album).toEqual({});
  });

  test('зразки версій 1 і 2 доходять до поточної без втрат', () => {
    for (const f of ['v1.json', 'v2.json']) {
      const r = migrate(sample(f));
      if (r === 'newer' || !r) throw new Error(f);
      expect(r.doc.v).toBe(SAVE_VERSION);
      expect((r.doc.records as { matches: number }).matches).toBe(14);
      expect(r.doc.threat).toEqual({ station: 1, desert: 1 });
    }
  });

  test('порожній профіль має всі розділи; файл профілю їх переносить', () => {
    const p = emptyProgress();
    expect(p.threat).toEqual({});
    expect(p.crew).toEqual({ xp: 0, level: 1, retro: true });
    expect(p.bestiary).toEqual({});
    expect(p.mastery).toEqual({});
    expect(p.kidStickers).toEqual({});
    expect(p.contracts.daysPlayed).toBe(0);
    p.threat.ice = 3;
    p.bestiary['ice/scout'] = { seen: 4, kills: 2, weak: 1 };
    p.mastery['medic/ice'] = 5;
    const back = parseProfileFile(profileFile(p, 'test'));
    if (typeof back === 'string') throw new Error(back);
    expect(back.threat.ice).toBe(3);
    expect(back.bestiary['ice/scout']).toEqual({ seen: 4, kills: 2, weak: 1 });
    expect(back.mastery['medic/ice']).toBe(5);
  });

  test('зіпсовані розділи замінюються типовими, не ламаючи решту', () => {
    const store = new Map<string, string>();
    const bad = {
      ...sample('v2.json'),
      v: 7,
      threat: 'x',
      crew: { xp: 'a' },
      bestiary: [1],
      contracts: null,
    };
    store.set('horizon-progress', JSON.stringify(bad));
    const p = new ProgressStore(
      { getItem: (k) => store.get(k) ?? null, setItem: () => {} },
      't',
    ).load();
    expect(p.records.matches).toBe(14);
    expect(p.threat).toEqual({});
    expect(p.crew).toEqual({ xp: 0, level: 1, retro: true });
    expect(p.bestiary).toEqual({});
    expect(p.contracts.daysPlayed).toBe(0);
  });
});
