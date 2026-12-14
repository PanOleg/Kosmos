/**
 * Знахідки й схованки на картах (пункт 2-12, R209; аналіз левел-дизайнера, розділ 4).
 *
 * Живуть лише в шарі екрана: читають позиції гравців і стан хвилі зі стану гри, а місця й
 * паузи вибирають власним генератором від сіду матчу. `state.rng` і симуляцію не чіпають,
 * тож заміри балансу, повтори й другий екран від них не залежать. Дають картку в альбомі карти,
 * досвід екіпажу й (схованка) слід ворога в бестіарії; не дають деталей, здоров'я чи сили.
 */
import type { Progress } from './progress';

type Pt = readonly [number, number];

export const FINDS = {
  /** Блиск і дзвіночок — ближче ніж за стільки метрів. */
  revealRadius: 8,
  /** Радіус підбирання — той самий, що в деталей (`pickupRadius`). */
  pickupRadius: 1.5,
  /** Схованку відчиняє той, хто простояв поруч стільки секунд у паузі. */
  cacheStand: 1.5,
  cacheRadius: 1.5,
  /** За матч — не більше стількох знахідок і одна схованка. */
  perMatch: 2,
  /** Досвід екіпажу за нову знахідку чи схованку — як за пройдену хвилю (`perWave`). */
  xpNew: 10,
  /** Слід якого ворога відкриває схованка з цим номером: ті, що приходять пізно. */
  cacheTrace: ['shell', 'sniper', 'swarm'] as const,
  /** Точки (аналіз левел-дизайнера, 4.4): 9 знахідок і 3 схованки на карту. */
  points: {
    station: {
      finds: [
        [12, 23],
        [-11, 16.5],
        [19, 3.5],
        [17, -10],
        [10, -15.5],
        [-2.5, -14.5],
        [-24, 12],
        [-24, -12],
        [-19, -9],
      ],
      caches: [
        [-13, 22],
        [26, 5],
        [-9, -24],
      ],
    },
    desert: {
      finds: [
        [-11, 21],
        [11.5, 24],
        [18, 4.5],
        [16, -8.5],
        [0, -13.3],
        [-6, -24],
        [11, -24.5],
        [-19, -16],
        [-19, 4],
      ],
      caches: [
        [-5, 25.5],
        [26, -8],
        [-25, 9],
      ],
    },
    ice: {
      finds: [
        [-4, 10.5],
        [-15.5, 18.5],
        [25, -9],
        [17, 12],
        [13.5, -2.5],
        [13, -22.5],
        [-2, -12],
        [-24.5, 4.5],
        [-16, 0],
      ],
      caches: [
        [14, 22],
        [-5, -25],
        [-25.5, -9.5],
      ],
    },
    forest: {
      finds: [
        [4, 18],
        [12, 21.5],
        [13.5, 1],
        [14.5, -13],
        [-1, -14],
        [4.5, -25.5],
        [-24, -4],
        [-16, 6],
        [-21, -17],
      ],
      caches: [
        [-14, 23],
        [25, 9],
        [-12, -23],
      ],
    },
  } as Record<string, { finds: Pt[]; caches: Pt[] }>,
};

export interface FoundItem {
  kind: 'find' | 'cache';
  index: number;
}

/** Що FindRun бачить зі стану гри: хвиля й гравці. */
export interface FindView {
  wave: { index: number; phase: string };
  players: readonly { x: number; y: number; down: boolean }[];
}

export interface ActiveFind {
  kind: 'find' | 'cache';
  index: number;
  x: number;
  y: number;
  /** Схованка: частка відчинення 0..1. */
  open: number;
}

/** Біти вже знайденого на карті (альбом). */
export interface AlbumEntry {
  finds: number;
  caches: number;
}

/** Генератор лише для плану знахідок: не той, що в симуляції. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Випадковий номер із незнайденого (біти в mask); усе знайдено — будь-який. */
function pickIndex(rnd: () => number, count: number, mask: number, taken: number[]): number {
  const free: number[] = [];
  for (let i = 0; i < count; i++) if (!(mask & (1 << i)) && !taken.includes(i)) free.push(i);
  const pool = free.length
    ? free
    : Array.from({ length: count }, (_, i) => i).filter((i) => !taken.includes(i));
  return pool[Math.floor(rnd() * pool.length)]!;
}

export class FindRun {
  /** Які знахідки в паузах перед якими хвилями, і яка схованка в якій паузі. */
  readonly plan: {
    finds: { wave: number; index: number }[];
    cache: { wave: number; index: number } | null;
  };
  readonly found: FoundItem[] = [];
  readonly active: ActiveFind[] = [];
  private readonly pts: { finds: Pt[]; caches: Pt[] } | undefined;
  private cacheT = 0;

