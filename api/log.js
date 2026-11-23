/* global Buffer */
import { put } from '@vercel/blob';
import { allow, clientKey, ownOrigin } from './_shared.js';

/**
 * Збір журналів діагностики (DECISIONS.md, п. 71): екран і пульт надсилають сюди нові рядки
 * свого журналу; кожна порція — окремий файл у приватному сховищі Vercel Blob
 * `logs/<дата>/<кімната>/<час>-<роль>-<сесія>.txt`. Нічого, крім рядків журналу, не зберігаємо
 * (ані IP, ані cookie). Вхід публічний, тож походження, розмір, форма й частота суворо обмежені:
 * - лише зі сторінок цього ж сайту (Origin обов'язковий);
 * - тіло будь-якого типу — не більше MAX_BODY байтів, рядків — не більше MAX_IN (буфер журналу
 *   на клієнті — 300 рядків), зберігаються останні MAX_LINES, кожен обрізаний до MAX_LINE;
 * - шлях файла детермінований (без випадкового суфікса й без перезапису): одна сесія не створить
 *   більше двох файлів на секунду, а повторений запит не множить файли;
 * - лічильники в пам'яті: на сесію за добу, на адресу й на весь екземпляр функції за хвилину.
 */
const MAX_IN = 300;
const MAX_LINES = 150;
const MAX_LINE = 300;
const MAX_LINE_IN = 4000;
const MAX_BODY = 128 * 1024;
const ROOM = /^[A-Za-z0-9]{1,16}$/;
const SID = /^[a-z0-9]{2,16}$/;
const PER_SESSION_DAY = 600;
const PER_CLIENT_MIN = 60;
const PER_INSTANCE_MIN = 600;
const DAY = 24 * 60 * 60 * 1000;

/** Розбирає тіло запиту; число — код відмови. Ніколи не кидає. */
function readBody(req) {
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > MAX_BODY) return 413;
  let body;
  try {
    // Помічник Vercel розбирає JSON ліниво й кидає на зіпсованому.
    body = req.body;
    // sendBeacon шле text/plain — тоді тіло приходить рядком; невідомий тип — буфером.
    if (Buffer.isBuffer(body)) {
      if (body.length > MAX_BODY) return 413;
      body = body.toString('utf8');
    }
    if (typeof body === 'string') {
      if (Buffer.byteLength(body, 'utf8') > MAX_BODY) return 413;
      body = JSON.parse(body);
    }
  } catch {
    return 400;
  }
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Array.isArray(body.lines))
    return 400;
  // Уже розібраний JSON: справжній розмір — сума рядків (Content-Length могло й не бути).
  if (body.lines.length > MAX_IN) return 413;
  let size = 0;
  for (const l of body.lines) {
    if (typeof l !== 'string' || l.length > MAX_LINE_IN) return 400;
    size += l.length;
    if (size > MAX_BODY) return 413;
  }
  return body;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  // Лише з власних сторінок гри: чужий сайт чи запит без Origin сюди не пише.
  if (!ownOrigin(req)) return res.status(403).end();
  const body = readBody(req);
  if (typeof body === 'number') return res.status(body).end();
  if (body.role !== 'screen' && body.role !== 'controller') return res.status(400).end();
  // Кімнати на початку сесії ще може не бути; будь-що інше не за зразком — відмова.
  const room = body.room === '' || body.room == null ? 'noroom' : body.room;
  if (typeof room !== 'string' || !ROOM.test(room)) return res.status(400).end();
  if (typeof body.sid !== 'string' || !SID.test(body.sid)) return res.status(400).end();
  const { role, sid } = body;
  const lines = body.lines.slice(-MAX_LINES).map((l) =>
    l
      .slice(0, MAX_LINE)
      // Керівні символи — на пробіл: один рядок журналу лишається одним рядком файла.
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' '),
  );
  if (lines.length === 0) return res.status(204).end();

  const now = new Date();
  if (
    !allow('all', PER_INSTANCE_MIN, 60000, now.getTime()) ||
    !allow(`ip:${clientKey(req)}`, PER_CLIENT_MIN, 60000, now.getTime()) ||
    !allow(`s:${room}:${sid}`, PER_SESSION_DAY, DAY, now.getTime())
  )
    return res.status(429).end();

  const iso = now.toISOString();
  const base = `logs/${iso.slice(0, 10)}/${room}/${iso.slice(11, 19).replace(/:/g, '')}-${role}-${sid}`;
  const text = lines.join('\n');
  // Друга спроба — для законного збігу в одній секунді (черговий запит і sendBeacon при закритті).
  for (const path of [`${base}.txt`, `${base}-2.txt`]) {
    try {
      await put(path, text, {
        access: 'private',
        addRandomSuffix: false,
        allowOverwrite: false,
        contentType: 'text/plain; charset=utf-8',
      });
      return res.status(204).end();
    } catch (e) {
      if (/already exists/i.test(String(e?.message ?? ''))) continue;
      console.error('log upload failed', e);
      return res.status(500).end();
    }
  }
  return res.status(429).end();
}
