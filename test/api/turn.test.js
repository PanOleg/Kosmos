/* global console */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeReq, makeRes } from './helpers.js';

const { default: handler, resetCache, clean } = await import('../../api/turn.js');
const { resetLimits } = await import('../../api/_shared.js');

const UPSTREAM = 'https://app.metered.live/api/v1/turn/credentials?apiKey=test-key';
const servers = [
  { urls: 'stun:stun.relay.metered.ca:80' },
  { urls: 'turn:global.relay.metered.ca:80', username: 'u', credential: 'c', extra: 'drop me' },
];

async function call(reqInit) {
  const res = makeRes();
  await handler(makeReq(reqInit), res);
  return res;
}

// Форма відповіді generate-ice-servers за документацією Cloudflare (перевірено 2026-12-14).
const cloudflare = {
  iceServers: [
    {
      urls: [
        'stun:stun.cloudflare.com:3478',
        'turn:turn.cloudflare.com:3478?transport=udp',
        'turns:turn.cloudflare.com:443?transport=tcp',
      ],
      username: 'cf-user',
      credential: 'cf-pass',
    },
  ],
};

const upstream = (data, ok = true, status = 200) =>
  vi.fn(() => Promise.resolve({ ok, status, json: () => Promise.resolve(data) }));

beforeEach(() => {
  resetCache();
  resetLimits();
  vi.stubEnv('TURN_URL', UPSTREAM);
  vi.stubEnv('CF_TURN_KEY_ID', '');
  vi.stubEnv('CF_TURN_KEY_API_TOKEN', '');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('api/turn', () => {
  it('видає очищений список серверів і не дає його кешувати', async () => {
    const f = upstream(servers);
    vi.stubGlobal('fetch', f);
    const res = await call();
    expect(res.statusCode).toBe(200);
    expect(res.payload).toEqual([
      { urls: 'stun:stun.relay.metered.ca:80' },
      { urls: 'turn:global.relay.metered.ca:80', username: 'u', credential: 'c' },
    ]);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(f.mock.calls[0][0]).toBe(UPSTREAM);
    expect(JSON.stringify(res.payload)).not.toContain('test-key');
  });

  it('тримає відповідь у пам’яті: другий запит не йде до Metered', async () => {
    const f = upstream(servers);
    vi.stubGlobal('fetch', f);
    await call();
    expect((await call()).statusCode).toBe(200);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('403 без Origin, з null і з чужого сайту; 405 на GET', async () => {
    const f = upstream(servers);
    vi.stubGlobal('fetch', f);
    expect((await call({ headers: { origin: undefined } })).statusCode).toBe(403);
    expect((await call({ headers: { origin: 'null' } })).statusCode).toBe(403);
    expect((await call({ headers: { origin: 'https://evil.example' } })).statusCode).toBe(403);
    expect((await call({ method: 'GET' })).statusCode).toBe(405);
    expect(f).not.toHaveBeenCalled();
  });

  it('204, коли TURN_URL не задано', async () => {
    vi.stubEnv('TURN_URL', '');
    const f = upstream(servers);
    vi.stubGlobal('fetch', f);
    expect((await call()).statusCode).toBe(204);
    expect(f).not.toHaveBeenCalled();
  });

  it('502 на відмову, збій чи дивну відповідь Metered — і без кешу помилки', async () => {
    vi.stubGlobal('fetch', upstream(null, false, 401));
    expect((await call()).statusCode).toBe(502);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('fetch failed'))),
    );
    expect((await call()).statusCode).toBe(502);
    vi.stubGlobal('fetch', upstream({ error: 'nope' }));
    expect((await call()).statusCode).toBe(502);
    vi.stubGlobal('fetch', upstream([{ urls: 'https://not-ice.example' }]));
    expect((await call()).statusCode).toBe(502);
    vi.stubGlobal('fetch', upstream(servers));
    expect((await call()).statusCode).toBe(200);
  });

  it('502, коли TURN_URL не https; адреса з ключем не потрапляє в журнал', async () => {
    vi.stubEnv('TURN_URL', 'http://app.metered.live/x?apiKey=test-key');
    const f = upstream(servers);
    vi.stubGlobal('fetch', f);
    expect((await call()).statusCode).toBe(502);
    expect(f).not.toHaveBeenCalled();
    expect(JSON.stringify(console.error.mock.calls)).not.toContain('test-key');
  });

  it('429 після 30 запитів з однієї адреси за хвилину', async () => {
    vi.stubGlobal('fetch', upstream(servers));
    for (let i = 0; i < 30; i++) expect((await call()).statusCode).toBe(200);
    expect((await call()).statusCode).toBe(429);
    expect((await call({ headers: { 'x-forwarded-for': '198.51.100.9' } })).statusCode).toBe(200);
  });

  it('204, коли не задано жодного постачальника', async () => {
    vi.stubEnv('TURN_URL', '');
    const f = upstream(servers);
    vi.stubGlobal('fetch', f);
    expect((await call()).statusCode).toBe(204);
    expect(f).not.toHaveBeenCalled();
  });
});

describe('api/turn: Cloudflare', () => {
  beforeEach(() => {
    vi.stubEnv('CF_TURN_KEY_ID', 'key-id_123');
    vi.stubEnv('CF_TURN_KEY_API_TOKEN', 'cf-secret-token');
  });

  it('має перевагу над Metered: POST із ключем у заголовку й ttl у тілі', async () => {
    const f = upstream(cloudflare, true, 201);
    vi.stubGlobal('fetch', f);
    const res = await call();
    expect(res.statusCode).toBe(200);
    expect(res.payload).toEqual(cloudflare.iceServers);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe(
      'https://rtc.live.cloudflare.com/v1/turn/keys/key-id_123/credentials/generate-ice-servers',
    );
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer cf-secret-token');
    expect(JSON.parse(init.body).ttl).toBeGreaterThanOrEqual(5 * 60 * 60);
    expect(JSON.stringify(res.payload)).not.toContain('cf-secret-token');
  });

  it('тримає облікові дані в пам’яті: другий запит не йде до Cloudflare', async () => {
    const f = upstream(cloudflare, true, 201);
    vi.stubGlobal('fetch', f);
    await call();
    expect((await call()).statusCode).toBe(200);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('лише токен без ідентифікатора — бере Metered', async () => {
    vi.stubEnv('CF_TURN_KEY_ID', '');
    const f = upstream(servers);
    vi.stubGlobal('fetch', f);
    expect((await call()).statusCode).toBe(200);
    expect(f.mock.calls[0][0]).toBe(UPSTREAM);
  });

  it('Cloudflare не відповів — бере Metered', async () => {
    const f = vi
      .fn()
      .mockImplementationOnce(() => Promise.resolve({ ok: false, status: 503 }))
      .mockImplementationOnce(() =>
        Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(servers) }),
      );
    vi.stubGlobal('fetch', f);
    const res = await call();
    expect(res.statusCode).toBe(200);
    expect(res.payload[1].urls).toBe('turn:global.relay.metered.ca:80');
    expect(f.mock.calls[1][0]).toBe(UPSTREAM);
  });

  it('502, коли не відповів жоден; ідентифікатор, що міняє шлях, не йде в мережу', async () => {
    vi.stubEnv('TURN_URL', '');
    vi.stubGlobal('fetch', upstream(null, false, 401));
    expect((await call()).statusCode).toBe(502);
    vi.stubEnv('CF_TURN_KEY_ID', '../../evil');
    const f = upstream(cloudflare, true, 201);
    vi.stubGlobal('fetch', f);
    expect((await call()).statusCode).toBe(502);
    expect(f).not.toHaveBeenCalled();
    expect(JSON.stringify(console.error.mock.calls)).not.toContain('cf-secret-token');
  });
});

describe('api/turn: clean', () => {
  it('приймає масив, { iceServers: [...] } і старий { iceServers: {...} }', () => {
    expect(clean(servers)).toHaveLength(2);
    expect(clean(cloudflare)).toEqual(cloudflare.iceServers);
    expect(clean({ iceServers: cloudflare.iceServers[0] })).toEqual(cloudflare.iceServers);
  });

  it('відкидає не-ICE адреси й порожнє', () => {
    expect(clean({ iceServers: [] })).toBeNull();
    expect(clean({ urls: 'https://not-ice.example' })).toBeNull();
    expect(clean('nope')).toBeNull();
  });
});
