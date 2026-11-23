/* global process */
/**
 * Спільне для серверних функцій (файл із «_» Vercel не вважає окремою функцією).
 * Перевірка походження запиту й дешеві обмежувачі частоти в пам'яті екземпляра функції.
 */

/** Власні адреси розміщення: з них сторінки гри можуть звертатися до функцій. */
function ownHosts(req) {
  const hosts = new Set();
  const add = (h) => {
    if (typeof h === 'string' && h) hosts.add(h.trim().toLowerCase());
  };
  add(req.headers.host);
  add(req.headers['x-forwarded-host']);
  add(process.env.VERCEL_URL);
  add(process.env.VERCEL_BRANCH_URL);
  add(process.env.VERCEL_PROJECT_PRODUCTION_URL);
  return hosts;
}

/**
 * Запит прийшов зі сторінки цього ж сайту: заголовок Origin обов'язковий (браузер ставить його
 * на кожен POST, і sendBeacon теж) і має вказувати на власну адресу. Відсутній, `null` чи
 * зіпсований Origin — відмова, без винятків. Від curl із підробленим Origin це не захищає —
 * для того обмежувачі нижче.
 */
export function ownOrigin(req) {
  const origin = req.headers.origin;
  if (typeof origin !== 'string' || origin === '' || origin.length > 300) return false;
  let url;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  return ownHosts(req).has(url.host.toLowerCase());
}

/** Адреса клієнта — лише як ключ обмежувача в пам'яті; ніде не зберігається. */
export function clientKey(req) {
  const fwd = req.headers['x-forwarded-for'];
  const first = (Array.isArray(fwd) ? fwd[0] : (fwd ?? '')).split(',')[0].trim();
  return first || String(req.headers['x-real-ip'] ?? '') || 'unknown';
}

const MAX_KEYS = 5000;
const windows = new Map();

/**
 * Лічильник із фіксованим вікном: true — запит у межах ліміту. Живе в пам'яті одного екземпляра
 * функції, тож межа приблизна (кілька екземплярів рахують окремо), зате без сторонніх сервісів.
 * Коли ключів забагато (хтось перебирає сесії) — нові ключі дістають відмову.
 */
export function allow(key, limit, windowMs, now = Date.now()) {
  let w = windows.get(key);
  if (!w || now >= w.until) {
    if (!w && windows.size >= MAX_KEYS) {
      for (const [k, v] of windows) if (now >= v.until) windows.delete(k);
      if (windows.size >= MAX_KEYS) return false;
    }
    w = { n: 0, until: now + windowMs };
    windows.set(key, w);
  }
  if (w.n >= limit) return false;
  w.n++;
  return true;
}

/** Для тестів. */
export function resetLimits() {
  windows.clear();
}
