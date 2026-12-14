import { describe, expect, test } from 'vitest';
import lines from '../../../scripts/voice/lines.json';
import { loadA11y, saveA11y } from '../src/a11y';
import { subtitleText } from '../src/ui/subtitles';

const store = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  };
};

describe('пункт 1.1-14: налаштування доступності', () => {
  test('типово: субтитри ввімкнено (Q-050), спалахи й тремтіння — як є', () => {
    expect(loadA11y(store(), false)).toEqual({
      subtitles: true,
      calmFlash: false,
      calmShake: false,
    });
  });
  test('система просить менше руху — спокійніше саме', () => {
    expect(loadA11y(store(), true)).toEqual({ subtitles: true, calmFlash: true, calmShake: true });
  });
  test('вибір зберігається й важить більше за систему', () => {
    const s = store();
    saveA11y(s, { subtitles: false, calmFlash: false, calmShake: true });
    expect(loadA11y(s, true)).toEqual({ subtitles: false, calmFlash: false, calmShake: true });
  });
  test('зіпсований запис — типові значення', () => {
    const s = store();
    s.setItem('horizon-a11y', '{oops');
    expect(loadA11y(s, false).subtitles).toBe(true);
  });
});

describe('TC-076: субтитри фраз', () => {
  test('кожна фраза має субтитр не довший за два рядки', () => {
    for (const [id, text] of Object.entries(lines as Record<string, string>)) {
      const sub = subtitleText(id);
      expect(sub, id).toBe(text);
      expect(sub!.length, id).toBeLessThanOrEqual(120);
    }
  });
  test('невідома фраза — без субтитра', () => {
    expect(subtitleText('nope')).toBeNull();
  });
});
