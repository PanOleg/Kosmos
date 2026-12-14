import type { DifficultyMods } from './difficulty';

/**
 * Рівні загрози (P-02, пункт 2-06; GDD R178–R187; числа — `пропозиції.json`, блок `threat`).
 * Рівень 0 — звичайна гра з пресетами. Кожен рівень таблиці додає один крок; понад таблицю
 * здоров'я росте без межі, решта — до своїх стель. Рівень окремий для кожної карти.
 */
export const THREAT_BASE: DifficultyMods = {
  enemyHp: 1,
  aggression: 1,
  enemyCount: 1,
  enemyDamage: 1,
  droneRate: 1,
  swarmSize: 0.7,
  enemySpeed: 1,
};

/** Множники рівнів 1…10 (накопичені). */
export const THREAT_LEVELS: readonly DifficultyMods[] = [
  { ...THREAT_BASE, enemyHp: 1.08 },
  { ...THREAT_BASE, enemyHp: 1.08, aggression: 1.08 },
  { ...THREAT_BASE, enemyHp: 1.08, aggression: 1.08, enemyCount: 1.06 },
  { ...THREAT_BASE, enemyHp: 1.08, aggression: 1.08, enemyCount: 1.06, enemyDamage: 1.1 },
  {
    ...THREAT_BASE,
    enemyHp: 1.08,
    aggression: 1.08,
    enemyCount: 1.06,
    enemyDamage: 1.1,
    droneRate: 1.15,
    swarmSize: 1,
  },
  {
    ...THREAT_BASE,
    enemyHp: 1.15,
    aggression: 1.08,
    enemyCount: 1.06,
    enemyDamage: 1.1,
    droneRate: 1.15,
    swarmSize: 1,
  },
  {
    ...THREAT_BASE,
    enemyHp: 1.15,
    aggression: 1.08,
    enemyCount: 1.1,
    enemyDamage: 1.1,
    droneRate: 1.15,
    swarmSize: 1,
  },
  {
    ...THREAT_BASE,
    enemyHp: 1.15,
    aggression: 1.08,
    enemyCount: 1.1,
    enemyDamage: 1.18,
    droneRate: 1.15,
    swarmSize: 1,
  },
  {
    ...THREAT_BASE,
    enemyHp: 1.15,
    aggression: 1.08,
    enemyCount: 1.1,
    enemyDamage: 1.18,
    droneRate: 1.15,
    swarmSize: 1,
    enemySpeed: 1.05,
  },
  {
    ...THREAT_BASE,
    enemyHp: 1.15,
    aggression: 1.15,
    enemyCount: 1.1,
    enemyDamage: 1.18,
    droneRate: 1.15,
    swarmSize: 1,
    enemySpeed: 1.05,
  },
];

/** Понад таблицю: приріст за рівень і стелі (здоров'я — без стелі). */
export const THREAT_BEYOND = {
  perLevel: {
    enemyHp: 0.05,
    enemyCount: 0.025,
    enemyDamage: 0.03,
    aggression: 0.02,
    enemySpeed: 0.01,
  },
  caps: { enemyCount: 1.4, enemyDamage: 1.9, aggression: 1.5, enemySpeed: 1.1 },
} as const;

/** «Важко» дорівнює цьому рівню (рішення автора Q-013, пункт 1.1-09). */
export const THREAT_HARD_LEVEL = 7;
/** Рамка картки карти на цих рівнях (R187). */
export const THREAT_FRAMES = { copper: 5, gold: 10 } as const;
/** Найвищий рівень, який можна обрати в лобі (запобіжник від зіпсованого запису). */
export const THREAT_MAX = 99;

export function threatMods(level: number): DifficultyMods {
  const l = Math.max(0, Math.floor(level));
  if (l === 0) return { ...THREAT_BASE };
  const top = THREAT_LEVELS.length;
  if (l <= top) return { ...THREAT_LEVELS[l - 1]! };
  const m = { ...THREAT_LEVELS[top - 1]! };
  const extra = l - top;
  const caps = THREAT_BEYOND.caps as Partial<Record<keyof DifficultyMods, number>>;
  for (const [k, step] of Object.entries(THREAT_BEYOND.perLevel) as [
    keyof DifficultyMods,
    number,
  ][]) {
    const v = m[k] + step * extra;
    const cap = caps[k];
    m[k] = cap === undefined ? v : Math.min(cap, v);
  }
  return m;
}
