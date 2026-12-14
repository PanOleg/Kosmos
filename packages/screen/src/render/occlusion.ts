import type { Obstacle } from '@horizon/sim';
import { toX, toZ } from './coords';

/**
 * Читабельність за високими перешкодами (пункт 1.1-15; арт-біблія, розділ 6, рядок 6).
 * Камера дивиться згори під кутом, тож висока перешкода ховає те, що за нею на півночі.
 * Тут — чиста геометрія без three: чи ховає перешкода ворога і де пройде світла кромка.
 */

/** Висота точки ворога, яку перевіряємо: середина тіла. */
const PROBE_H = 0.7;

/**
 * Чи закриває якась перешкода точку (x, y) на висоті PROBE_H від камери в (cx, cy, ch).
 * Промінь від ворога до камери: доки він нижчий за перешкоду, його 2D-слід не має перетинати її.
 */
export function hiddenBehind(
  x: number,
  y: number,
  cx: number,
  cy: number,
  ch: number,
  obstacles: readonly Obstacle[],
): boolean {
  const dh = ch - PROBE_H;
  if (dh <= 0) return false;
  const dx = cx - x;
  const dy = cy - y;
  for (let i = 0; i < obstacles.length; i++) {
    const o = obstacles[i]!;
    if (o.height <= PROBE_H) continue;
    // Частка шляху до камери, поки промінь нижчий за верх перешкоди.
    const t = (o.height - PROBE_H) / dh;
    const ex = x + dx * Math.min(1, t);
    const ey = y + dy * Math.min(1, t);
    if (o.kind === 'circle' ? segCircle(x, y, ex, ey, o.x, o.y, o.r) : segRect(x, y, ex, ey, o)) {
      return true;
    }
  }
  return false;
}

function segCircle(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  ox: number,
  oy: number,
  r: number,
): boolean {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy;
  const k = len2 > 0 ? Math.max(0, Math.min(1, ((ox - ax) * vx + (oy - ay) * vy) / len2)) : 0;
  const px = ax + vx * k - ox;
  const py = ay + vy * k - oy;
  return px * px + py * py <= r * r;
}

/** Відрізок проти повернутого прямокутника: у його власних осях — проти «плит». */
function segRect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  o: Extract<Obstacle, { kind: 'rect' }>,
): boolean {
  const c = Math.cos(o.rot);
  const s = Math.sin(o.rot);
  const lx = (px: number, py: number): number => (px - o.x) * c + (py - o.y) * s;
  const ly = (px: number, py: number): number => -(px - o.x) * s + (py - o.y) * c;
  const x0 = lx(ax, ay);
  const y0 = ly(ax, ay);
  const vx = lx(bx, by) - x0;
  const vy = ly(bx, by) - y0;
  let t0 = 0;
  let t1 = 1;
  const slab = (p: number, v: number, h: number): boolean => {
    if (Math.abs(v) < 1e-9) return Math.abs(p) <= h;
    let ta = (-h - p) / v;
    let tb = (h - p) / v;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    return t0 <= t1;
  };
  return slab(x0, vx, o.hw) && slab(y0, vy, o.hh);
}

/**
 * Відрізки світлої кромки по верху перешкод, вищих за minHeight: координати сцени,
 * по 6 чисел на відрізок (x, y, z початку й кінця). Коло — многокутник із `sides` сторін.
 */
export function tallEdgeSegments(
  obstacles: readonly Obstacle[],
  minHeight: number,
  sides = 24,
): Float32Array {
  const out: number[] = [];
  const push = (x0: number, y0: number, x1: number, y1: number, h: number): void => {
    out.push(toX(x0), h, toZ(y0), toX(x1), h, toZ(y1));
  };
  for (const o of obstacles) {
    if (o.height < minHeight) continue;
    // Трохи вище верху, щоб кромка не мерехтіла з кришкою.
    const h = o.height + 0.02;
    if (o.kind === 'circle') {
      for (let i = 0; i < sides; i++) {
        const a0 = (i / sides) * Math.PI * 2;
        const a1 = ((i + 1) / sides) * Math.PI * 2;
        push(
          o.x + Math.cos(a0) * o.r,
          o.y + Math.sin(a0) * o.r,
          o.x + Math.cos(a1) * o.r,
          o.y + Math.sin(a1) * o.r,
          h,
        );
      }
    } else {
      const c = Math.cos(o.rot);
      const s = Math.sin(o.rot);
      const corner = (u: number, v: number): [number, number] => [
        o.x + u * c - v * s,
        o.y + u * s + v * c,
      ];
      const k = [
        corner(-o.hw, -o.hh),
        corner(o.hw, -o.hh),
        corner(o.hw, o.hh),
        corner(-o.hw, o.hh),
      ];
      for (let i = 0; i < 4; i++) {
        const p = k[i]!;
        const q = k[(i + 1) % 4]!;
        push(p[0], p[1], q[0], q[1], h);
      }
    }
  }
  return new Float32Array(out);
}
