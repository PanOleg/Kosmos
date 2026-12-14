import type { MatchSummary } from '@horizon/sim/protocol';
import { SAVE_VERSION, checksum, migrate } from './migrate';
import { addAlbum, type AlbumEntry, type FoundItem } from './finds';
import { awardStars, kidSticker, unlockThreat } from './ladder';
import {
  addBestiary,
  addCrewXp,
  advanceWeekly,
  crewLevel,
  issueWeek,
  matchXp,
  playDay,
  retroXp,
} from './station';

/**
 * Мета-прогрес екіпажу (DECISIONS.md, п. 48): рекорди, досягнення, щоденний контракт.
 * Зберігається на пристрої з екраном (localStorage): пульти анонімні, тож прогрес — спільний
 * для всіх, хто грає на цьому екрані. Нагороди лише косметичні (забарвлення броні),
 * баланс матчу не змінюється. Без DOM: сховище й дата передаються — логіка тестується.
 */

export interface Records {
  matches: number;
  wins: number;
  kills: number;
  revives: number;
  parts: number;
  bestWave: number;
  /** Найшвидша перемога, с; 0 — ще не було. */
  fastestWin: number;
  /** Найбільше вбивств одного гравця за матч. */
  bestKills: number;
  /** Нескінченний режим: найдальша хвиля. */
  endlessBest: number;
  /** Сумарно за класами — для класових досягнень. */
  classKills: Record<string, number>;
  classRevives: Record<string, number>;
  classWins: Record<string, number>;
  /** Перемоги над Ядром за картами — зірочки в лобі й «Першопроходець». */
  mapWins: Record<string, number>;
}

/** Рядок таблиці рекордів нескінченного режиму. */
export interface BoardEntry {
  wave: number;
  players: number;
  map: string;
  day: number;
}

export interface Progress {
  /** Версія формату збереження (migrate.ts). */
  v: typeof SAVE_VERSION;
  /** Коли записано, мс від епохи; 0 — ще ні. Пише екран, не симуляція. */
  savedAt: number;
  /** Ідентифікатор збірки, що записала профіль. */
  build: string;
  records: Records;
  /** id досягнення → день (номер дня від епохи), коли отримано. */
  achievements: Record<string, number>;
  /** Останній день виконаного контракту та серія днів поспіль. */
  contractDay: number;
  streak: number;
  /** Топ-5 нескінченного режиму на цьому екрані. */
  board: BoardEntry[];
  /** P-02: найвищий відкритий рівень загрози на карті (0 або немає — лише пресети). */
  threat: Record<string, number>;
  /** P-03: досвід і рівень екіпажу; retro — досвід за матчі до версії 2 уже нараховано. */
  crew: { xp: number; level: number; retro: boolean };
  /** P-04: «карта/тип» → скільки бачили, знешкодили й скільки знешкодили ударом у слабке місце. */
  bestiary: Record<string, BestiaryEntry>;
  /** P-05: «клас/карта» → біти трьох зірок. */
  mastery: Record<string, number>;
  /** D-016: наліпки Малюка «побував на карті» → день. */
  kidStickers: Record<string, number>;
  /** P-09: зіграні дні (не згоряють) і тижневі контракти. */
  contracts: Contracts;
  /** 2-12: альбом карти — біти знайдених знахідок і відчинених схованок. */
  album: Record<string, AlbumEntry>;
  /** 3-02: зіграні матчі за картами (зірки карти). */
  mapPlays: Record<string, number>;
}

export interface BestiaryEntry {
  seen: number;
  kills: number;
  weak: number;
}

export interface Contracts {
  daysPlayed: number;
  /** Останній зіграний день (номер дня від епохи). */
  lastDay: number;
  /** Серія днів до версії 2 — лише для вже отриманого досягнення. */
  streakLegacy: number;
  /** Номер тижня останньої видачі; -1 — ще ні. */
  week: number;
  /** Видані контракти: цього тижня й невиконані минулих (архів, R205). */
  list: WeeklyEntry[];
  /** Тижні, у яких закрито всі контракти, — печатки (R207). */
  seals: number[];
}

