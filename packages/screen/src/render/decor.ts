import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { MapDef, Obstacle } from '@horizon/sim';
import { BOX, CONE4, CYL, SPHERE, merge, part, seg, type Part } from './mesh';
import { toX, toZ } from './coords';
import { PALETTE } from './palette';
import { shared } from './dispose';
import { floorGlintMask } from './textures';

/**
 * Наповнення локації (DECISIONS.md, п. 47) за концептом map.jpg: труби й щитки на стінах,
 * розмітка й назви відсіків на підлозі, палети й ящики на дахах контейнерів, обладнання на
 * столах лабораторії, трава й поливні труби в оранжереї, поручні біля ілюмінатора, кабелі
 * до реактора. Лише візуал: усе або на рівні підлоги (≤ 0.15 м), або на стінах / столах /
 * дахах — нічого, що виглядало б перешкодою без колізії. Усе злито в чотири меші (корпус,
 * світні деталі, написи, відблиски мокрої підлоги): чотири виклики малювання на всю локацію.
 */

// ================= Ручки для підгонки на око =================

/**
 * Відблиски ламп на мокрій підлозі: один адитивний меш із м'яких плям. Яскравість k — це
 * скільки світла додається в центрі плями всередині калюжі; на сухій плиті лишається частка dry.
 * Справжніх відбиттів немає: лише вершинні кольори й маска калюж (textures.ts, floorGlintMask).
 */
export const GLINT = {
  /** Загальний множник яскравості всіх відблисків (0 — вимкнути). */
  gain: 1,
  /** Частка відблиску на сухій плиті поза калюжами, 0..1. */
  dry: 0.28,
  /** Висота над підлогою, м: вище за розмітку, нижче за палети. */
  y: 0.035,
  /** Яскравість середнього кільця плями відносно центру: менше — гостріший «блік». */
  mid: 0.32,
  /** Смуга під аварійною лампою на стіні: довжина до центру арени, ширина, яскравість. */
  wallLamp: { len: 6.5, width: 2.4, k: 0.38 },
  /** Смуги від двох ламп обабіч кожного шлюзу. */
  airlock: { len: 5, width: 1.7, k: 0.42 },
  /** Широка пляма під світлом сектора (на радіусі R − 9). */
  pool: { r: 5.5, k: 0.16 },
  /** Кільце сяйва навколо реактора: від r0 до r1 (r1 ≤ 10 — межа плит реакторної зали). */
  reactor: { r0: 3, r1: 9.6, k: 0.4 },
  /** Відтінки за секторами: склад, лабораторія, оранжерея, палуба. */
  sector: PALETTE.sectorGlint,
  reactorColor: PALETTE.core,
  airlockColor: PALETTE.emergencyRed,
};

/** Скільки додаткового реквізиту (друга хвиля наповнення за концептом map.jpg). */
export const DENSITY = {
  /** Додаткових речей на даху кожного контейнера (бочки, палети з ящиком, згортки під тентом). */
  roofExtras: 2,
  /** Додаткових палет і стосів листів на підлозі складу (половина — попід стіною). */
  pallets: 10,
  /** Пультів на підвіконні ілюмінатора з кожного боку від шлюзу. */
  sillConsoles: 4,
  /** Крок плит доріжок в оранжереї, м. */
  paverStep: 1.15,
};

/** Куди новий реквізит не кладемо: радіуси навколо шлюзів, вентиляції й старту гравців, м. */
const KEEP = { airlock: 5, vent: 2.2, spawn: 3.5 };
/** Висота фарби на підлозі: над старою розміткою (до 0.018 м), під відблисками. */
const DECAL_Y = 0.02;
export const FLOOR_GLINT_NAME = 'floorGlints';

type V3 = [number, number, number];
/** Точка арени (x, y симуляції) на висоті h — у координатах three. */
const P = (x: number, y: number, h: number): V3 => [toX(x), h, toZ(y)];

const C = {
  pipe: 0x6a707c,
  pipeDark: 0x3a3e46,
  bracket: 0x2a2d33,
  panel: 0x4a4f58,
  vent: 0x23262c,
  yellow: 0xd8a830,
  pallet: 0x7a5a36,
  crate: [0x6b5236, 0x55606a, 0x8a6a3e, 0x3e5a4a],
  cable: 0x1c1e22,
  cableBlue: 0x24405a,
  barrel: [0x3a5a7a, 0x8a3a2a, 0x6a6e52],
  tarp: [0x3e4a3a, 0x44506a, 0x5a4a38],
  sheet: 0xb0b6c0,
  labPaint: 0x9fb4c8,
  paver: [0x5c615a, 0x666a60, 0x52574f],
  brass: 0x8a7a50,
  drip: 0x3a6a8a,
  consoleBody: 0x404654,
  screenOff: 0x0c1218,
  grass: [0x3f8a3c, 0x4f9a4a, 0x2f7034, 0x6ab04f],
  soil: 0x2e2419,
  flower: [0xd8584a, 0xe8c040, 0xb070e0, 0xf0f0f0],
  rail: 0x8a909c,
  carpet: 0x1f2a44,
  grate: 0x2a2c31,
  steel: 0x9aa0aa,
  lab: 0xd8dde4,
};
const G = {
  red: 0xff3a2a,
  cyan: 0x6fe8ff,
  green: 0x6aff8a,
  amber: 0xffc860,
  white: 0xf0f4ff,
};

/** Детермінований генератор: та сама локація щоразу. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function inside(o: Obstacle, x: number, y: number, m: number): boolean {
  if (o.kind === 'circle') return Math.hypot(x - o.x, y - o.y) < o.r + m;
  const dx = x - o.x;
  const dy = y - o.y;
  const c = Math.cos(o.rot);
  const s = Math.sin(o.rot);
  return Math.abs(dx * c + dy * s) < o.hw + m && Math.abs(-dx * s + dy * c) < o.hh + m;
}

/** Кут у секторі з центром mid і пів-шириною half (усе в радіанах). */
function inSector(a: number, mid: number, half: number): boolean {
  const d = Math.atan2(Math.sin(a - mid), Math.cos(a - mid));
  return Math.abs(d) <= half;
}

