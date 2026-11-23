export const DT = 1 / 60;
export const TICKS_PER_SEC = 60;

export function secToTicks(s: number): number {
  return Math.round(s * TICKS_PER_SEC);
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Найкоротша різниця кутів у (-π, π]. */
export function angleDiff(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d <= -Math.PI) d += Math.PI * 2;
  return d;
}