export interface WeeklyEntry {
  id: string;
  week: number;
  progress: number;
  done: boolean;
}

/** Що змінилось після матчу — для екрана результатів. */
export interface MatchOutcome {
  newAchievements: string[];
  /** Ключі побитих рекордів: 'bestWave', 'fastestWin', 'bestKills'. */
  newRecords: string[];
  contractDone: boolean;
  streak: number;
  /** Місце в таблиці нескінченного режиму (1..5) або 0. */
  boardPlace: number;
  /** Щойно відкритий рівень загрози на карті матчу або 0 (P-02). */
  threatOpened: number;
  /** Нові зірки майстерності: «клас/карта/зірка» (P-05). */
  newStars: string[];
  /** Карта нової наліпки Малюка або ''. */
  newSticker: string;
  /** Досвід екіпажу за матч (P-03). */
  crewXp: number;
  /** Нові рівні екіпажу й назви їхніх нагород. */
  levelUps: number[];
  rewards: string[];
  /** Нові ступені бестіарію: «карта/тип/ступінь» (P-04). */
  bestiaryUps: string[];
  /** Закриті контракти тижня; чи закрито весь тиждень (P-09). */
  weeklyDone: string[];
  weekSealed: boolean;
  /** Позначка зіграних днів, якої щойно досягли, або 0. */
  dayMark: number;
  /** Нові картки альбому: «карта/find|cache/номер» (2-12). */
  newFinds: string[];
}

/** Контекст матчу, якого немає в підсумку. */
export interface MatchContext {
  preset: string;
  /** Номер хвилі Прораба (1-based); 0 — немає. */
  foremanWave: number;
  day: number;
  /** Рівень загрози матчу (P-02); немає — 0. */
  threat?: number;
  /** Ручні повзунки складності: перемога рівнів не відкриває. */
  custom?: boolean;
  /** Хто з гравців (за індексом) — людина; немає — усі люди. */
  humans?: boolean[];
  /** Знахідки й схованки цього матчу (2-12). */
  found?: FoundItem[];
}

export const SKINS = [
  'standard',
  'graphite',
  'desert',
  'arctic',
  'chrome',
  'gold',
  'crimson',
  'amber',
  'jade',
  'cobalt',
  'dune',
  'frost',
  'neon',
  'void',
] as const;
export type SkinId = (typeof SKINS)[number];

interface Achievement {
  id: string;
  /** Забарвлення, яке відкриває. */
  skin?: SkinId;
  test: (s: MatchSummary, ctx: MatchContext, p: Progress) => boolean;
}

const total = (s: MatchSummary, f: (p: MatchSummary['players'][number]) => number) =>
  s.players.reduce((a, p) => a + f(p), 0);
