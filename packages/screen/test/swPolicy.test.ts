import { describe, expect, test } from 'vitest';
import { appCacheName, isOldCache, mediaCacheName, routeFor } from '../src/sw/policy';

// Пункт 1.1-17 (технічний дизайн, розділ 7.1): що service worker кешує і як.
const root = (path: string, o: Partial<Parameters<typeof routeFor>[0]> = {}) =>
  routeFor({ path, method: 'GET', sameOrigin: true, navigate: false, scope: '/', ...o });
const pad = (path: string, o: Partial<Parameters<typeof routeFor>[0]> = {}) =>
  routeFor({ path, method: 'GET', sameOrigin: true, navigate: false, scope: '/controller/', ...o });

describe('маршрути service worker', () => {
  test('сторінки — мережа з відкатом на кеш', () => {
    expect(root('/', { navigate: true })).toBe('page');
    expect(root('/index.html')).toBe('page');
    expect(pad('/controller/', { navigate: true })).toBe('page');
  });

  test('файли з хешем у назві — кеш передусім', () => {
    expect(root('/assets/main-abc123.js')).toBe('static');
    expect(pad('/controller/assets/main-abc123.js')).toBe('static');
  });

  test('моделі, текстури, голос, портрети — кеш медіа', () => {
    for (const p of [
      '/models/core.glb',
      '/textures/ice/floor.webp',
      '/voice/a1.ogg',
      '/classes/medic.png',
    ])
      expect(root(p)).toBe('media');
    expect(pad('/controller/classes/medic.png')).toBe('media');
  });

  test('шрифти, значки, маніфест — з кешу з тихим оновленням', () => {
    expect(root('/fonts/inter-cyrillic.woff2')).toBe('public');
    expect(root('/manifest.webmanifest')).toBe('public');
    expect(pad('/controller/icon-192.png')).toBe('public');
    expect(pad('/controller/manifest.webmanifest')).toBe('public');
  });

  test('api, чужі адреси, не GET і чужа область — повз service worker', () => {
    expect(root('/api/turn')).toBe('bypass');
    expect(root('/api/log', { method: 'POST' })).toBe('bypass');
    expect(root('/assets/x.js', { sameOrigin: false })).toBe('bypass');
    expect(root('/assets/x.js', { method: 'POST' })).toBe('bypass');
    // Кореневий не чіпає пульта: у того свій service worker.
    expect(root('/controller/', { navigate: true })).toBe('bypass');
    expect(root('/controller/assets/main.js')).toBe('bypass');
    // Пульт не чіпає екрана.
    expect(pad('/assets/main.js')).toBe('bypass');
    expect(root('/sw.js')).toBe('bypass');
    expect(pad('/controller/sw.js')).toBe('bypass');
    expect(root('/невідоме')).toBe('bypass');
  });
});

describe('назви кешів', () => {
  test('кеш застосунку — свій для збірки й області; старі видаляються, медіа лишається', () => {
    const a = appCacheName('/', 'b1');
    expect(a).not.toBe(appCacheName('/', 'b2'));
    expect(a).not.toBe(appCacheName('/controller/', 'b1'));
    expect(isOldCache(appCacheName('/', 'b0'), '/', 'b1')).toBe(true);
    expect(isOldCache(appCacheName('/', 'b1'), '/', 'b1')).toBe(false);
    expect(isOldCache(mediaCacheName('/'), '/', 'b1')).toBe(false);
    // Кеш іншої області не наш — не чіпаємо.
    expect(isOldCache(appCacheName('/controller/', 'b0'), '/', 'b1')).toBe(false);
  });
});
