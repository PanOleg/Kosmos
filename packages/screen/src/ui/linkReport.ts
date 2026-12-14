/**
 * Звіт про зв'язок із телефонами (пункт 1.1-16; UX і екрани, розділи 4.2 і 7).
 * Чиста логіка без DOM: що сказати в слоті, чи показати плашку й які поради дати в картці.
 */

/**
 * Пороги затримки пульта, мс. Пропозиція аналізу UX, заміряти на плейтесті (TC-040):
 * до LAG_MS — без плашки; до BAD_MS — плашка; вище — ще й порада про клавіатуру чи геймпад.
 */
export const LAG_MS = 120;
export const BAD_MS = 200;

export type LinkPath = 'direct' | 'internet' | 'unknown';
export type LinkGrade = 'good' | 'lag' | 'bad' | 'measuring';

export interface LinkInput {
  slot: number;
  /** Через ретранслятор (TURN); null чи undefined — ще не з'ясовано. */
  relay: boolean | null | undefined;
  /** Затримка, мс; NaN — ще не виміряно. */
  rtt: number;
}

export interface LinkRow {
  slot: number;
  path: LinkPath;
  rtt: number;
  grade: LinkGrade;
}

export interface LinkReport {
  rows: LinkRow[];
  /** Телефонів на зв'язку немає. */
  none: boolean;
  /** Усі напряму й без відставання — порад не треба. */
  allGood: boolean;
  /** Плашка «Керування може відставати» під слотами. */
  banner: boolean;
  /** Порада грати з клавіатури чи геймпада. */
  adviseKeyboard: boolean;
  /** Пункт про дозвіл «Локальна мережа» на macOS. */
  macTip: boolean;
}

export function gradeRtt(rtt: number): LinkGrade {
  if (Number.isNaN(rtt)) return 'measuring';
  if (rtt <= LAG_MS) return 'good';
  return rtt <= BAD_MS ? 'lag' : 'bad';
}

export function linkPath(relay: boolean | null | undefined): LinkPath {
  if (relay === true) return 'internet';
  return relay === false ? 'direct' : 'unknown';
}

export function linkReport(links: readonly LinkInput[], isMac: boolean): LinkReport {
  const rows = links.map((l) => ({
    slot: l.slot,
    path: linkPath(l.relay),
    rtt: l.rtt,
    grade: gradeRtt(l.rtt),
  }));
  const slow = rows.some((r) => r.grade === 'lag' || r.grade === 'bad');
  const allInternet = rows.length > 0 && rows.every((r) => r.path === 'internet');
  return {
    rows,
    none: rows.length === 0,
    allGood: rows.length > 0 && !slow && rows.every((r) => r.path === 'direct'),
    banner: slow,
    adviseKeyboard: rows.some((r) => r.grade === 'bad'),
    macTip: isMac && allInternet,
  };
}
