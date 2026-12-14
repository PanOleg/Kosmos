/**
 * Чиста логіка service worker (пункт 1.1-17; технічний дизайн, розділ 7.1): який запит як
 * обслуговувати. Окремо від sw.ts, щоб покрити тестом без браузера. Спільна для екрана
 * (область `/`) і пульта (область `/controller/`).
 */
export type Route = 'page' | 'static' | 'media' | 'public' | 'bypass';

export interface RequestInfo {
  path: string;
  method: string;
  sameOrigin: boolean;
  navigate: boolean;
  /** Шлях області service worker: `/` або `/controller/`. */
  scope: string;
}

const MEDIA = ['models/', 'textures/', 'voice/', 'classes/'];
const PUBLIC = /^(fonts\/[^/]+\.woff2|manifest\.webmanifest|icon[-\w]*\.(png|svg))$/;

export function routeFor(r: RequestInfo): Route {
  if (r.method !== 'GET' || !r.sameOrigin) return 'bypass';
  if (!r.path.startsWith(r.scope)) return 'bypass';
  const rest = r.path.slice(r.scope.length);
  // Кореневий service worker не обслуговує пульт і серверні функції: у пульта свій.
  if (
    r.scope === '/' &&
    (rest.startsWith('controller/') || rest === 'controller' || rest.startsWith('api/'))
  )
    return 'bypass';
  if (rest === 'sw.js') return 'bypass';
  if (r.navigate || rest === '' || rest === 'index.html') return 'page';
  if (rest.startsWith('assets/')) return 'static';
  if (MEDIA.some((m) => rest.startsWith(m))) return 'media';
  if (PUBLIC.test(rest)) return 'public';
  return 'bypass';
}

const key = (scope: string) => (scope === '/' ? 'screen' : 'controller');

/** Кеш коду й сторінок однієї збірки: нова збірка — новий кеш, старий видаляється. */
export const appCacheName = (scope: string, build: string) => `horizon-${key(scope)}-app-${build}`;

/** Кеш великих файлів спільний для збірок: адреса з `?v=` сама каже, що файл новий. */
export const mediaCacheName = (scope: string) => `horizon-${key(scope)}-media`;

export function isOldCache(name: string, scope: string, build: string): boolean {
  const prefix = `horizon-${key(scope)}-app-`;
  return name.startsWith(prefix) && name !== appCacheName(scope, build);
}
