/**
 * Адреси великих файлів із хешем вмісту (пункт 1.1-18; технічний дизайн, розділ 5.3):
 * `?v=<хеш>` змінюється лише тоді, коли змінився сам файл, тож після нового заливу браузер і
 * service worker не качають заново незмінні моделі. Хеші рахує vite.config.ts під час збірки;
 * файл, якого немає в переліку (dev, тести), бере мітку збірки.
 */
declare const __ASSET_HASHES__: Record<string, string> | undefined;

const HASHES: Record<string, string> =
  typeof __ASSET_HASHES__ === 'object' && __ASSET_HASHES__ ? __ASSET_HASHES__ : {};
const BUILD = typeof __ASSET_V__ === 'string' ? __ASSET_V__ : '0';

export function versioned(
  base: string,
  path: string,
  hashes: Record<string, string>,
  fallback: string,
): string {
  return `${base}${path}?v=${hashes[path] ?? fallback}`;
}

/** Адреса файла з теки public цього пакета, напр. `models/scout.glb`. */
export function assetUrl(path: string): string {
  return versioned(import.meta.env?.BASE_URL ?? '/', path, HASHES, BUILD);
}

/**
 * Які моделі потрібні карті: герої, базові вороги й бос (без «/» у назві) — завжди, з наборів
 * `<карта>/…` і `prop-<карта>/…` — лише своєї карти.
 */
export function modelIdsFor(all: readonly string[], mapId: string): string[] {
  return all.filter(
    (id) => !id.includes('/') || id.startsWith(`${mapId}/`) || id.startsWith(`prop-${mapId}/`),
  );
}
