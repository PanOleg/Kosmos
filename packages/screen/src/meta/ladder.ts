/**
 * Драбина загрози й майстерність (пункти 2-06 і 2-09; GDD R178–R187, R200–R203). Мета-прогрес
 * читає підсумок матчу й нічого не дає в бою: лише відкриває рівні, зірки й наліпки.
 * Числа — `пропозиції.json`, блоки `threat.unlock` і `mastery`.
 */
import type { MatchSummary } from '@horizon/sim/protocol';
import type { MatchContext, Progress } from './progress';

export const MASTERY = {
  classes: ['assault', 'engineer', 'medic', 'tech'],
  maps: ['station', 'desert', 'ice', 'forest'],
  total: 48,
  /** Третя зірка — перемога на цьому рівні загрози або вище. */
  thirdStarThreat: 3,
} as const;

/** Пресети, перемога на яких відкриває рівень 1 (`threat.unlock`). */
export const THREAT_UNLOCK_PRESETS: readonly string[] = ['normal', 'hard'];
/** Режим, з яким перемога наступного рівня не відкриває (R185). */
export const THREAT_NO_UNLOCK_MOD = 'rich';

export const starKey = (cls: string, map: string, star: 1 | 2 | 3) => `${cls}/${map}/${star}`;

/** Відкриває наступний рівень загрози на карті; повертає новий рівень або 0. */
export function unlockThreat(p: Progress, s: MatchSummary, ctx: MatchContext): number {
  if (!s.beatCore || ctx.custom || s.modifiers.includes(THREAT_NO_UNLOCK_MOD)) return 0;
  const level = ctx.threat ?? 0;
  if (level === 0 && !THREAT_UNLOCK_PRESETS.includes(ctx.preset)) return 0;
  const next = level + 1;
  if ((p.threat[s.map] ?? 0) >= next) return 0;
  p.threat[s.map] = next;
  return next;
}

/** Зірки майстерності класам людей; повертає ключі нових зірок. */
export function awardStars(p: Progress, s: MatchSummary, ctx: MatchContext): string[] {
  const out: string[] = [];
  if (!s.beatCore) return out;
  const third = (ctx.threat ?? 0) >= MASTERY.thirdStarThreat;
  s.players.forEach((q, i) => {
    if (ctx.humans && !ctx.humans[i]) return;
    if (!(MASTERY.classes as readonly string[]).includes(q.classId)) return;
    const key = `${q.classId}/${s.map}`;
    let bits = p.mastery[key] ?? 0;
    const add = (star: 1 | 2 | 3) => {
      const b = 1 << (star - 1);
      if (bits & b) return;
      bits |= b;
      out.push(starKey(q.classId, s.map, star));
    };
    add(1);
    if (s.won && q.downs === 0) add(2);
    if (s.won && third) add(3);
    p.mastery[key] = bits;
  });
  return out;
}

/** Наліпка Малюка «побував на карті» (R202); повертає карту, якщо наліпка нова. */
export function kidSticker(p: Progress, s: MatchSummary, ctx: MatchContext): string {
  const kid = s.players.some((q, i) => q.classId === 'kid' && (!ctx.humans || ctx.humans[i]));
  if (!kid || p.kidStickers[s.map] !== undefined) return '';
  p.kidStickers[s.map] = ctx.day;
  return s.map;
}

/** Скільки зірок зібрано. */
export function starCount(p: Progress): number {
  let n = 0;
  for (const v of Object.values(p.mastery)) for (let b = v & 7; b; b &= b - 1) n++;
  return n;
}

export interface Difficulty {
  preset: 'easy' | 'normal' | 'hard';
  threat: number;
}

const PRESET_CYCLE = ['easy', 'normal', 'hard'] as const;

/** Перемикач складності з клавіатури й геймпада: пресети, далі відкриті рівні, по колу. */
export function difficultyCycle(d: Difficulty, open: number): Difficulty {
  if (d.threat > 0)
    return d.threat < open
      ? { preset: 'normal', threat: d.threat + 1 }
      : { preset: 'easy', threat: 0 };
  const i = PRESET_CYCLE.indexOf(d.preset);
  if (i < PRESET_CYCLE.length - 1) return { preset: PRESET_CYCLE[i + 1]!, threat: 0 };
  return open > 0 ? { preset: 'normal', threat: 1 } : { preset: 'easy', threat: 0 };
}
