import { describe, expect, test } from 'vitest';
import { dasin, datan2, dcos, dexp, dhypot, dsin, sq } from '../src/math';

// Пункт 2-02: власна математика близька до Math.* (до кількох ульпів) на діапазоні гри.
describe('детермінована математика', () => {
  const xs: number[] = [];
  for (let i = -4000; i <= 4000; i++) xs.push(i * 0.0137, i * 1.37);
  xs.push(0, -0, Math.PI, -Math.PI, Math.PI / 2, Math.PI / 4, 1e-9, 123456.789);

  test('sin і cos', () => {
    for (const x of xs) {
      expect(Math.abs(dsin(x) - Math.sin(x)), `sin ${x}`).toBeLessThan(1e-14);
      expect(Math.abs(dcos(x) - Math.cos(x)), `cos ${x}`).toBeLessThan(1e-14);
    }
  });

  test('atan2 і asin', () => {
    for (let i = 0; i < 4000; i++) {
      const y = Math.sin(i * 1.7) * (1 + (i % 13));
      const x = Math.cos(i * 0.9) * (1 + (i % 7));
      expect(Math.abs(datan2(y, x) - Math.atan2(y, x)), `atan2 ${y},${x}`).toBeLessThan(1e-14);
    }
    for (const [y, x] of [
      [0, 1],
      [0, -1],
      [1, 0],
      [-1, 0],
      [0, 0],
    ] as const)
      expect(datan2(y, x)).toBeCloseTo(Math.atan2(y, x), 15);
    for (let v = -1; v <= 1; v += 0.001)
      expect(Math.abs(dasin(v) - Math.asin(v)), `asin ${v}`).toBeLessThan(1e-14);
  });

  test('exp', () => {
    for (let x = -30; x <= 30; x += 0.0173)
      expect(Math.abs(dexp(x) / Math.exp(x) - 1), `exp ${x}`).toBeLessThan(1e-15);
    expect(dexp(0)).toBe(1);
  });

  test('hypot і квадрат', () => {
    expect(dhypot(3, 4)).toBe(5);
    expect(sq(-3)).toBe(9);
  });
});
