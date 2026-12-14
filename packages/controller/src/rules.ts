import type { ClassId, MatchSummary } from '@horizon/sim/protocol';
import { CLASS_META } from './classMeta';

/** Малюк здібності не має (Q-016): кнопка не світиться й не показує кільця. Пункт 1.1-11. */
export function hasAbility(c: ClassId | null): boolean {
  return c !== null && CLASS_META[c].ability !== '';
}

/**
 * Запобіжник магазину (пункт 1.1-22, TC-058; UX і екрани, розділ 5.1): палець, що лежав на
 * правій половині в мить кінця хвилі, не купує нічого перші 0,4 с після відкриття магазину.
 */
export const SHOP_GUARD_MS = 400;

export class ShopGuard {
  private openedAt = -1;

  /** Кожен статус від екрана: відкрито магазин чи ні. */
  update(open: boolean, now: number): void {
    if (!open) this.openedAt = -1;
    else if (this.openedAt < 0) this.openedAt = now;
  }

  canBuy(now: number): boolean {
    return this.openedAt >= 0 && now - this.openedAt >= SHOP_GUARD_MS;
  }
}

/**
 * Спалах пульта при шкоді (пункт 1.1-14, TC-074): не частіше раза на пів секунди
 * (`ui.flashMinInterval` у пропозиціях), а з перемикачем «Менше спалахів» — жодного.
 */
export const FLASH_MIN_INTERVAL_MS = 500;

export class FlashLimiter {
  enabled = true;
  private last = -Infinity;

  allow(now: number): boolean {
    if (!this.enabled || now - this.last < FLASH_MIN_INTERVAL_MS) return false;
    this.last = now;
    return true;
  }
}

/** Заголовки перемоги — ті самі слова, що в голосі (`vo.victory…`; Q-048). */
const VICTORY: Record<string, string> = {
  station: 'Станцію утримано',
  desert: 'Аванпост утримано',
  ice: 'Базу утримано',
  forest: 'Ліс заспокоївся',
};

/** Заголовок картки результатів на пульті — той самий, що на екрані (пункт 1.1-22). */
export function resultTitle(sum: MatchSummary): string {
  if (sum.endless) return `Хвиля ${sum.wave}`;
  return sum.won ? (VICTORY[sum.map] ?? VICTORY.station!) : 'Екіпаж упав';
}

/** Малюк деталей не збирає (GDD, п. 82): магазин йому не показується (пункт 1.1-11, Q-016). */
export function hasShop(c: ClassId | null): boolean {
  return c !== 'kid';
}

/** Що бачить пульт, поки не з'єднався (пункт 1.1-16; UX, розділ 7). */
export interface ConnSigns {
  /** Сторінка відкрита з локальної адреси (розробка): тоді доречна порада про одну Wi-Fi. */
  local: boolean;
  /** Сервер кімнат (сигналінг) відкрився. */
  signaling: boolean;
  /** Сервер кімнат відповів, що екрана з таким кодом немає. */
  unavailable: boolean;
}

export type ConnHint = 'local' | 'noRoom' | 'noScreen' | 'blocked';

/** Підказка за ознакою, а не одна на всі випадки. */
export function connHint(s: ConnSigns): ConnHint {
  if (s.local) return 'local';
  if (!s.signaling) return 'noRoom';
  return s.unavailable ? 'noScreen' : 'blocked';
}

/**
 * Текстові підказки першого матчу (пункт 1.1-10; UX, розділ 6.2): не довше восьми слів,
 * без «праворуч» і «праву кнопку» — у режимі для лівші кнопка ліворуч.
 */
export const TIPS = {
  revive: 'Напарник упав: тримайте кнопку здібності',
  shop: 'Пауза: зелена кнопка лікує, решта — покращення',
  aim: 'Зброя стріляє сама — ви лише рухаєтесь',
  dash: 'Різко смикніть пальцем — ривок крізь небезпеку',
  ability: (name: string): string => `Кільце повне — тисніть велику кнопку: ${name}`,
} as const;

/** Слова — частини з літерою чи цифрою; тире й двокрапка словами не рахуються. */
export function wordCount(text: string): number {
  return text.split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length;
}

/** Скільки тримати підказку: секунда на слово, не менше чотирьох. */
export function tipHoldMs(text: string): number {
  return Math.max(4000, wordCount(text) * 1000);
}

/**
 * Підказка про магазин — з другої паузи (перша — до першої хвилі, деталей ще нуль)
 * і доки гравець не купив або не побачив її в трьох паузах.
 */
export const SHOP_TIP_FROM_PAUSE = 2;
export const SHOP_TIP_PAUSES = 3;
export function shopTipDue(pause: number): boolean {
  return pause >= SHOP_TIP_FROM_PAUSE && pause < SHOP_TIP_FROM_PAUSE + SHOP_TIP_PAUSES;
}

/** Підказку про ривок показуємо на початку кожної хвилі, доки ривка не було. */
export const DASH_TIP_MS = 12000;
