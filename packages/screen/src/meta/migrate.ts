/**
 * Міграції збереження мета-прогресу (пункт 1.1-03; технічний дизайн, розділ 4.3).
 * Ланцюжок чистих функцій MIGRATIONS[n]: запис версії n → версії n + 1. Кожна нова версія
 * формату — нова функція тут і зразок старого запису в packages/screen/test/saves/.
 * Без DOM і сховища: лише перетворення даних.
 */

export const SAVE_VERSION = 2;

type Doc = Record<string, unknown>;

const isDoc = (v: unknown): v is Doc => !!v && typeof v === 'object' && !Array.isArray(v);

export const MIGRATIONS: Record<number, (d: Doc) => Doc> = {
  /**
   * 1 → 2: нових розділів немає; з'являються час запису й ідентифікатор збірки, що його
   * записала, — щоб розбиратися з відкатами й старими вкладками. Невідомі поля лишаються.
   */
  1: (d) => ({ ...d, v: 2, savedAt: 0, build: 'v1' }),
};

/**
 * Запис будь-якої версії → поточна. null — не запис прогресу; 'newer' — записала новіша
 * версія гри, ніж цей код (відкат розгортання, стара вкладка): такий запис не чіпаємо.
 */
export function migrate(raw: unknown): { doc: Doc; from: number } | 'newer' | null {
  if (!isDoc(raw) || typeof raw.v !== 'number' || !Number.isInteger(raw.v) || raw.v < 1)
    return null;
  if (raw.v > SAVE_VERSION) return 'newer';
  const from = raw.v;
  let doc: Doc = raw;
  for (let v = from; v < SAVE_VERSION; v++) {
    const step = MIGRATIONS[v];
    if (!step) return null;
    doc = step(doc);
  }
  return { doc, from };
}

/** FNV-1a над рядком (як hashState у симуляції). */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Контрольна сума запису: FNV-1a від JSON без самого поля `sum`. */
export function checksum(doc: Doc): number {
  const rest = { ...doc };
  delete rest.sum;
  return fnv1a(JSON.stringify(rest));
}
