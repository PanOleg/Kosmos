import { describe, expect, test } from 'vitest';
import {
  BOSS_HP_MUL,
  CLASSES,
  ENEMIES,
  ENEMY_HP_MUL,
  OVERFLOW,
  PLAYER_COUNT_MUL,
  PRESETS,
  REVIVE,
  UPGRADES,
  UPGRADE_ORDER,
  buildWaves,
  type DifficultyMods,
} from '../src/index';
import { cheapestUpgrade, incomeMul, partsBeforeCore, treePrice, waveParts } from '../src/economy';

/**
 * Інваріанти економіки й складності (GDD, розділ 10; пункт 1.1-07) — з чисел коду, а не зі
 * знімка даних: збирання падає, щойно зміна чисел порушила правило. Дохід — уже з множником
 * вирівнювання, який гра ставить на старті матчу (пункт 1.1-08). I-06 — у `economy.test.ts`:
 * його перевіряє матч, а не формула.
 */
const PRESET_IDS = ['easy', 'normal', 'hard'] as const;
const FIGHTERS = [1, 2, 3, 4] as const;
const WAVES = buildWaves(9);
const mods = (p: (typeof PRESET_IDS)[number]): DifficultyMods => PRESETS[p];
/** Множник деталей, який гра ставить на старті матчу (R131, пункт 1.1-08). */
const mul = (p: (typeof PRESET_IDS)[number], n: number) => incomeMul(mods(p), WAVES, n);
/** Дохід одного бійця до Ядра (у середньому: спільна частка ділиться порівну). */
const perFighter = (p: (typeof PRESET_IDS)[number], n: number) =>
  (partsBeforeCore(mods(p), WAVES, n) * mul(p, n)) / n;
const combatClasses = Object.values(CLASSES).filter((c) => !c.armored);

describe('економіка матчу', () => {
  test('I-01: ціни рівнів кожної гілки строго зростають', () => {
    for (const id of UPGRADE_ORDER) {
      const pr = UPGRADES[id].prices;
      for (let i = 1; i < pr.length; i++) expect(pr[i]).toBeGreaterThan(pr[i - 1]!);
    }
  });

  test('I-02: додаткові рівні «Без кінця» дорожчі за звичайні й дорожчають', () => {
    const top = Math.max(...UPGRADE_ORDER.map((id) => Math.max(...UPGRADES[id].prices)));
    expect(OVERFLOW.basePrice).toBeGreaterThan(top);
    expect(OVERFLOW.priceStep).toBeGreaterThan(0);
  });

  test('I-07: ціна підйому — найменша ≤ стеля найменшої ≤ найбільша', () => {
    expect(REVIVE.minBase).toBeGreaterThan(0);
    expect(REVIVE.minBase).toBeLessThanOrEqual(REVIVE.minCap);
    expect(REVIVE.minCap).toBeLessThanOrEqual(REVIVE.maxCost);
    expect(REVIVE.medicMul).toBeLessThanOrEqual(0.5);
  });

  test('I-08: лікування дешевше за будь-яке покращення; запасне життя — за третій рівень', () => {
    expect(UPGRADES.medkit.price).toBeLessThan(cheapestUpgrade());
    for (const id of UPGRADE_ORDER)
      expect(REVIVE.soloLifePrice).toBeLessThan(UPGRADES[id].prices[2]!);
  });

  test('I-03: повне дерево не купується до головного боса на жодній складності', () => {
    for (const p of PRESET_IDS)
      for (const n of FIGHTERS) {
        const income = perFighter(p, n) - (n === 1 ? REVIVE.soloLifePrice : 0);
        expect(income, `${p}, бійців ${n}`).toBeLessThan(treePrice());
      }
  });

  test('I-04: перша покупка можлива після другої хвилі на всіх складностях', () => {
    for (const p of PRESET_IDS)
      for (const n of FIGHTERS) {
        const two =
          ((waveParts(mods(p), WAVES[0]!, n) + waveParts(mods(p), WAVES[1]!, n)) * mul(p, n)) / n;
        expect(two, `${p}, бійців ${n}`).toBeGreaterThanOrEqual(cheapestUpgrade());
      }
  });

  test('I-04, навчальна частина: після першої хвилі покупки ще немає («Нормально»)', () => {
    for (const n of FIGHTERS)
      expect(waveParts(mods('normal'), WAVES[0]!, n) / n).toBeLessThan(cheapestUpgrade());
  });

  test('I-05: дохід до боса на будь-якій складності — у межах 3 % від «Нормально»', () => {
    for (const p of PRESET_IDS)
      for (const n of FIGHTERS) {
        const ratio = perFighter(p, n) / perFighter('normal', n);
        expect(Math.abs(ratio - 1), `${p}, бійців ${n}`).toBeLessThanOrEqual(0.03);
      }
  });
});

describe('складність', () => {
  test('I-11: пресети впорядковані — легко ≤ нормально ≤ важко', () => {
    for (const k of Object.keys(PRESETS.normal) as (keyof DifficultyMods)[]) {
      expect(PRESETS.easy[k], k).toBeLessThanOrEqual(PRESETS.normal[k]);
      expect(PRESETS.normal[k], k).toBeLessThanOrEqual(PRESETS.hard[k]);
    }
  });

  test('I-13: жодна атака не вбиває з повного здоров’я (без «Скла»)', () => {
    const minHp = Math.min(...combatClasses.map((c) => c.hp));
    for (const p of PRESET_IDS)
      for (const [id, e] of Object.entries(ENEMIES)) {
        const hit = e.damage * mods(p).enemyDamage;
        expect(hit, `${p}, ${id}`).toBeLessThan(minHp);
      }
  });

  test('I-16: масштаб за кількістю бійців росте; здоров’я боса — за числом бійців', () => {
    for (let n = 2; n < PLAYER_COUNT_MUL.length; n++) {
      expect(PLAYER_COUNT_MUL[n]).toBeGreaterThanOrEqual(PLAYER_COUNT_MUL[n - 1]!);
      expect(PLAYER_COUNT_MUL[n]).toBeLessThanOrEqual(n);
      expect(ENEMY_HP_MUL[n]).toBeGreaterThanOrEqual(ENEMY_HP_MUL[n - 1]!);
      expect(BOSS_HP_MUL[n]).toBe(n);
    }
  });

  test('матч закінчується Ядром, перед ним є Прораб', () => {
    expect(WAVES.at(-1)!.boss).toBe('core');
    expect(WAVES.some((w) => w.boss === 'foreman')).toBe(true);
  });
});
