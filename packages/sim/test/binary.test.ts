import { describe, expect, test } from 'vitest';
import { botInput, buildConfig, createGame, step, takeSnapshot, type ClassId } from '../src/index';
import { packValue, unpackValue, toBase64, fromBase64 } from '../src/binary';
import { emptyInput } from '../src/protocol';

// Пункт 2-15 (K-088, Q-011): бінарний знімок стану для другого екрана.
describe('бінарне пакування', () => {
  const roundtrip = (v: unknown) => unpackValue(packValue(v));
  const asJson = (v: unknown) => JSON.parse(JSON.stringify(v)) as unknown;

  test('відтворює те саме, що й обхід через JSON', () => {
    const samples: unknown[] = [
      0,
      -0,
      1,
      -1,
      127,
      128,
      -129,
      2 ** 31,
      -(2 ** 40),
      Number.MAX_SAFE_INTEGER,
      0.1,
      -1e-300,
      1.7976931348623157e308,
      NaN,
      Infinity,
      null,
      true,
      false,
      '',
      'scout',
      'Ядро — «спина»',
      '😀',
      [],
      [1, 'a', null, [2, [3]]],
      { a: 1, b: undefined, c: { d: [true, false] } },
      [
        { type: 'scout', hp: 30 },
        { type: 'scout', hp: 30.5 },
      ],
    ];
    for (const s of samples) expect(roundtrip(s)).toEqual(asJson(s));
  });

  test('base64 туди й назад', () => {
    const bytes = new Uint8Array(1000);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 37) & 255;
    for (const n of [0, 1, 2, 3, 4, 999, 1000]) {
      const b = bytes.subarray(0, n);
      expect(Array.from(fromBase64(toBase64(b)))).toEqual(Array.from(b));
    }
    expect(toBase64(new Uint8Array([104, 105]))).toBe('aGk=');
  });

  test('знімок посеред бою щонайменше вдвічі менший за JSON', () => {
    const classes: ClassId[] = ['assault', 'engineer', 'medic', 'tech'];
    const g = createGame(
      buildConfig({ preset: 'normal', custom: null, waves: 12 }),
      9,
      classes.map((classId) => ({ classId })),
    );
    const inputs = classes.map(() => emptyInput());
    for (let t = 0; t < 2500; t++) {
      for (let i = 0; i < inputs.length; i++) botInput(g, i, inputs[i]!, null);
      step(g, inputs);
    }
    const json = JSON.stringify({
      state: g.state,
      nav: Array.from(g.nav.dist),
      navWide: Array.from(g.navWide.dist),
    });
    const bin = takeSnapshot(g);
    expect(bin.length).toBeLessThan(json.length / 2);
  });
});