  constructor(
    readonly mapId: string,
    seed: number,
    waves: readonly { boss?: string }[],
    album: AlbumEntry,
  ) {
    this.pts = FINDS.points[mapId];
    const rnd = mulberry32(seed ^ 0x2545f491);
    // Паузи перед хвилями без боса (у бою з босом не відволікаємо), перші дев'ять хвиль.
    const calm: number[] = [];
    for (let i = 0; i < Math.min(waves.length, 9); i++) if (!waves[i]!.boss) calm.push(i);
    const finds: { wave: number; index: number }[] = [];
    let cache: { wave: number; index: number } | null = null;
    if (this.pts && calm.length) {
      const pool = [...calm];
      const taken: number[] = [];
      for (let k = 0; k < FINDS.perMatch && pool.length; k++) {
        const wave = pool.splice(Math.floor(rnd() * pool.length), 1)[0]!;
        const index = pickIndex(rnd, this.pts.finds.length, album.finds, taken);
        taken.push(index);
        finds.push({ wave, index });
      }
      finds.sort((a, b) => a.wave - b.wave);
      cache = {
        wave: calm[Math.floor(rnd() * calm.length)]!,
        index: pickIndex(rnd, this.pts.caches.length, album.caches, []),
      };
    }
    this.plan = { finds, cache };
  }

  /** Раз на кадр. dt — секунди реального часу (схованка рахує, скільки поруч стоять). */
  update(v: FindView, dt: number): FoundItem[] {
    const out: FoundItem[] = [];
    if (!this.pts) return out;
    const w = v.wave;
    // Знахідка з'являється в паузі перед своєю хвилею й лежить до кінця цієї хвилі.
    for (const f of this.plan.finds) {
      const live = w.index === f.wave && (w.phase === 'pause' || w.phase === 'active');
      const at = this.active.findIndex((a) => a.kind === 'find' && a.index === f.index);
      const done = this.found.some((x) => x.kind === 'find' && x.index === f.index);
      if (live && at < 0 && !done) {
        const p = this.pts.finds[f.index]!;
        this.active.push({ kind: 'find', index: f.index, x: p[0], y: p[1], open: 0 });
      } else if (!live && at >= 0) this.active.splice(at, 1);
    }
    // Схованка відчинена лише в своїй паузі.
    const c = this.plan.cache;
    if (c && !this.found.some((x) => x.kind === 'cache')) {
      const live = w.index === c.wave && w.phase === 'pause';
      const at = this.active.findIndex((a) => a.kind === 'cache');
      if (live && at < 0) {
        const p = this.pts.caches[c.index]!;
        this.active.push({ kind: 'cache', index: c.index, x: p[0], y: p[1], open: 0 });
        this.cacheT = 0;
      } else if (!live && at >= 0) this.active.splice(at, 1);
    }

    for (let i = this.active.length - 1; i >= 0; i--) {
      const a = this.active[i]!;
      const r = a.kind === 'find' ? FINDS.pickupRadius : FINDS.cacheRadius;
      const near = v.players.some((p) => !p.down && (p.x - a.x) ** 2 + (p.y - a.y) ** 2 <= r * r);
      if (a.kind === 'find') {
        if (!near) continue;
      } else {
        this.cacheT = near ? this.cacheT + dt : 0;
        a.open = Math.min(1, this.cacheT / FINDS.cacheStand);
        if (this.cacheT < FINDS.cacheStand) continue;
      }
      const item = { kind: a.kind, index: a.index };
      this.found.push(item);
      out.push(item);
      this.active.splice(i, 1);
    }
    return out;
  }

  /** Відстань до найближчого гравця — для блиску й дзвіночка. */
  static nearest(a: { x: number; y: number }, players: FindView['players']): number {
    let best = Infinity;
    for (const p of players) best = Math.min(best, Math.hypot(p.x - a.x, p.y - a.y));
    return best;
  }
}

/** Записує знайдене в альбом карти; fresh — скільки нового. Схованка відкриває слід ворога. */
export function addAlbum(
  p: Progress,
  mapId: string,
  items: readonly FoundItem[],
): { fresh: number; keys: string[] } {
  const e = p.album[mapId] ?? { finds: 0, caches: 0 };
  let fresh = 0;
  const keys: string[] = [];
  for (const it of items) {
    const bit = 1 << it.index;
    const field = it.kind === 'find' ? 'finds' : 'caches';
    if (e[field] & bit) continue;
    e[field] |= bit;
    fresh++;
    keys.push(`${mapId}/${it.kind}/${it.index}`);
    if (it.kind === 'cache') {
      // Слід (аналіз, 4.6): перший ступінь картки — «бачив», як від першої зустрічі.
      const type = FINDS.cacheTrace[it.index];
      if (type) {
        const key = `${mapId}/${type}`;
        const cur = p.bestiary[key] ?? { seen: 0, kills: 0, weak: 0 };
        p.bestiary[key] = { ...cur, seen: Math.max(1, cur.seen) };
      }
    }
  }
  p.album[mapId] = e;
  return { fresh, keys };
}

const bits = (n: number) => {
  let c = 0;
  for (let v = n; v; v &= v - 1) c++;
  return c;
};

export function albumCount(p: Progress, mapId: string): { finds: number; caches: number } {
  const e = p.album[mapId] ?? { finds: 0, caches: 0 };
  return { finds: bits(e.finds), caches: bits(e.caches) };
}
