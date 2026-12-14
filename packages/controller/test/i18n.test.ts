import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import type { MatchSummary } from '@horizon/sim/protocol';
import { CLASS_META } from '../src/classMeta';
import { PAD_DICTS, padLang, setPadLang, t } from '../src/i18n';
import { TIPS, resultTitle, wordCount } from '../src/rules';

/** Пункт 2-13 (P-17, R210): словник пульта, TC-106. */

function shape(v: unknown, path = ''): string[] {
  if (typeof v === 'function') return [`${path}()`];
  if (Array.isArray(v)) return [`${path}[${v.length}]`];
  if (v && typeof v === 'object')
    return Object.keys(v)
      .sort()
      .flatMap((k) => shape((v as Record<string, unknown>)[k], `${path}.${k}`));
  return [path];
}

function texts(v: unknown): string[] {
  if (typeof v === 'string') return [v];
  if (v && typeof v === 'object') return Object.values(v).flatMap(texts);
  return [];
}

const sum = (o: Partial<MatchSummary>): MatchSummary => ({
  won: false,
  wave: 4,
  waves: 9,
  seconds: 300,
  players: [],
  beatCore: false,
  endless: false,
  map: 'station',
  modifiers: [],
  ...o,
});

afterEach(() => setPadLang('uk'));

describe('словник пульта', () => {
  it('англійський має ті самі ключі, що й український', () => {
    expect(shape(PAD_DICTS.en)).toEqual(shape(PAD_DICTS.uk));
  });

  it('англійський без кирилиці', () => {
    expect(texts(PAD_DICTS.en).filter((s) => /[А-Яа-яІіЇїЄєҐґ]/.test(s))).toEqual([]);
  });

  it('підказки першого матчу й англійською не довші за вісім слів', () => {
    setPadLang('en');
    for (const s of [TIPS.revive, TIPS.shop, TIPS.aim, TIPS.dash, TIPS.ability('Overload')])
      expect(wordCount(s), s).toBeLessThanOrEqual(8);
    expect(TIPS.aim).not.toMatch(/right/i);
  });

  it('мова перемикає картки класів, заголовок результатів і підказки', () => {
    expect(padLang()).toBe('uk');
    expect(CLASS_META.medic.name).toBe('Медик');
    expect(setPadLang('en')).toBe(true);
    expect(setPadLang('en')).toBe(false);
    expect(CLASS_META.medic.name).toBe('Medic');
    expect(CLASS_META.kid.ability).toBe('');
    expect(resultTitle(sum({ won: true, map: 'ice' }))).toBe('Base held');
    expect(resultTitle(sum({ endless: true, wave: 17 }))).toBe('Wave 17');
    expect(TIPS.dash).toBe(t.tips.dash);
    setPadLang('uk');
    expect(resultTitle(sum({ won: false }))).toBe('Екіпаж упав');
  });

  it('кожен data-i18n у розмітці пульта має рядок у словнику', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const keys = [...html.matchAll(/data-i18n(?:-aria)?="([^"]+)"/g)].map((m) => m[1]!);
    expect(keys.length).toBeGreaterThan(30);
    const dict = PAD_DICTS.en as unknown as Record<string, unknown>;
    for (const k of keys) expect(typeof dict[k], k).toBe('string');
  });
});
