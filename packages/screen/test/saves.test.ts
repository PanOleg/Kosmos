import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { SAVE_VERSION, checksum, migrate } from '../src/meta/migrate';
import {
  BACKUP_KEYS,
  ProgressStore,
  emptyProgress,
  parseProfileFile,
  profileFile,
  recordMatch,
  PROGRESS_KEY,
  type KeyValue,
} from '../src/meta/progress';

// Пункт 1.1-03; технічний дизайн, розділ 4.3–4.4.
const sample = (name: string) => readFileSync(resolve(__dirname, 'saves', name), 'utf8');

class MemStore implements KeyValue {
  m = new Map<string, string>();
  failWrites = false;
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

const summary = {
  won: false,
  wave: 4,
  waves: 11,
  seconds: 200,
  players: [
    {
      classId: 'assault' as const,
      kills: 10,
      parts: 50,
      revives: 0,
      downs: 0,
      damageDealt: 0,
      damageTaken: 0,
      awards: [],
    },
  ],
  beatCore: false,
  endless: false,
  map: 'station',
  modifiers: [],
};
const ctx = { preset: 'normal', foremanWave: 0, day: 20430 };

describe('міграції', () => {
  test('зразок версії 1 переходить у поточну без втрат', () => {
    const r = migrate(JSON.parse(sample('v1.json')));
    expect(r).not.toBe('newer');
    if (r === 'newer' || !r) throw new Error('міграція не вдалась');
    expect(r.from).toBe(1);
    expect(r.doc.v).toBe(SAVE_VERSION);
    const d = r.doc as unknown as ReturnType<typeof emptyProgress>;
    expect(d.records.matches).toBe(14);
    expect(d.records.classRevives.medic).toBe(31);
    expect(Object.keys(d.achievements)).toHaveLength(10);
    expect(d.board[0]!.wave).toBe(22);
    expect(d.contractDay).toBe(20425);
    expect(d.streak).toBe(2);
  });

  test('новіша версія — «newer», не чіпаємо', () => {
    expect(migrate({ v: SAVE_VERSION + 1, records: {} })).toBe('newer');
  });

  test('сміття — null', () => {
    expect(migrate(null)).toBeNull();
    expect(migrate({ v: 'x' })).toBeNull();
    expect(migrate([1, 2])).toBeNull();
  });
});

describe('ProgressStore', () => {
  test('старий запис версії 1: читається, а перед першим записом іде в резервну копію', () => {
    const s = new MemStore();
    s.setItem(PROGRESS_KEY, sample('v1.json'));
    const ps = new ProgressStore(s, 'test-build');
    const p = ps.load();
    expect(p.records.matches).toBe(14);
    expect(ps.migratedFrom).toBe(1);
    recordMatch(p, summary, ctx);
    expect(ps.save(p)).toBe(true);
    expect(JSON.parse(s.getItem(BACKUP_KEYS[0])!).v).toBe(1);
    const saved = JSON.parse(s.getItem(PROGRESS_KEY)!);
    expect(saved.v).toBe(SAVE_VERSION);
    expect(saved.build).toBe('test-build');
    expect(saved.sum).toBe(checksum(saved));
    expect(new ProgressStore(s, 'x').load().records.matches).toBe(15);
    expect(s.getItem(`${PROGRESS_KEY}-new`)).toBeNull();
  });

  test('зіпсований основний запис — береться резервна копія, і про це є пояснення', () => {
    const s = new MemStore();
    const ps = new ProgressStore(s, 'b');
    const p = ps.load();
    recordMatch(p, summary, ctx);
    ps.save(p);
    // Імпорт робить копію поточного — це й буде запасний варіант.
    ps.backupCurrent();
    s.setItem(PROGRESS_KEY, '{oops');
    const again = new ProgressStore(s, 'b');
    expect(again.load().records.matches).toBe(1);
    expect(again.source).toBe('backup');
  });

  test('невірна контрольна сума — запис не довіряємо', () => {
    const s = new MemStore();
    const ps = new ProgressStore(s, 'b');
    const p = ps.load();
    recordMatch(p, summary, ctx);
    ps.save(p);
    const doc = JSON.parse(s.getItem(PROGRESS_KEY)!);
    doc.records.matches = 999;
    s.setItem(PROGRESS_KEY, JSON.stringify(doc));
    expect(new ProgressStore(s, 'b').load().records.matches).toBe(0);
  });

  test('запис новішої версії гри: граємо з порожнім у пам’яті й нічого не перезаписуємо', () => {
    const s = new MemStore();
    const newer = JSON.stringify({ v: SAVE_VERSION + 1, records: { matches: 50 } });
    s.setItem(PROGRESS_KEY, newer);
    const ps = new ProgressStore(s, 'b');
    const p = ps.load();
    expect(ps.newer).toBe(true);
    expect(p.records.matches).toBe(0);
    recordMatch(p, summary, ctx);
    ps.save(p);
    expect(s.getItem(PROGRESS_KEY)).toBe(newer);
  });

  test('невідомі поля новішої збірки не губляться при записі', () => {
    const s = new MemStore();
    const ps = new ProgressStore(s, 'b');
    const p = ps.load() as ReturnType<typeof emptyProgress> & { future?: unknown };
    p.future = { x: 1 };
    ps.save(p);
    const back = new ProgressStore(s, 'b').load() as typeof p;
    expect(back.future).toEqual({ x: 1 });
  });

  test('помилка запису — save повертає false, не кидає', () => {
    const s = new MemStore();
    const ps = new ProgressStore(s, 'b');
    const p = ps.load();
    s.failWrites = true;
    expect(ps.save(p)).toBe(false);
  });

  test('резервних копій — не більше двох', () => {
    const s = new MemStore();
    const ps = new ProgressStore(s, 'b');
    const p = ps.load();
    for (let i = 0; i < 4; i++) {
      p.records.matches = i;
      ps.save(p);
      ps.backupCurrent();
    }
    expect(BACKUP_KEYS).toHaveLength(2);
    expect(JSON.parse(s.getItem(BACKUP_KEYS[0])!).records.matches).toBe(3);
    expect(JSON.parse(s.getItem(BACKUP_KEYS[1])!).records.matches).toBe(2);
  });

  test('«Стерти профіль» прибирає основний запис і копії', () => {
    const s = new MemStore();
    const ps = new ProgressStore(s, 'b');
    const p = ps.load();
    recordMatch(p, summary, ctx);
    ps.save(p);
    ps.backupCurrent();
    ps.erase();
    expect([...s.m.keys()].filter((k) => k.startsWith(PROGRESS_KEY))).toEqual([]);
    expect(new ProgressStore(s, 'b').load().records.matches).toBe(0);
  });
});

describe('файл профілю', () => {
  test('експорт → імпорт дає той самий профіль', () => {
    const p = emptyProgress();
    recordMatch(p, summary, ctx);
    const text = profileFile(p, 'b');
    expect(JSON.parse(text).format).toBe('horizon-profile');
    const back = parseProfileFile(text);
    if (typeof back === 'string') throw new Error(back);
    expect(back.records.matches).toBe(1);
  });

  test('імпорт старого файла версії 1 мігрує його', () => {
    const v1 = { format: 'horizon-profile', ...JSON.parse(sample('v1.json')) };
    const back = parseProfileFile(JSON.stringify(v1));
    if (typeof back === 'string') throw new Error(back);
    expect(back.records.matches).toBe(14);
  });

  test('чужий, зіпсований чи новіший файл — відмова з причиною', () => {
    expect(parseProfileFile('не json')).toBe('broken');
    expect(parseProfileFile(JSON.stringify({ v: 2, records: {} }))).toBe('format');
    const p = JSON.parse(profileFile(emptyProgress(), 'b'));
    p.records.matches = 5;
    expect(parseProfileFile(JSON.stringify(p))).toBe('checksum');
    expect(
      parseProfileFile(JSON.stringify({ format: 'horizon-profile', v: SAVE_VERSION + 1 })),
    ).toBe('newer');
  });
});
