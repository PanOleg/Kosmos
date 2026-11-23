/**
 * Екран не засинає під час гри: керують з телефонів, тож ноутбук чи телевізор «бачить» бездіяльність
 * і гасить екран посеред матчу. Просимо Screen Wake Lock; де його немає (старий Safari, http без
 * захищеного контексту) — мовчки нічого не робимо. Версія пульта — controller/src/feedback.ts.
 */
interface Sentinel {
  release(): Promise<void>;
  addEventListener(type: 'release', f: () => void): void;
}

export interface WakeEnv {
  wakeLock?: { request(type: 'screen'): Promise<Sentinel> };
  visible(): boolean;
}

export class WakeKeeper {
  private sentinel: Sentinel | null = null;
  private pending = false;

  constructor(private readonly env: WakeEnv) {}

  get held(): boolean {
    return this.sentinel !== null;
  }

  /** Можна кликати скільки завгодно: жест, старт матчу, повернення вкладки. */
  async request(): Promise<void> {
    const wl = this.env.wakeLock;
    // У фоні браузер відмовить; попросимо знову, коли вкладка стане видимою.
    if (!wl || this.sentinel || this.pending || !this.env.visible()) return;
    this.pending = true;
    try {
      const s = await wl.request('screen');
      this.sentinel = s;
      // Браузер сам знімає блокування, коли вкладка йде у фон.
      s.addEventListener('release', () => {
        if (this.sentinel === s) this.sentinel = null;
      });
    } catch {
      // Немає дозволу, батарея економить, потрібен жест — не критично, спробуємо при нагоді.
    } finally {
      this.pending = false;
    }
  }
}

/** Вмикає для цієї сторінки: перший жест, повернення з фону; повертає функцію «попросити зараз». */
export function keepScreenAwake(): () => void {
  const keeper = new WakeKeeper({
    wakeLock: (navigator as Navigator & { wakeLock?: WakeEnv['wakeLock'] }).wakeLock,
    visible: () => document.visibilityState === 'visible',
  });
  const ask = () => void keeper.request();
  for (const ev of ['keydown', 'pointerdown', 'touchstart'])
    window.addEventListener(ev, ask, { passive: true });
  document.addEventListener('visibilitychange', ask);
  // Chrome дає блокування й без жесту — пробуємо одразу.
  ask();
  return ask;
}
