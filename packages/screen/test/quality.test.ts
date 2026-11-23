import { describe, expect, test } from 'vitest';
import { AutoQuality, estimateRefresh, qualitySettings } from '../src/quality';

/** Програє seconds кадрами з інтервалом dt; повертає всі зміни рівня. */
function run(
  q: AutoQuality,
  seconds: number,
  dt: number,
  loaded = true,
  cost = dt * 0.3,
): number[] {
  const changes: number[] = [];
  for (let t = 0; t < seconds; t += dt) {
    const lv = q.frame(dt, cost, loaded);
    if (lv !== null) changes.push(lv);
  }
  return changes;
}

/** Повільні кадри (dt) до першої зміни рівня; null — за 10 с нічого не змінилось. */
function slowUntilChange(q: AutoQuality, dt: number): number | null {
  for (let t = 0; t < 10; t += dt) {
    const lv = q.frame(dt, dt * 0.3, true);
    if (lv !== null) return lv;
  }
  return null;
}

describe('ритм дисплея', () => {
  test('медіана інтервалів, провали не заважають', () => {
    const d = Array.from({ length: 24 }, () => 1 / 30);
    d[3] = 0.2;
    d[10] = 0.9;
    expect(estimateRefresh(d)).toBeCloseTo(1 / 30);
    expect(estimateRefresh(Array.from({ length: 24 }, () => 1 / 50))).toBeCloseTo(1 / 50);
    expect(estimateRefresh(Array.from({ length: 24 }, () => 1 / 144))).toBeCloseTo(1 / 144);
  });

  test('безглуздий замір — 60 Гц', () => {
    expect(estimateRefresh([])).toBeCloseTo(1 / 60);
    expect(estimateRefresh([0.1, 0.12, 0.11])).toBeCloseTo(1 / 60);
  });
});

describe('автоякість', () => {
  test('телевізор 30 Гц і монітор 50 Гц якість не втрачають', () => {
    for (const hz of [30, 50]) {
      const q = new AutoQuality(1 / hz);
      expect(run(q, 120, 1 / hz)).toEqual([]);
      expect(q.level).toBe(0);
    }
  });

  test('60 Гц: рівні кадри — без змін; 30 fps — крок униз, далі ще', () => {
    const ok = new AutoQuality(1 / 60);
    expect(run(ok, 60, 1 / 60)).toEqual([]);
    const slow = new AutoQuality(1 / 60);
    expect(run(slow, 30, 1 / 30)).toEqual([1, 2, 3]);
    // Нижче нема куди.
    expect(run(slow, 30, 1 / 30)).toEqual([]);
  });

  test('30 Гц: пропущені vsync (кадри по 66 мс) — крок униз', () => {
    const q = new AutoQuality(1 / 30);
    expect(slowUntilChange(q, 1 / 15)).toBe(1);
  });

  test('120 Гц: досить 60 кадрів', () => {
    const q = new AutoQuality(1 / 120);
    expect(run(q, 60, 1 / 60)).toEqual([]);
    expect(q.budget).toBeCloseTo(1 / 60);
  });

  test('перше вікно (компіляція шейдерів) і поодинокі провали не рахуються', () => {
    const q = new AutoQuality(1 / 60);
    expect(run(q, 2.9, 1 / 20)).toEqual([]);
    expect(run(q, 10, 1 / 60)).toEqual([]);
    expect(q.frame(0.5, 0.4, true)).toBeNull();
    expect(run(q, 10, 1 / 60)).toEqual([]);
    expect(q.level).toBe(0);
  });

  test('замір на старті збили — ритм уточнюється вниз, і повільні кадри знову видно', () => {
    const q = new AutoQuality(1 / 30);
    run(q, 10, 1 / 60);
    expect(q.budget).toBeCloseTo(1 / 60);
    expect(slowUntilChange(q, 1 / 30)).toBe(1);
  });

  test('назад угору: після 30 с стабільного бою, у спокійну мить, на один рівень', () => {
    const q = new AutoQuality(1 / 60);
    expect(slowUntilChange(q, 1 / 30)).toBe(1);
    expect(q.level).toBe(1);
    // Бій стабільний, але короткий — рано.
    expect(run(q, 20, 1 / 60, true)).toEqual([]);
    expect(run(q, 10, 1 / 60, false)).toEqual([]);
    // Ще бій: разом понад 30 с — але піднімаємось лише в паузі.
    expect(run(q, 20, 1 / 60, true)).toEqual([]);
    expect(run(q, 6, 1 / 60, false)).toEqual([0]);
  });

  test('спокій у лобі без бою запасу не доводить', () => {
    const q = new AutoQuality(1 / 60);
    expect(slowUntilChange(q, 1 / 30)).toBe(1);
    expect(run(q, 300, 1 / 60, false)).toEqual([]);
  });

  test('кадр майже на весь бюджет — запасу немає, не піднімаємось', () => {
    const q = new AutoQuality(1 / 60);
    expect(slowUntilChange(q, 1 / 30)).toBe(1);
    expect(run(q, 60, 1 / 60, true, 0.014)).toEqual([]);
    expect(run(q, 10, 1 / 60, false, 0.014)).toEqual([]);
  });

  test('рівень, з якого впали двічі, більше не пробуємо — якість не гойдається', () => {
    const q = new AutoQuality(1 / 60);
    expect(slowUntilChange(q, 1 / 30)).toBe(1);
    run(q, 40, 1 / 60, true);
    expect(run(q, 6, 1 / 60, false)).toEqual([0]);
    // Знову не тягне.
    expect(slowUntilChange(q, 1 / 30)).toBe(1);
    run(q, 300, 1 / 60, true);
    expect(run(q, 60, 1 / 60, false)).toEqual([]);
    expect(q.level).toBe(1);
  });

  test('?lowfx: починаємо з 1 і вище не піднімаємось', () => {
    const q = new AutoQuality(1 / 60, 1);
    expect(q.level).toBe(1);
    run(q, 60, 1 / 60, true);
    expect(run(q, 20, 1 / 60, false)).toEqual([]);
  });

  test('що ввімкнено на рівнях', () => {
    expect(qualitySettings(0, 2)).toEqual({ post: true, shadows: true, pixelRatio: 1.5 });
    expect(qualitySettings(1, 2)).toEqual({ post: false, shadows: true, pixelRatio: 1 });
    expect(qualitySettings(2, 2)).toEqual({ post: false, shadows: false, pixelRatio: 1 });
    expect(qualitySettings(3, 2)).toEqual({ post: false, shadows: false, pixelRatio: 0.75 });
  });
});
