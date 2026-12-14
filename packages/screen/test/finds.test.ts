import { describe, expect, test } from 'vitest';
import { FINDS, FindRun, type FindView } from '../src/meta/finds';
import { addAlbum, albumCount } from '../src/meta/finds';
import { ProgressStore, recordMatch } from '../src/meta/progress';

// Пункт 2-12 (R209; аналіз левел-дизайнера, розділ 4): знахідки й схованки — лише шар екрана.
const waves = Array.from({ length: 9 }, (_, i) => ({
  boss: i === 4 ? 'foreman' : i === 8 ? 'core' : undefined,
}));
function view(index: number, phase: string, players: { x: number; y: number }[]): FindView {
  return {
    wave: { index, phase },
    players: players.map((p) => ({ ...p, down: false })),
  };
}

describe('знахідки й схованки', () => {
  test('точки: 9 знахідок і 3 схованки на кожну з чотирьох карт', () => {
    for (const map of ['station', 'desert', 'ice', 'forest']) {
      expect(FINDS.points[map]!.finds.length).toBe(9);
      expect(FINDS.points[map]!.caches.length).toBe(3);
    }
  });

  test('за матч — не більше двох знахідок і однієї схованки, і не перед боями з босами', () => {
    for (let seed = 1; seed < 40; seed++) {
      const r = new FindRun('station', seed, waves, { finds: 0, caches: 0 });
      expect(r.plan.finds.length).toBeLessThanOrEqual(FINDS.perMatch);
      expect(r.plan.cache).not.toBeNull();
      for (const f of r.plan.finds) expect(waves[f.wave]!.boss).toBeUndefined();
      expect(waves[r.plan.cache!.wave]!.boss).toBeUndefined();
    }
  });

  test('той самий сід — той самий план (хост і другий екран бачать одне)', () => {
    const a = new FindRun('desert', 77, waves, { finds: 0, caches: 0 });
    const b = new FindRun('desert', 77, waves, { finds: 0, caches: 0 });
    expect(a.plan).toEqual(b.plan);
  });

  test('знахідка лежить з паузи до кінця своєї хвилі; підбирає той, хто пройшов поруч', () => {
    const r = new FindRun('ice', 5, waves, { finds: 0, caches: 0 });
    const f = r.plan.finds[0]!;
    const pt = FINDS.points.ice!.finds[f.index]!;
    // До паузи — нема.
    if (f.wave > 0) {
      r.update(view(f.wave - 1, 'active', [{ x: pt[0], y: pt[1] }]), 0.1);
      expect(r.found).toEqual([]);
    }
    r.update(view(f.wave, 'pause', [{ x: 0, y: 0 }]), 0.1);
    expect(r.active.some((a) => a.kind === 'find' && a.index === f.index)).toBe(true);
    r.update(view(f.wave, 'active', [{ x: pt[0] + 1, y: pt[1] }]), 0.1);
    expect(r.found).toContainEqual({ kind: 'find', index: f.index });
    expect(r.active.some((a) => a.kind === 'find' && a.index === f.index)).toBe(false);
  });

  test('непідібрана знахідка зникає після своєї хвилі', () => {
    const r = new FindRun('forest', 9, waves, { finds: 0, caches: 0 });
    const f = r.plan.finds[0]!;
    r.update(view(f.wave, 'pause', [{ x: 0, y: 0 }]), 0.1);
    r.update(view(f.wave, 'vacuum', [{ x: 0, y: 0 }]), 0.1);
    expect(r.active.some((a) => a.kind === 'find')).toBe(false);
  });

  test('схованка відчиняється лише в паузі, якщо простояти поруч 1,5 с', () => {
    const r = new FindRun('station', 3, waves, { finds: 0, caches: 0 });
    const c = r.plan.cache!;
    const pt = FINDS.points.station!.caches[c.index]!;
    const near = [{ x: pt[0] + 0.5, y: pt[1] }];
    r.update(view(c.wave, 'active', near), 2);
    expect(r.found.some((x) => x.kind === 'cache')).toBe(false);
    r.update(view(c.wave, 'pause', near), 1);
    expect(r.found.some((x) => x.kind === 'cache')).toBe(false);
    r.update(view(c.wave, 'pause', [{ x: 0, y: 0 }]), 0.1);
    r.update(view(c.wave, 'pause', near), 1);
    expect(r.found.some((x) => x.kind === 'cache')).toBe(false);
    r.update(view(c.wave, 'pause', near), 0.6);
    expect(r.found).toContainEqual({ kind: 'cache', index: c.index });
  });

  test('план віддає перевагу ще не знайденому', () => {
    const r = new FindRun('station', 11, waves, { finds: 0b111111110, caches: 0b110 });
    expect(r.plan.finds.map((f) => f.index)).toContain(0);
    expect(r.plan.cache!.index).toBe(0);
  });

  test('альбом: нове дає досвід, повторне — нічого; схованка відкриває слід у бестіарії', () => {
    const store = new ProgressStore(new Map<string, string>() as unknown as Storage, 't');
    const p = store.load();
    const first = addAlbum(p, 'ice', [
      { kind: 'find', index: 2 },
      { kind: 'cache', index: 1 },
    ]);
    expect(first.fresh).toBe(2);
    expect(albumCount(p, 'ice')).toEqual({ finds: 1, caches: 1 });
    expect(p.bestiary[`ice/${FINDS.cacheTrace[1]}`]!.seen).toBeGreaterThan(0);
    expect(addAlbum(p, 'ice', [{ kind: 'find', index: 2 }]).fresh).toBe(0);
    void recordMatch;
  });
});