const passedForeman = (s: MatchSummary, ctx: MatchContext) =>
  ctx.foremanWave > 0 && (s.beatCore || s.wave > ctx.foremanWave);

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first', test: () => true },
  { id: 'wave5', test: (s) => s.wave >= 5 },
  { id: 'foreman', test: (s, c) => passedForeman(s, c) },
  { id: 'victory', skin: 'desert', test: (s) => s.beatCore },
  { id: 'hardWin', skin: 'gold', test: (s, c) => s.beatCore && c.preset === 'hard' },
  { id: 'untouched', skin: 'chrome', test: (s) => s.won && s.players.every((p) => p.downs === 0) },
  { id: 'angel', skin: 'arctic', test: (s) => s.players.some((p) => p.revives >= 5) },
  { id: 'hundred', skin: 'graphite', test: (s) => s.players.some((p) => p.kills >= 100) },
  { id: 'fullCrew', test: (s) => s.players.length === 4 },
  { id: 'veteran', test: (_s, _c, p) => p.records.kills >= 1000 },
  { id: 'regular', test: (_s, _c, p) => p.records.matches >= 10 },
  // P-09: серію днів замінено зіграними днями (R208); id лишається — отримане не зникає.
  { id: 'streak3', test: (_s, _c, p) => p.contracts.daysPlayed >= 3 },
  // Класові (сумарно за всі матчі) — кожне відкриває забарвлення.
  {
    id: 'assault500',
    skin: 'crimson',
    test: (_s, _c, p) => (p.records.classKills.assault ?? 0) >= 500,
  },
  { id: 'engineer3', skin: 'amber', test: (_s, _c, p) => (p.records.classWins.engineer ?? 0) >= 3 },
  { id: 'medic30', skin: 'jade', test: (_s, _c, p) => (p.records.classRevives.medic ?? 0) >= 30 },
  { id: 'tech500', skin: 'cobalt', test: (_s, _c, p) => (p.records.classKills.tech ?? 0) >= 500 },
  // Карти й режими.
  { id: 'desertWin', skin: 'dune', test: (s) => s.beatCore && s.map === 'desert' },
  { id: 'iceWin', skin: 'frost', test: (s) => s.beatCore && s.map === 'ice' },
  { id: 'modWin', skin: 'neon', test: (s) => s.beatCore && s.modifiers.length > 0 },
  { id: 'endless20', skin: 'void', test: (s) => s.endless && s.wave >= 20 },
  { id: 'endless30', test: (s) => s.endless && s.wave >= 30 },
  {
    id: 'explorer',
    test: (_s, _c, p) =>
      ['station', 'desert', 'ice', 'forest'].every((m) => (p.records.mapWins[m] ?? 0) > 0),
  },
  { id: 'forestWin', test: (s) => s.beatCore && s.map === 'forest' },
  { id: 'daredevil', test: (s) => s.beatCore && s.modifiers.length >= 3 },
];

/** Щоденні контракти: один на день, однаковий для всіх на цю дату. */
export const CONTRACTS: {
  id: string;
  goal: number;
  test: (s: MatchSummary, c: MatchContext) => boolean;
}[] = [
  { id: 'wave', goal: 6, test: (s) => s.wave >= 6 },
  { id: 'parts', goal: 300, test: (s) => total(s, (p) => p.parts) >= 300 },
  { id: 'kills', goal: 150, test: (s) => total(s, (p) => p.kills) >= 150 },
  { id: 'revives', goal: 3, test: (s) => total(s, (p) => p.revives) >= 3 },
  { id: 'foreman', goal: 1, test: (s, c) => passedForeman(s, c) },
  { id: 'win', goal: 1, test: (s) => s.beatCore },
  { id: 'mods', goal: 5, test: (s) => s.modifiers.length > 0 && s.wave >= 5 },
  { id: 'clean', goal: 6, test: (s) => s.wave >= 6 && s.players.some((p) => p.downs === 0) },
];

export function contractOf(day: number): (typeof CONTRACTS)[number] {
  // Перемішування дня, щоб сусідні дні не йшли по колу в тому самому порядку.
  const h = Math.imul(day ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  return CONTRACTS[h % CONTRACTS.length]!;
}

/** Номер дня в місцевому часі: контракт змінюється опівночі гравця, а не за UTC. */
export function dayNumber(d: Date): number {
  return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000);
}

export function emptyProgress(): Progress {
  return {
    v: SAVE_VERSION,
    savedAt: 0,
    build: '',
    records: {
      matches: 0,
      wins: 0,
      kills: 0,
      revives: 0,
      parts: 0,
      bestWave: 0,
      fastestWin: 0,
      bestKills: 0,
      endlessBest: 0,
      classKills: {},
      classRevives: {},
      classWins: {},
      mapWins: {},
    },
    achievements: {},
    contractDay: -1,
    streak: 0,
    board: [],
    threat: {},
    crew: { xp: 0, level: 1, retro: true },
    bestiary: {},
    mastery: {},
    kidStickers: {},
    contracts: { daysPlayed: 0, lastDay: -1, streakLegacy: 0, week: -1, list: [], seals: [] },
    album: {},
    mapPlays: {},
  };
}

