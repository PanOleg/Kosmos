/**
 * Реєстрація service worker і правила оновлення (пункт 1.1-17; технічний дизайн, розділ 7.2).
 * Нова версія чекає, доки сторінка не скаже «можна»; тоді сторінка перезавантажується.
 * Тільки в зібраній грі: у dev service worker заважав би гарячому оновленню.
 */
export interface UpdateGate {
  inLobby: boolean;
  countdown: boolean;
  phonesOnline: number;
  mirrors: number;
}

/** Екран бере нову версію лише тоді, коли перезавантаження нікому не зашкодить. */
export function updateSafe(g: UpdateGate): boolean {
  return g.inLobby && !g.countdown && g.phonesOnline === 0 && g.mirrors === 0;
}

/** Як часто питати сервер про нову версію, поки сторінка відкрита. */
const CHECK_MS = 30 * 60 * 1000;

export class SwUpdater {
  private reg: ServiceWorkerRegistration | null = null;
  private asked = false;

  constructor(private readonly log: (text: string) => void) {}

  start(url: string, scope: string): void {
    const sw = navigator.serviceWorker as ServiceWorkerContainer | undefined;
    if (!sw) return;
    // Свій — той, що з нашої адреси: сторінку пульта спершу може контролювати кореневий
    // service worker екрана (його область охоплює /controller/), і перехід під свій — не оновлення.
    const own = () => !!sw.controller && new URL(sw.controller.scriptURL).pathname === url;
    let wasOwn = own();
    sw.addEventListener('controllerchange', () => {
      // Перше встановлення сторінку не перезавантажує: вона й так свіжа.
      if (wasOwn) location.reload();
      wasOwn = own();
    });
    sw.register(url, { scope }).then(
      (r) => {
        this.reg = r;
        window.setInterval(() => void r.update().catch(() => undefined), CHECK_MS);
      },
      (e: unknown) => this.log(`service worker не зареєстровано: ${String(e)}`),
    );
  }

  /** Чи чекає нова версія. */
  get waiting(): boolean {
    return !!this.reg?.waiting;
  }

  /** Застосувати нову версію, якщо вона є і зараз безпечно. */
  tick(safe: boolean): void {
    const w = this.reg?.waiting;
    if (!safe || !w || this.asked) return;
    this.asked = true;
    this.log('нова версія гри: оновлюю сторінку');
    w.postMessage({ t: 'skipWaiting' });
  }

  /** Пульт на відмову «різні версії»: спитати сервер, узяти нову версію й перезавантажитись. */
  async refresh(): Promise<void> {
    const r = this.reg;
    if (r) {
      await r.update().catch(() => undefined);
      if (r.waiting) {
        r.waiting.postMessage({ t: 'skipWaiting' });
        return; // перезавантажить controllerchange
      }
    }
    location.reload();
  }
}
