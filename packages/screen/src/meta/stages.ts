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
