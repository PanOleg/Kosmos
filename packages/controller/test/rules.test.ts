import { describe, expect, it } from 'vitest';
import type { MatchSummary } from '@horizon/sim/protocol';
import {
  connHint,
  FlashLimiter,
  ShopGuard,
  hasAbility,
  hasShop,
  resultTitle,
  SHOP_GUARD_MS,
} from '../src/rules';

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

describe('пункт 1.1-11: Малюк без кнопки здібності', () => {
  it('Малюк здібності не має, решта класів — мають', () => {
    expect(hasAbility('kid')).toBe(false);
    for (const c of ['assault', 'engineer', 'medic', 'tech'] as const)
      expect(hasAbility(c)).toBe(true);
    expect(hasAbility(null)).toBe(false);
    expect(hasShop('kid')).toBe(false);
    expect(hasShop('medic')).toBe(true);
  });
});

describe('пункт 1.1-22: запобіжник магазину (TC-058)', () => {
  it('перші 0,4 с після відкриття покупки не проходять', () => {
    const g = new ShopGuard();
    expect(g.canBuy(1000)).toBe(false);
    g.update(true, 1000);
    expect(g.canBuy(1000)).toBe(false);
    expect(g.canBuy(1000 + SHOP_GUARD_MS - 1)).toBe(false);
    expect(g.canBuy(1000 + SHOP_GUARD_MS)).toBe(true);
    // Магазин відкритий далі — відлік не починається заново.
    g.update(true, 5000);
    expect(g.canBuy(5000)).toBe(true);
    g.update(false, 6000);
    expect(g.canBuy(6000)).toBe(false);
    g.update(true, 9000);
    expect(g.canBuy(9100)).toBe(false);
  });
});

describe('пункт 1.1-14: спалах пульта (TC-074)', () => {
  it('не частіше раза на пів секунди; вимкнений — жодного', () => {
    const f = new FlashLimiter();
    let n = 0;
    for (let ms = 0; ms < 1000; ms += 100) if (f.allow(ms)) n++;
    expect(n).toBe(2);
    f.enabled = false;
    expect(f.allow(5000)).toBe(false);
  });
});

describe('пункт 1.1-22: заголовок результатів на пульті', () => {
  it('за картою, як у голосі; у «Без кінця» — як на екрані', () => {
    expect(resultTitle(sum({ won: true, map: 'station' }))).toBe('Станцію утримано');
    expect(resultTitle(sum({ won: true, map: 'desert' }))).toBe('Аванпост утримано');
    expect(resultTitle(sum({ won: true, map: 'ice' }))).toBe('Базу утримано');
    expect(resultTitle(sum({ won: true, map: 'forest' }))).toBe('Ліс заспокоївся');
    expect(resultTitle(sum({ won: false }))).toBe('Екіпаж упав');
    expect(resultTitle(sum({ endless: true, wave: 17 }))).toBe('Хвиля 17');
  });
});

// Пункт 1.1-16: підказка під'єднання за ознакою (UX, розділ 7).
describe('підказка під час під’єднання', () => {
  it('локальна адреса — стара порада про одну Wi-Fi', () => {
    expect(connHint({ local: true, signaling: false, unavailable: false })).toBe('local');
  });
  it('сигналінг не відкрився — кімнати не знайти', () => {
    expect(connHint({ local: false, signaling: false, unavailable: false })).toBe('noRoom');
  });
  it('сервер каже, що екрана з таким кодом немає', () => {
    expect(connHint({ local: false, signaling: true, unavailable: true })).toBe('noScreen');
  });
  it('сигналінг є, а лінії немає — мережа не пускає', () => {
    expect(connHint({ local: false, signaling: true, unavailable: false })).toBe('blocked');
  });
});
