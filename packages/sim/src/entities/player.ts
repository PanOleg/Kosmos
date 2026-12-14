import type { ClassId } from '../config/balance';
import type { ModuleId } from '../config/modules';

/** Робочий стан модулів гравця (2-05): таймери в тиках, лічильники. */
export interface ModState {
  /** Подвійний ривок: заряди й тики до наступного. */
  charges: number;
  chargeT: number;
  /** Чисте ухилення: тики до наступного повернення ривка. */
  cleanCd: number;
  /** Запасний щит уже спрацював у цій хвилі. */
  windUsed: boolean;
  adrenT: number;
  /** Скільки тиків стоїть на місці (Опора). */
  stillT: number;
  /** Фокус: індекс цілі й кількість влучань поспіль. */
  focusIdx: number;
  focusN: number;
  avengeT: number;
  /** Лічильник пострілів для кожного п'ятого (Розрив) і четвертого (Транквілізатор). */
  shots: number;
  /** Маяк Медика: де стоїть поле. */
  fieldX: number;
  fieldY: number;
  /** Ударний ривок: кого вже зачепив цей ривок (−1 — порожньо). */
  shock: number[];
  /** Статичний слід Техніка: відрізок і тики до зникнення. */
  stX0: number;
  stY0: number;
  stX1: number;
  stY1: number;
  stT: number;
}

export const SHOCK_SLOTS = 12;

export function createModState(): ModState {
  return {
    charges: 0,
    chargeT: 0,
    cleanCd: 0,
    windUsed: false,
    adrenT: 0,
    stillT: 0,
    focusIdx: -1,
    focusN: 0,
    avengeT: 0,
    shots: 0,
    fieldX: 0,
    fieldY: 0,
    shock: new Array<number>(SHOCK_SLOTS).fill(-1),
    stX0: 0,
    stY0: 0,
    stX1: 0,
    stY1: 0,
    stT: 0,
  };
}

export interface Player {
  slot: number;
  classId: ClassId;
  x: number;
  y: number;
  /** Попередня позиція для інтерполяції рендеру. */
  px: number;
  py: number;
  vx: number;
  vy: number;
  /** Куди дивиться/цілиться, одиничний вектор. */
  fx: number;
  fy: number;
  hp: number;
  maxHp: number;
  down: boolean;
  /** Тики, що лишилися в ривку. */
  dashT: number;
  dashCd: number;
  dashDx: number;
  dashDy: number;
  /** Тики невразливості (ривок, підйом). */
  invuln: number;
  /** Щит-сфера Інженера: скільки шкоди ще поглине, скільки було, тики до зникнення. */
  shield: number;
  shieldMax: number;
  shieldT: number;
  /** Чий це щит-сфера (слот Інженера), −1 — не від Інженера. */
  shieldBy: number;
  prevDash: boolean;
  prevAbility: boolean;
  /** Цього тику натиснуто здібність (передній фронт кнопки). */
  abilityPressed: boolean;
  /** Тики до готовності здібності. */
  abilityCd: number;
  /** Тики дії здібності (перевантаження, поле); 0 — не активна. */
  abilityT: number;
  /** Тики перегріву Штурмовика після перевантаження: стріляти не можна. */
  overheatT: number;
  /** Рівні покращень 0..3. */
  upg: { weapon: number; armor: number; ability: number };
  /** Номер товару, натиснутий цього тику (передній фронт), 0 — нічого. */
  buyPressed: number;
  prevBuy: number;
  /** Аптечку вже куплено в цій паузі. */
  medkitBought: boolean;
  /** Тики до вибування упалого (поки чекає на підйом). */
  bleedT: number;
  /** Вибув до наступної хвилі: не врятували вчасно. */
  out: boolean;
  /** Кого піднімає (слот), −1 — нікого; і скільки тиків уже тримає. */
  reviving: number;
  reviveT: number;
  /** Соло: залишок автопідйомів; чи вже куплено додаткове життя. */
  autoRevives: number;
  lifeBought: boolean;
  fireCd: number;
  /** Ід ворога-цілі, -1 якщо немає. */
  target: number;
  parts: number;
  /** Узяті модулі (2-05), у порядку вибору. */
  mods: ModuleId[];
  /** Картки поточного вибору; порожньо — вибору немає. */
  offer: ModuleId[];
  /** Скільки виборів уже було й скільки разів перекидав картки. */
  offers: number;
  rerolls: number;
  ms: ModState;
  stats: {
    kills: number;
    partsCollected: number;
    partsSpent: number;
    revives: number;
    /** Скільки разів падав. */
    downs: number;
    damageDealt: number;
    damageTaken: number;
  };
}

export function createPlayer(
  slot: number,
  classId: ClassId,
  x: number,
  y: number,
  hp: number,
): Player {
  return {
    slot,
    classId,
    x,
    y,
    px: x,
    py: y,
    vx: 0,
    vy: 0,
    fx: 1,
    fy: 0,
    hp,
    maxHp: hp,
    down: false,
    dashT: 0,
    dashCd: 0,
    dashDx: 0,
    dashDy: 0,
    invuln: 0,
    shield: 0,
    shieldMax: 0,
    shieldT: 0,
    shieldBy: -1,
    prevDash: false,
    prevAbility: false,
    abilityPressed: false,
    abilityCd: 0,
    abilityT: 0,
    overheatT: 0,
    upg: { weapon: 0, armor: 0, ability: 0 },
    buyPressed: 0,
    prevBuy: 0,
    medkitBought: false,
    bleedT: 0,
    out: false,
    reviving: -1,
    reviveT: 0,
    autoRevives: 0,
    lifeBought: false,
    fireCd: 0,
    target: -1,
    parts: 0,
    mods: [],
    offer: [],
    offers: 0,
    rerolls: 0,
    ms: createModState(),
    stats: {
      kills: 0,
      partsCollected: 0,
      partsSpent: 0,
      revives: 0,
      downs: 0,
      damageDealt: 0,
      damageTaken: 0,
    },
  };
}
