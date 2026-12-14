/* global process */
import { del, list } from '@vercel/blob';
import { allow } from './_shared.js';

/**
 * Прибирання журналів діагностики (пункт 1.1-02): файли `logs/<дата>/…`, старші за KEEP_DAYS днів,
 * видаляються. Запускає Vercel раз на добу (`crons` у vercel.json) запитом GET.
 *
 * Якщо задано серверну змінну `CRON_SECRET`, Vercel надсилає її в заголовку
 * `Authorization: Bearer …`, і функція приймає лише такі запити. Без змінної функція теж працює
 * (видаляє лише те, що й так обіцяно видалити), але не частіше разу на OPEN_EVERY_MS на екземпляр —
 * щоб чужі запити не витрачали операції сховища.
 */
const KEEP_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;
const OPEN_EVERY_MS = 6 * 60 * 60 * 1000;
/** Скільки файлів видаляти за один запуск: не впертися в ліміт часу функції. */
const MAX_DELETE = 5000;
const PREFIX = 'logs/';
const DATE_FOLDER = /^logs\/(\d{4}-\d{2}-\d{2})\/$/;

/** Усі сторінки list(): теки (mode folded) чи файли. */
async function* pages(opts) {
  let cursor;
  do {
    const r = await list({ ...opts, cursor, limit: 1000 });
    yield r;
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
}

/** Теки днів, старші за межу. Дати у шляху — UTC (api/log.js), тож і межа в UTC. */
async function oldFolders(now) {
  const cutoff = new Date(now - KEEP_DAYS * DAY).toISOString().slice(0, 10);
  const out = [];
  for await (const r of pages({ prefix: PREFIX, mode: 'folded' }))
    for (const f of r.folders ?? []) {
      const d = DATE_FOLDER.exec(f)?.[1];
      if (d && d < cutoff) out.push(f);
    }
  return out;
}

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).end();
  res.setHeader('Cache-Control', 'no-store');
  const secret = process.env.CRON_SECRET;
  const now = Date.now();
  if (secret) {
    if (req.headers.authorization !== `Bearer ${secret}`) return res.status(401).end();
  } else if (!allow('cleanup', 1, OPEN_EVERY_MS, now)) return res.status(429).end();
  let deleted = 0;
  try {
    for (const folder of await oldFolders(now)) {
      // Спершу збираємо всю сторінку адрес, потім видаляємо: курсор не зсувається під ногами.
      const urls = [];
      for await (const r of pages({ prefix: folder }))
        for (const b of r.blobs ?? []) urls.push(b.url);
      for (let i = 0; i < urls.length && deleted < MAX_DELETE; i += 100) {
        const batch = urls.slice(i, Math.min(i + 100, i + MAX_DELETE - deleted));
        await del(batch);
        deleted += batch.length;
      }
      if (deleted >= MAX_DELETE) break;
    }
  } catch (e) {
    console.error('log cleanup failed:', e?.name ?? 'Error', e?.message ?? '');
    return res.status(500).end();
  }
  return res.status(200).json({ deleted });
}
