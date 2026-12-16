import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { MAPS } from '@horizon/sim';
import type { StaticParts } from '../src/render/models';

// TC-132: вежа-бур Пустелі — модель замість примітивів, крутиться лише бур.
const MODELS = new URL('../public/models/', import.meta.url);

/** Полотно-заглушка: арена малює процедурні текстури на canvas, якого в node немає. */
function fakeCanvas(): unknown {
  const ctx: unknown = new Proxy(function () {}, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : ctx),
    set: () => true,
    apply: () => ctx,
  });
  return { width: 0, height: 0, getContext: () => ctx };
}

function parts(): StaticParts {
  const mesh = (name: string) => {
    const geometry = new THREE.BoxGeometry().toNonIndexed();
    const n = geometry.getAttribute('position').count;
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    return { name, geometry, glow: /glow/i.test(name) };
  };
  const meshes = ['RigHull', 'RigDrill', 'RigGlow'].map(mesh);
  return {
    hull: meshes[0]!.geometry,
    glow: meshes[2]!.geometry,
    map: null,
    glowMap: null,
    meshes,
    entry: { height: 1, static: true },
  };
}

describe('вежа-бур', () => {
  beforeAll(() => {
    vi.stubGlobal('document', { createElement: fakeCanvas });
    vi.stubGlobal('location', { search: '' });
  });
  afterAll(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  test('корпус стоїть, бур крутиться, вежа ховається разом із буром', async () => {
    const { buildDesertArena } = await import('../src/render/desertArena');
    const { models } = await import('../src/render/models');
    const sp = parts();
    vi.spyOn(models, 'staticParts').mockImplementation((id) =>
      id === 'prop-desert/core' ? sp : null,
    );
    const arena = buildDesertArena(MAPS.desert!);
    const hull = arena.group.getObjectByName('RigHull')!;
    const drill = arena.group.getObjectByName('RigDrill')!;
    expect(hull).toBeDefined();
    expect(arena.group.getObjectByName('RigGlow')).toBeDefined();
    const angle = (o: THREE.Object3D) => {
      arena.group.updateMatrixWorld(true);
      return new THREE.Euler().setFromRotationMatrix(o.matrixWorld).y;
    };
    arena.update(0);
    const [h0, d0] = [angle(hull), angle(drill)];
    arena.update(0.5);
    expect(angle(hull)).toBe(h0);
    expect(angle(drill)).not.toBe(d0);
    arena.setReactorVisible(false);
    expect(drill.parent!.visible).toBe(false);
    expect(hull.parent).toBe(drill.parent);
  });

  test('файл моделі має три частини й запис у маніфесті', () => {
    const glb = readFileSync(new URL('prop-desert/core.glb', MODELS));
    const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8')) as {
      nodes: { name: string }[];
    };
    expect(json.nodes.map((n) => n.name).sort()).toEqual(['RigDrill', 'RigGlow', 'RigHull']);
    const manifest = JSON.parse(readFileSync(new URL('manifest.json', MODELS), 'utf8')) as Record<
      string,
      unknown
    >;
    expect(manifest['prop-desert/core']).toMatchObject({ static: true, scale: 1 });
  });
});
