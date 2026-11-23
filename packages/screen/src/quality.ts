/**
 * Автоякість (DECISIONS.md, п. 44) — чиста логіка без three.js і DOM, щоб її можна було тестувати.
 *
 * Міряємо не «чи 60 fps», а «чи встигаємо за власним ритмом дисплея»: телевізор у режимі 30 Гц
 * чи монітор на 50 Гц дають рівні 33 / 20 мс між кадрами, і це не привід забирати bloom і тіні.
 * Ритм дисплея дізнаємось на старті (порожні кадри без рендера) і далі лише уточнюємо вниз:
 * частіше за дисплей rAF не приходить, тож найменша побачена медіана — це він і є.
 *
 * Рівні: 0 — усе; 1 — без bloom/MSAA, роздільність 1; 2 — без тіней; 3 — роздільність 0.75.
 * Униз — коли вікно виміру помітно повільніше за бюджет (пропущені vsync). Назад угору — на один
 * рівень після тривалого стабільного бою, у спокійну мить; рівень, з якого падали двічі,
 * більше не пробуємо, тож якість не «гойдається» разом із кількістю ворогів.
 */

export const QUALITY_MAX = 3;

const FALLBACK_REFRESH = 1 / 60;
/** Швидше за 60 Гц не вимагаємо: на 120/144 Гц грі досить 60 кадрів. */
const MIN_BUDGET = 1 / 60;
/** Середній кадр довший за бюджет × 1.33 — приблизно кожен третій кадр пропустив vsync. */
const SLOW_FACTOR = 1.33;
/** «Стабільно»: майже без пропусків… */
const STABLE_FACTOR = 1.1;
/** …і сам кадр (JS + команди GPU) займає не більше цієї частки бюджету — є запас на рівень вище. */
const STABLE_COST = 0.6;
const WINDOW = 2;
/** Перше вікно після старту чи зміни рівня: там компіляція шейдерів, його не рахуємо. */
const SETTLE_WINDOW = 3;
/** Кадр-провал (вкладка у фоні, компіляція) у вимір не йде. */
const HITCH = 0.25;
/** Скільки секунд стабільного бою треба, щоб спробувати піднятись на рівень. */
const STABLE_NEED = 30;
/** З рівня впали двічі (уперше і після повторної спроби) — більше на нього не повертаємось. */
const MAX_FAILS = 2;

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const n = s.length;
  if (n === 0) return NaN;
  return n % 2 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2;
}

/**
 * Ритм дисплея з інтервалів між порожніми кадрами (с). Медіана стійка до поодиноких провалів;
 * безглузде значення (сторінка ще вантажиться, вкладка у фоні) — вважаємо 60 Гц.
 */
export function estimateRefresh(deltas: number[]): number {
  const m = median(deltas.filter((d) => d > 0 && d < HITCH));
  if (!Number.isFinite(m) || m > 1 / 20) return FALLBACK_REFRESH;
  return Math.max(1 / 240, m);
}

export class AutoQuality {
  level: number;
  /** Середній кадр останнього вікна, с — для журналу. */
  lastAvg = 0;
  /** Скільки разів падали з кожного рівня. */
  private readonly fails: number[] = [0, 0, 0, 0];
  private time = 0;
  private cost = 0;
  private readonly deltas: number[] = [];
  private settle = true;
  private stable = 0;

  /**
   * @param refresh  інтервал між кадрами дисплея, с (estimateRefresh)
   * @param minLevel нижче (якісніше) цього рівня не піднімаємось: ?lowfx починає і лишається на 1
   */
  constructor(
    private refresh: number,
    private readonly minLevel = 0,
  ) {
    this.level = minLevel;
  }

  /** Бюджет кадру, с: ритм дисплея, але не суворіше за 60 Гц. */
  get budget(): number {
    return Math.max(this.refresh, MIN_BUDGET);
  }

  /** Після події, що сама гальмує кадри (нова арена, старт матчу): наступне вікно не рахуємо. */
  settleNow(): void {
    this.time = 0;
    this.cost = 0;
    this.deltas.length = 0;
    this.settle = true;
  }

  /**
   * Один видимий кадр.
   * @param dt     час від попереднього кадру, с (не обрізаний)
   * @param cost   скільки тривала робота кадру на головному потоці, с
   * @param loaded чи йде бій (матч, не пауза, хвиля триває): лише такий час доводить запас
   * @returns новий рівень, якщо він змінився, інакше null
   */
  frame(dt: number, cost: number, loaded: boolean): number | null {
    if (dt <= 0) return null;
    if (dt > HITCH) return null;
    this.time += dt;
    this.cost += cost;
    this.deltas.push(dt);
    if (this.time < (this.settle ? SETTLE_WINDOW : WINDOW)) return null;
    const n = this.deltas.length;
    const avg = this.time / n;
    const avgCost = this.cost / n;
    const med = median(this.deltas);
    const span = this.time;
    this.time = 0;
    this.cost = 0;
    this.deltas.length = 0;
    this.lastAvg = avg;
    // Дисплей виявився швидшим, ніж намірялось на старті (замір збили, вікно перенесли).
    if (med < this.refresh * 0.85) this.refresh = Math.max(1 / 240, med);
    if (this.settle) {
      this.settle = false;
      return null;
    }
    const budget = this.budget;
    if (avg > budget * SLOW_FACTOR) {
      this.stable = 0;
      if (this.level >= QUALITY_MAX) return null;
      this.fails[this.level]!++;
      this.level++;
      this.settle = true;
      return this.level;
    }
    if (this.level <= this.minLevel) return null;
    if (this.fails[this.level - 1]! >= MAX_FAILS) return null;
    if (avg > budget * STABLE_FACTOR || avgCost > budget * STABLE_COST) {
      this.stable = 0;
      return null;
    }
    if (loaded) {
      this.stable += span;
      return null;
    }
    // Піднімаємось у спокійну мить (пауза між хвилями, лобі): ривок від перемикання не заважає
    // бою, а наступний бій покаже, чи рівень тримається.
    if (this.stable < STABLE_NEED) return null;
    this.stable = 0;
    this.level--;
    this.settle = true;
    return this.level;
  }
}

/** Що ввімкнено на рівні якості. */
export function qualitySettings(
  level: number,
  devicePixelRatio: number,
): { post: boolean; shadows: boolean; pixelRatio: number } {
  return {
    post: level < 1,
    shadows: level < 2,
    pixelRatio: level >= 3 ? 0.75 : level >= 1 ? 1 : Math.min(devicePixelRatio, 1.5),
  };
}
