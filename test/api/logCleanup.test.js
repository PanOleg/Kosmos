/* global console */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeReq, makeRes } from './helpers.js';

// Пункт 1.1-02: журнали на сервері живуть не довше 30 днів.
const store = new Map();
const list = vi.fn();
const del = vi.fn();
vi.mock('@vercel/blob', () => ({ list: (...a) => list(...a), del: (...a) => del(...a) }));

const { default: handler } = await import('../../api/log-cleanup.js');
const { resetLimits } = await import('../../api/_shared.js');

/** Підробка list(): folded — теки першого рівня під prefix, інакше — файли з prefix; сторінки по 2. */
function fakeList({ prefix = '', mode, cursor, limit = 1000 } = {}) {
  const keys = [...store.keys()].filter((k) => k.startsWith(prefix)).sort();
  if (mode === 'folded') {
    const folders = [
      ...new Set(keys.map((k) => prefix + k.slice(prefix.length).split('/')[0] + '/')),
    ];
    const start = Number(cursor ?? 0);
    const page = folders.slice(start, start + 2);
    const more = start + 2 < folders.length;
    return Promise.resolve({
      folders: page,
      blobs: [],
      hasMore: more,
      cursor: more ? String(start + 2) : undefined,
    });
  }
  const start = Number(cursor ?? 0);
  const n = Math.min(limit, 2);
  const page = keys.slice(start, start + n);
  const more = start + n < keys.length;
  return Promise.resolve({
    blobs: page.map((k) => ({ pathname: k, url: `https://blob.example/${k}` })),
    folders: [],
    hasMore: more,
    cursor: more ? String(start + n) : undefined,
  });
}

function fakeDel(urls) {
  for (const u of [urls].flat()) store.delete(u.replace('https://blob.example/', ''));
  return Promise.resolve();
}

async function call(reqInit) {
  const res = makeRes();
  await handler(makeReq({ method: 'GET', ...reqInit }), res);
  return res;
}

beforeEach(() => {
  store.clear();
  for (const k of [
    'logs/2026-10-01/AB12/100000-screen-a1.txt',
    'logs/2026-10-01/AB12/100100-screen-a1.txt',
    'logs/2026-10-01/CD34/100000-screen-b2.txt',
    'logs/2026-11-13/AB12/100000-screen-c3.txt',
    'logs/2026-11-14/AB12/100000-screen-d4.txt',
    'logs/2026-12-13/AB12/100000-screen-e5.txt',
    'other/keep.txt',
  ])
    store.set(k, 'x');
  list.mockReset().mockImplementation(fakeList);
  del.mockReset().mockImplementation(fakeDel);
  resetLimits();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-14T03:00:00Z'));
  vi.stubEnv('CRON_SECRET', 'cron-secret-value-123');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const auth = { headers: { authorization: 'Bearer cron-secret-value-123', origin: undefined } };

describe('api/log-cleanup', () => {
  it('видаляє теки журналів, старші за 30 днів, і лишає решту', async () => {
    const res = await call(auth);
    expect(res.statusCode).toBe(200);
    expect([...store.keys()].sort()).toEqual([
      'logs/2026-11-14/AB12/100000-screen-d4.txt',
      'logs/2026-12-13/AB12/100000-screen-e5.txt',
      'other/keep.txt',
    ]);
    expect(res.payload).toEqual({ deleted: 4 });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('401 без секрету чи з чужим, коли CRON_SECRET задано; нічого не видаляє', async () => {
    expect((await call({ headers: { origin: undefined } })).statusCode).toBe(401);
    expect(
      (await call({ headers: { authorization: 'Bearer wrong', origin: undefined } })).statusCode,
    ).toBe(401);
    expect(list).not.toHaveBeenCalled();
    expect(store.size).toBe(7);
  });

  it('без CRON_SECRET працює, але не частіше разу на 6 годин', async () => {
    vi.stubEnv('CRON_SECRET', '');
    expect((await call({ headers: { origin: undefined } })).statusCode).toBe(200);
    expect((await call({ headers: { origin: undefined } })).statusCode).toBe(429);
    vi.setSystemTime(new Date('2026-12-14T09:00:01Z'));
    expect((await call({ headers: { origin: undefined } })).statusCode).toBe(200);
  });

  it('405 на POST', async () => {
    expect((await call({ ...auth, method: 'POST' })).statusCode).toBe(405);
  });

  it('500 на збій сховища, без тексту секрету в журналі', async () => {
    list.mockImplementation(() => Promise.reject(new Error('store down')));
    expect((await call(auth)).statusCode).toBe(500);
    expect(JSON.stringify(console.error.mock.calls)).not.toContain('cron-secret-value-123');
  });
});
