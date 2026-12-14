/**
 * Меню «Станція»: рівень екіпажу (P-03, пункт 2-07), бестіарій (P-04, пункт 2-08) і контракти
 * тижня з зіграними днями (P-09, пункт 2-10). GDD R188–R199, R204–R208. Числа — `пропозиції.json`,
 * блоки `crew`, `bestiary`, `weekly`. Мета-прогрес читає підсумок матчу й нічого не дає в бою:
 * нагороди — лише вигляд і записи.
 */
import type { MatchSummary } from '@horizon/sim/protocol';
import { t } from '../ui/i18n';
import { FINDS } from './finds';
import type { BestiaryEntry, MatchContext, Progress } from './progress';

export const CREW = {
  xpPerLevel: { base: 60, step: 20, cap: 640, capFromLevel: 30 },
  xpPerMatch: {
    base: 20,
    perWave: 10,
    miniBoss: 30,
    boss: 80,
    win: 110,
    threatPerLevel: 15,
    dailyContract: 40,
    weeklyContract: 60,
    weeklyAll: 40,
    bestiaryTier: [5, 10, 20],
    star: 25,
    firstThreat: 50,
    leftoverPer: 20,
    leftoverMax: 15,
    cap: 600,
  },
} as const;

/** Нагороди рівнів (`crew.rewards`): лише косметика (R193). */
export const CREW_REWARDS: readonly { level: number; kind: string; name: string }[] = [
  { level: 2, kind: 'station', name: 'Станція, стадія 1 «Є струм»' },
  { level: 3, kind: 'emblem', name: 'Емблема «Шестерня»' },
  { level: 4, kind: 'station', name: 'Станція, стадія 2 «Відсік і лабораторія»' },
  { level: 5, kind: 'title', name: 'Титул «Перша зміна»' },
  { level: 6, kind: 'emblem', name: 'Емблема «Оса»' },
  { level: 7, kind: 'station', name: 'Станція, стадія 3 «Оранжерея цвіте»' },
  { level: 8, kind: 'frame', name: 'Рамка карток гравців «Сталь»' },
  { level: 9, kind: 'emblem', name: 'Емблема «Павук»' },
  { level: 10, kind: 'title', name: 'Титул «Досвідчений екіпаж»' },
  { level: 11, kind: 'station', name: 'Станція, стадія 4 «Жива планета»' },
  { level: 12, kind: 'emblem', name: 'Емблема «Панцир»' },
  { level: 13, kind: 'frame', name: 'Рамка «Мідь»' },
  { level: 14, kind: 'emblem', name: 'Емблема «Прораб»' },
  { level: 15, kind: 'title', name: 'Титул «Хранителі Горизонту»' },
  { level: 16, kind: 'station', name: 'Станція, стадія 5 «Дім»' },
  { level: 17, kind: 'fanfare', name: 'Фанфари перемоги № 2' },
  { level: 18, kind: 'frame', name: 'Рамка «Срібло»' },
  { level: 19, kind: 'emblem', name: 'Емблема «Ядро»' },
  { level: 20, kind: 'title', name: 'Титул «Майстри станції»' },
  { level: 21, kind: 'emblem', name: 'Емблема «Сфінкс»' },
  { level: 22, kind: 'frame', name: 'Рамка «Золото»' },
  { level: 23, kind: 'emblem', name: 'Емблема «Єті»' },
  { level: 24, kind: 'fanfare', name: 'Фанфари перемоги № 3' },
  { level: 25, kind: 'title', name: 'Титул «Легенда орбіти»' },
  { level: 26, kind: 'emblem', name: 'Емблема «Ведмідь»' },
  { level: 27, kind: 'frame', name: 'Рамка «Сяйво»' },
  { level: 28, kind: 'emblem', name: 'Емблема «Планета»' },
  { level: 29, kind: 'fanfare', name: 'Фанфари перемоги № 4' },
  { level: 30, kind: 'title', name: 'Титул «Екіпаж Горизонту» і табличка з ним у лобі' },
];

/** Досвід, потрібний, щоб перейти з рівня `level` на наступний (R189). */
export function xpForLevel(level: number): number {
  const { base, step, cap } = CREW.xpPerLevel;
  return Math.min(cap, base + step * (Math.max(1, level) - 1));
}

/** Рівень за сумарним досвідом; into — досвід усередині рівня, need — скільки на нього треба. */
export function crewLevel(xp: number): { level: number; into: number; need: number } {
  let level = 1;
  let left = Math.max(0, Math.floor(xp));
  while (left >= xpForLevel(level)) {
    left -= xpForLevel(level);
    level++;
  }
  return { level, into: left, need: xpForLevel(level) };
}

