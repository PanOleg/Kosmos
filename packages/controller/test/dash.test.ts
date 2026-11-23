import { describe, expect, it } from 'vitest';
import { DashDetector, type Flick } from '../src/dash';

/** Палець веде рівномірно з точки (x0, y0) у (x1, y1) за `ms`, подія кожні 8 мс. */
function drag(
  d: DashDetector,
  t0: number,
  from: [number, number],
  to: [number, number],
  ms: number,
): { flicks: Flick[]; t: number } {
  const flicks: Flick[] = [];
  const steps = Math.max(1, Math.round(ms / 8));
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    const f = d.move(
      t0 + (ms * i) / steps,
      from[0] + (to[0] - from[0]) * k,
      from[1] + (to[1] - from[1]) * k,
    );
    if (f) flicks.push(f);
  }
  return { flicks, t: t0 + ms };
}

describe('розпізнавач ривка', () => {
  it('повільний рух стіка — не ривок', () => {
    const d = new DashDetector();
    d.begin(1000, 100, 100);
    // 60 px за 400 мс після паузи: звичайний рух до краю стіка.
    const a = drag(d, 1300, [100, 100], [160, 100], 400);
    // І далі повільно по колу.
    const b = drag(d, a.t, [160, 100], [100, 160], 500);
    expect(a.flicks).toHaveLength(0);
    expect(b.flicks).toHaveLength(0);
  });

  it('перший швидкий поштовх одразу після дотику — не ривок', () => {
    const d = new DashDetector();
    d.begin(1000, 100, 100);
    const a = drag(d, 1000, [100, 100], [170, 100], 60);
    expect(a.flicks).toHaveLength(0);
    // Палець лишається на краю й трохи тремтить — ривка однаково немає.
    const b = drag(d, a.t, [170, 100], [172, 101], 300);
    expect(b.flicks).toHaveLength(0);
  });

  it('перший поштовх після короткої затримки пальця — теж не ривок', () => {
    const d = new DashDetector();
    d.begin(1000, 100, 100);
    const a = drag(d, 1060, [100, 100], [170, 100], 60);
    expect(a.flicks).toHaveLength(0);
  });

  it('ривок на бігу: різкий рух далі в той самий бік', () => {
    const d = new DashDetector();
    d.begin(1000, 100, 100);
    // Розбіг: повільно до краю й тримаємо.
    const a = drag(d, 1000, [100, 100], [160, 100], 300);
    const b = drag(d, a.t, [160, 100], [161, 100], 400);
    const c = drag(d, b.t, [161, 100], [231, 100], 60);
    expect(a.flicks.concat(b.flicks)).toHaveLength(0);
    expect(c.flicks).toHaveLength(1);
    expect(c.flicks[0]!.dx).toBeCloseTo(1, 5);
    expect(c.flicks[0]!.dy).toBeCloseTo(0, 5);
  });

  it('ривок на бігу в інший бік дає напрямок руху пальця', () => {
    const d = new DashDetector();
    d.begin(0, 100, 100);
    const a = drag(d, 0, [100, 100], [160, 100], 300);
    // Палець зовсім не рухається 500 мс (браузер подій не шле), потім різко вгору-вліво.
    const c = drag(d, a.t + 500, [160, 100], [110, 50], 60);
    expect(c.flicks).toHaveLength(1);
    expect(c.flicks[0]!.dx).toBeCloseTo(-Math.SQRT1_2, 5);
    expect(c.flicks[0]!.dy).toBeCloseTo(-Math.SQRT1_2, 5);
  });

  it('ривок із місця: палець полежав і смикнув', () => {
    const d = new DashDetector();
    d.begin(5000, 300, 200);
    const c = drag(d, 5400, [300, 200], [300, 260], 50);
    expect(c.flicks).toHaveLength(1);
    expect(c.flicks[0]!.dx).toBeCloseTo(0, 5);
    expect(c.flicks[0]!.dy).toBeCloseTo(1, 5);
  });

  it('один рух — один ривок, навіть довгий і з поверненням', () => {
    const d = new DashDetector();
    d.begin(0, 100, 100);
    // Довгий різкий рух на 200 px і одразу так само різко назад.
    const out = drag(d, 400, [100, 100], [300, 100], 150);
    const back = drag(d, out.t, [300, 100], [100, 100], 150);
    expect(out.flicks.length + back.flicks.length).toBe(1);
  });

  it('після спокою можна ривкнути знову', () => {
    const d = new DashDetector();
    d.begin(0, 100, 100);
    const a = drag(d, 400, [100, 100], [170, 100], 60);
    // Спокій: палець ледь рухається пів секунди.
    const calm = drag(d, a.t, [170, 100], [174, 100], 500);
    const b = drag(d, calm.t, [174, 100], [104, 100], 60);
    expect(a.flicks).toHaveLength(1);
    expect(calm.flicks).toHaveLength(0);
    expect(b.flicks).toHaveLength(1);
    expect(b.flicks[0]!.dx).toBeCloseTo(-1, 5);
  });

  it('новий дотик починає з нуля: перший поштовх знову не ривок', () => {
    const d = new DashDetector();
    d.begin(0, 100, 100);
    drag(d, 400, [100, 100], [170, 100], 60);
    d.end();
    expect(d.move(600, 300, 300)).toBeNull();
    d.begin(2000, 100, 100);
    expect(drag(d, 2000, [100, 100], [170, 100], 60).flicks).toHaveLength(0);
  });

  it('рідкі події (старий планшет, 30 Гц) ривок не ламають', () => {
    const d = new DashDetector();
    d.begin(0, 100, 100);
    expect(d.move(300, 101, 100)).toBeNull();
    expect(d.move(333, 130, 100)).toBeNull();
    const f = d.move(366, 165, 100);
    expect(f).not.toBeNull();
    expect(f!.dx).toBeCloseTo(1, 5);
  });
});
