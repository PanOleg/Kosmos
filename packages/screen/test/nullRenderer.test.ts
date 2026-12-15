import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { nullRenderer } from '../src/render/nullRenderer';
import { PostFx } from '../src/render/post';
import { setShadows } from '../src/render/shadows';

// TC-131: ?render=off — екран без WebGL і без малювання (наскрізні тести в CI).
const canvas = {} as HTMLCanvasElement;

describe('рендер-заглушка', () => {
  it('пам’ятає розмір і роздільність, як справжній', () => {
    const r = nullRenderer(canvas);
    r.setPixelRatio(0.75);
    r.setSize(1280, 720);
    expect(r.getPixelRatio()).toBe(0.75);
    expect(r.getSize(new THREE.Vector2()).toArray()).toEqual([1280, 720]);
    expect(r.domElement).toBe(canvas);
  });

  it('замість кадру оновлює матриці камери: від них залежать написи над героями', () => {
    const r = nullRenderer(canvas);
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(1, 2, 3);
    new PostFx(r, new THREE.Scene(), camera, false).render();
    expect(camera.matrixWorld.elements.slice(12, 15)).toEqual([1, 2, 3]);
  });

  it('підходить автоякості, тіням і лічильнику кадрів', () => {
    const r = nullRenderer(canvas);
    r.shadowMap.enabled = true;
    setShadows(r, new THREE.Scene(), false, new Set());
    expect(r.shadowMap.enabled).toBe(false);
    r.info.reset();
    expect(r.info.render.calls).toBe(0);
    expect(r.info.memory.geometries).toBe(0);
  });
});