/** Досвід за старі матчі для запису, що прийшов із версії 1 (DECISIONS 128). */
export function retroXp(p: Pick<Progress, 'records'>): number {
  const x = CREW.xpPerMatch;
  return p.records.matches * x.base + p.records.wins * (x.boss + x.win);
}

/** Що ще дав матч, крім підсумку: для складників досвіду (R191). */
export interface XpExtras {
  contractDone?: boolean;
  /** Скільки контрактів тижня закрито цим матчем. */
  weekly?: number;
  weeklyAll?: boolean;
  /** Ступені бестіарію, на які піднялись картки (1, 2, 3). */
  tiers?: number[];
  stars?: number;
  firstThreat?: boolean;
  /** Нові знахідки й схованки (2-12). */
  finds?: number;
}

/** Досвід за матч (R188, R191, R192): пресет не важить; стеля за матч. */
export function matchXp(s: MatchSummary, ctx: MatchContext, e: XpExtras): number {
  const x = CREW.xpPerMatch;
  const passed = s.won ? s.waves : Math.max(0, s.wave - 1);
  let xp = x.base + x.perWave * passed;
  if (ctx.foremanWave > 0 && passed >= ctx.foremanWave) xp += x.miniBoss;
  if (s.beatCore) xp += x.boss;
  if (s.won) xp += x.win + x.threatPerLevel * (ctx.threat ?? 0);
  if (e.contractDone) xp += x.dailyContract;
  xp += x.weeklyContract * (e.weekly ?? 0);
  if (e.weeklyAll) xp += x.weeklyAll;
  for (const tier of e.tiers ?? []) xp += x.bestiaryTier[tier - 1] ?? 0;
  xp += x.star * (e.stars ?? 0);
  if (e.firstThreat) xp += x.firstThreat;
  xp += FINDS.xpNew * (e.finds ?? 0);
  const left = s.players.reduce((n, q) => n + (q.partsLeft ?? 0), 0);
  xp += Math.min(x.leftoverMax, Math.floor(left / x.leftoverPer));
  return Math.min(x.cap, xp);
}

/** Нараховує досвід; повертає нові рівні й назви їхніх нагород. */
export function addCrewXp(p: Progress, xp: number): { levelUps: number[]; rewards: string[] } {
  const before = crewLevel(p.crew.xp).level;
  p.crew.xp += xp;
  const after = crewLevel(p.crew.xp).level;
  p.crew.level = after;
  const levelUps: number[] = [];
  const rewards: string[] = [];
  for (let l = before + 1; l <= after; l++) {
    levelUps.push(l);
    const r = CREW_REWARDS.find((q) => q.level === l);
    if (r) rewards.push(rewardName(r));
  }
  return { levelUps, rewards };
}

/** Назва нагороди чинною мовою (2-13): переклад зі словника або українська з таблиці. */
export function rewardName(r: { level: number; name: string }): string {
  return t.crewRewardName[r.level] || r.name;
}

/** Зірки екіпажу понад таблицю нагород (R194). */
export const crewStars = (level: number) =>
  Math.max(0, level - CREW_REWARDS[CREW_REWARDS.length - 1]!.level);

/* ---------- Бестіарій ---------- */

export const BESTIARY = {
  /** Типи ворогів у порядку карток; міні-бос і головний бос — свої на кожній карті. */
  order: [
    'scout',
    'gunner',
    'wasp',
    'kamikaze',
    'spider',
    'turret',
    'repairer',
    'shell',
    'sniper',
    'swarm',
    'foreman',
    'core',
  ],
  /** Пороги ступенів (`bestiary.tiers`); перший — «бачив». */
  tiers: {
    scout: [1, 100, 400],
    gunner: [1, 40, 150],
    wasp: [1, 30, 120],
    kamikaze: [1, 15, 60],
    spider: [1, 15, 60],
    turret: [1, 12, 50],
    repairer: [1, 8, 30],
    shell: [1, 8, 30],
    sniper: [1, 8, 30],
    swarm: [1, 40, 150],
    foreman: [1, 3, 10],
    core: [1, 3, 8],
  } as Record<string, readonly [number, number, number]>,
  /** Вбивство ударом у слабке місце рахується за стільки (`bestiary.weakHitCounts`). */
  weakHitCounts: 3,
  maps: ['station', 'desert', 'ice', 'forest'],
} as const;

