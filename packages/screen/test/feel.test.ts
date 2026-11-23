import { describe, expect, test } from 'vitest';
import { FEEL, HitStop, addTrauma } from '../src/render/feel';

describe('хіт-стоп', () => {
  /** Програє seconds реального часу кадрами по 1/60 с; повертає частку часу, коли гра стояла. */
  function frozenShare(seconds: number, onFrame: (stop: HitStop, i: number) => void): number {
    const stop = new HitStop();
    const dt = 1 / 60;
    let sim = 0;
    const frames = Math.round(seconds * 60);
    for (let i = 0; i < frames; i++) {
      onFrame(stop, i);
      sim += stop.consume(dt);
    }
    return 1 - sim / (frames * dt);
  }

  test('рій: вбивства щокадру забирають не більше 3 % часу', () => {
    expect(frozenShare(20, (s) => s.small())).toBeLessThanOrEqual(0.03);
  });

  test('4 вбивства на секунду — теж у межах 3 %', () => {
    const share = frozenShare(20, (s, i) => {
      if (i % 15 === 0) s.small();
    });
    expect(share).toBeGreaterThan(0);
    expect(share).toBeLessThanOrEqual(0.03);
  });

  test('великий момент помітний, не складається й має стелю', () => {
    const s = new HitStop();
    s.big(FEEL.bossDownHitStop);
    s.big(FEEL.playerDownHitStop);
    expect(s.left).toBeCloseTo(FEEL.bossDownHitStop);
    s.big(5);
    expect(s.left).toBeCloseTo(FEEL.maxHitStop);
    expect(FEEL.playerDownHitStop).toBeGreaterThanOrEqual(0.08);
  });

  test('одразу після великої зупинки дрібні не додаються', () => {
    const s = new HitStop();
    s.big(0.1);
    expect(s.consume(0.1)).toBeCloseTo(0);
    s.small();
    expect(s.left).toBe(0);
  });

  test('залишок кадру після кінця зупинки дістається симуляції', () => {
    const s = new HitStop();
    s.big(0.1);
    expect(s.consume(0.06)).toBeCloseTo(0);
    expect(s.consume(0.06)).toBeCloseTo(0.02);
    expect(s.consume(0.06)).toBeCloseTo(0.06);
  });
});

describe('тремтіння камери', () => {
  test('постріли й влучання чотирьох гравців не піднімаються вище стелі', () => {
    let trauma = 0;
    for (let i = 0; i < 1000; i++) {
      trauma = addTrauma(trauma, FEEL.shotShake, FEEL.smallShakeCap);
      trauma = addTrauma(trauma, FEEL.hitShake, FEEL.smallShakeCap);
    }
    expect(trauma).toBeLessThanOrEqual(FEEL.smallShakeCap);
  });

  test('серія вбивств має свою стелю, вищу за дрібну', () => {
    let trauma = 0;
    for (let i = 0; i < 50; i++) trauma = addTrauma(trauma, FEEL.killShake, FEEL.killShakeCap);
    expect(trauma).toBeCloseTo(FEEL.killShakeCap);
    expect(FEEL.killShakeCap).toBeGreaterThan(FEEL.smallShakeCap);
  });

  test('дрібна подія не гасить великий вибух', () => {
    expect(addTrauma(0.9, FEEL.shotShake, FEEL.smallShakeCap)).toBe(0.9);
  });

  test('без стелі — до 1', () => {
    expect(addTrauma(0.8, 0.55)).toBe(1);
  });
});
