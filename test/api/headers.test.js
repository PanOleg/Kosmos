import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

// Пункт 1.1-19 (приватність і безпека, розділ 9): захисні заголовки й CSP спершу в режимі звіту.
const cfg = JSON.parse(
  readFileSync(fileURLToPath(import.meta.resolve('../../vercel.json')), 'utf8'),
);

/** Заголовки, що Vercel додасть до адреси path: усі правила, чий source підходить. */
function headersFor(path) {
  const out = {};
  for (const rule of cfg.headers) {
    const re = new RegExp(`^${rule.source}$`);
    if (re.test(path)) for (const h of rule.headers) out[h.key] = h.value;
  }
  return out;
}

describe('заголовки безпеки', () => {
  for (const path of ['/', '/index.html', '/controller/', '/controller/index.html', '/api/turn'])
    test(`${path}: nosniff, без referrer, без камери й мікрофона, COOP`, () => {
      const h = headersFor(path);
      expect(h['X-Content-Type-Options']).toBe('nosniff');
      expect(h['Referrer-Policy']).toBe('no-referrer');
      expect(h['Permissions-Policy']).toMatch(/camera=\(\)/);
      expect(h['Permissions-Policy']).toMatch(/microphone=\(\)/);
      expect(h['Cross-Origin-Opener-Policy']).toBe('same-origin');
    });

  test('CSP екрана й пульта — поки лише звіт, з різними політиками', () => {
    const screen = headersFor('/');
    const pad = headersFor('/controller/');
    expect(screen['Content-Security-Policy']).toBeUndefined();
    expect(pad['Content-Security-Policy']).toBeUndefined();
    expect(screen['Content-Security-Policy-Report-Only']).toMatch(/'wasm-unsafe-eval'/);
    expect(screen['Content-Security-Policy-Report-Only']).toMatch(/frame-ancestors 'none'/);
    expect(pad['Content-Security-Policy-Report-Only']).not.toMatch(/wasm/);
    expect(pad['Content-Security-Policy-Report-Only']).toMatch(
      /connect-src 'self' https:\/\/0\.peerjs\.com wss:\/\/0\.peerjs\.com/,
    );
  });
});