/** Очки картки: вбивства, а вбивство в слабке місце — за weakHitCounts. */
export const bestiaryPoints = (e: BestiaryEntry) =>
  e.kills + (BESTIARY.weakHitCounts - 1) * Math.min(e.weak, e.kills);

/** Ступінь картки 0…3 (R199): перший відкриває вже поява ворога. */
export function bestiaryTier(type: string, e: BestiaryEntry | undefined): number {
  const th = BESTIARY.tiers[type];
  if (!th || !e) return 0;
  const pts = bestiaryPoints(e);
  if (pts >= th[2]) return 3;
  if (pts >= th[1]) return 2;
  return e.seen >= th[0] || pts >= th[0] ? 1 : 0;
}

/** Додає облік матчу до карток карти; повертає «карта/тип/ступінь» нових ступенів. */
export function addBestiary(p: Progress, s: MatchSummary): string[] {
  const ups: string[] = [];
  for (const [type, v] of Object.entries(s.enemies ?? {})) {
    if (!BESTIARY.tiers[type]) continue;
    const key = `${s.map}/${type}`;
    const cur = p.bestiary[key] ?? { seen: 0, kills: 0, weak: 0 };
    const before = bestiaryTier(type, cur);
    const next = {
      seen: cur.seen + v.seen,
      kills: cur.kills + v.kills,
      weak: cur.weak + v.weakKills,
    };
    p.bestiary[key] = next;
    for (let tier = before + 1; tier <= bestiaryTier(type, next); tier++)
      ups.push(`${key}/${tier}`);
  }
  return ups;
}

/* ---------- Контракти тижня й зіграні дні ---------- */

/** Факти матчу, з яких рахується поступ контрактів. */
export interface WeekFacts {
  s: MatchSummary;
  ctx: MatchContext;
  threatOpened: number;
  bestiaryUps: number;
}

export interface WeeklyDef {
  id: string;
  category: 'Бій' | 'Команда' | 'Дослідження';
  target: number;
  /** Можна видати екіпажеві, що грає одним бійцем (R206). */
  solo: boolean;
  /** Новий поступ із попереднього; для «зібрати різне» поступ — бітова маска. */
  advance: (prev: number, f: WeekFacts) => number;
  /** Поступ у числах для показу (для масок — кількість бітів). */
  value?: (progress: number) => number;
}

const sumP = (f: WeekFacts, k: 'kills' | 'parts' | 'revives') =>
  f.s.players.reduce((n, q) => n + q[k], 0);
const killsOf = (f: WeekFacts, types: readonly string[]) =>
  types.reduce((n, t) => n + (f.s.enemies?.[t]?.kills ?? 0), 0);
const bits = (v: number) => {
  let n = 0;
  for (let b = v; b; b &= b - 1) n++;
  return n;
};
const CLASSES4 = ['assault', 'engineer', 'medic', 'tech'];

/**
 * Контракти тижня, для яких гра вже має дані (`weekly.list`). Решту зі списку пропозиції
 * (W_QUICK, W_DRY, W_SOLID, W_CARE, W_HOME, W_CARGO) не видаємо, доки немає їхнього обліку (R206).
 */
