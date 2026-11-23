import { describe, expect, test } from 'vitest';
import { edgeMarker, uiScale } from '../src/ui/hud';
import { GameCamera } from '../src/render/camera';

describe('масштаб інтерфейсу', () => {
  test('макет 1280×720 — ×1, 1080p — ×1.5, 4K — ×3', () => {
    expect(uiScale(1280, 720)).toBe(1);
    expect(uiScale(1920, 1080)).toBe(1.5);
    expect(uiScale(3840, 2160)).toBe(3);
  });

  test('бере тіснішу сторону й не падає нижче 0.8', () => {
    expect(uiScale(1920, 720)).toBe(1);
    expect(uiScale(1280, 1024)).toBe(1);
    expect(uiScale(800, 600)).toBe(0.8);
    expect(uiScale(8000, 6000)).toBe(4);
  });
});

describe('стрілка до цілі поза кадром', () => {
  const W = 1920;
  const H = 1080;
  const M = 40;

  test('ціль у кадрі — стрілки немає', () => {
    expect(edgeMarker(0, 0, false, W, H, M)).toBeNull();
    expect(edgeMarker(-1, 1, false, W, H, M)).toBeNull();
  });

  test('ціль праворуч — мітка на правому краї, стрілка вправо', () => {
    const e = edgeMarker(1.8, 0, false, W, H, M)!;
    expect(e.x).toBe(W - M);
    expect(e.y).toBe(H / 2);
    expect(e.angle).toBeCloseTo(Math.PI / 2);
  });

  test('ціль угорі ліворуч — мітка в куті з відступом від країв', () => {
    const e = edgeMarker(-3, 3, false, W, H, M)!;
    expect(e.x).toBe(M);
    expect(e.y).toBe(M);
    expect(e.angle).toBeCloseTo(-Math.PI / 4);
  });

  test('ціль за камерою — напрям перевертається', () => {
    const e = edgeMarker(0.2, 0.5, true, W, H, M)!;
    expect(e.y).toBe(H - M);
    expect(e.x).toBeLessThan(W / 2);
  });
});

describe('камера', () => {
  test('дивиться в центр рамки гравців, а не в центр мас', () => {
    const cam = new GameCamera(16 / 9);
    // Троє купкою і один далеко: центр мас був би x = 10, центр рамки — x = 20.
    const pts = [
      { x: 0, z: 0 },
      { x: 0, z: 2 },
      { x: 0, z: -2 },
      { x: 40, z: 0 },
    ];
    for (let i = 0; i < 600; i++) cam.update(pts, pts.length, 1 / 60, i / 60);
    expect(cam.focusPoint.x).toBeCloseTo(20, 1);
    expect(cam.focusPoint.z).toBeCloseTo(0, 1);
  });
});
