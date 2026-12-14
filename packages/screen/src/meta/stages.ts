/**
 * Стадії росту (пункти 3-01, 3-02; R212, R214–R216; аналіз левел-дизайнера, розділ 5).
 *
 * Лише вигляд: стадія — параметр побудови арени на екрані. Карта, перешкоди, симуляція, повтори,
 * другий екран і заміри ботів від неї не залежать. Нічого не замикається: стадія 0 — чинний
 * вигляд, і в «Станції» можна вибрати будь-яку відкриту.
 */
import type { Progress } from './progress';

export const STAGES = {
  /** Станція (D-004): поріг кожної стадії — рівень екіпажу. */
  station: { levels: [0, 2, 4, 7, 11, 16] },
  /** Бюджет однієї стадії понад попередню (R216; `stages.budget` у пропозиціях). */
  budget: { drawCalls: 1, triangles: 3000 },
};

/** Найвища відкрита стадія станції. */
export function stationStageOpen(p: Progress): number {
  let s = 0;
  STAGES.station.levels.forEach((need, i) => {
    if (p.crew.level >= need) s = i;
  });
  return s;
}

/** Вибрана в «Станції» стадія, якщо вона відкрита; інакше — найвища відкрита. */
export function pickStage(open: number, picked: number | undefined): number {
  return picked === undefined || picked < 0 || picked > open ? open : picked;
}

/**
 * Рівне робоче світло станції (відповідь автора на Q-007, 14.12.2026): у лобі й у паузах між
 * хвилями. З початком хвилі й у темряві першої фази головного боса — аварійне світло (K-044).
 */
export function stationCalm(wave: { phase: string } | null, darkness: number): boolean {
  if (darkness > 0) return false;
  return !wave || wave.phase === 'pause';
}

/** Стадії Пустелі, Криги й Лісу (3-02, D-005; відповідь автора на Q-025). */
export const MAP_STAGES = {
  /** Зірки карти: за зіграний матч, ще за перемогу, за нову знахідку чи схованку. */
  stars: { match: 1, win: 2, find: 1 },
  /** Скільки зірок треба для стадій 0..3. */
  thresholds: [0, 3, 8, 15],
  /**
   * Варіанти часу доби (аналіз левел-дизайнера, 6.2): номер варіанта → з якої стадії відкритий.
   * 0 — чинний вигляд, відкритий завжди. Лише вигляд: туман не густіший за чинний.
   */
  variants: {
    desert: [0, 1, 2, 3, 2],
    ice: [0, 1, 2],
    forest: [0, 1, 2, 2],
  } as Record<string, number[]>,
};

const bitCount = (n: number) => {
  let c = 0;
  for (let v = n; v; v &= v - 1) c++;
  return c;
};

export function mapStars(p: Progress, mapId: string): number {
  const s = MAP_STAGES.stars;
  const a = p.album[mapId] ?? { finds: 0, caches: 0 };
  return (
    s.match * (p.mapPlays[mapId] ?? 0) +
    s.win * (p.records.mapWins[mapId] ?? 0) +
    s.find * (bitCount(a.finds) + bitCount(a.caches))
  );
}

/** Найвища відкрита стадія карти (у станції — 0: її стадії за рівнем екіпажу). */
export function mapStageOpen(p: Progress, mapId: string): number {
  if (!MAP_STAGES.variants[mapId]) return 0;
  const stars = mapStars(p, mapId);
  let s = 0;
  MAP_STAGES.thresholds.forEach((need, i) => {
    if (stars >= need) s = i;
  });
  return s;
}

/** Відкриті варіанти часу доби карти на цій стадії. */
export function mapVariantsOpen(mapId: string, stage: number): number[] {
  const v = MAP_STAGES.variants[mapId] ?? [0];
  return v.flatMap((need, i) => (stage >= need ? [i] : []));
}

/** Вибраний варіант, якщо відкритий; -1 — випадково з відкритих (roll 0..1); закритий — чинний. */
export function pickVariant(open: number[], picked: number, roll: number): number {
  if (picked === -1) return open[Math.floor(roll * open.length)] ?? 0;
  return open.includes(picked) ? picked : 0;
}
