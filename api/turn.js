/* global process, fetch, AbortSignal */
import { allow, clientKey, ownOrigin } from './_shared.js';

/**
 * Видача облікових даних TURN (DECISIONS.md, п. 43): ключ Metered лишається на сервері.
 * Серверна змінна `TURN_URL` — та сама адреса `https://<app>.metered.live/api/v1/turn/credentials?apiKey=…`,
 * яку раніше вшивали в збірку як `VITE_TURN_URL`. Сторінки гри роблять POST сюди (POST — щоб
 * браузер завжди додав Origin) і дістають масив ICE-серверів. Відповідь Metered тримаємо в
 * пам'яті кілька хвилин, щоб не ходити по неї на кожне відкриття пульта.
 * 204 — змінну не задано (клієнт тоді бере запасний VITE_TURN_URL, якщо він є).
 */
const CACHE_MS = 5 * 60 * 1000;
const PER_CLIENT_MIN = 30;
const PER_INSTANCE_MIN = 600;
const MAX_SERVERS = 12;

let cache = null;

/** Лише очікувані поля й типи: чужа відповідь не потрапляє до клієнта як є. */
function clean(data) {
  if (!Array.isArray(data)) return null;
  const out = [];
  for (const s of data.slice(0, MAX_SERVERS)) {
    if (!s || typeof s !== 'object') continue;
    const urls = (Array.isArray(s.urls) ? s.urls : [s.urls]).filter(
      (u) => typeof u === 'string' && /^(stuns?|turns?):/.test(u) && u.length < 300,
    );
    if (urls.length === 0) continue;
    const server = { urls: urls.length === 1 ? urls[0] : urls };
    if (typeof s.username === 'string') server.username = s.username;
    if (typeof s.credential === 'string') server.credential = s.credential;
    out.push(server);
  }
  return out.length > 0 ? out : null;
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
  const url = process.env.TURN_URL;
  if (!url) return res.status(204).end();
  if (cache && cache.url === url && now - cache.at < CACHE_MS)
    return res.status(200).json(cache.servers);
  try {
    if (new URL(url).protocol !== 'https:') throw new Error('TURN_URL must be https');
    const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`upstream ${r.status}`);
    const servers = clean(await r.json());
    if (!servers) throw new Error('unexpected upstream response');
    cache = { url, at: now, servers };
    return res.status(200).json(servers);
  } catch (e) {
    // Саму адресу з ключем у журнал не пишемо.
    console.error('turn credentials failed:', e?.name ?? 'Error', e?.message ?? '');
    return res.status(502).end();
  }
}

/** Для тестів. */
export function resetCache() {
  cache = null;
}
