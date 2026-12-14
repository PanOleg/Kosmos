import { describe, expect, test } from 'vitest';
import type { Obstacle } from '@horizon/sim';
import { hiddenBehind, tallEdgeSegments } from '../src/render/occlusion';

// Пункт 1.1-15: ворога за високою перешкодою видно контуром; висока перешкода має світлу кромку.
const wall: Obstacle = {
  kind: 'rect',
  x: 0,
  y: -3,
  hw: 3,
  hh: 0.5,
  rot: 0,
  height: 2.5,
  blocksShots: true,
  tag: 'container',
};
const low: Obstacle = {
  kind: 'rect',
  x: 0,
  y: -3,
  hw: 3,
  hh: 0.5,
  rot: 0,
  height: 0.5,
  blocksShots: true,
  tag: 'sandbag',
};
const pillar: Obstacle = {
  kind: 'circle',
  x: 0,
  y: -3,
  r: 1,
  height: 3,
  blocksShots: true,
  tag: 'rock',
};
// Камера на півдні й високо, як у GameCamera (кут 0,9 рад).
const cam = { x: 0, y: -20, h: 24 };

describe('ворог за перешкодою', () => {
  test('висока стіна між ворогом і камерою ховає його', () => {
    expect(hiddenBehind(0, -2, cam.x, cam.y, cam.h, [wall])).toBe(true);
    expect(hiddenBehind(0, -2, cam.x, cam.y, cam.h, [pillar])).toBe(true);
  });
  test('низька перешкода не ховає', () => {
    expect(hiddenBehind(0, -2, cam.x, cam.y, cam.h, [low])).toBe(false);
  });
  test('ворог перед стіною або збоку видний', () => {
    expect(hiddenBehind(0, -5, cam.x, cam.y, cam.h, [wall])).toBe(false);
    expect(hiddenBehind(8, -2, cam.x, cam.y, cam.h, [wall])).toBe(false);
  });
  test('далеко за стіною промінь іде над нею', () => {
    expect(hiddenBehind(0, 12, cam.x, cam.y, cam.h, [wall])).toBe(false);
  });
  test('повернута стіна', () => {
    const rotated: Obstacle = { ...wall, x: 0, y: -3, rot: Math.PI / 2, hw: 0.5, hh: 3 };
    expect(hiddenBehind(0, -2, cam.x, cam.y, cam.h, [rotated])).toBe(true);
  });
});

describe('світла кромка', () => {
  test('лише для високих перешкод: 4 відрізки на прямокутник, коло — многокутник', () => {
    const segs = tallEdgeSegments([wall, low, pillar], 1.5, 16);
    // (4 + 16) відрізків × 2 точки × 3 координати.
    expect(segs.length).toBe((4 + 16) * 6);
    // Кромка на висоті перешкоди.
    expect(segs[1]).toBeCloseTo(2.5 + 0.02);
  });
});
