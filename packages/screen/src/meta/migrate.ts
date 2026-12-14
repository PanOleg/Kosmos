/**
 * Міграції збереження мета-прогресу (пункт 1.1-03; технічний дизайн, розділ 4.3).
 * Ланцюжок чистих функцій MIGRATIONS[n]: запис версії n → версії n + 1. Кожна нова версія
 * формату — нова функція тут і зразок старого запису в packages/screen/test/saves/.
 * Без DOM і сховища: лише перетворення даних.
 */

export const SAVE_VERSION = 9;

type Doc = Record<string, unknown>;

const isDoc = (v: unknown): v is Doc => !!v && typeof v === 'object' && !Array.isArray(v);

export const MIGRATIONS: Record<number, (d: Doc) => Doc> = {
  /**
   * 1 → 2: нових розділів немає; з'являються час запису й ідентифікатор збірки, що його
   * записала, — щоб розбиратися з відкатами й старими вкладками. Невідомі поля лишаються.
   */
  1: (d) => ({ ...d, v: 2, savedAt: 0, build: 'v1' }),
  /*
   * Пункт 2-01 (технічний дизайн, розділ 4.2): розділи версії 2 гри, кожен окремою міграцією.
   * Нічого не відбирається: вже здобуте лише відкриває більше.
   */
  /** 2 → 3, P-02: найвищий відкритий рівень загрози на карті. Перемога вже була — рівень 1. */
  2: (d) => {
    const threat: Record<string, number> = {};
    const wins = isDoc(d.records) && isDoc(d.records.mapWins) ? d.records.mapWins : {};
    for (const [map, n] of Object.entries(wins))
      if (typeof n === 'number' && n > 0) threat[map] = 1;
    return { ...d, v: 3, threat };
  },
  /** 3 → 4, P-03: досвід екіпажу. Досвід за старі матчі нарахує 2-07 (`retro: false`). */
  3: (d) => ({ ...d, v: 4, crew: { xp: 0, level: 1, retro: false } }),
  /** 4 → 5, P-04: бестіарій, ключ «карта/тип». Старі матчі ворогів не рахували — порожньо. */
  4: (d) => ({ ...d, v: 5, bestiary: {} }),
  /** 5 → 6, P-05: зірки «клас/карта» бітами; Малюкові — окремі наліпки за картами (D-016). */
  5: (d) => ({ ...d, v: 6, mastery: {}, kidStickers: {} }),
  /**
   * 6 → 7, P-09: тижневі контракти й лічильник зіграних днів, що не згоряє. Зіграних днів —
   * не менше, ніж різних днів у досягненнях і таблиці та днів поточної серії контрактів.
   * Стара серія лишається для вже отриманого досягнення; щоденний контракт — як був.
   */
  6: (d) => {
    const days = new Set<number>();
    if (isDoc(d.achievements))
      for (const v of Object.values(d.achievements)) if (typeof v === 'number') days.add(v);
    if (Array.isArray(d.board))
      for (const b of d.board) if (isDoc(b) && typeof b.day === 'number') days.add(b.day);
    const last = typeof d.contractDay === 'number' ? d.contractDay : -1;
    const streak = typeof d.streak === 'number' ? d.streak : 0;
    if (last >= 0) for (let i = 0; i < Math.max(1, streak); i++) days.add(last - i);
    return {
      ...d,
      v: 7,
      contracts: {
        daysPlayed: days.size,
        lastDay: last,
        streakLegacy: streak,
        week: -1,
        list: [],
        seals: [],
      },
    };
  },
  /** 7 → 8, пункт 2-12: альбом знахідок і схованок за картами. Старі матчі знахідок не мали. */
  7: (d) => ({ ...d, v: 8, album: {} }),
  /**
   * 8 → 9, пункт 3-02: зіграні матчі за картами — для зірок карти. Раніше їх не рахували;
   * нижня межа — перемоги на карті (кожна перемога — зіграний матч).
   */
  8: (d) => {
    const r = (d.records ?? {}) as Record<string, unknown>;
    const wins = (r.mapWins ?? {}) as Record<string, unknown>;
    const plays: Record<string, number> = {};
    for (const [k, v] of Object.entries(wins)) if (typeof v === 'number' && v > 0) plays[k] = v;
    return { ...d, v: 9, mapPlays: plays };
  },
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
