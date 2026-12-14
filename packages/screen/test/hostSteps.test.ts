import { describe, expect, test } from 'vitest';
import { HOST_STEPS_KEY, hostStepNow, hostStepsDue } from '../src/ui/hostSteps';

// Пункт 1.1-10: три кроки господаря (UX, розділ 4.1). Крок завершує подія; Enter — «далі».
describe('три кроки господаря', () => {
  test('крок за подіями: звук → телефон → готовий', () => {
    expect(hostStepNow({ sound: false, joined: 0, ready: 0 }, 1)).toBe(1);
    expect(hostStepNow({ sound: true, joined: 0, ready: 0 }, 1)).toBe(2);
    expect(hostStepNow({ sound: true, joined: 1, ready: 0 }, 1)).toBe(3);
    expect(hostStepNow({ sound: true, joined: 2, ready: 1 }, 1)).toBe(4);
  });
  test('пізніша подія закриває ранні кроки: звук міг і не ввімкнутися', () => {
    expect(hostStepNow({ sound: false, joined: 1, ready: 0 }, 1)).toBe(3);
    expect(hostStepNow({ sound: false, joined: 1, ready: 1 }, 1)).toBe(4);
  });
  test('Enter переводить далі вручну, але не назад', () => {
    expect(hostStepNow({ sound: false, joined: 0, ready: 0 }, 2)).toBe(2);
    expect(hostStepNow({ sound: true, joined: 1, ready: 0 }, 2)).toBe(3);
  });
  test('показуються лише при першому відкритті; без сховища — щоразу', () => {
    const store = new Map<string, string>();
    const s = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    expect(hostStepsDue(s)).toBe(true);
    store.set(HOST_STEPS_KEY, '1');
    expect(hostStepsDue(s)).toBe(false);
    expect(hostStepsDue(null)).toBe(true);
  });
});