/** Плаский квадрат 1×1 у площині підлоги, нормаль угору: наліпка за 2 трикутники замість 12. */
const FLAT = shared(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));

/** Пласка смуга фарби або кабелю від a до b завширшки w (лежить горизонтально). */
function strip(color: number, a: V3, b: V3, w: number): Part {
  const dx = b[0] - a[0];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dz) || 1e-6;
  const m = new THREE.Matrix4().makeBasis(
    new THREE.Vector3((dz / len) * w, 0, (-dx / len) * w),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(dx, 0, dz),
  );
  m.setPosition((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return { geo: FLAT, color, m };
}

/** Пласка прямокутна наліпка sx×sz з поворотом навколо вертикалі. */
function decal(color: number, pos: V3, sx: number, sz: number, rot = 0): Part {
  return part(FLAT, color, pos, [sx, 1, sz], [0, rot, 0]);
}

const WEST = Math.PI;
const WINDOW_HALF = Math.PI / 4;
const AIRLOCK_ANGLES = [Math.PI / 2, 0, -Math.PI / 2, Math.PI];

export function buildDecor(map: MapDef): THREE.Group {
  const R = map.radius;
  const hull: Part[] = [];
  const glow: Part[] = [];
  const rand = rng(1337);
  const free = (x: number, y: number, m: number) =>
    Math.hypot(x, y) < R - 0.8 && !map.obstacles.some((o) => inside(o, x, y, m));
  const nearAirlock = (a: number, w: number) => AIRLOCK_ANGLES.some((b) => inSector(a, b, w));

  // ---------- Стіни: дві труби з кронштейнами, щитки, вентиляційні ґрати, LED-індикатори ----------
  const N = 120;
  const wallR = R - 0.12;
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2;
    const a1 = ((i + 1) / N) * Math.PI * 2;
    const am = (a0 + a1) / 2;
    if (inSector(am, WEST, WINDOW_HALF + 0.02) || nearAirlock(am, 0.1)) continue;
    for (const [h, r, col] of [
      [1.95, 0.07, C.pipe],
      [2.28, 0.05, C.pipeDark],
    ] as const)
      hull.push(
        seg(
          CYL,
          col,
          P(Math.cos(a0) * wallR, Math.sin(a0) * wallR, h),
          P(Math.cos(a1) * wallR, Math.sin(a1) * wallR, h),
          r * 2,
        ),
      );
    if (i % 5 === 0)
      hull.push(
        part(
          BOX,
          C.bracket,
          P(Math.cos(am) * (R - 0.06), Math.sin(am) * (R - 0.06), 2.1),
          [0.12, 0.5, 0.12],
          [0, am, 0],
        ),
      );
    if (i % 10 === 5) {
      // Щиток з індикатором або ґрати вентиляції — по черзі.
      const x = Math.cos(am) * (R - 0.05);
      const y = Math.sin(am) * (R - 0.05);
      if ((i / 10) % 2 < 1) {
        hull.push(part(BOX, C.panel, P(x, y, 1.15), [0.1, 0.7, 0.55], [0, am, 0]));
        glow.push(
          part(
            BOX,
            i % 20 === 5 ? G.green : G.amber,
            P(Math.cos(am) * (R - 0.11), Math.sin(am) * (R - 0.11), 1.35),
            [0.03, 0.06, 0.06],
            [0, am, 0],
          ),
        );
      } else {
        hull.push(part(BOX, C.vent, P(x, y, 0.45), [0.08, 0.5, 0.9], [0, am, 0]));
        for (let k = 0; k < 4; k++)
          hull.push(
            part(
              BOX,
              C.panel,
              P(Math.cos(am) * (R - 0.1), Math.sin(am) * (R - 0.1), 0.27 + k * 0.12),
              [0.03, 0.03, 0.85],
              [0, am, 0],
            ),
          );
      }
    }
  }

  // ---------- Реакторна зала: решітка навколо реактора, кабелі від пультів, шеврони біля проходів ----------
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    hull.push(
      seg(
        BOX,
        C.grate,
        P(Math.cos(a) * 2.75, Math.sin(a) * 2.75, 0.012),
        P(Math.cos(a) * 4.2, Math.sin(a) * 4.2, 0.012),
        0.06,
        0.02,
      ),
    );
  }
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const off = 0.25;
    for (const s of [-1, 1]) {
      const ox = -Math.sin(a) * off * s;
      const oy = Math.cos(a) * off * s;
      hull.push(
        seg(
          BOX,
          C.cable,
          P(Math.cos(a) * 2.8 + ox, Math.sin(a) * 2.8 + oy, 0.02),
          P(Math.cos(a) * 5.9 + ox, Math.sin(a) * 5.9 + oy, 0.02),
          0.12,
          0.04,
        ),
      );
    }
    glow.push(
      seg(
        BOX,
        G.red,
        P(Math.cos(a) * 3.0, Math.sin(a) * 3.0, 0.035),
        P(Math.cos(a) * 5.8, Math.sin(a) * 5.8, 0.035),
        0.04,
        0.01,
      ),
    );
  }
  for (const a of AIRLOCK_ANGLES)
    for (let k = 0; k < 3; k++) {
      // Шеврон «до реактора» у проході бортика: дві смужки під кутом.
      const r = 9.2 + k * 0.7;
      const cx = Math.cos(a) * r;
      const cy = Math.sin(a) * r;
      for (const s of [-1, 1]) {
        const tx = -Math.sin(a) * s;
        const ty = Math.cos(a) * s;
        hull.push(
          seg(
            BOX,
            C.yellow,
            P(cx + tx * 0.5 + Math.cos(a) * 0.3, cy + ty * 0.5 + Math.sin(a) * 0.3, 0.013),
            P(cx - Math.cos(a) * 0.1, cy - Math.sin(a) * 0.1, 0.013),
            0.14,
            0.012,
          ),
        );
      }
    }

  // ---------- Вантажний відсік (північ): жовті смуги проїздів, палети, ящики на дахах контейнерів ----------
  for (const ly of [15.25, 19.75]) {
    const half = Math.sqrt(Math.max(0, (R - 2) ** 2 - ly * ly));
    for (let x = -half; x < half - 0.6; x += 1.4)
      hull.push(part(BOX, C.yellow, P(x + 0.4, ly, 0.012), [0.8, 0.012, 0.1]));
  }
  // Що вже лежить на дахах і де стоять палети — щоб додатковий реквізит на них не наліз.
  const roofTaken = new Map<Obstacle, [number, number][]>();
  const palletAt: [number, number][] = [];
  for (const o of map.obstacles) {
    if (o.tag !== 'container' || o.kind !== 'rect') continue;
    const n = Math.floor(rand() * 4);
    const taken: [number, number][] = [];
    roofTaken.set(o, taken);
    for (let k = 0; k < n; k++) {
      const s = 0.55 + rand() * 0.3;
      const lx = (rand() - 0.5) * (o.hw * 2 - s);
      const ly = (rand() - 0.5) * (o.hh * 2 - s);
      taken.push([lx, ly]);
      hull.push(
        part(
          BOX,
          C.crate[Math.floor(rand() * C.crate.length)]!,
          P(o.x + lx, o.y + ly, o.height + s / 2),
          [s, s, s],
          [0, rand() * 0.6, 0],
        ),
      );
    }
  }
  for (let tries = 0, placed = 0; tries < 200 && placed < 12; tries++) {
    const a = Math.PI / 4 + rand() * (Math.PI / 2);
    const r = 12 + rand() * 14;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (!free(x, y, 1)) continue;
    const rot = rand() * Math.PI;
    hull.push(part(BOX, C.pallet, P(x, y, 0.07), [1.1, 0.14, 1.1], [0, rot, 0]));
    for (let k = -1; k <= 1; k++)
      hull.push(
        part(
          BOX,
          0x5a4228,
          P(x + Math.cos(rot) * k * 0.4, y - Math.sin(rot) * k * 0.4, 0.145),
          [0.14, 0.012, 1.1],
          [0, rot, 0],
        ),
      );
    palletAt.push([x, y]);
    placed++;
  }

  // ---------- Лабораторія (схід): обладнання на столах, кабелі до стіни, серверні шафи на стіні ----------
  let tableIdx = 0;
  for (const o of map.obstacles) {
    if (o.tag !== 'table' || o.kind !== 'rect') continue;
    const long = o.hw > o.hh;
    const L = (u: number, v: number, h: number): V3 => {
      // u — уздовж довгої сторони, v — поперек; у світ через поворот стола.
      const lx = long ? u : v;
      const ly = long ? v : u;
      const c = Math.cos(o.rot);
      const s = Math.sin(o.rot);
      return P(o.x + lx * c - ly * s, o.y + lx * s + ly * c, h);
    };
    const len = Math.max(o.hw, o.hh) * 2;
    const top = o.height + 0.01;
    hull.push(
      part(
        BOX,
        C.vent,
        L(-len * 0.15, 0.18, top + 0.015),
        [long ? 0.5 : 0.18, 0.03, long ? 0.18 : 0.5],
        [0, o.rot, 0],
      ),
    );
    // Штатив із колбами — світяться блакитним.
    hull.push(
      part(
        BOX,
        C.lab,
        L(len * 0.3, 0.1, top + 0.03),
        [long ? 0.4 : 0.14, 0.06, long ? 0.14 : 0.4],
        [0, o.rot, 0],
      ),
    );
    for (let k = -1; k <= 1; k++)
      glow.push(part(CYL, G.cyan, L(len * 0.3 + k * 0.12, 0.1, top + 0.15), [0.07, 0.18, 0.07]));
    // Мікроскоп: основа й нахилена труба.
    hull.push(part(BOX, C.steel, L(-len * 0.35, -0.15, top + 0.04), [0.18, 0.08, 0.18]));
    hull.push(
      seg(
        CYL,
        C.pipeDark,
        L(-len * 0.35, -0.15, top + 0.08),
        L(-len * 0.35 + 0.08, -0.12, top + 0.35),
        0.06,
      ),
    );
    // Друга хвиля: планшет зі світним екраном, балон і стос лотків — на боці без моніторів.
    glow.push(
      part(
        BOX,
        tableIdx % 2 ? G.green : G.cyan,
        L(len * 0.08, -0.32, top + 0.012),
        [0.2, 0.012, 0.2],
        [0, o.rot, 0],
      ),
    );
    hull.push(part(CYL, C.steel, L(-len * 0.44, -0.3, top + 0.11), [0.13, 0.22, 0.13]));
    hull.push(
      part(BOX, C.lab, L(len * 0.42, -0.32, top + 0.03), [0.22, 0.06, 0.22], [0, o.rot, 0]),
      part(BOX, C.panel, L(len * 0.42, -0.32, top + 0.075), [0.17, 0.03, 0.17], [0, o.rot, 0]),
    );
    tableIdx++;
    // Кабель від стола до найближчої стіни лабораторії — пласка смуга.
    const ex = Math.cos(Math.atan2(o.y, o.x)) * (R - 0.3);
    const ey = Math.sin(Math.atan2(o.y, o.x)) * (R - 0.3);
    hull.push(seg(BOX, C.cable, P(o.x, o.y, 0.015), P(ex, ey, 0.015), 0.07, 0.025));
  }
  for (let i = 0; i < 14; i++) {
    const a = -Math.PI / 4 + 0.12 + (i / 13) * (Math.PI / 2 - 0.24);
    if (nearAirlock(a, 0.12)) continue;
    const x = Math.cos(a) * (R - 0.1);
    const y = Math.sin(a) * (R - 0.1);
    hull.push(part(BOX, C.vent, P(x, y, 1.0), [0.16, 2.0, 0.9], [0, a, 0]));
    for (let k = 0; k < 6; k++)
      glow.push(
        part(
          BOX,
          (i + k) % 3 === 0 ? G.green : G.cyan,
          P(Math.cos(a) * (R - 0.19), Math.sin(a) * (R - 0.19), 0.35 + k * 0.28),
          [0.02, 0.03, 0.5],
          [0, a, 0],
        ),
      );
  }

  // ---------- Оранжерея (південь): ґрунт під клумбами, трава й квіти, поливна труба ----------
  for (const o of map.obstacles)
    if (o.tag === 'planter' && o.kind === 'circle')
      hull.push(part(CYL, C.soil, P(o.x, o.y, 0.006), [(o.r + 0.6) * 2, 0.012, (o.r + 0.6) * 2]));
  // Трава кущиками: центри куп, навколо кілька пучків по 3 травинки, зрідка квітка.
  for (let tries = 0, placed = 0; tries < 900 && placed < 140; tries++) {
    const a = -Math.PI / 4 - rand() * (Math.PI / 2);
    const r = 11.2 + rand() * 17;
    const cx = Math.cos(a) * r;
    const cy = Math.sin(a) * r;
    if (!free(cx, cy, 0.4)) continue;
    const col = C.grass[Math.floor(rand() * C.grass.length)]!;
    const tufts = 4 + Math.floor(rand() * 5);
    for (let t = 0; t < tufts; t++) {
      const x = cx + (rand() - 0.5) * 1.1;
      const y = cy + (rand() - 0.5) * 1.1;
      if (!free(x, y, 0.3)) continue;
      const h = 0.12 + rand() * 0.16;
      for (let k = 0; k < 3; k++)
        hull.push(
          part(
            CONE4,
            col,
            P(x + (rand() - 0.5) * 0.14, y + (rand() - 0.5) * 0.14, h / 2),
            [0.06, h, 0.06],
            [(rand() - 0.5) * 0.6, rand() * 3, (rand() - 0.5) * 0.6],
          ),
        );
      if (rand() < 0.15)
        hull.push(
          part(
            SPHERE,
            C.flower[Math.floor(rand() * C.flower.length)]!,
            P(x, y, h + 0.03),
            [0.09, 0.07, 0.09],
          ),
        );
    }
    placed++;
  }
  const irrR = R - 1.4;
  for (let k = 0; k < 24; k++) {
    const a0 = -Math.PI / 4 - 0.1 - (k / 24) * (Math.PI / 2 - 0.2);
    const a1 = -Math.PI / 4 - 0.1 - ((k + 1) / 24) * (Math.PI / 2 - 0.2);
    if (nearAirlock((a0 + a1) / 2, 0.12)) continue;
    hull.push(
      seg(
        CYL,
        0x3a6a8a,
        P(Math.cos(a0) * irrR, Math.sin(a0) * irrR, 0.06),
        P(Math.cos(a1) * irrR, Math.sin(a1) * irrR, 0.06),
        0.1,
      ),
    );
    if (k % 3 === 0)
      glow.push(
        part(
          BOX,
          G.amber,
          P(Math.cos(a0) * (R - 0.05), Math.sin(a0) * (R - 0.05), 2.45),
          [0.9, 0.06, 0.08],
          [0, a0 + Math.PI / 2, 0],
        ),
      );
  }

  // ---------- Оглядова палуба (захід): килим, поручні біля ілюмінатора, підсвітка підлоги ----------
  // Прямокутний килим з окантовкою й світлими смугами вздовж країв.
  hull.push(part(BOX, 0x2a3346, P(-20, 0, 0.006), [9.4, 0.012, 6.4]));
  hull.push(part(BOX, C.carpet, P(-20, 0, 0.009), [8.8, 0.012, 5.8]));
  for (const dz of [-1, 1])
    glow.push(part(BOX, G.white, P(-20, dz * 3.35, 0.02), [8.4, 0.012, 0.05]));
  const railR = R - 0.15;
  for (let k = 0; k <= 30; k++) {
    const a = WEST - WINDOW_HALF + (k / 30) * WINDOW_HALF * 2;
    if (inSector(a, WEST, 0.1)) continue;
    const x = Math.cos(a) * railR;
    const y = Math.sin(a) * railR;
    hull.push(part(BOX, C.rail, P(x, y, 0.5), [0.06, 1.0, 0.06]));
    if (k < 30) {
      const b = WEST - WINDOW_HALF + ((k + 1) / 30) * WINDOW_HALF * 2;
      if (inSector(b, WEST, 0.1)) continue;
      hull.push(
        seg(CYL, C.rail, P(x, y, 1.0), P(Math.cos(b) * railR, Math.sin(b) * railR, 1.0), 0.06),
      );
      glow.push(
        seg(
          BOX,
          G.cyan,
          P(Math.cos(a) * (R - 0.35), Math.sin(a) * (R - 0.35), 0.02),
          P(Math.cos(b) * (R - 0.35), Math.sin(b) * (R - 0.35), 0.02),
          0.05,
          0.01,
        ),
      );
    }
  }

  // =====================================================================================
  // Друга хвиля наповнення (концепт map.jpg удвічі щільніший). Свій генератор — стара
  // розкладка не зсувається. Те саме правило п. 47: пласке (≤ 0.15 м) або на стінах, столах,
  // дахах, підвіконні; нічого в проходах шлюзів, проходах бортика й на старті гравців.
  // =====================================================================================
  const rand2 = rng(4747);
  const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand2() * arr.length)]!;
  const keepOut = (x: number, y: number): boolean =>
    map.airlocks.some((a) => Math.hypot(x - a.x, y - a.y) < KEEP.airlock) ||
    map.vents.some((v) => Math.hypot(x - v.x, y - v.y) < KEEP.vent) ||
    map.playerSpawns.some((p) => Math.hypot(x - p.x, y - p.y) < KEEP.spawn) ||
    // Проходи бортика реакторної зали: коридор завширшки 5.6 м уздовж кожної сторони світу.
    AIRLOCK_ANGLES.some((b) => {
      const rad = x * Math.cos(b) + y * Math.sin(b);
      const tan = -x * Math.sin(b) + y * Math.cos(b);
      return rad > 8 && rad < 13.5 && Math.abs(tan) < 2.8;
    });
  /** Точка на стіні/біля неї: кут a, радіус r, зсув уздовж стіни t, висота h. */
  const W = (a: number, r: number, t: number, h: number): V3 =>
    P(Math.cos(a) * r - Math.sin(a) * t, Math.sin(a) * r + Math.cos(a) * t, h);
  /** Кутики фарбою навколо прямокутної перешкоди: «місце» контейнера чи стола. */
  const cornerMarks = (o: Obstacle, margin: number, len: number, w: number, color: number) => {
    if (o.kind !== 'rect') return;
    const c = Math.cos(o.rot);
    const s = Math.sin(o.rot);
    const at = (lx: number, ly: number): [number, number] => [
      o.x + lx * c - ly * s,
      o.y + lx * s + ly * c,
    ];
    for (const sx of [-1, 1])
      for (const sy of [-1, 1]) {
        const lx = sx * (o.hw + margin);
        const ly = sy * (o.hh + margin);
        const [cx, cy] = at(lx, ly);
        if (keepOut(cx, cy) || Math.hypot(cx, cy) > R - 1) continue;
        const [ax, ay] = at(lx - sx * len, ly);
        const [bx, by] = at(lx, ly - sy * len);
        hull.push(
          strip(color, P(cx, cy, DECAL_Y), P(ax, ay, DECAL_Y), w),
          strip(color, P(cx, cy, DECAL_Y), P(bx, by, DECAL_Y), w),
        );
      }
  };

  // ---------- Склад: речі на дахах, кутики місць контейнерів, стрілки проїздів ----------
  for (const o of map.obstacles) {
    if (o.tag !== 'container' || o.kind !== 'rect') continue;
    cornerMarks(o, 0.3, 0.55, 0.09, C.yellow);
    const taken = roofTaken.get(o) ?? [];
    for (let k = 0, tries = 0; k < DENSITY.roofExtras && tries < 14; tries++) {
      const lx = (rand2() - 0.5) * (o.hw * 2 - 1.1);
      const ly = (rand2() - 0.5) * (o.hh * 2 - 0.95);
      if (taken.some(([tx, ty]) => Math.hypot(tx - lx, ty - ly) < 0.95)) continue;
      taken.push([lx, ly]);
      k++;
      const x = o.x + lx;
      const y = o.y + ly;
      const kind = rand2();
      const rot = (rand2() - 0.5) * 0.5;
      if (kind < 0.4) {
        hull.push(part(CYL, pick(C.barrel), P(x, y, o.height + 0.3), [0.46, 0.6, 0.46]));
      } else if (kind < 0.75) {
        const s = 0.4 + rand2() * 0.12;
        hull.push(
          part(BOX, C.pallet, P(x, y, o.height + 0.05), [0.9, 0.1, 0.9], [0, rot, 0]),
          part(BOX, pick(C.crate), P(x, y, o.height + 0.1 + s / 2), [s, s, s], [0, rot + 0.3, 0]),
        );
      } else {
        // Згорток під тентом, перехоплений жовтим ременем.
        hull.push(
          part(BOX, pick(C.tarp), P(x, y, o.height + 0.13), [1.0, 0.26, 0.7], [0, rot, 0]),
          part(BOX, C.yellow, P(x, y, o.height + 0.135), [0.07, 0.28, 0.72], [0, rot, 0]),
        );
      }
    }
  }
  // Стрілки напрямку обабіч смуг проїздів (не під написом відсіку й не на вентиляції).
  for (const [ly, xs, dir] of [
    [15.25, [-17, -10, 10, 17], 1],
    [19.75, [-13, -6, 6, 13], -1],
  ] as const)
    for (const ax of xs) {
      const ay = ly + 0.55;
      if (!free(ax, ay, 0.3) || keepOut(ax, ay)) continue;
      for (const s of [-1, 1])
        hull.push(
          strip(
            C.yellow,
            P(ax + dir * 0.35, ay, DECAL_Y),
            P(ax - dir * 0.25, ay + s * 0.32, DECAL_Y),
            0.1,
          ),
        );
    }
  // Ще палети й стоси листів: половина попід північною стіною.
  for (let tries = 0, placed = 0; tries < 400 && placed < DENSITY.pallets; tries++) {
    const a = Math.PI / 4 + 0.06 + rand2() * (Math.PI / 2 - 0.12);
    const r = placed % 2 === 0 ? 26.6 + rand2() * 1.8 : 12 + rand2() * 14;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (!free(x, y, 1) || keepOut(x, y)) continue;
    if (palletAt.some(([px, py]) => Math.hypot(px - x, py - y) < 1.9)) continue;
    palletAt.push([x, y]);
    const rot = rand2() * Math.PI;
    if (rand2() < 0.5) {
      hull.push(part(BOX, C.pallet, P(x, y, 0.07), [1.1, 0.14, 1.1], [0, rot, 0]));
      for (let k = -1; k <= 1; k++)
        hull.push(
          part(
            BOX,
            0x5a4228,
            P(x + Math.cos(rot) * k * 0.4, y - Math.sin(rot) * k * 0.4, 0.145),
            [0.14, 0.012, 1.1],
            [0, rot, 0],
          ),
        );
    } else {
      hull.push(
        part(BOX, C.steel, P(x, y, 0.05), [1.3, 0.1, 0.8], [0, rot, 0]),
        part(BOX, C.sheet, P(x, y, 0.115), [1.2, 0.03, 0.72], [0, rot + 0.08, 0]),
      );
    }
    placed++;
  }
  // Північна стіна: полиці з ящиками й розподільні коробки з кабелями до труб — у проміжках
  // між кронштейнами, лампами й щитками (ті стоять із кроком 15°).
  for (let k = 0; k < 24; k++) {
    const base = ((k * 15 + 1.5) * Math.PI) / 180;
    const aShelf = base + (4.5 * Math.PI) / 180;
    if (inSector(aShelf, Math.PI / 2, Math.PI / 4 - 0.03) && !nearAirlock(aShelf, 0.13)) {
      hull.push(part(BOX, C.steel, W(aShelf, R - 0.2, 0, 1.2), [0.34, 0.05, 1.1], [0, aShelf, 0]));
      for (const t of [-0.45, 0.45])
        hull.push(
          part(BOX, C.bracket, W(aShelf, R - 0.18, t, 1.08), [0.3, 0.2, 0.05], [0, aShelf, 0]),
        );
      for (const t of [-0.35, 0, 0.35]) {
        if (rand2() < 0.25) continue;
        const s = 0.24 + rand2() * 0.08;
        hull.push(
          part(
            BOX,
            pick(C.crate),
            W(aShelf, R - 0.21, t, 1.225 + s / 2),
            [s, s, s],
            [0, aShelf + (rand2() - 0.5) * 0.3, 0],
          ),
        );
      }
    }
    const aBox = base + (12.1 * Math.PI) / 180;
    if (inSector(aBox, Math.PI / 2, Math.PI / 4 - 0.03) && !nearAirlock(aBox, 0.13)) {
      hull.push(part(BOX, C.panel, W(aBox, R - 0.08, 0, 1.5), [0.14, 0.4, 0.5], [0, aBox, 0]));
      for (const t of [-0.15, 0, 0.15])
        hull.push(
          part(BOX, C.pipeDark, W(aBox, R - 0.08, t, 1.825), [0.05, 0.25, 0.05], [0, aBox, 0]),
        );
      hull.push(part(BOX, C.pipeDark, W(aBox, R - 0.06, 0, 0.65), [0.05, 1.3, 0.05], [0, aBox, 0]));
      glow.push(
        part(
          BOX,
          pick([G.green, G.amber, G.red]),
          W(aBox, R - 0.16, 0.12, 1.6),
          [0.03, 0.05, 0.05],
          [0, aBox, 0],
        ),
      );
    }
  }

  // ---------- Лабораторія: кутики «чистої зони» біля столів, кабельна траса попід стіною ----------
  for (const o of map.obstacles) if (o.tag === 'table') cornerMarks(o, 0.3, 0.4, 0.06, C.labPaint);
  {
    const n = 26;
    const from = -Math.PI / 4 + 0.14;
    const span = Math.PI / 2 - 0.28;
    const r = R - 0.75;
    for (let k = 0; k < n; k++) {
      const a0 = from + (k / n) * span;
      const a1 = from + ((k + 1) / n) * span;
      if (nearAirlock((a0 + a1) / 2, 0.15)) continue;
      hull.push(
        strip(C.cable, W(a0, r, 0, DECAL_Y + 0.004), W(a1, r, 0, DECAL_Y + 0.004), 0.12),
        strip(
          C.cableBlue,
          W(a0, r - 0.16, 0, DECAL_Y + 0.004),
          W(a1, r - 0.16, 0, DECAL_Y + 0.004),
          0.07,
        ),
      );
      // Хомут через обидва кабелі.
      if (k % 4 === 1)
        hull.push(
          strip(
            C.yellow,
            W(a0, r - 0.24, 0, DECAL_Y + 0.01),
            W(a0, r + 0.1, 0, DECAL_Y + 0.01),
            0.06,
          ),
        );
    }
  }

  // ---------- Оранжерея: доріжки з плит між клумбами, крапельні трубки до клумб ----------
  for (const pr of [15.8, 25.6]) {
    const n = Math.floor(((Math.PI / 2) * pr) / DENSITY.paverStep);
    for (let k = 1; k < n; k++) {
      const a = -Math.PI / 4 - (k / n) * (Math.PI / 2);
      const x = Math.cos(a) * pr;
      const y = Math.sin(a) * pr;
      const rot = a + (rand2() - 0.5) * 0.35;
      const size = 0.55 + rand2() * 0.14;
      if (!free(x, y, 0.5) || keepOut(x, y) || nearAirlock(a, 0.12)) continue;
      hull.push(decal(pick(C.paver), P(x, y, DECAL_Y), size, size, rot));
    }
  }
  for (const o of map.obstacles) {
    if (o.tag !== 'planter' || o.kind !== 'circle') continue;
    const a = Math.atan2(o.y, o.x);
    if (nearAirlock(a, 0.13)) continue;
    const r0 = Math.hypot(o.x, o.y) + o.r;
    hull.push(strip(C.drip, W(a, r0, 0, DECAL_Y + 0.004), W(a, irrR, 0, DECAL_Y + 0.004), 0.06));
  }

  // ---------- Палуба: латунні дуги в підлозі, пульти на підвіконні ілюмінатора ----------
  // Відсік навмисно порожній (найкраще видно дронів): на підлозі лише пласка інкрустація,
  // пульти стоять за поручнем на рамі ілюмінатора — поза ареною.
  {
    const n = 24;
    const half = WINDOW_HALF - 0.05;
    for (let k = 0; k < n; k++) {
      const a0 = WEST - half + (k / n) * half * 2;
      const a1 = WEST - half + ((k + 1) / n) * half * 2;
      if (inSector((a0 + a1) / 2, WEST, 0.16)) continue;
      hull.push(
        strip(C.brass, W(a0, R - 2.4, 0, DECAL_Y), W(a1, R - 2.4, 0, DECAL_Y), 0.07),
        strip(C.brass, W(a0, R - 3.1, 0, DECAL_Y), W(a1, R - 3.1, 0, DECAL_Y), 0.03),
      );
      if (k % 3 === 1) glow.push(decal(G.cyan, W(a0, R - 2.75, 0, DECAL_Y + 0.004), 0.1, 0.1, a0));
    }
    const tilt = 0.35;
    for (const side of [-1, 1])
      for (let k = 0; k < DENSITY.sillConsoles; k++) {
        // Кути підібрані між ребрами рами (±15°, ±30°) і поза дверима шлюзу.
        const a = WEST + side * (0.16 + k * 0.155);
        const rc = R + 0.42;
        hull.push(
          part(BOX, C.consoleBody, W(a, rc, 0, 0.54), [0.5, 0.28, 1.2], [0, a, 0]),
          part(BOX, C.screenOff, W(a, rc - 0.04, 0, 0.75), [0.36, 0.02, 1.0], [0, a, tilt]),
        );
        const col = (k + (side > 0 ? 1 : 0)) % 2 ? G.amber : G.cyan;
        for (const [d, w, t] of [
          [0.09, 0.8, 0],
          [-0.03, 0.45, -0.17],
          [-0.11, 0.3, 0.2],
        ] as const)
          glow.push(
            part(
              BOX,
              col,
              W(a, rc - 0.04 + d * Math.cos(tilt), t, 0.765 + d * Math.sin(tilt)),
              [0.035, 0.012, w],
              [0, a, tilt],
            ),
          );
      }
  }

  // ---------- Реакторна зала: сервісні люки в підлозі, кабелі від пультів під бортик ----------
  for (let q = 0; q < 4; q++)
    for (const off of [-1, 1]) {
      const a = Math.PI / 4 + (q * Math.PI) / 2 + off * ((20 * Math.PI) / 180);
      const x = Math.cos(a) * 8.4;
      const y = Math.sin(a) * 8.4;
      if (keepOut(x, y)) continue;
      hull.push(decal(C.grate, P(x, y, DECAL_Y), 1, 1, a));
      for (const u of [-0.42, 0.42])
        for (const v of [-0.42, 0.42])
          hull.push(decal(C.yellow, W(a, 8.4 + u, v, DECAL_Y + 0.004), 0.16, 0.16, a));
      glow.push(decal(G.amber, P(x, y, DECAL_Y + 0.004), 0.09, 0.09, a));
    }
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    for (const t of [-0.2, 0.2])
      hull.push(
        strip(C.cable, W(a, 7.05, t, DECAL_Y + 0.004), W(a, 13.8, t, DECAL_Y + 0.004), 0.1),
      );
    glow.push(strip(G.red, W(a, 7.2, 0, DECAL_Y + 0.004), W(a, 10.1, 0, DECAL_Y + 0.004), 0.035));
  }

  const group = new THREE.Group();
  const hullMesh = new THREE.Mesh(
    merge(hull),
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.7,
      metalness: 0.35,
      flatShading: true,
    }),
  );
  // Без проходу тіней: дрібниці на підлозі й стінах тіні майже не дають, а трикутників багато.
  hullMesh.castShadow = false;
  hullMesh.receiveShadow = true;
  // Світні деталі: колір понад 1 — їх підхоплює bloom (поріг 0.9).
  const glowMesh = new THREE.Mesh(
    merge(glow),
    new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(1.6, 1.6, 1.6) }),
  );
  group.add(hullMesh, glowMesh, sectorLabels(), floorGlints(map));
  // Уже зібрано в чотири меші: batchStatic не має що тут зливати.
  group.userData.dynamic = true;
  return group;
}

