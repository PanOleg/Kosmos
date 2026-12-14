import { describe, expect, test } from 'vitest';
import { UPLOAD_BATCH_MS, UPLOAD_URGENT_MS, redactForUpload, uploadDelay } from '../src/diag';

// Пункт 1.1-02: що саме йде на сервер журналів і коли (документ «Приватність і безпека», розділ 5).
describe('redactForUpload', () => {
  test('вирізає адреси IPv4 і IPv6, імена mDNS', () => {
    const l = redactForUpload(
      '10:25:47.874 [помилка] fetch http://192.168.77.49:5174/x · fe80::1c2b:3ff:fe4e:9a1 · 2001:0db8:85a3:0000:0000:8a2e:0370:7334 · 3f9c1a2b-77de.local',
    );
    expect(l).not.toMatch(/192\.168|fe80|2001:0db8|3f9c1a2b|\.local/);
    expect(l).toContain('<адреса>');
    expect(l).toContain('<mdns>');
  });

  test('не чіпає час, номери тиків і типи кандидатів', () => {
    const line = '10:25:47.874 [мережа] екран: свій host/udp ↔ чужий srflx/udp, тик 7200, 12:00:01';
    expect(redactForUpload(line)).toBe(line);
  });

  test('ховає назву класу: у журналі не лишається ознаки, хто грав', () => {
    for (const line of [
      '10:00:00.000 [пульт] прошу роль kid',
      '10:00:00.000 [лобі] P2: новий пульт, клас engineer',
      'П1 10:00:00.000 [лобі] P1 забрав клас medic у P3',
      '10:00:00.000 [лобі] P4: клас tech не видано — зайнятий або невідомий',
      '10:00:00.000 [пульт] знімаю роль assault',
    ]) {
      const out = redactForUpload(line);
      expect(out).not.toMatch(/\b(assault|engineer|medic|tech|kid)\b/);
      expect(out).toContain('<клас>');
    }
  });

  test('не ріже частини слів, схожі на клас', () => {
    const line = '10:00:00.000 [сторінка] екран відкрито · AppleWebKit/537.36 technical kidney';
    expect(redactForUpload(line)).toBe(line);
  });
});

describe('uploadDelay', () => {
  test('помилки й утрата зв’язку — швидко, решта — порцією раз на 5 хвилин', () => {
    expect(UPLOAD_BATCH_MS).toBe(5 * 60 * 1000);
    expect(uploadDelay('10:00:00.000 [помилка] щось')).toBe(UPLOAD_URGENT_MS);
    expect(uploadDelay('10:00:00.000 [мережа] екран: ICE failed')).toBe(UPLOAD_URGENT_MS);
    expect(uploadDelay("10:00:00.000 [лобі] P1: зв'язок утрачено")).toBe(UPLOAD_URGENT_MS);
    expect(uploadDelay('10:00:00.000 [мережа] трафік за хвилину 3 КБ')).toBe(UPLOAD_BATCH_MS);
  });
});
