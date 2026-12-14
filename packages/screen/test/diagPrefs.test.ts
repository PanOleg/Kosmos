import { describe, expect, test } from 'vitest';
import { DiagPrefs, UPLOAD_KEY } from '../src/diagPrefs';

class FakeStorage {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}

// Пункт 1.1-02, TC-090: вимикач надсилання журналу живе на пристрої з екраном.
describe('DiagPrefs', () => {
  test('типово надсилання ввімкнене (до рішення власника — як було)', () => {
    expect(new DiagPrefs(new FakeStorage()).upload).toBe(true);
  });

  test('вимкнення зберігається й переживає перезавантаження', () => {
    const s = new FakeStorage();
    const a = new DiagPrefs(s);
    a.setUpload(false);
    expect(s.getItem(UPLOAD_KEY)).toBe('0');
    expect(new DiagPrefs(s).upload).toBe(false);
    a.setUpload(true);
    expect(new DiagPrefs(s).upload).toBe(true);
  });

  test('повідомляє слухачів про зміну', () => {
    const p = new DiagPrefs(new FakeStorage());
    const seen: boolean[] = [];
    p.onChange((on) => seen.push(on));
    p.setUpload(false);
    p.setUpload(false);
    p.setUpload(true);
    expect(seen).toEqual([false, true]);
  });

  test('сховище недоступне — працює в пам’яті, не падає', () => {
    const broken = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceeded');
      },
    };
    const p = new DiagPrefs(broken);
    expect(p.upload).toBe(true);
    p.setUpload(false);
    expect(p.upload).toBe(false);
  });
});
