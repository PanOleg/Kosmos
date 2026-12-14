import { queryNear, raycast, type StaticWorld } from '../collision/world';
import { isArmored } from '../config/classes';
import type { GameState } from '../state';
import { sq } from '../math';
import { FOREMAN, SHELL } from '../config/enemies';

/**
 * Поле відстаней до найближчого живого гравця (Дейкстра з кількох джерел) на сітці 1 м.
 * Ворог, що не бачить цілі напряму, спускається по градієнту — обходить контейнери й стіни.
 * Перераховується раз на кілька тиків: гравці за цей час зсуваються менше клітинки-двох.
 */
export interface NavField {
  cell: number;
  half: number;
  n: number;
  blocked: Uint8Array;
  dist: Float32Array;
  heap: Int32Array;
  heapSize: number;
}

const INF = 1e9;

/** Запас навколо перешкод у спільному полі ворогів (тіло звичайного ворога). */
export const NAV_INFLATE = 0.45;

/**
 * Запас для другого поля — широких тіл, Панцира й Прораба (пункт 1.1-06; технічний дизайн,
 * розділ 9): радіус найширшого з них мінус 5 см, як у перевірці стін Прораба.
 */
export const NAV_INFLATE_WIDE = Math.max(SHELL.radius, FOREMAN.radius) - 0.05;

/** Хто ходить широким полем. */
export function wideBody(type: string): boolean {
  return type === 'shell' || type === 'foreman';
}

/** Сама сітка прохідності, без відстаней: досить для перевірки зв'язності. */
export type NavGrid = Pick<NavField, 'cell' | 'half' | 'n' | 'blocked'>;

export function buildGrid(world: StaticWorld, inflate: number, cell = 1): NavGrid {
  const half = world.radius + 1;
  const n = Math.ceil((half * 2) / cell);
  const grid = { cell, half, n, blocked: new Uint8Array(n * n) };
  fillGrid(grid, world, inflate);
  return grid;
}

/** Перерахунок прохідності всієї сітки на місці, без нових масивів. */
export function fillGrid(grid: NavGrid, world: StaticWorld, inflate: number): void {
  const { cell, half, n, blocked } = grid;
  for (let gy = 0; gy < n; gy++) {
    for (let gx = 0; gx < n; gx++) {
      const x = -half + (gx + 0.5) * cell;
      const y = -half + (gy + 0.5) * cell;
      blocked[gy * n + gx] = pointBlocked(world, x, y, inflate) ? 1 : 0;
    }
  }
}

export function buildNav(world: StaticWorld, inflate: number, cell = 1): NavField {
  const { half, n, blocked } = buildGrid(world, inflate, cell);
  return {
    cell,
    half,
    n,
    blocked,
    dist: new Float32Array(n * n).fill(INF),
    heap: new Int32Array(n * n * 16),
    heapSize: 0,
  };
}

function pointBlocked(w: StaticWorld, x: number, y: number, inflate: number): boolean {
  if (x * x + y * y > (w.radius - inflate) * (w.radius - inflate)) return true;
  const c = queryNear(w, x - inflate, y - inflate, x + inflate, y + inflate);
  for (let i = 0; i < c; i++) {
    const o = w.obstacles[w.query[i]!]!;
    if (o.isCircle) {
      const dx = x - o.x;
      const dy = y - o.y;
      if (dx * dx + dy * dy < (o.r + inflate) * (o.r + inflate)) return true;
    } else {
      const dx = x - o.x;
      const dy = y - o.y;
      const lx = Math.abs(dx * o.cos + dy * o.sin) - o.hw;
      const ly = Math.abs(-dx * o.sin + dy * o.cos) - o.hh;
      const ox = lx > 0 ? lx : 0;
      const oy = ly > 0 ? ly : 0;
      if (ox * ox + oy * oy < inflate * inflate) return true;
    }
  }
  return false;
}

/** Перерахунок прохідності клітинок у прямокутнику (поставили чи прибрали укриття). */
export function refreshNavArea(
  nav: NavGrid,
  world: StaticWorld,
  inflate: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): void {
  const n = nav.n;
  const x0 = Math.max(0, Math.floor((minX - inflate + nav.half) / nav.cell));
  const x1 = Math.min(n - 1, Math.floor((maxX + inflate + nav.half) / nav.cell));
  const y0 = Math.max(0, Math.floor((minY - inflate + nav.half) / nav.cell));
  const y1 = Math.min(n - 1, Math.floor((maxY + inflate + nav.half) / nav.cell));
  for (let gy = y0; gy <= y1; gy++)
    for (let gx = x0; gx <= x1; gx++) {
      const x = -nav.half + (gx + 0.5) * nav.cell;
      const y = -nav.half + (gy + 0.5) * nav.cell;
      nav.blocked[gy * n + gx] = pointBlocked(world, x, y, inflate) ? 1 : 0;
    }
}

