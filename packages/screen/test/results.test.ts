import { describe, expect, test } from 'vitest';
import type { MatchSummary } from '@horizon/sim/protocol';
import { resultHeading } from '../src/ui/results';

// Пункт 1.1-22 (Q-048): заголовок перемоги свій на кожній карті — ті самі слова, що в голосі.
const sum = (o: Partial<MatchSummary>): MatchSummary => ({
  won: true,
  wave: 9,
  waves: 9,
  seconds: 600,
  players: [],
  beatCore: true,
  endless: false,
  map: 'station',
  modifiers: [],
  ...o,
});

describe('заголовок результатів', () => {
  test('перемога за картою', () => {
    expect(resultHeading(sum({ map: 'station' }))).toBe('Станцію утримано');
    expect(resultHeading(sum({ map: 'desert' }))).toBe('Аванпост утримано');
    expect(resultHeading(sum({ map: 'ice' }))).toBe('Базу утримано');
    expect(resultHeading(sum({ map: 'forest' }))).toBe('Ліс заспокоївся');
  });
  test('поразка й «Без кінця»', () => {
    expect(resultHeading(sum({ won: false }))).toBe('Екіпаж упав');
    expect(resultHeading(sum({ endless: true, won: false, wave: 17 }))).toBe('Хвиля 17');
  });
});
