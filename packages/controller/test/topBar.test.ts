import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * TC-128. Верхня смужка пульта — один ряд flex. У грі на одного в ньому ще й кнопка запасного
 * життя, і на телефоні 667×375 (568×320) кнопки «Сюди!» й «Пауза» виїжджали за правий край.
 * Стискатися мусять смужка здоров'я й, наостанок, назва класу — кнопки ніколи.
 */
const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
const rules = (sel: string): string =>
  [...css.matchAll(new RegExp(`(?:^|\\n)\\s*${sel}\\s*\\{([^}]*)\\}`, 'g'))]
    .map((m) => m[1])
    .join(';');

describe('верхня смужка пульта влазить у вузький телефон', () => {
  it("смужка здоров'я стискається, але не ширша за 34 %", () => {
    const r = rules('\\.top \\.hp');
    // Стискається першою: коефіцієнт стиснення набагато більший за назву класу (1).
    expect(Number(r.match(/flex:\s*1 (\d+) 34%/)?.[1])).toBeGreaterThanOrEqual(10);
    expect(r).toMatch(/max-width:\s*34%/);
  });
  it('назва класу може стиснутися з трикрапкою', () => {
    const r = rules('#cls');
    expect(r).toMatch(/min-width:\s*0/);
    expect(Number(r.match(/flex-shrink:\s*([\d.]+)/)?.[1])).toBeLessThan(0.01);
    expect(r).toMatch(/text-overflow:\s*ellipsis/);
    expect(r).toMatch(/white-space:\s*nowrap/);
  });
  it('деталі не переносяться на другий рядок', () => {
    expect(html).toMatch(/<span class="pts">⚙ <span id="parts">/);
    expect(rules('\\.top \\.pts')).toMatch(/white-space:\s*nowrap/);
  });
  it('кнопки смужки не стискаються', () => {
    expect(rules('\\.pausebtn')).toMatch(/flex:\s*none/);
    expect(rules('\\.top \\.medkit')).toMatch(/flex:\s*none/);
  });
});