export function navCell(nav: NavGrid, x: number, y: number): number {
  let gx = Math.floor((x + nav.half) / nav.cell);
  let gy = Math.floor((y + nav.half) / nav.cell);
  gx = gx < 0 ? 0 : gx >= nav.n ? nav.n - 1 : gx;
  gy = gy < 0 ? 0 : gy >= nav.n ? nav.n - 1 : gy;
  return gy * nav.n + gx;
}

// Купа з парами (dist*1024 цілим, cell) упакованими в два сусідні слоти.
function push(nav: NavField, d: number, c: number): void {
  const h = nav.heap;
  let i = nav.heapSize++;
  const key = Math.round(d * 1024);
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (h[p * 2]! <= key) break;
    h[i * 2] = h[p * 2]!;
    h[i * 2 + 1] = h[p * 2 + 1]!;
    i = p;
  }
  h[i * 2] = key;
  h[i * 2 + 1] = c;
}

function pop(nav: NavField): number {
  const h = nav.heap;
  const top = h[1]!;
  const last = --nav.heapSize;
  const lk = h[last * 2]!;
  const lc = h[last * 2 + 1]!;
  let i = 0;
  for (;;) {
    let c = i * 2 + 1;
    if (c >= last) break;
    if (c + 1 < last && h[(c + 1) * 2]! < h[c * 2]!) c++;
    if (h[c * 2]! >= lk) break;
    h[i * 2] = h[c * 2]!;
    h[i * 2 + 1] = h[c * 2 + 1]!;
    i = c;
  }
  h[i * 2] = lk;
  h[i * 2 + 1] = lc;
  return top;
}

const NX = [1, -1, 0, 0, 1, 1, -1, -1];
const NY = [0, 0, 1, -1, 1, -1, 1, -1];
const NC = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];

/**
 * Джерела поля — ті самі гравці, яких вороги беруть за ціль (pickTarget): Малюк у непробивній
 * броні стає джерелом, лише коли більше ніхто не стоїть, — інакше натовп збирався б біля нього.
 * Повертає false, якщо джерел немає (усі лежать) — поле тоді порожнє.
 *
 * Гравець у закутку (клітинка «в стіні» або без жодного кроку з неї) сам поля не дав би, і вся
 * хвиля лишилася б без шляху. Якщо передано світ, джерелами стають і вільні клітинки поруч, до
 * яких від нього можна дійти по прямій; справді замурований гравець таких не має.
 */
export function updateNav(nav: NavField, state: GameState, world?: StaticWorld): boolean {
  nav.dist.fill(INF);
  nav.heapSize = 0;
  let fighters = false;
  for (const p of state.players) if (!p.down && !isArmored(p.classId)) fighters = true;
  let seeded = false;
  for (const p of state.players) {
    if (p.down || (fighters && isArmored(p.classId))) continue;
    const c = navCell(nav, p.x, p.y);
    nav.dist[c] = 0;
    push(nav, 0, c);
    seeded = true;
    if (world && !hasStep(nav, c)) seedAround(nav, world, c, p.x, p.y);
  }
  propagate(nav);
  return seeded;
}

/** Чи є з клітинки хоч один крок за правилами поля. */
function hasStep(nav: NavField, c: number): boolean {
  const { n, blocked } = nav;
  const cx = c % n;
  const cy = (c - cx) / n;
  for (let k = 0; k < 8; k++) {
    const x = cx + NX[k]!;
    const y = cy + NY[k]!;
    if (x < 0 || y < 0 || x >= n || y >= n) continue;
    if (blocked[y * n + x]) continue;
    if (k >= 4 && (blocked[cy * n + x] || blocked[y * n + cx])) continue;
    return true;
  }
  return false;
}

/** Радіус пошуку вільних клітинок навколо гравця в закутку, у клітинках. */
const SEED_REACH = 2;

function seedAround(nav: NavField, world: StaticWorld, c: number, px: number, py: number): void {
  const n = nav.n;
  const cx = c % n;
  const cy = (c - cx) / n;
  for (let gy = cy - SEED_REACH; gy <= cy + SEED_REACH; gy++)
    for (let gx = cx - SEED_REACH; gx <= cx + SEED_REACH; gx++) {
      if (gx < 0 || gy < 0 || gx >= n || gy >= n) continue;
      const nc = gy * n + gx;
      if (nc === c || nav.blocked[nc]) continue;
      const x = -nav.half + (gx + 0.5) * nav.cell;
      const y = -nav.half + (gy + 0.5) * nav.cell;
      const dx = x - px;
      const dy = y - py;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d >= nav.dist[nc]! || d < 1e-6) continue;
      // Прохід для тіла, а не для променя: центр і два бокові промені.
      const ox = (-dy / d) * NAV_INFLATE;
      const oy = (dx / d) * NAV_INFLATE;
      if (
        raycast(world, px, py, x, y, false) < 1 ||
        raycast(world, px + ox, py + oy, x + ox, y + oy, false) < 1 ||
        raycast(world, px - ox, py - oy, x - ox, y - oy, false) < 1
      )
        continue;
      nav.dist[nc] = d;
      push(nav, d, nc);
    }
}

