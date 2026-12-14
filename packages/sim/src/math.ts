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

/*
 * Детермінована математика (пункт 2-02; рішення D-009). Math.sin, cos, atan2, exp, hypot і
 * оператор ** рушії браузерів рахують кожен по-своєму, з різницею в останньому розряді, і
 * другий екран в іншому браузері розходився б із головним. Тут — лише +, −, ×, ÷, Math.sqrt,
 * Math.round і Math.abs: їх IEEE 754 визначає точно, тож результат однаковий у V8, SpiderMonkey
 * і JavaScriptCore. Ядра поліномів — з fdlibm (sun.com, вільна ліцензія), точність ~1e-16.
 * ESLint забороняє в симуляції Math.sin тощо й ** (eslint.config.js).
 */

/** Квадрат: замість `x ** 2`. */
export function sq(x: number): number {
  return x * x;
}

/** Довжина вектора: замість Math.hypot. */
export function dhypot(x: number, y: number): number {
  return Math.sqrt(x * x + y * y);
}

const PIO2_1 = 1.5707963267341256; // перші 33 біти π/2
const PIO2_1T = 6.077100506506192e-11; // π/2 − PIO2_1
const INV_PIO2 = 0.6366197723675814; // 2/π

function kSin(x: number): number {
  const z = x * x;
  const v = z * x;
  const r =
    8.33333333332249e-3 +
    z *
      (-1.984126982985795e-4 +
        z * (2.7557313707070068e-6 + z * (-2.5050760253406863e-8 + z * 1.58969099521155e-10)));
  return x + v * (-1.6666666666666632e-1 + z * r);
}

function kCos(x: number): number {
  const z = x * x;
  const r =
    z *
    (4.1666666666666602e-2 +
      z *
        (-1.388888888887411e-3 +
          z *
            (2.480158728947673e-5 +
              z *
                (-2.7557314351390663e-7 +
                  z * (2.087572321298175e-9 + z * -1.1359647557788195e-11)))));
  return 1 - (0.5 * z - z * r);
}

/** Зведення до [−π/4, π/4] і номер чверті. Для кутів гри (|x| ≲ 1e6) точність повна. */
let reduced = 0;
function quadrant(x: number): number {
  const q = Math.round(x * INV_PIO2);
  reduced = x - q * PIO2_1 - q * PIO2_1T;
  return ((q % 4) + 4) % 4;
}

export function dsin(x: number): number {
  switch (quadrant(x)) {
    case 0:
      return kSin(reduced);
    case 1:
      return kCos(reduced);
    case 2:
      return -kSin(reduced);
    default:
      return -kCos(reduced);
  }
}

export function dcos(x: number): number {
  switch (quadrant(x)) {
    case 0:
      return kCos(reduced);
    case 1:
      return -kSin(reduced);
    case 2:
      return -kCos(reduced);
    default:
      return kSin(reduced);
  }
}

const ATAN_HI = [
  4.636476090008061e-1, 7.853981633974483e-1, 9.827937232473291e-1, 1.5707963267948966,
];
const ATAN_LO = [
  2.2698777452961687e-17, 3.061616997868383e-17, 1.3903311031230998e-17, 6.123233995736766e-17,
];

function datan(v: number): number {
  const neg = v < 0;
  let x = neg ? -v : v;
  let id = -1;
  if (x >= 0.4375) {
    if (x < 1.1875) {
      if (x < 0.6875) {
        id = 0;
        x = (2 * x - 1) / (2 + x);
      } else {
        id = 1;
        x = (x - 1) / (x + 1);
      }
    } else if (x < 2.4375) {
      id = 2;
      x = (x - 1.5) / (1 + 1.5 * x);
    } else {
      id = 3;
      x = -1 / x;
    }
  }
  const z = x * x;
  const w = z * z;
  const s1 =
    z *
    (3.333333333333293e-1 +
      w *
        (1.4285714272503466e-1 +
          w *
            (9.090887133436507e-2 +
              w *
                (6.661073137387531e-2 + w * (4.976877994615932e-2 + w * 1.6285820115365782e-2)))));
  const s2 =
    w *
    (-1.9999999999876483e-1 +
      w *
        (-1.111111040546236e-1 +
          w * (-7.69187620504483e-2 + w * (-5.833570133790573e-2 + w * -3.6531572744216916e-2))));
  if (id < 0) {
    const r = x - x * (s1 + s2);
    return neg ? -r : r;
  }
  const r = ATAN_HI[id]! - (x * (s1 + s2) - ATAN_LO[id]! - x);
  return neg ? -r : r;
}

/** Кут вектора (y, x): замість Math.atan2. */
export function datan2(y: number, x: number): number {
  if (x > 0) return datan(y / x);
  if (x < 0) return y >= 0 ? datan(y / x) + Math.PI : datan(y / x) - Math.PI;
  if (y > 0) return Math.PI / 2;
  if (y < 0) return -Math.PI / 2;
  return 0;
}

/** Арксинус: замість Math.asin. */
export function dasin(x: number): number {
  return datan2(x, Math.sqrt((1 - x) * (1 + x)));
}

const LN2_HI = 6.931471803691238e-1;
const LN2_LO = 1.9082149292705877e-10;

/** Експонента: замість Math.exp. */
export function dexp(x: number): number {
  if (x > 709) return Infinity;
  if (x < -745) return 0;
  const k = Math.round(x / 0.6931471805599453);
  const hi = x - k * LN2_HI;
  const lo = k * LN2_LO;
  const r = hi - lo;
  const t = r * r;
  const c =
    r -
    t *
      (1.6666666666666602e-1 +
        t *
          (-2.7777777777015593e-3 +
            t * (6.613756321437934e-5 + t * (-1.6533902205465252e-6 + t * 4.1381367970572385e-8))));
  let y = 1 - ((r * c) / (c - 2) + lo - hi);
  // Множення на 2^k точне: лише зміна порядку.
  let n = k;
  while (n > 0) {
    y *= 2;
    n--;
  }
  while (n < 0) {
    y *= 0.5;
    n++;
  }
  return y;
}
