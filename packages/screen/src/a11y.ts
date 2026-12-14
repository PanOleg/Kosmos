/**
 * Налаштування доступності екрана (пункт 1.1-14; UX і екрани, розділ 4.3): субтитри голосу,
 * менше спалахів, менше тремтіння камери. Зберігаються на пристрої з екраном.
 * Субтитри типово ввімкнено (Q-050). Якщо система просить зменшити рух
 * (`prefers-reduced-motion`), спалахи й тремтіння типово спокійніші; вибір людини важить більше.
 */
export interface A11yPrefs {
  subtitles: boolean;
  calmFlash: boolean;
  calmShake: boolean;
}

export type A11yKey = keyof A11yPrefs;

interface KeyValue {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

const KEY = 'horizon-a11y';

export function loadA11y(store: KeyValue | null, reducedMotion: boolean): A11yPrefs {
  const p: A11yPrefs = { subtitles: true, calmFlash: reducedMotion, calmShake: reducedMotion };
  try {
    const raw = store?.getItem(KEY);
    if (!raw) return p;
    const v = JSON.parse(raw) as Partial<Record<A11yKey, unknown>>;
    for (const k of ['subtitles', 'calmFlash', 'calmShake'] as const)
      if (typeof v[k] === 'boolean') p[k] = v[k];
  } catch {
    /* зіпсований запис або приватний режим — типові значення */
  }
  return p;
}

export function saveA11y(store: KeyValue | null, p: A11yPrefs): void {
  try {
    store?.setItem(KEY, JSON.stringify(p));
  } catch {
    /* не критично: діє до закриття сторінки */
  }
}