/**
 * Чи відрізана точка від усіх джерел поля. Вільна клітинка без відстані — відрізана. Клітинка
 * «в стіні» (тіло притиснуте до перешкоди або на нього щойно поставили укриття) судиться за
 * вільними сусідами: відрізана, лише якщо вони є й усі без відстані.
 */
export function navUnreachable(nav: NavField, x: number, y: number): boolean {
  const n = nav.n;
  const c = navCell(nav, x, y);
  if (!nav.blocked[c]) return nav.dist[c]! >= INF;
  const cx = c % n;
  const cy = (c - cx) / n;
  let free = false;
  for (let k = 0; k < 8; k++) {
    const gx = cx + NX[k]!;
    const gy = cy + NY[k]!;
    if (gx < 0 || gy < 0 || gx >= n || gy >= n) continue;
    const nc = gy * n + gx;
    if (nav.blocked[nc]) continue;
    if (nav.dist[nc]! < INF) return false;
    free = true;
  }
  return free;
}

/** Знайдена navNearestOpen точка — центр клітинки. */
export const navOpen = { x: 0, y: 0 };

/**
 * Найближча до точки вільна клітинка, з якої поле веде до гравця: не ближче за skip від самої
 * точки й не ближче за minDist (шляхом) від гравця — щоб не поставити ворога йому на голову.
 * Шукає в межах reach клітинок; за рівної відстані перемагає перша за порядком обходу.
 */
export function navNearestOpen(
  nav: NavField,
  x: number,
  y: number,
  skip: number,
  minDist: number,
  reach: number,
): boolean {
  const n = nav.n;
  const c = navCell(nav, x, y);
  const cx = c % n;
  const cy = (c - cx) / n;
  let best = Infinity;
  for (let gy = Math.max(0, cy - reach); gy <= Math.min(n - 1, cy + reach); gy++)
    for (let gx = Math.max(0, cx - reach); gx <= Math.min(n - 1, cx + reach); gx++) {
      const nc = gy * n + gx;
      if (nav.blocked[nc]) continue;
      const d = nav.dist[nc]!;
      if (d >= INF || d < minDist) continue;
      const px = -nav.half + (gx + 0.5) * nav.cell;
      const py = -nav.half + (gy + 0.5) * nav.cell;
      const d2 = sq(px - x) + sq(py - y);
      if (d2 < skip * skip || d2 >= best) continue;
      // Клітинка-острівець без жодного кроку з неї — та сама пастка.
      if (!hasStep(nav, nc)) continue;
      best = d2;
      navOpen.x = px;
      navOpen.y = py;
    }
  return best < Infinity;
}

/**
 * Заливка зв'язної області з точки за тими самими правилами, що й поле відстаней
 * (сама стартова клітинка рахується, навіть якщо вона «в стіні»). mark[c] = 1 — досяжна.
 */
export function navFlood(nav: NavGrid, x: number, y: number): Uint8Array {
  const { n, blocked } = nav;
  const mark = new Uint8Array(n * n);
  const stack = new Int32Array(n * n);
  let top = 0;
  const start = navCell(nav, x, y);
  mark[start] = 1;
  stack[top++] = start;
  while (top > 0) {
    const c = stack[--top]!;
    const cx = c % n;
    const cy = (c - cx) / n;
    for (let k = 0; k < 8; k++) {
      const gx = cx + NX[k]!;
      const gy = cy + NY[k]!;
      if (gx < 0 || gy < 0 || gx >= n || gy >= n) continue;
      const nc = gy * n + gx;
      if (mark[nc] || blocked[nc]) continue;
      if (k >= 4 && (blocked[cy * n + gx] || blocked[gy * n + cx])) continue;
      mark[nc] = 1;
      stack[top++] = nc;
    }
  }
  return mark;
}

/** Чи дістається залита область до точки: її клітинка або сусідня, з якої в неї є крок. */
export function navMarked(nav: NavGrid, mark: Uint8Array, x: number, y: number): boolean {
  const { n, blocked } = nav;
  const c = navCell(nav, x, y);
  if (mark[c]) return true;
  const cx = c % n;
  const cy = (c - cx) / n;
  for (let k = 0; k < 8; k++) {
    const gx = cx + NX[k]!;
    const gy = cy + NY[k]!;
    if (gx < 0 || gy < 0 || gx >= n || gy >= n) continue;
    if (!mark[gy * n + gx]) continue;
    if (k >= 4 && (blocked[cy * n + gx] || blocked[gy * n + cx])) continue;
    return true;
  }
  return false;
}