/** Назви відсіків, нанесені фарбою на підлогу: одна текстура-атлас, один меш. */
function sectorLabels(): THREE.Mesh {
  const labels: [string, number, number, number][] = [
    ['ВАНТАЖНИЙ ВІДСІК', 0, 15.25, 7.2],
    ['ЛАБОРАТОРІЯ', 18.5, 4.2, 5.4],
    ['ОРАНЖЕРЕЯ', -0.4, -12.7, 4.6],
    ['ОГЛЯДОВА ПАЛУБА', -20, 0, 7.0],
  ];
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 512;
  const ctx = cv.getContext('2d')!;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = "800 82px 'Inter', system-ui, sans-serif";
  ctx.fillStyle = 'rgba(232,236,244,0.9)';
  labels.forEach(([text], i) => ctx.fillText(text, 512, 64 + i * 128, 1000));
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const geos = labels.map(([, x, y, w], i) => {
    const g = new THREE.PlaneGeometry(w, w / 8).rotateX(-Math.PI / 2);
    const uv = g.getAttribute('uv');
    for (let k = 0; k < uv.count; k++) uv.setY(k, 1 - (i + 1 - uv.getY(k)) / 4);
    g.translate(toX(x), 0.016, toZ(y));
    return g;
  });
  const geo = mergeGeometries(geos)!;
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      map: tex,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      roughness: 0.8,
    }),
  );
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Відблиски на мокрій підлозі: м'які адитивні плями під аварійними лампами стіни, обабіч
 * шлюзів, під світлом секторів і навколо реактора. Один меш, один матеріал: колір — у вершинах
 * (центр плями яскравий, край чорний, тобто нічого не додає), маска калюж — текстурою з тими
 * самими UV, що й карта шорсткості підлоги. Жодних відбиттів, проходів рендеру й джерел світла.
 */
