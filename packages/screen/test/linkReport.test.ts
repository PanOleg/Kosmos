import { describe, expect, test } from 'vitest';
import { linkCardHtml } from '../src/ui/linkCard';
import { gradeRtt, linkReport } from '../src/ui/linkReport';

// Пункт 1.1-16: підказки про зв'язок за ознакою; картка «Зв'язок із телефонами» (UX, розділ 4.2 і 7).
describe('оцінка затримки', () => {
  test('пороги 120 і 200 мс; невиміряне — «вимірюю»', () => {
    expect(gradeRtt(NaN)).toBe('measuring');
    expect(gradeRtt(40)).toBe('good');
    expect(gradeRtt(120)).toBe('good');
    expect(gradeRtt(150)).toBe('lag');
    expect(gradeRtt(260)).toBe('bad');
  });
});

describe('звіт картки', () => {
  test('жодного телефона', () => {
    const r = linkReport([], true);
    expect(r.none).toBe(true);
    expect(r.banner).toBe(false);
  });
  test('усі напряму й швидко — «усе добре», без порад і плашки', () => {
    const r = linkReport(
      [
        { slot: 0, relay: false, rtt: 30 },
        { slot: 2, relay: false, rtt: 50 },
      ],
      true,
    );
    expect(r.allGood).toBe(true);
    expect(r.banner).toBe(false);
    expect(r.macTip).toBe(false);
    expect(r.rows.map((x) => x.path)).toEqual(['direct', 'direct']);
  });
  test('через інтернет і повільно — плашка, поради; порада про клавіатуру понад 200 мс', () => {
    const r = linkReport([{ slot: 1, relay: true, rtt: 150 }], false);
    expect(r.banner).toBe(true);
    expect(r.allGood).toBe(false);
    expect(r.adviseKeyboard).toBe(false);
    expect(linkReport([{ slot: 1, relay: true, rtt: 230 }], false).adviseKeyboard).toBe(true);
  });
  test('пункт про macOS — лише на Mac і лише коли всі телефони через інтернет', () => {
    const all = [
      { slot: 0, relay: true, rtt: 60 },
      { slot: 1, relay: true, rtt: 70 },
    ];
    expect(linkReport(all, true).macTip).toBe(true);
    expect(linkReport(all, false).macTip).toBe(false);
    expect(linkReport([...all, { slot: 2, relay: false, rtt: 20 }], true).macTip).toBe(false);
  });
  test('шлях ще невідомий', () => {
    expect(linkReport([{ slot: 0, relay: null, rtt: NaN }], true).rows[0]!.path).toBe('unknown');
  });
});

describe('картка зв’язку', () => {
  test('жодного телефона — «Телефонів на зв’язку немає»', () => {
    expect(linkCardHtml(linkReport([], false))).toContain('Телефонів на зв’язку немає');
  });
  test('усе добре — без порад', () => {
    const h = linkCardHtml(linkReport([{ slot: 0, relay: false, rtt: 30 }], false));
    expect(h).toContain('Усе добре');
    expect(h).not.toContain('<ol>');
  });
  test('повільно через інтернет на Mac — три кроки з пунктом про Mac і назва гравця', () => {
    const h = linkCardHtml(linkReport([{ slot: 1, relay: true, rtt: 250 }], true));
    expect(h).toContain('Телефон P2');
    expect(h).toContain('Локальна мережа');
    expect(h.match(/<li>/g)?.length).toBe(3);
    expect(h).toContain('клавіатури');
    expect(h).not.toContain('ретранслятор');
  });
});
