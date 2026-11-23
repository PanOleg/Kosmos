import { describe, expect, test } from 'vitest';
import { ErrorGate } from '../src/frameGuard';
import { WakeKeeper, type WakeEnv } from '../src/wake';
import { needsAudioHint } from '../src/ui/audioHint';

describe('помилки кадру в журналі', () => {
  test('перша — одразу, повтори — раз на 5 с з лічильником', () => {
    const g = new ErrorGate(5000);
    expect(g.pass('a', 0)).toBe(1);
    let logged = 0;
    let skipped = 0;
    for (let t = 16; t < 5000; t += 16) {
      if (g.pass('a', t) !== null) logged++;
      else skipped++;
    }
    expect(logged).toBe(0);
    expect(g.pass('a', 5000)).toBe(skipped + 1);
    expect(g.pass('a', 5016)).toBeNull();
  });

  test('інша помилка пишеться окремо', () => {
    const g = new ErrorGate(5000);
    expect(g.pass('a', 0)).toBe(1);
    expect(g.pass('b', 10)).toBe(1);
    expect(g.pass('a', 20)).toBeNull();
  });

  test('пам’ять не росте від потоку різних помилок', () => {
    const g = new ErrorGate(5000, 3);
    for (let i = 0; i < 100; i++) expect(g.pass(`e${i}`, i)).toBe(1);
  });
});

describe('екран не засинає', () => {
  function fakeEnv() {
    const state = { visible: true, requests: 0, fail: false, release: () => {} };
    const env: WakeEnv = {
      visible: () => state.visible,
      wakeLock: {
        request: () => {
          state.requests++;
          if (state.fail) return Promise.reject(new Error('NotAllowedError'));
          return Promise.resolve({
            release: () => Promise.resolve(),
            addEventListener: (_type: 'release', f: () => void) => {
              state.release = f;
            },
          });
        },
      },
    };
    return { state, env };
  }

  test('один запит, повторні — нічого; після зняття браузером — знову', async () => {
    const { state, env } = fakeEnv();
    const k = new WakeKeeper(env);
    await Promise.all([k.request(), k.request()]);
    await k.request();
    expect(state.requests).toBe(1);
    expect(k.held).toBe(true);
    state.release();
    expect(k.held).toBe(false);
    await k.request();
    expect(state.requests).toBe(2);
  });

  test('у фоні не просимо; відмова й відсутність API — мовчки', async () => {
    const { state, env } = fakeEnv();
    const k = new WakeKeeper(env);
    state.visible = false;
    await k.request();
    expect(state.requests).toBe(0);
    state.visible = true;
    state.fail = true;
    await expect(k.request()).resolves.toBeUndefined();
    expect(k.held).toBe(false);
    state.fail = false;
    await k.request();
    expect(k.held).toBe(true);
    await expect(new WakeKeeper({ visible: () => true }).request()).resolves.toBeUndefined();
  });
});

describe('підказка про звук', () => {
  const all = { music: true, sfx: true, voice: true };
  test('показуємо, поки звук не грає; ховаємо, коли грає або все вимкнено', () => {
    expect(needsAudioHint(false, all)).toBe(true);
    expect(needsAudioHint(true, all)).toBe(false);
    expect(needsAudioHint(false, { music: false, sfx: false, voice: false })).toBe(false);
    expect(needsAudioHint(false, { music: false, sfx: false, voice: true })).toBe(true);
  });
});
