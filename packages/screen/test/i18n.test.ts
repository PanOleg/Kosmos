import { afterEach, describe, expect, it } from 'vitest';
import lines from '../../../scripts/voice/lines.json';
import { en } from '../src/ui/i18n.en';
import { LANG_KEY, lang, loadLang, saveLang, setLang, t } from '../src/ui/i18n';
import { subtitleText } from '../src/ui/subtitles';
import { waveTitle } from '../src/ui/hud';
import { buildWaves } from '@horizon/sim';

/** Пункт 2-13 (P-17, R210): англійська мова екрана, TC-106. */

const uk = { ...t };

/** Шлях до кожного листка: однакова будова двох словників. */
function shape(v: unknown, path = ''): string[] {
  if (typeof v === 'function') return [`${path}()`];
  if (Array.isArray(v))
    return [`${path}[${v.length}]`, ...v.flatMap((x, i) => shape(x, `${path}[${i}]`))];
  if (v && typeof v === 'object')
    return Object.keys(v)
      .sort()
      .flatMap((k) => shape((v as Record<string, unknown>)[k], `${path}.${k}`));
  return [path];
}

function texts(v: unknown): string[] {
  if (typeof v === 'string') return [v];
  if (typeof v === 'function') return [];
  if (Array.isArray(v)) return v.flatMap(texts);
  if (v && typeof v === 'object') return Object.values(v).flatMap(texts);
  return [];
}

afterEach(() => setLang('uk'));

describe('англійський словник екрана', () => {
  it('має ті самі ключі, довжини списків і функції, що й український (без перекладів-доповнень)', () => {
    const strip = (d: typeof t) => ({ ...d, subtitle: {}, crewRewardName: {} });
    expect(shape(strip(en))).toEqual(shape(strip(uk)));
  });

  it('без кирилиці, крім назви української мови й її короткого підпису', () => {
    const bad = texts({ ...en, langName: {}, langShort: {} }).filter((s) =>
      /[А-Яа-яІіЇїЄєҐґ]/.test(s),
    );
    expect(bad).toEqual([]);
  });

  it('перекладає кожну фразу голосу для субтитрів', () => {
    expect(Object.keys(en.subtitle).sort()).toEqual(Object.keys(lines).sort());
  });

  it('перекладає кожну нагороду рівня екіпажу', async () => {
    const { CREW_REWARDS } = await import('../src/meta/station');
    for (const r of CREW_REWARDS) expect(en.crewRewardName[r.level], String(r.level)).toBeTruthy();
  });

  it('setLang переписує чинний словник і вертає назад', () => {
    setLang('en');
    expect(lang()).toBe('en');
    expect(t.mapName.desert).toBe('Desert');
    expect(t.bossPhase(2)).toBe('Phase 2 / 3');
    expect(subtitleText('wave3')).toBe('Wave three.');
    setLang('uk');
    expect(t.mapName.desert).toBe('Пустеля');
    expect(subtitleText('wave3')).toBe('Хвиля третя.');
  });

  it('вибір мови зберігається на пристрої; невідоме значення — українська', () => {
    const m = new Map<string, string>();
    const store = {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
    };
    expect(loadLang(store)).toBe('uk');
    saveLang(store, 'en');
    expect(m.get(LANG_KEY)).toBe('en');
    expect(loadLang(store)).toBe('en');
    m.set(LANG_KEY, 'de');
    expect(loadLang(store)).toBe('uk');
    expect(loadLang(null)).toBe('uk');
  });

  it('назва хвилі: номер із конфігу, боси — своїми іменами', () => {
    const waves = buildWaves(9);
    const boss = waves.findIndex((w) => w.boss === 'foreman');
    setLang('en');
    expect(waveTitle(waves[0]!, 'station')).toBe('Wave 1');
    expect(waveTitle(waves[boss]!, 'station')).toBe('Foreman');
    // Після Прораба нумерація йде далі без нього.
    expect(waveTitle(waves[boss + 1]!, 'station')).toBe(`Wave ${boss + 1}`);
    expect(waveTitle(waves[waves.length - 1]!, 'station')).toBe('Station Core');
    setLang('uk');
    expect(waveTitle(waves[boss + 1]!, 'station')).toBe(`Хвиля ${boss + 1}`);
    expect(waveTitle(waves[boss]!, 'forest', true)).toBe(
      t.enemyNameByMap.forest!.foreman!.toUpperCase(),
    );
  });
});
