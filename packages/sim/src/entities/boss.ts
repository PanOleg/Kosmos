/**
 * Стан фінального боса поза його тілом-ворогом: фаза, таймери атак, лазерна сітка, шлюз.
 * Простий об'єкт — серіалізується разом з GameState.
 */
export interface BossState {
  /** 0 — боса немає; 1..3 — фаза. */
  phase: number;
  /** Індекс тіла Ядра в пулі ворогів, −1 — немає. */
  index: number;
  /** Тики невразливості між фазами (перехід). */
  transition: number;
  /** Лазерна сітка: 0 — тиша, 1 — підсвічування, 2 — удар. */
  grid: number;
  gridT: number;
  /** Напрям променів (кут нормалі до них) і зсув сітки вздовж нормалі, м. */
  gridAngle: number;
  gridOffset: number;
  /** Шлюз фази 2: індекс, −1 — усі закриті; airlockState 1 — попередження, 2 — відкритий. */
  airlock: number;
  airlockState: number;
  airlockT: number;
  rocketT: number;
  scoutT: number;
  /** Фаза 3: номер атаки в циклі, її стан (0 — пауза, 1 — замах) і таймер. */
  attack: number;
  attackState: number;
  attackT: number;
  /** Точка удару (кран) або ціль лазера. */
  tx: number;
  ty: number;
  /** Слабкі місця (P-13). Фаза 1: усі турелі знищено — перевантаження до кінця фази. */
  overload: boolean;
  /** Тики до наступного перегорання турелі. */
  burnT: number;
  /** Фаза 2: пульт шлюзу активний; де він; скільки тиків на ньому стоять; чи вже ним скористались. */
  console: boolean;
  consoleX: number;
  consoleY: number;
  consoleT: number;
  consoleUsed: boolean;
  /** Вікно вразливості: тики, множник; back — лише задня половина відносно (wx, wy). */
  weakT: number;
  weakMul: number;
  weakBack: boolean;
  wx: number;
  wy: number;
  /** «Погляд» (3-05): напрям обертання ±1 і скільки радіан пройдено в цьому оберті. */
  gazeDir: number;
  gazeTurn: number;
  /** Тики до наступної можливої шкоди «Погляду» — за слотом гравця. */
  gazeHit: number[];
  /** «Подих»: тики, скільки ще лежить замет у конусі (кут — gridAngle). */
  drift: number;
}

export function createBossState(): BossState {
  return {
    phase: 0,
    index: -1,
    transition: 0,
    grid: 0,
    gridT: 0,
    gridAngle: 0,
    gridOffset: 0,
    airlock: -1,
    airlockState: 0,
    airlockT: 0,
    rocketT: 0,
    scoutT: 0,
    attack: 0,
    attackState: 0,
    attackT: 0,
    tx: 0,
    ty: 0,
    overload: false,
    burnT: 0,
    console: false,
    consoleX: 0,
    consoleY: 0,
    consoleT: 0,
    consoleUsed: false,
    weakT: 0,
    weakMul: 1,
    weakBack: false,
    wx: 0,
    wy: 0,
    gazeDir: 1,
    gazeTurn: 0,
    gazeHit: [0, 0, 0, 0],
    drift: 0,
  };
}
