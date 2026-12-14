import { describe, expect, test } from 'vitest';
import { CLASS_SIGN, classSignSvg } from '../src/protocol';

// Пункт 1.1-12 (D-013): знак-форма для кожного класу, однаковий на екрані й пульті.
describe('знаки-форми класів', () => {
  test('у кожного класу свій знак', () => {
    const ids = ['assault', 'engineer', 'medic', 'tech', 'kid'] as const;
    const paths = ids.map((c) => CLASS_SIGN[c]);
    expect(new Set(paths).size).toBe(ids.length);
    for (const d of paths) expect(d).toMatch(/^M[\d .,A-Za-z-]+$/);
  });
  test('SVG одним кольором, без розмітки ззовні', () => {
    const s = classSignSvg('medic');
    expect(s.startsWith('<svg')).toBe(true);
    expect(s).toContain('fill="currentColor"');
    expect(s).toContain('viewBox="0 0 24 24"');
    expect(s).toContain('aria-hidden="true"');
  });
});
