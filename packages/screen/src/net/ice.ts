/**
 * ICE-сервери для WebRTC. STUN — публічний Google. TURN (ретранслятор) потрібен, коли пряме
 * з'єднання неможливе: сайт в інтернеті не знає LAN-адреси екрана, а mDNS у багатьох мережах
 * не працює (DECISIONS.md, п. 43). Облікові дані TURN (Metered) на сайті видає серверна функція
 * `/api/turn` — ключ Metered лишається на сервері (змінна `TURN_URL`) і в збірку не потрапляє.
 * Запасний шлях — `VITE_TURN_URL` (та сама адреса Metered, вшита при збірці): лише якщо заданий,
 * коли `/api/turn` нічого не дав, а також у розробці й за LAN-адресою, де функції немає.
 * Вбудований TURN PeerJS не відповідає, тому його не використовуємо.
 * Копія — у screen/src/net/ice.ts і controller/src/ice.ts (симуляція без браузерного коду).
 */
import { logErr, logNet } from '../diag';

let cached: Promise<RTCIceServer[]> | null = null;

export function iceServers(): Promise<RTCIceServer[]> {
  cached ??= load();
  return cached;
}

/** Зібрана версія на хостингу (та сама умова, що й для надсилання журналу в diag.ts). */
function onSite(): boolean {
  const host = location.hostname;
  return (
    import.meta.env.PROD && host !== 'localhost' && !/^[\d.]+$/.test(host) && !host.includes(':')
  );
}

/** Список TURN-серверів з адреси або null; з обмеженням часу, щоб не затримувати з'єднання. */
async function ask(what: string, url: string, init?: RequestInit): Promise<RTCIceServer[] | null> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 8000);
  try {
    const r = await fetch(url, { ...init, signal: abort.signal });
    if (r.status === 204) {
      logNet(`TURN: ${what} не налаштований`);
      return null;
    }
    if (!r.ok) {
      logNet(`TURN: ${what} відповів ${r.status}`);
      return null;
    }
    const turn: unknown = await r.json();
    if (Array.isArray(turn) && turn.length > 0) {
      logNet(`TURN: отримано ${turn.length} серверів (${what})`);
      return turn as RTCIceServer[];
    }
    logNet(`TURN: ${what} повернув порожній список`);
  } catch (e) {
    logErr(`TURN (${what})`, e);
  } finally {
    clearTimeout(timer);
  }
  return null;
}

async function load(): Promise<RTCIceServer[]> {
  const base: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];
  // POST: браузер тоді завжди додає Origin, за яким функція відрізняє власні сторінки.
  let turn = onSite() ? await ask('/api/turn', '/api/turn', { method: 'POST' }) : null;
  const direct = import.meta.env.VITE_TURN_URL as string | undefined;
  if (!turn && direct) turn = await ask('сервер облікових даних', direct);
  if (turn) return [...base, ...turn];
  logNet('TURN не заданий або недоступний: лише STUN (працює тільки в одній мережі)');
  return base;
}
