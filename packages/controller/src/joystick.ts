import { DashDetector } from './dash';

/**
 * Плаваючий стік у лівій половині: центр там, де торкнувся палець; гра наосліп.
 * Ривок — різкий короткий рух пальця в будь-який бік (див. dash.ts), і з місця, і на бігу.
 * Окрема кнопка не потрібна: великий палець і так лежить на стіку.
 */
export class Joystick {
  x = 0;
  y = 0;
  /**
   * Ривок тримається кілька пакетів, щоб пережити втрату одного — симуляція бере фронт.
   * Час — performance.now(), як і скрізь на пульті (timeStamp подій на старих iOS — від 1970 р.).
   */
  dashUntil = 0;
  private pointer: number | null = null;
  private cx = 0;
  private cy = 0;
  private readonly radius = 60;
  private readonly dash = new DashDetector();

  constructor(
    zone: HTMLElement,
    private readonly base: HTMLElement,
    private readonly knob: HTMLElement,
    private readonly onFlick: () => void,
  ) {
    zone.addEventListener('pointerdown', (e) => {
      // Новий дотик завжди забирає стік. Старі Safari інколи не надсилають pointerup
      // (системний жест, втрачене захоплення) — без цього стік лишався «зайнятим» назавжди.
      this.pointer = e.pointerId;
      zone.classList.add('touch');
      try {
        zone.setPointerCapture(e.pointerId);
      } catch {
        // Старий Safari може відмовити в захопленні — стік працює й без нього.
      }
      const r = zone.getBoundingClientRect();
      this.cx = e.clientX - r.left;
      this.cy = e.clientY - r.top;
      this.place(base, this.cx, this.cy);
      this.place(knob, this.cx, this.cy);
      base.style.display = knob.style.display = 'block';
      this.dash.begin(performance.now(), e.clientX, e.clientY);
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.pointer) return;
      const r = zone.getBoundingClientRect();
      const now = performance.now();
      const flick = this.dash.move(now, e.clientX, e.clientY);
      if (flick) {
        // Ривок летить туди, куди смикнули: центр стіка стає позаду пальця, тож стік одразу
        // на повному відхиленні в бік ривка — симуляція бере напрямок руху з того ж пакета.
        this.cx = e.clientX - r.left - flick.dx * this.radius;
        this.cy = e.clientY - r.top - flick.dy * this.radius;
        this.place(base, this.cx, this.cy);
      }
      let dx = e.clientX - r.left - this.cx;
      let dy = e.clientY - r.top - this.cy;
      const d = Math.hypot(dx, dy);
      // Палець далеко за край — центр підтягується слідом, стік не «застрягає».
      if (d > this.radius * 1.6) {
        const k = (d - this.radius * 1.6) / d;
        this.cx += dx * k;
        this.cy += dy * k;
        dx -= dx * k;
        dy -= dy * k;
        this.place(base, this.cx, this.cy);
      }
      const n = Math.min(1, Math.hypot(dx, dy) / this.radius);
      const a = Math.atan2(dy, dx);
      this.x = Math.cos(a) * n;
      this.y = -Math.sin(a) * n;
      // Мертва зона: дрібне тремтіння пальця не рухає персонажа.
      if (n < 0.12) this.x = this.y = 0;
      this.place(
        knob,
        this.cx + Math.cos(a) * n * this.radius,
        this.cy + Math.sin(a) * n * this.radius,
      );
      if (flick) {
        this.dashUntil = now + 150;
        this.onFlick();
      }
    });
    const reset = () => {
      if (this.pointer === null) return;
      this.pointer = null;
      this.dash.end();
      zone.classList.remove('touch');
      // Смикнув і одразу відпустив: напрямок тримаємо, доки пакет із ривком не піде,
      // інакше ривок полетів би не туди, куди смикнули, а куди дивиться персонаж.
      const hold = this.dashUntil - performance.now();
      if (hold > 0)
        window.setTimeout(() => {
          if (this.pointer === null) this.x = this.y = 0;
        }, hold);
      else this.x = this.y = 0;
      base.style.display = knob.style.display = 'none';
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId === this.pointer) reset();
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
    zone.addEventListener('lostpointercapture', end);
    // Запобіжники на випадок, коли кінець дотику до зони не дійшов: на екрані не лишилось
    // жодного пальця або сторінка пішла у фон — стік відпущено, персонаж не біжить сам.
    const noFingers = (e: TouchEvent) => {
      if (e.touches.length === 0) reset();
    };
    document.addEventListener('touchend', noFingers);
    document.addEventListener('touchcancel', noFingers);
    window.addEventListener('blur', reset);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') reset();
    });
  }

  private place(el: HTMLElement, x: number, y: number): void {
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
  }
}