export function unlockedSkins(p: Progress): SkinId[] {
  const out: SkinId[] = ['standard'];
  for (const a of ACHIEVEMENTS) if (a.skin && p.achievements[a.id] !== undefined) out.push(a.skin);
  return SKINS.filter((s) => out.includes(s));
}

/** Серія «живе», якщо контракт виконано сьогодні або вчора. */
export function liveStreak(p: Progress, day: number): number {
  return p.contractDay >= day - 1 ? p.streak : 0;
}

/** Зараховує матч: рекорди, контракт, досягнення. Змінює p на місці. */
/** Скільки бійців (без Малюка) грало: для контрактів «не для одинака». */
function fighters(s: MatchSummary, ctx: MatchContext): number {
  return s.players.filter((q, i) => q.classId !== 'kid' && (!ctx.humans || ctx.humans[i])).length;
}

export function recordMatch(p: Progress, s: MatchSummary, ctx: MatchContext): MatchOutcome {
  const r = p.records;
  const newRecords: string[] = [];
  const bestKills = Math.max(0, ...s.players.map((q) => q.kills));
  r.matches++;
  p.mapPlays[s.map] = (p.mapPlays[s.map] ?? 0) + 1;
  if (s.beatCore) {
    r.wins++;
    r.mapWins[s.map] = (r.mapWins[s.map] ?? 0) + 1;
  }
  for (const q of s.players) {
    r.classKills[q.classId] = (r.classKills[q.classId] ?? 0) + q.kills;
    r.classRevives[q.classId] = (r.classRevives[q.classId] ?? 0) + q.revives;
    if (s.beatCore) r.classWins[q.classId] = (r.classWins[q.classId] ?? 0) + 1;
  }
  // Нескінченний режим: власний рекорд і таблиця топ-5 (звичайні рекорди хвилі не чіпає).
  let boardPlace = 0;
  if (s.endless) {
    if (s.wave > r.endlessBest) {
      if (r.endlessBest > 0) newRecords.push('endlessBest');
      r.endlessBest = s.wave;
    }
    const entry: BoardEntry = { wave: s.wave, players: s.players.length, map: s.map, day: ctx.day };
    p.board.push(entry);
    p.board.sort((a, b) => b.wave - a.wave || a.day - b.day);
    p.board.length = Math.min(p.board.length, 5);
    boardPlace = p.board.indexOf(entry) + 1;
  }
  r.kills += total(s, (q) => q.kills);
  r.revives += total(s, (q) => q.revives);
  r.parts += total(s, (q) => q.parts);
  if (!s.endless && s.wave > r.bestWave) {
    if (r.bestWave > 0) newRecords.push('bestWave');
    r.bestWave = s.wave;
  }
  if (!s.endless && s.won && (r.fastestWin === 0 || s.seconds < r.fastestWin)) {
    if (r.fastestWin > 0) newRecords.push('fastestWin');
    r.fastestWin = s.seconds;
  }
  if (bestKills > r.bestKills) {
    if (r.bestKills > 0) newRecords.push('bestKills');
    r.bestKills = bestKills;
  }

  // Зіграні дні й контракти тижня (P-09): видача нового тижня — до поступу.
  const dayMark = playDay(p, ctx.day);
  issueWeek(p, ctx.day, fighters(s, ctx));
  const album = addAlbum(p, s.map, ctx.found ?? []);
  const bestiaryUps = addBestiary(p, s);

  let contractDone = false;
  if (p.contractDay !== ctx.day && contractOf(ctx.day).test(s, ctx)) {
    p.streak = p.contractDay === ctx.day - 1 ? p.streak + 1 : 1;
    p.contractDay = ctx.day;
    contractDone = true;
  }

  const newAchievements: string[] = [];
  for (const a of ACHIEVEMENTS) {
    if (p.achievements[a.id] !== undefined || !a.test(s, ctx, p)) continue;
    p.achievements[a.id] = ctx.day;
    newAchievements.push(a.id);
  }
  const threatOpened = unlockThreat(p, s, ctx);
  const newStars = awardStars(p, s, ctx);
  const newSticker = kidSticker(p, s, ctx);
  const weekly = advanceWeekly(p, { s, ctx, threatOpened, bestiaryUps: bestiaryUps.length });
  const crewXp = matchXp(s, ctx, {
    contractDone,
    weekly: weekly.done.length,
    weeklyAll: weekly.all,
    tiers: bestiaryUps.map((k) => Number(k.split('/')[2])),
    stars: newStars.length,
    firstThreat: threatOpened > 1,
    finds: album.fresh,
  });
  const crew = addCrewXp(p, crewXp);
  return {
    newAchievements,
    newRecords,
    contractDone,
    streak: liveStreak(p, ctx.day),
    boardPlace,
    threatOpened,
    newStars,
    newSticker,
    crewXp,
    levelUps: crew.levelUps,
    rewards: crew.rewards,
    bestiaryUps,
    weeklyDone: weekly.done,
    weekSealed: weekly.all,
    dayMark,
    newFinds: album.keys,
  };
}

