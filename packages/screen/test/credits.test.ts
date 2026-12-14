import { describe, expect, test } from 'vitest';
import { creditsFromRegistry, creditsHtml } from '../src/ui/credits';

// Пункт 1.1-21: екран «Подяки й ліцензії» складається з реєстру асетів.
describe('подяки й ліцензії', () => {
  const reg = {
    assets: [
      { path: 'a.woff2', attribution: 'Шрифт Inter — Rasmus Andersson, SIL Open Font License 1.1' },
      { path: 'b.woff2', attribution: 'Шрифт Inter — Rasmus Andersson, SIL Open Font License 1.1' },
      { path: 'c.glb', license: 'unclear' },
      { path: 'd.png', attribution: '<script>' },
    ],
  };

  test('згадки — без повторів, у порядку реєстру', () => {
    expect(creditsFromRegistry(reg)).toEqual([
      'Шрифт Inter — Rasmus Andersson, SIL Open Font License 1.1',
      '<script>',
    ]);
  });

  test('сторінка має згадки, бібліотеки коду й походження графіки; текст екранується', () => {
    const html = creditsHtml(creditsFromRegistry(reg));
    expect(html).toContain('Rasmus Andersson');
    expect(html).toContain('three.js');
    expect(html).toContain('PeerJS');
    expect(html).toContain('TRELLIS');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
  });
});
