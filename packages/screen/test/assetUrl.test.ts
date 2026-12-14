import { describe, expect, test } from 'vitest';
import { modelIdsFor, versioned } from '../src/render/assetUrl';

// Пункт 1.1-18 (технічний дизайн, розділ 5.3).
describe('адреси з хешем вмісту', () => {
  test('файл із хешем — ?v=<хеш>; без хешу — мітка збірки', () => {
    const h = { 'models/scout.glb': 'a1b2c3d4e5' };
    expect(versioned('/', 'models/scout.glb', h, 'B')).toBe('/models/scout.glb?v=a1b2c3d4e5');
    expect(versioned('/', 'models/new.glb', h, 'B')).toBe('/models/new.glb?v=B');
    expect(versioned('/controller/', 'classes/medic.webp', {}, 'B')).toBe(
      '/controller/classes/medic.webp?v=B',
    );
  });
});

describe('моделі за картою', () => {
  const all = [
    'assault',
    'core',
    'scout',
    'desert/scout',
    'ice/scout',
    'prop-desert/tent',
    'prop-ice/sled',
  ];
  test('герої, базові вороги й бос — завжди; з наборів — лише своя карта', () => {
    expect(modelIdsFor(all, 'desert')).toEqual([
      'assault',
      'core',
      'scout',
      'desert/scout',
      'prop-desert/tent',
    ]);
    expect(modelIdsFor(all, 'station')).toEqual(['assault', 'core', 'scout']);
    expect(modelIdsFor(all, 'ice')).toEqual([
      'assault',
      'core',
      'scout',
      'ice/scout',
      'prop-ice/sled',
    ]);
  });
});