/** Мінімальний інтерфейс localStorage: у тестах — Map. */
export interface KeyValue {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem?(k: string): void;
}

/*
 * Збереження (пункт 1.1-03; технічний дизайн, розділ 4.3). Читання: основний ключ → проміжний
 * `-new` → резервні копії → порожній профіль. Запис у два кроки: спершу `-new`, перечитати, тоді
 * основний. Перед першим записом після міграції старий запис іде в резервну копію; копій дві.
 */
export const PROGRESS_KEY = 'horizon-progress';
const NEW_KEY = `${PROGRESS_KEY}-new`;
export const BACKUP_KEYS = [`${PROGRESS_KEY}-bak`, `${PROGRESS_KEY}-bak-2`] as const;
const FILE_FORMAT = 'horizon-profile';

type Doc = Record<string, unknown>;
const isDoc = (v: unknown): v is Doc => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const counts = (v: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (isDoc(v)) for (const [k, n] of Object.entries(v)) if (typeof n === 'number') out[k] = n;
  return out;
};

function normCrew(v: unknown, def: Progress['crew']): Progress['crew'] {
  if (!isDoc(v) || typeof v.xp !== 'number' || !Number.isFinite(v.xp)) return { ...def };
  return { xp: Math.max(0, v.xp), level: Math.max(1, num(v.level, 1)), retro: v.retro !== false };
}

function normBestiary(v: unknown): Record<string, BestiaryEntry> {
  const out: Record<string, BestiaryEntry> = {};
  if (isDoc(v))
    for (const [k, e] of Object.entries(v))
      if (isDoc(e)) out[k] = { seen: num(e.seen, 0), kills: num(e.kills, 0), weak: num(e.weak, 0) };
  return out;
}

function normContracts(v: unknown, def: Contracts): Contracts {
  if (!isDoc(v)) return { ...def, list: [], seals: [] };
  return {
    daysPlayed: num(v.daysPlayed, 0),
    lastDay: num(v.lastDay, -1),
    streakLegacy: num(v.streakLegacy, 0),
    week: num(v.week, -1),
    list: Array.isArray(v.list)
      ? v.list
          .filter(isDoc)
          .filter((e) => typeof e.id === 'string')
          .map((e) => ({
            id: e.id as string,
            week: num(e.week, -1),
            progress: num(e.progress, 0),
            done: e.done === true,
          }))
      : [],
    seals: Array.isArray(v.seals) ? v.seals.filter((n): n is number => typeof n === 'number') : [],
  };
}

/**
 * Перевірка форми після міграції: кожне поле — свого типу або типове значення. Невідомі поля
 * лишаються як є, щоб стара збірка не губила розділи новішої.
 */