function floorGlints(map: MapDef): THREE.Mesh {
  const R = map.radius;
  const pos: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  const c = new THREE.Color();
  /** Вершина в координатах симуляції; span — пів-ширина, яку покриває UV підлоги в цьому місці. */
  const vert = (x: number, y: number, k: number, span: number) => {
    pos.push(toX(x), GLINT.y, toZ(y));
    col.push(c.r * k, c.g * k, c.b * k);
    uv.push(0.5 + x / (2 * span), 0.5 + y / (2 * span));
  };
  /**
   * Еліптична пляма: центр (cx, cy), вісь (ux, uy) з пів-довжиною la, поперек — lb. Найяскравіша
   * точка зсунута вздовж осі на hot (у частках la): смуга від лампи яскрава біля стіни й тане
   * до центру арени.
   */
  const blob = (
    color: number,
    k: number,
    cx: number,
    cy: number,
    ux: number,
    uy: number,
    la: number,
    lb: number,
    hot: number,
    n = 12,
  ) => {
    c.setHex(color);
    const hx = cx + ux * la * hot;
    const hy = cy + uy * la * hot;
    const rim = (i: number): [number, number] => {
      const t = (i / n) * Math.PI * 2;
      const p = Math.cos(t) * la;
      const q = Math.sin(t) * lb;
      return [cx + ux * p - uy * q, cy + uy * p + ux * q];
    };
    const km = k * GLINT.mid;
    for (let i = 0; i < n; i++) {
      const [ax, ay] = rim(i);
      const [bx, by] = rim(i + 1);
      const max = (hx + ax) / 2;
      const may = (hy + ay) / 2;
      const mbx = (hx + bx) / 2;
      const mby = (hy + by) / 2;
      vert(hx, hy, k, R);
      vert(max, may, km, R);
      vert(mbx, mby, km, R);
      vert(max, may, km, R);
      vert(ax, ay, 0, R);
      vert(bx, by, 0, R);
      vert(max, may, km, R);
      vert(bx, by, 0, R);
      vert(mbx, mby, km, R);
    }
  };

  // Аварійні лампи по периметру (ті самі кути, що в arena.ts): смуга від стіни до центру,
  // відтінок — за сектором. На заході ламп немає: там ілюмінатор.
  for (let i = 0; i < 24; i++) {
    const a = ((i + 0.5) / 24) * Math.PI * 2;
    if (inSector(a, WEST, WINDOW_HALF)) continue;
    const s = [0, 1, 2, 3].find((q) => inSector(a, Math.PI / 2 - (q * Math.PI) / 2, Math.PI / 4));
    const { len, width, k } = GLINT.wallLamp;
    const rc = R - 0.2 - len / 2;
    blob(
      GLINT.sector[s ?? 0]!,
      k,
      Math.cos(a) * rc,
      Math.sin(a) * rc,
      Math.cos(a),
      Math.sin(a),
      len / 2,
      width / 2,
      0.6,
    );
  }
  // Дві червоні лампи обабіч кожного шлюзу.
  for (const lock of map.airlocks) {
    const a = Math.atan2(lock.y, lock.x);
    const { len, width, k } = GLINT.airlock;
    const rc = R - 0.2 - len / 2;
    for (const side of [-1, 1])
      blob(
        GLINT.airlockColor,
        k,
        Math.cos(a) * rc - Math.sin(a) * side * 2.5,
        Math.sin(a) * rc + Math.cos(a) * side * 2.5,
        Math.cos(a),
        Math.sin(a),
        len / 2,
        width / 2,
        0.6,
      );
  }
  // Світло секторів: широка слабка пляма під кожним джерелом.
  for (let s = 0; s < 4; s++) {
    const a = Math.PI / 2 - (s * Math.PI) / 2;
    const { r, k } = GLINT.pool;
    blob(
      GLINT.sector[s]!,
      k,
      Math.cos(a) * (R - 9),
      Math.sin(a) * (R - 9),
      Math.cos(a),
      Math.sin(a),
      r,
      r,
      0,
      16,
    );
  }
  // Сяйво реактора: кільце, яскраве біля основи й згасле до бортика. Плити реакторної зали
  // мають власні UV (діаметр 20 м), тому span тут 10, а не R.
  {
    const { r0, r1, k } = GLINT.reactor;
    c.setHex(GLINT.reactorColor);
    const rm = r0 + (r1 - r0) * 0.4;
    const n = 40;
    const ring = (ra: number, ka: number, rb: number, kb: number) => {
      for (let i = 0; i < n; i++) {
        const t0 = (i / n) * Math.PI * 2;
        const t1 = ((i + 1) / n) * Math.PI * 2;
        const c0 = Math.cos(t0);
        const s0 = Math.sin(t0);
        const c1 = Math.cos(t1);
        const s1 = Math.sin(t1);
        vert(c0 * ra, s0 * ra, ka, 10);
        vert(c0 * rb, s0 * rb, kb, 10);
        vert(c1 * rb, s1 * rb, kb, 10);
        vert(c0 * ra, s0 * ra, ka, 10);
        vert(c1 * rb, s1 * rb, kb, 10);
        vert(c1 * ra, s1 * ra, ka, 10);
      }
    };
    ring(r0, k, rm, k * GLINT.mid);
    ring(rm, k * GLINT.mid, r1, 0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({
      map: floorGlintMask(GLINT.dry),
      vertexColors: true,
      color: new THREE.Color(GLINT.gain, GLINT.gain, GLINT.gain),
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
    }),
  );
  mesh.name = FLOOR_GLINT_NAME;
  return mesh;
}
