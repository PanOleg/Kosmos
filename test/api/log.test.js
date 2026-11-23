/* global Buffer, console */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOST, makeReq, makeRes } from './helpers.js';

const put = vi.fn();
vi.mock('@vercel/blob', () => ({ put: (...a) => put(...a) }));

const { default: handler } = await import('../../api/log.js');
const { resetLimits } = await import('../../api/_shared.js');

const good = (over = {}) => ({
  role: 'screen',
  room: 'AB12',
  sid: 'k3j2h1g0f9',
  lines: ['a', 'b'],
  ...over,
});

async function call(reqInit) {
  const res = makeRes();
  await handler(makeReq(reqInit), res);
  return res;
}

beforeEach(() => {
  put.mockReset();
  put.mockResolvedValue({});
  resetLimits();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-23T10:20:30Z'));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('api/log: походження', () => {
  it('приймає POST зі свого сайту (fetch із JSON)', async () => {
    const res = await call({ body: good() });
    expect(res.statusCode).toBe(204);
    expect(put).toHaveBeenCalledTimes(1);
    const [path, text, opts] = put.mock.calls[0];
    expect(path).toBe('logs/2026-11-23/AB12/102030-screen-k3j2h1g0f9.txt');
    expect(text).toBe('a\nb');
    expect(opts).toMatchObject({
      access: 'private',
      addRandomSuffix: false,
      allowOverwrite: false,
    });
  });

  it('приймає sendBeacon (text/plain — тіло рядком)', async () => {
    const res = await call({
      headers: { 'content-type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify(good({ role: 'controller' })),
    });
    expect(res.statusCode).toBe(204);
    expect(put.mock.calls[0][0]).toContain('-controller-');
  });

  it('приймає тіло буфером (невідомий тип вмісту)', async () => {
    const res = await call({ body: Buffer.from(JSON.stringify(good())) });
    expect(res.statusCode).toBe(204);
  });

  it.each([
    ['без Origin', undefined],
    ['Origin: null', 'null'],
    ['зіпсований Origin', 'not a url'],
    ['порожній Origin', ''],
    ['чужий сайт', 'https://evil.example'],
    ['схожий хост', `https://${HOST}.evil.example`],
    ['не http(s)', `ftp://${HOST}`],
  ])('403: %s', async (_name, origin) => {
    const res = await call({ headers: { origin }, body: good() });
    expect(res.statusCode).toBe(403);
    expect(put).not.toHaveBeenCalled();
  });

  it('приймає адресу розміщення з VERCEL_URL', async () => {
    vi.stubEnv('VERCEL_URL', 'horizon-abc.vercel.app');
    const res = await call({ headers: { origin: 'https://horizon-abc.vercel.app' }, body: good() });
    vi.unstubAllEnvs();
    expect(res.statusCode).toBe(204);
  });

  it('405 на не-POST', async () => {
    expect((await call({ method: 'GET' })).statusCode).toBe(405);
  });
});

describe('api/log: форма й розмір', () => {
  it('413 за Content-Length понад межу — для будь-якого типу тіла', async () => {
    const res = await call({ headers: { 'content-length': String(200 * 1024) }, body: good() });
    expect(res.statusCode).toBe(413);
  });

  it('413 для завеликого рядка, буфера й уже розібраного JSON', async () => {
    const big = good({ lines: Array.from({ length: 100 }, () => 'x'.repeat(2000)) });
    expect((await call({ body: JSON.stringify(big) })).statusCode).toBe(413);
    expect((await call({ body: Buffer.from(JSON.stringify(big)) })).statusCode).toBe(413);
    expect((await call({ body: big })).statusCode).toBe(413);
    expect(put).not.toHaveBeenCalled();
  });

  it('413, коли рядків більше за буфер журналу', async () => {
    const res = await call({ body: good({ lines: Array.from({ length: 301 }, () => 'x') }) });
    expect(res.statusCode).toBe(413);
  });

  it('400 на зіпсований JSON, не-об’єкт, не-рядки й задовгий рядок', async () => {
    expect((await call({ body: '{oops' })).statusCode).toBe(400);
    expect((await call({ body: undefined })).statusCode).toBe(400);
    expect((await call({ body: [] })).statusCode).toBe(400);
    expect((await call({ body: good({ lines: 'a' }) })).statusCode).toBe(400);
    expect((await call({ body: good({ lines: ['a', 1] }) })).statusCode).toBe(400);
    expect((await call({ body: good({ lines: ['x'.repeat(4001)] }) })).statusCode).toBe(400);
    expect(put).not.toHaveBeenCalled();
  });

  it('400, коли тіло кидає при читанні (помічник Vercel на зіпсованому JSON)', async () => {
    const req = makeReq();
    Object.defineProperty(req, 'body', {
      get() {
        throw new Error('Invalid JSON');
      },
    });
    const res = makeRes();
    await handler(req, res);
    expect(res.statusCode).toBe(400);
  });

  it('400 на кімнату, сесію чи роль не за зразком', async () => {
    for (const over of [
      { room: '../../etc' },
      { room: 'A'.repeat(17) },
      { room: 5 },
      { sid: '' },
      { sid: 'UPPER' },
      { sid: 'a/b' },
      { sid: undefined },
      { role: 'admin' },
    ])
      expect((await call({ body: good(over) })).statusCode).toBe(400);
    expect(put).not.toHaveBeenCalled();
  });

  it('порожня кімната на початку сесії — noroom', async () => {
    const res = await call({ body: good({ room: '' }) });
    expect(res.statusCode).toBe(204);
    expect(put.mock.calls[0][0]).toContain('/noroom/');
  });

  it('лишає останні 150 рядків, обрізає до 300 символів, прибирає переноси', async () => {
    const lines = Array.from({ length: 300 }, (_, i) => `r${i}`);
    lines[299] = `x\r\ny\u2028z${'q'.repeat(400)}`;
    await call({ body: good({ lines }) });
    const stored = put.mock.calls[0][1].split('\n');
    expect(stored).toHaveLength(150);
    expect(stored[0]).toBe('r150');
    // 300 символів після обрізання, \r\n згорнуто в один пробіл.
    expect(stored[149]).toHaveLength(299);
    expect(stored[149].startsWith('x y z')).toBe(true);
  });

  it('204 без запису, коли рядків немає', async () => {
    expect((await call({ body: good({ lines: [] }) })).statusCode).toBe(204);
    expect(put).not.toHaveBeenCalled();
  });
});

describe('api/log: обмеження зловживань', () => {
  it('збіг у тій самій секунді — другий файл, третій — 429', async () => {
    const exists = () => Promise.reject(new Error('Vercel Blob: This blob already exists'));
    put.mockImplementationOnce(exists);
    expect((await call({ body: good() })).statusCode).toBe(204);
    expect(put.mock.calls[1][0]).toBe('logs/2026-11-23/AB12/102030-screen-k3j2h1g0f9-2.txt');
    put.mockReset();
    put.mockImplementation(exists);
    expect((await call({ body: good() })).statusCode).toBe(429);
    expect(put).toHaveBeenCalledTimes(2);
  });

  it('500 на іншу помилку сховища, без другої спроби', async () => {
    put.mockRejectedValueOnce(new Error('store suspended'));
    expect((await call({ body: good() })).statusCode).toBe(500);
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('429 після 60 запитів з однієї адреси за хвилину; інша адреса й наступна хвилина — далі', async () => {
    for (let i = 0; i < 60; i++)
      expect((await call({ body: good({ sid: `s${i}` }) })).statusCode).toBe(204);
    expect((await call({ body: good({ sid: 'last' }) })).statusCode).toBe(429);
    const other = { headers: { 'x-forwarded-for': '198.51.100.9' }, body: good({ sid: 'other' }) };
    expect((await call(other)).statusCode).toBe(204);
    vi.advanceTimersByTime(61000);
    expect((await call({ body: good({ sid: 'last' }) })).statusCode).toBe(204);
  });

  it('429 після 600 файлів однієї сесії за добу', async () => {
    for (let i = 0; i < 600; i++) {
      const res = await call({ headers: { 'x-forwarded-for': `10.0.${i % 250}.1` }, body: good() });
      expect(res.statusCode).toBe(204);
      vi.advanceTimersByTime(1000);
    }
    const res = await call({ headers: { 'x-forwarded-for': '10.9.9.9' }, body: good() });
    expect(res.statusCode).toBe(429);
    expect(put).toHaveBeenCalledTimes(600);
  });
});
