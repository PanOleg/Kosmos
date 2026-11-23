/**
 * Розпізнавач ривка: різкий короткий рух пальця в будь-який бік, поки палець уже лежить
 * на стіку. Чиста логіка без DOM — на вхід ідуть відліки (час, x, y) у пікселях екрана,
 * час скрізь один: performance.now().
 *
 * Правила:
 * 1. Перший поштовх після дотику — не ривок: гравець просто почав рух. Розпізнавач
 *    «зводиться» лише після того, як палець хоч раз заспокоївся (стоїть або повільно веде).
 * 2. Зведений розпізнавач спрацьовує, коли палець за коротке вікно пройшов велику відстань —
 *    байдуже, з центру чи вже на бігу, і в який бік.
 * 3. Після ривка — знову чекаємо спокою: один рух пальця дає рівно один ривок.
 */

/** Вікно, за яке міряємо швидкість пальця, мс. */
export const FLICK_WINDOW_MS = 80;
/** Скільки пікселів палець має пройти за вікно, щоб це був ривок (≈0.5 px/мс і більше). */
export const FLICK_DIST_PX = 42;
/** Палець «спокійний», якщо за вікно зсунувся менше ніж на стільки пікселів. */
export const SETTLE_DIST_PX = 20;
/** Спокій за рухом зараховуємо, коли вікно накрило хоча б стільки мс. */
export const SETTLE_SPAN_MS = 40;
/** Подій руху немає довше — палець стояв (браузер мовчить, коли палець не рухається). */
export const REST_GAP_MS = 100;
/** Після дотику розпізнавач не зводиться раніше ніж за стільки мс. */
export const ARM_AFTER_DOWN_MS = 120;
/** Після ривка розпізнавач не зводиться раніше ніж за стільки мс. */
export const ARM_AFTER_DASH_MS = 250;

export interface Flick {
  /** Одиничний напрямок ривка в координатах екрана (y униз). */
  dx: number;
  dy: number;
}

interface Sample {
  t: number;
  x: number;
  y: number;
}

export class DashDetector {
  private samples: Sample[] = [];
  private armed = false;
  private lockUntil = 0;

  /** Палець торкнувся екрана. */
  begin(t: number, x: number, y: number): void {
    this.samples = [{ t, x, y }];
    this.armed = false;
    this.lockUntil = t + ARM_AFTER_DOWN_MS;
  }

  /** Палець відпущено. */
  end(): void {
    this.samples = [];
    this.armed = false;
  }

  /** Новий відлік руху. Повертає напрямок, якщо саме зараз стався ривок. */
  move(t: number, x: number, y: number): Flick | null {
    const s = this.samples;
    const last = s[s.length - 1];
    if (!last) return null;
    let rested = false;
    if (t - last.t >= REST_GAP_MS) {
      // Палець стояв на місці аж до щойно: вікно починаємо з точки спокою, а не з порожнечі,
      // інакше початок різкого руху загубився б.
      rested = true;
      s.length = 0;
      s.push({ t: t - 16, x: last.x, y: last.y });
    }
    s.push({ t, x, y });
    while (s.length > 1 && t - s[0]!.t > FLICK_WINDOW_MS) s.shift();
    const oldest = s[0]!;
    const dx = x - oldest.x;
    const dy = y - oldest.y;
    const dist = Math.hypot(dx, dy);

    if (!this.armed) {
      const calm = rested || (t - oldest.t >= SETTLE_SPAN_MS && dist < SETTLE_DIST_PX);
      if (calm && t >= this.lockUntil) this.armed = true;
      if (!this.armed) return null;
    }
    if (dist < FLICK_DIST_PX) return null;
    this.armed = false;
    this.lockUntil = t + ARM_AFTER_DASH_MS;
    s.length = 0;
    s.push({ t, x, y });
    return { dx: dx / dist, dy: dy / dist };
  }
}
