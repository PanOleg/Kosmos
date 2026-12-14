import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PAD_DICTS } from '../src/i18n';

/**
 * TC-127. Знак класу в кнопці здібності — теж `<svg>`. Правило кільця перезаряджання (абсолютне,
 * на всю кнопку, повернуте на -90°) не має його зачіпати: інакше знак розтягується на всю
 * кнопку, лягає боком і перекриває назву здібності.
 */
const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');

describe('кнопка здібності: знак класу не перекриває назву', () => {
  it('правило кільця не діє на будь-який svg у кнопці', () => {
    expect(css).not.toMatch(/\.ability\s+svg\s*\{/);
  });
  it('кільце має власний клас, і правило кільця стоїть на ньому', () => {
    expect(html).toMatch(/<svg class="ring-svg" viewBox="0 0 100 100">/);
    expect(css).toMatch(/\.ability\s+\.ring-svg\s*\{[^}]*position:\s*absolute/);
  });
  it('назва — слово на рядок, по центру кола (довгі назви — «Лікувальне поле»)', () => {
    const rule = css.match(/\.ability-label\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toMatch(/width:\s*min-content/);
    expect(rule).toMatch(/translateX\(-50%\)/);
    expect(rule).not.toMatch(/white-space:\s*nowrap/);
  });
  it('«ПІДНЯТИ · ⚙N» і «ПОТРІБНО ⚙N» — одним рядком: лише нерозривні пробіли', () => {
    for (const d of Object.values(PAD_DICTS))
      for (const s of [d.reviveBtn(12), d.reviveNeed(12)]) expect(s).not.toMatch(/ /);
  });
});