export const WEEKLY: readonly WeeklyDef[] = [
  {
    id: 'W_SWEEP',
    category: 'Бій',
    target: 600,
    solo: true,
    advance: (p, f) => p + sumP(f, 'kills'),
  },
  {
    id: 'W_BACKS',
    category: 'Бій',
    target: 40,
    solo: true,
    advance: (p, f) => p + Object.values(f.s.enemies ?? {}).reduce((n, e) => n + e.weakKills, 0),
  },
  {
    id: 'W_SKY',
    category: 'Бій',
    target: 150,
    solo: true,
    advance: (p, f) => p + killsOf(f, ['wasp', 'kamikaze', 'sniper', 'swarm']),
  },
  {
    id: 'W_BOSSES',
    category: 'Бій',
    target: 3,
    solo: true,
    advance: (p, f) => p + (f.s.beatCore ? 1 : 0),
  },
  {
    id: 'W_STOCK',
    category: 'Бій',
    target: 1500,
    solo: true,
    advance: (p, f) => p + sumP(f, 'parts'),
  },
  {
    id: 'W_RESCUE',
    category: 'Команда',
    target: 8,
    solo: false,
    advance: (p, f) => p + sumP(f, 'revives'),
  },
  {
    id: 'W_ROLES',
    category: 'Команда',
    target: 4,
    solo: true,
    advance: (p, f) => {
      if (f.s.wave < 5) return p;
      let m = p;
      f.s.players.forEach((q, i) => {
        const c = CLASSES4.indexOf(q.classId);
        if (c >= 0 && (!f.ctx.humans || f.ctx.humans[i])) m |= 1 << c;
      });
      return m;
    },
    value: bits,
  },
  {
    id: 'W_TOUR',
    category: 'Дослідження',
    target: 3,
    solo: true,
    advance: (p, f) => {
      const i = BESTIARY.maps.indexOf(f.s.map as (typeof BESTIARY.maps)[number]);
      return f.s.wave >= 5 && i >= 0 ? p | (1 << i) : p;
    },
    value: bits,
  },
  {
    id: 'W_HIGHER',
    category: 'Дослідження',
    target: 1,
    solo: true,
    advance: (p, f) => p + (f.s.won && (f.ctx.threat ?? 0) > 0 && f.threatOpened > 0 ? 1 : 0),
  },
  {
    id: 'W_RULES',
    category: 'Дослідження',
    target: 1,
    solo: true,
    advance: (p, f) => p + (f.s.wave >= 7 && f.s.modifiers.length >= 2 ? 1 : 0),
  },
  {
    id: 'W_NATURE',
    category: 'Дослідження',
    target: 3,
    solo: true,
    advance: (p, f) => p + f.bestiaryUps,
  },
  {
    id: 'W_HORIZON',
    category: 'Дослідження',
    target: 1,
    solo: true,
    advance: (p, f) => p + (f.s.endless && f.s.wave >= 15 ? 1 : 0),
  },
];

export const WEEKLY_CATEGORIES = ['Бій', 'Команда', 'Дослідження'] as const;
/** Позначки зіграних днів (`weekly.dayMarks`). */
export const DAY_MARKS = [3, 7, 14, 30, 60, 100] as const;

/** Номер тижня від понеділка: день 0 (01.01.1970) — четвер. */
export const weekOf = (day: number) => Math.floor((day + 3) / 7);

export const weeklyValue = (d: WeeklyDef, progress: number) =>
  Math.min(d.target, d.value ? d.value(progress) : progress);

/**
 * Видає контракти нового тижня (R204, R206): по одному з категорії, детерміновано за номером
 * тижня; ті, що вже висять невиконаними, вдруге не видаються. Минулі невиконані лишаються (R205).
 */
export function issueWeek(p: Progress, day: number, fighters: number): void {
  const week = weekOf(day);
  const c = p.contracts;
  if (c.week === week) return;
  c.week = week;
  // Виконані минулих тижнів більше не показуємо: печатка вже в `seals`.
  c.list = c.list.filter((e) => !e.done || e.week === week);
  const busy = new Set(c.list.filter((e) => !e.done).map((e) => e.id));
  let h = Math.imul(week ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  for (const cat of WEEKLY_CATEGORIES) {
    const pool = WEEKLY.filter(
      (w) => w.category === cat && !busy.has(w.id) && (fighters > 1 || w.solo),
    );
    if (!pool.length) continue;
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
    const d = pool[h % pool.length]!;
    c.list.push({ id: d.id, week, progress: 0, done: false });
  }
}

/** Поступ усіх відкритих контрактів; повертає закриті цим матчем і чи закрито весь тиждень. */
export function advanceWeekly(p: Progress, f: WeekFacts): { done: string[]; all: boolean } {
  const done: string[] = [];
  const c = p.contracts;
  for (const e of c.list) {
    if (e.done) continue;
    const d = WEEKLY.find((w) => w.id === e.id);
    if (!d) continue;
    e.progress = d.advance(e.progress, f);
    if (weeklyValue(d, e.progress) >= d.target) {
      e.done = true;
      done.push(e.id);
    }
  }
  const mine = c.list.filter((e) => e.week === c.week);
  const all =
    done.length > 0 && mine.length > 0 && mine.every((e) => e.done) && !c.seals.includes(c.week);
  if (all) c.seals.push(c.week);
  return { done, all };
}

/** Позначка зіграних днів, якщо матч її досяг. */
export function playDay(p: Progress, day: number): number {
  const c = p.contracts;
  if (c.lastDay === day) return 0;
  c.lastDay = day;
  c.daysPlayed++;
  return (DAY_MARKS as readonly number[]).includes(c.daysPlayed) ? c.daysPlayed : 0;
}