/** Перевірка форми профілю (і досвід за старі матчі один раз, DECISIONS 128). */
export function normalizeProgress(doc: Doc): Progress {
  return normalize(doc);
}

function normalize(doc: Doc): Progress {
  const e = emptyProgress();
  const r = isDoc(doc.records) ? doc.records : {};
  const records = { ...e.records } as Records;
  for (const k of Object.keys(e.records) as (keyof Records)[]) {
    const def = e.records[k];
    (records as unknown as Doc)[k] = typeof def === 'number' ? num(r[k], def) : counts(r[k]);
  }
  const board = Array.isArray(doc.board)
    ? doc.board.filter(
        (b): b is BoardEntry => isDoc(b) && typeof b.wave === 'number' && typeof b.map === 'string',
      )
    : [];
  const out = {
    ...doc,
    v: SAVE_VERSION,
    savedAt: num(doc.savedAt, 0),
    build: typeof doc.build === 'string' ? doc.build : '',
    records,
    achievements: counts(doc.achievements),
    contractDay: num(doc.contractDay, -1),
    streak: num(doc.streak, 0),
    board: board.slice(0, 5),
    threat: counts(doc.threat),
    crew: normCrew(doc.crew, e.crew),
    bestiary: normBestiary(doc.bestiary),
    mastery: counts(doc.mastery),
    kidStickers: counts(doc.kidStickers),
    contracts: normContracts(doc.contracts, e.contracts),
    album: normAlbum(doc.album),
    mapPlays: counts(doc.mapPlays),
  } as Progress;
  return withRetro(out);
}

function normAlbum(v: unknown): Record<string, AlbumEntry> {
  const out: Record<string, AlbumEntry> = {};
  if (!isDoc(v)) return out;
  for (const [k, e] of Object.entries(v))
    if (isDoc(e)) out[k] = { finds: num(e.finds, 0) & 0x1ff, caches: num(e.caches, 0) & 7 };
  return out;
}

/** Запис із версії 1: досвід екіпажу за вже зіграні матчі (2-07), рівно один раз. */
function withRetro(p: Progress): Progress {
  if (p.crew.retro) return p;
  const xp = p.crew.xp + retroXp(p);
  p.crew = { xp, level: crewLevel(xp).level, retro: true };
  return p;
}

/** Документ без поля суми, якщо сума збігається; null — зіпсований чи підроблений. */
function verified(d: Doc): Doc | null {
  if (!('sum' in d)) return d;
  const { sum, ...rest } = d;
  return sum === checksum(rest) ? rest : null;
}

/** Рядок сховища → профіль; 'newer' — записала новіша версія гри; null — не годиться. */
function readDoc(raw: string | null): { p: Progress; from: number } | 'newer' | null {
  if (!raw) return null;
  let d: unknown;
  try {
    d = JSON.parse(raw);
  } catch {
    return null;
  }
  const doc = isDoc(d) ? verified(d) : null;
  if (!doc) return null;
  const m = migrate(doc);
  if (m === 'newer' || m === null) return m;
  return { p: normalize(m.doc), from: m.from };
}

/** Профіль для запису: поточна версія, час і збірка, контрольна сума наприкінці. */
function serialize(p: Progress, build: string, extra: Doc = {}): string {
  const rest: Doc = { ...(p as unknown as Doc) };
  delete rest.sum;
  const doc: Doc = { ...extra, ...rest, v: SAVE_VERSION, savedAt: Date.now(), build };
  return JSON.stringify({ ...doc, sum: checksum(doc) });
}

export class ProgressStore {
  /** Основний запис зроблено новішою версією гри: граємо в пам'яті, нічого не пишемо. */
  newer = false;
  /** З якої версії мігровано (null — міграції не було). */
  migratedFrom: number | null = null;
  /** Звідки взято профіль: відновлення з копії варто записати в журнал. */
  source: 'main' | 'new' | 'backup' | 'empty' = 'empty';
  private rawBeforeMigration: string | null = null;

  constructor(
    private readonly store: KeyValue | null,
    private readonly build: string,
  ) {}

