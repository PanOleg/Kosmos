/**
 * Service worker екрана й пульта (пункт 1.1-17; технічний дизайн, розділ 7). Збирається
 * окремим файлом `sw.js` у корінь своєї області; список попереднього кешу підставляє
 * плагін збірки замість `__PRECACHE__`. Логіка маршрутів — у policy.ts.
 *
 * Сторінки йдуть із мережі (з відкатом на кеш через 3 с), тож за наявності інтернету старої
 * версії гри service worker не показує: кеш потрібен для швидкого повторного відкриття й гри
 * без інтернету з клавіатури.
 */
import { appCacheName, isOldCache, mediaCacheName, routeFor } from './policy';

declare const __BUILD_ID__: string;
declare const __PRECACHE__: string[];

// Типи середовища service worker не підключені (бібліотека DOM у tsconfig): лише те, що треба.
interface ExtEvent extends Event {
  waitUntil(p: Promise<unknown>): void;
}
interface FetchEv extends ExtEvent {
  request: Request;
  respondWith(r: Promise<Response>): void;
}
interface Scope {
  registration: { scope: string };
  location: Location;
  skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void> };
  addEventListener(t: 'install' | 'activate', f: (e: ExtEvent) => void): void;
  addEventListener(t: 'fetch', f: (e: FetchEv) => void): void;
  addEventListener(t: 'message', f: (e: MessageEvent) => void): void;
}
const sw = self as unknown as Scope;

const BUILD = __BUILD_ID__;
const PAGE_TIMEOUT_MS = 3000;
const scopeUrl = new URL(sw.registration.scope);
const SCOPE = scopeUrl.pathname;
const APP = appCacheName(SCOPE, BUILD);
const MEDIA = mediaCacheName(SCOPE);
// Сервер може віддати `Vary: Origin`, а модульні скрипти й шрифти з crossorigin ідуть із
// заголовком Origin, якого не було при попередньому кеші: для наших файлів Vary неважливий.
const MATCH: CacheQueryOptions = { ignoreVary: true };

sw.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(APP).then((c) =>
      // Поодинці: один відсутній файл не має зривати встановлення.
      Promise.allSettled(__PRECACHE__.map((u) => c.add(new URL(u, scopeUrl).href))),
    ),
  );
});

sw.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(names.filter((n) => isOldCache(n, SCOPE, BUILD)).map((n) => caches.delete(n))),
      )
      .then(() => sw.clients.claim()),
  );
});

// Нова версія не перехоплює сторінку сама: сторінка просить, коли це безпечно (розділ 7.2).
sw.addEventListener('message', (e) => {
  if ((e.data as { t?: string } | null)?.t === 'skipWaiting') void sw.skipWaiting();
});

sw.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  const route = routeFor({
    path: url.pathname,
    method: req.method,
    sameOrigin: url.origin === scopeUrl.origin,
    navigate: req.mode === 'navigate',
    scope: SCOPE,
  });
  if (route === 'bypass') return;
  if (route === 'page') e.respondWith(page(req));
  else if (route === 'static') e.respondWith(cacheFirst(req, APP));
  else if (route === 'public') e.respondWith(staleWhileRevalidate(req, e));
  else e.respondWith(media(req));
});

async function page(req: Request): Promise<Response> {
  const cache = await caches.open(APP);
  const net = fetch(req).then((r) => {
    if (r.ok) void cache.put(scopeUrl.href, r.clone());
    return r;
  });
  const timeout = new Promise<null>((res) => setTimeout(() => res(null), PAGE_TIMEOUT_MS));
  try {
    const r = await Promise.race([net, timeout]);
    if (r) return r;
  } catch {
    // Мережі немає — нижче кеш.
  }
  const cached = await cache.match(scopeUrl.href);
  return cached ?? net;
}

async function cacheFirst(req: Request, name: string): Promise<Response> {
  const cache = await caches.open(name);
  const hit = await cache.match(req, MATCH);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok) void cache.put(req, r.clone());
  return r;
}

async function staleWhileRevalidate(req: Request, e: ExtEvent): Promise<Response> {
  const cache = await caches.open(APP);
  const hit = await cache.match(req, MATCH);
  const net = fetch(req).then((r) => {
    if (r.ok) void cache.put(req, r.clone());
    return r;
  });
  if (hit) {
    e.waitUntil(net.catch(() => undefined));
    return hit;
  }
  return net;
}

/** Медіа: кеш за повною адресою; нова `?v=` витісняє стару копію того самого файла. */
async function media(req: Request): Promise<Response> {
  const cache = await caches.open(MEDIA);
  const hit = await cache.match(req, MATCH);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok && r.status === 200) {
    const path = new URL(req.url).pathname;
    for (const old of await cache.keys(req, { ignoreSearch: true }))
      if (new URL(old.url).pathname === path && old.url !== req.url) void cache.delete(old);
    void cache.put(req, r.clone());
  }
  return r;
}