/** Поле відстаней до однієї точки (навігація бота до вибраного ворога). */
export function navToPoint(nav: NavField, x: number, y: number): void {
  nav.dist.fill(INF);
  nav.heapSize = 0;
  const c = navCell(nav, x, y);
  nav.dist[c] = 0;
  push(nav, 0, c);
  propagate(nav);
}

/** Поле з тією ж сіткою прохідності, але власними відстанями. */
export function navSharingBlocked(src: NavField): NavField {
  return {
    ...src,
    dist: new Float32Array(src.dist.length),
    heap: new Int32Array(src.heap.length),
    heapSize: 0,
  };
}

function propagate(nav: NavField): void {
  const { n, dist, blocked } = nav;
  while (nav.heapSize > 0) {
    const c = pop(nav);
    const d = dist[c]!;
    const cx = c % n;
    const cy = (c - cx) / n;
    for (let k = 0; k < 8; k++) {
      const x = cx + NX[k]!;
      const y = cy + NY[k]!;
      if (x < 0 || y < 0 || x >= n || y >= n) continue;
      const nc = y * n + x;
      if (blocked[nc]) continue;
      // Діагональ лише якщо обидва ортогональні сусіди вільні: не різати кути.
      if (k >= 4 && (blocked[cy * n + x] || blocked[y * n + cx])) continue;
      const nd = d + NC[k]!;
      if (nd < dist[nc]!) {
        dist[nc] = nd;
        if (nav.heapSize < nav.heap.length / 2) push(nav, nd, nc);
      }
    }
  }
}

/** Напрям униз по полю з точки; повертає false, якщо поле тут не визначене. */
export const navDir = { x: 0, y: 0 };
export function sampleNav(nav: NavField, x: number, y: number): boolean {
  const n = nav.n;
  const c = navCell(nav, x, y);
  const cx = c % n;
  const cy = (c - cx) / n;
  let best = nav.dist[c]!;
  let bx = 0;
  let by = 0;
  let found = false;
  for (let k = 0; k < 8; k++) {
    const gx = cx + NX[k]!;
    const gy = cy + NY[k]!;
    if (gx < 0 || gy < 0 || gx >= n || gy >= n) continue;
    const nc = gy * n + gx;
    if (nav.blocked[nc]) continue;
    if (k >= 4 && (nav.blocked[cy * n + gx] || nav.blocked[gy * n + cx])) continue;
    const d = nav.dist[nc]!;
    if (d < best) {
      best = d;
      bx = gx;
      by = gy;
      found = true;
    }
  }
  if (!found) return false;
  // Ціль — центр сусідньої клітинки.
  const tx = -nav.half + (bx + 0.5) * nav.cell - x;
  const ty = -nav.half + (by + 0.5) * nav.cell - y;
  const l = Math.sqrt(tx * tx + ty * ty) || 1;
  navDir.x = tx / l;
  navDir.y = ty / l;
  return true;
}

/**
 * Вихід із закритої клітинки: напрямок до найближчої відкритої клітинки з відомою відстанню
 * (у межах `rings` кілець). Поле розраховане на тіло ворога; гравець тонший і може стояти там,
 * де поле вважає перешкоду, — тоді `sampleNav` напрямку не дає. Результат — у `navDir`.
 */
export function escapeNav(nav: NavField, x: number, y: number, rings = 4): boolean {
  const n = nav.n;
  const c = navCell(nav, x, y);
  const cx = c % n;
  const cy = (c - cx) / n;
  for (let r = 1; r <= rings; r++) {
    let best = -1;
    let bestD = INF;
    for (let gy = cy - r; gy <= cy + r; gy++)
      for (let gx = cx - r; gx <= cx + r; gx++) {
        if (Math.max(Math.abs(gx - cx), Math.abs(gy - cy)) !== r) continue;
        if (gx < 0 || gy < 0 || gx >= n || gy >= n) continue;
        const k = gy * n + gx;
        if (nav.blocked[k] || nav.dist[k]! >= INF) continue;
        // Найближча за відстанню до себе; за рівної — ближча до цілі.
        const ox = gx - cx;
        const oy = gy - cy;
        const d = (ox * ox + oy * oy) * 1e6 + nav.dist[k]!;
        if (d < bestD) {
          bestD = d;
          best = k;
        }
      }
    if (best >= 0) {
      const bx = best % n;
      const by = (best - bx) / n;
      const tx = -nav.half + (bx + 0.5) * nav.cell - x;
      const ty = -nav.half + (by + 0.5) * nav.cell - y;
      const l = Math.sqrt(tx * tx + ty * ty) || 1;
      navDir.x = tx / l;
      navDir.y = ty / l;
      return true;
    }
  }
  return false;
}
