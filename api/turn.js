/* global process, fetch, AbortSignal */
import { allow, clientKey, ownOrigin } from './_shared.js';

/**
 * Видача облікових даних TURN (DECISIONS.md, п. 43; пункт 1.1-01 дорожньої карти): ключі лишаються
 * на сервері, сторінки гри роблять POST сюди (POST — щоб браузер завжди додав Origin) і дістають
 * масив ICE-серверів.
 *
 * Постачальник — за серверними змінними, у такому порядку:
 * 1. Cloudflare Realtime TURN: `CF_TURN_KEY_ID` і `CF_TURN_KEY_API_TOKEN` (ідентифікатор і секрет
 *    ключа TURN з панелі Cloudflare, Realtime → TURN Server). Короткоживучі облікові дані видає
 *    `POST https://rtc.live.cloudflare.com/v1/turn/keys/<id>/credentials/generate-ice-servers`
 *    (документація developers.cloudflare.com/realtime/turn/generate-credentials, перевірено 2026-12-14).
 * 2. Metered: `TURN_URL` — адреса `https://<app>.metered.live/api/v1/turn/credentials?apiKey=…`.
 *    Запасний шлях: працює сам, доки ключів Cloudflare не задано, і підхоплює, якщо Cloudflare
 *    не відповів.
 * 204 — жоден постачальник не налаштований; клієнт тоді працює лише зі STUN.
 *
 * Відповідь тримаємо в пам'яті кілька хвилин, щоб не ходити по неї на кожне відкриття пульта.
 * Облікові дані Cloudflare живуть `CF_TTL` секунд, а з кешу видаються не довше за `CF_CACHE_MS`,
 * тож кожен клієнт отримує їх щонайменше на п'ять годин — довше за вечір гри.
 */
const METERED_CACHE_MS = 5 * 60 * 1000;
const CF_TTL = 6 * 60 * 60;
const CF_CACHE_MS = 60 * 60 * 1000;
const PER_CLIENT_MIN = 30;
const PER_INSTANCE_MIN = 600;
const MAX_SERVERS = 12;
const MAX_URLS = 12;

let cache = null;

/**
 * Лише очікувані поля й типи: чужа відповідь не потрапляє до клієнта як є.
 * Приймає масив серверів (Metered) або об'єкт `{ iceServers }`, де `iceServers` — масив
 * (Cloudflare, generate-ice-servers) чи один об'єкт (старий формат Cloudflare).
 */
export function clean(data) {
  let list = data;
  if (list && typeof list === 'object' && !Array.isArray(list) && 'iceServers' in list)
    list = list.iceServers;
  if (list && typeof list === 'object' && !Array.isArray(list)) list = [list];
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const s of list.slice(0, MAX_SERVERS)) {
    if (!s || typeof s !== 'object') continue;
    const urls = (Array.isArray(s.urls) ? s.urls : [s.urls])
      .filter((u) => typeof u === 'string' && /^(stuns?|turns?):/.test(u) && u.length < 300)
      .slice(0, MAX_URLS);
    if (urls.length === 0) continue;
    const server = { urls: urls.length === 1 ? urls[0] : urls };
    if (typeof s.username === 'string') server.username = s.username;
    if (typeof s.credential === 'string') server.credential = s.credential;
    out.push(server);
  }
  return out.length > 0 ? out : null;
}

/**
 * Налаштовані постачальники в порядку спроб: Cloudflare, потім Metered. Якщо задано обидва,
 * а Cloudflare не відповів, функція сама бере Metered — гра не лишається без ретранслятора.
 * Ключ кешу живе лише в пам'яті й нікуди не виводиться.
 */
function providers() {
  const out = [];
  const id = process.env.CF_TURN_KEY_ID;
  const token = process.env.CF_TURN_KEY_API_TOKEN;
  if (id && token)
    out.push({ name: 'cloudflare', key: `cf:${id}`, id, token, maxAge: CF_CACHE_MS });
  const url = process.env.TURN_URL;
  if (url) out.push({ name: 'metered', key: `metered:${url}`, url, maxAge: METERED_CACHE_MS });
  return out;
}

async function fetchCloudflare(p) {
  // Ідентифікатор іде в адресу: лише безпечні символи, щоб змінна не могла змінити шлях.
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(p.id)) throw new Error('CF_TURN_KEY_ID has unexpected format');
  const r = await fetch(
    `https://rtc.live.cloudflare.com/v1/turn/keys/${p.id}/credentials/generate-ice-servers`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${p.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: CF_TTL }),
      signal: AbortSignal.timeout(5000),
    },
  );
  if (!r.ok) throw new Error(`upstream ${r.status}`);
  return r.json();
}

async function fetchMetered(p) {
  if (new URL(p.url).protocol !== 'https:') throw new Error('TURN_URL must be https');
  const r = await fetch(p.url, { signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error(`upstream ${r.status}`);
  return r.json();
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  if (!ownOrigin(req)) return res.status(403).end();
  res.setHeader('Cache-Control', 'no-store');
  const now = Date.now();
  if (
    !allow('turn:all', PER_INSTANCE_MIN, 60000, now) ||
    !allow(`turn:${clientKey(req)}`, PER_CLIENT_MIN, 60000, now)
  )
    return res.status(429).end();
  const list = providers();
  if (list.length === 0) return res.status(204).end();
  for (const p of list)
    if (cache && cache.key === p.key && now - cache.at < p.maxAge)
      return res.status(200).json(cache.servers);
  for (const p of list) {
    try {
      const servers = clean(
        p.name === 'cloudflare' ? await fetchCloudflare(p) : await fetchMetered(p),
      );
      if (!servers) throw new Error('unexpected upstream response');
      cache = { key: p.key, at: now, servers };
      return res.status(200).json(servers);
    } catch (e) {
      // Адреси з ключем і секрети в журнал не пишемо — лише постачальника й тип помилки.
      console.error(`turn credentials failed (${p.name}):`, e?.name ?? 'Error', e?.message ?? '');
    }
  }
  return res.status(502).end();
}

/** Для тестів. */
export function resetCache() {
  cache = null;
}
