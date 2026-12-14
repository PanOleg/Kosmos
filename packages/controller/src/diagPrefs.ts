/**
 * Вимикач надсилання журналу зв'язку розробникові (пункт 1.1-02). Гравець перемикає його на екрані;
 * екран передає стан пультам у повідомленні лобі, і пульт запам'ятовує його в себе — щоб слухатися
 * й наступного разу, ще до з'єднання з екраном. Типово ввімкнено, як було до 1.1 (рішення власника
 * про типовий стан ще чекає — журнал рішень). Копія — у screen/src і controller/src.
 */
export const UPLOAD_KEY = 'horizon-log-upload';

type KeyValue = Pick<Storage, 'getItem' | 'setItem'>;

export class DiagPrefs {
  private on: boolean;
  private readonly listeners = new Set<(on: boolean) => void>();

  constructor(private readonly storage: KeyValue | null) {
    let v: string | null = null;
    try {
      v = storage?.getItem(UPLOAD_KEY) ?? null;
    } catch {
      // Приватний режим чи заборонене сховище — лишаємо типове значення.
    }
    this.on = v !== '0';
  }

  get upload(): boolean {
    return this.on;
  }

  setUpload(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    try {
      this.storage?.setItem(UPLOAD_KEY, on ? '1' : '0');
    } catch {
      // Див. вище: вимикач діє до закриття сторінки.
    }
    for (const f of this.listeners) f(on);
  }

  onChange(f: (on: boolean) => void): void {
    this.listeners.add(f);
  }
}

function localStore(): KeyValue | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export const diagPrefs = new DiagPrefs(localStore());
