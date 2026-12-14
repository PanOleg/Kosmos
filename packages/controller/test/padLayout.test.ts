import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// TC-130: на пульті нічого ні на що не налазить на низьких телефонах (568×320, 667×375).
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
const css = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
/** Тіло правила (останнього з таким селектором) — з медіазапитом або без. */
const rule = (sel: string, inside = css) => {
  const all = [...inside.matchAll(new RegExp(`(?:^|\\n)\\s*${sel}\\s*\\{([^}]*)\\}`, 'g'))];
  return all.at(-1)?.[1] ?? '';
};
const media = (q: string) =>
  [...css.matchAll(new RegExp(`@media \\(${q}\\) \\{([\\s\\S]*?)\\n {6}\\}`, 'g'))]
    .map((m) => m[1])
    .join('\n');

describe('банер «Ви впали»', () => {
  it('на темній смузі поверх зон, дотики проходять крізь нього', () => {
    const r = rule('\\.down');
    expect(r).toMatch(/background:\s*rgba\(0, 0, 0, 0\.6\d?\)/);
    expect(r).toMatch(/pointer-events:\s*none/);
    expect(r).toMatch(/z-index:\s*5/);
  });
  it('підказка стіка ховається, поки гравець лежить', () => {
    expect(rule('body\\.isdown \\.ghost')).toMatch(/display:\s*none/);
    expect(main).toContain("document.body.classList.toggle('isdown', !!m.down);");
  });
});

describe('низький телефон', () => {
  it('підказка стіка в два рядки, а не в чотири', () => {
    expect(css).toMatch(/\n\s*\.ghost \{[^}]*width:\s*88%/);
  });
  it('до 400 px заввишки картки класу без рядка «Сильний проти»', () => {
    expect(rule('\\.cls \\.foe', media('max-height: 400px'))).toMatch(/display:\s*none/);
  });
  it('до 360 px — менша підказка стіка й щільніший магазин', () => {
    const m = media('max-height: 360px');
    expect(rule('\\.ghost \\.ring', m)).toMatch(/width:\s*100px/);
    expect(rule('\\.shop', m)).toMatch(/gap:\s*6px/);
    expect(rule('\\.buy\\.card \\.bn small', m)).toMatch(/font-size:\s*12px/);
    // Пауза: нижній ряд вище кнопки журналу.
    expect(rule('#paused \\.center', m)).toMatch(/padding-bottom:\s*44px/);
  });
  it('під паузою нічого не просвічує', () => {
    expect(rule('#paused')).toMatch(/background:\s*rgba\(6, 8, 14, 0\.95\)/);
  });
});