  private get(k: string): string | null {
    try {
      return this.store?.getItem(k) ?? null;
    } catch {
      return null;
    }
  }

  load(): Progress {
    this.newer = false;
    this.migratedFrom = null;
    this.rawBeforeMigration = null;
    this.source = 'empty';
    const order: [string, 'main' | 'new' | 'backup'][] = [
      [PROGRESS_KEY, 'main'],
      [NEW_KEY, 'new'],
      [BACKUP_KEYS[0], 'backup'],
      [BACKUP_KEYS[1], 'backup'],
    ];
    for (const [key, source] of order) {
      const raw = this.get(key);
      const r = readDoc(raw);
      if (r === 'newer') {
        if (key === PROGRESS_KEY) {
          this.newer = true;
          return emptyProgress();
        }
        continue;
      }
      if (!r) continue;
      this.source = source;
      if (r.from < SAVE_VERSION) {
        this.migratedFrom = r.from;
        this.rawBeforeMigration = raw;
      }
      return r.p;
    }
    return emptyProgress();
  }

  /** false — записати не вдалося (квота, приватний режим): екран скаже про це раз за сесію. */
  save(p: Progress): boolean {
    if (this.newer) return true;
    if (!this.store) return false;
    try {
      if (this.rawBeforeMigration) {
        this.pushBackup(this.rawBeforeMigration);
        this.rawBeforeMigration = null;
      }
      const text = serialize(p, this.build);
      this.store.setItem(NEW_KEY, text);
      if (this.store.getItem(NEW_KEY) !== text) return false;
      this.store.setItem(PROGRESS_KEY, text);
      this.store.removeItem?.(NEW_KEY);
      return true;
    } catch {
      return false;
    }
  }

  /** Копія поточного запису — перед імпортом чи іншою заміною профілю. */
  backupCurrent(): void {
    const raw = this.get(PROGRESS_KEY);
    if (raw) this.pushBackup(raw);
  }

  private pushBackup(raw: string): void {
    try {
      const prev = this.store?.getItem(BACKUP_KEYS[0]);
      if (prev) this.store?.setItem(BACKUP_KEYS[1], prev);
      this.store?.setItem(BACKUP_KEYS[0], raw);
    } catch {
      // Немає місця на копію — основний запис усе одно важливіший.
    }
  }

  /** «Стерти профіль»: основний запис, проміжний і копії. Відновити неможливо. */
  erase(): void {
    for (const k of [PROGRESS_KEY, NEW_KEY, ...BACKUP_KEYS]) {
      try {
        this.store?.removeItem?.(k);
      } catch {
        // Див. вище.
      }
    }
    this.newer = false;
    this.migratedFrom = null;
    this.rawBeforeMigration = null;
  }
}

/** Файл профілю для перенесення на інший пристрій (експорт). */
export function profileFile(p: Progress, build: string): string {
  return serialize(p, build, { format: FILE_FORMAT });
}

/** Причина відмови імпорту — ключ рядка інтерфейсу. */
export type ImportError = 'broken' | 'format' | 'checksum' | 'newer';

/** Файл профілю → профіль поточної версії або причина відмови. */
export function parseProfileFile(text: string): Progress | ImportError {
  let d: unknown;
  try {
    d = JSON.parse(text);
  } catch {
    return 'broken';
  }
  if (!isDoc(d) || d.format !== FILE_FORMAT) return 'format';
  const doc = verified(d);
  if (!doc) return 'checksum';
  const rest = { ...doc };
  delete rest.format;
  const m = migrate(rest);
  if (m === 'newer') return 'newer';
  if (!m) return 'broken';
  return normalize(m.doc);
}

/** Скорочення для простих випадків і старих тестів. */
export function loadProgress(store: KeyValue | null): Progress {
  return new ProgressStore(store, '').load();
}

export function saveProgress(store: KeyValue | null, p: Progress): boolean {
  return new ProgressStore(store, p.build).save(p);
}
