import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import * as THREE from 'three';
import { MAPS } from '@horizon/sim';
import { disposeTree, isShared } from '../src/render/dispose';

/**
 * Зміна карти в лобі будує нову арену й звільняє стару (main.ts, onSettingsChange): усе, що
 * створила побудова, має отримати dispose, а спільне між аренами (матеріали й кеші рівня
 * модуля, позначені shared()) — лишитись цілим.
 */

type Res = THREE.EventDispatcher<{ dispose: object }>;

/** Полотно-заглушка: арени малюють процедурні текстури на canvas, якого в node немає. */
function fakeCanvas(): unknown {
  const ctx: unknown = new Proxy(function () {}, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : ctx),
    set: () => true,
    apply: () => ctx,
  });
  return { width: 0, height: 0, getContext: () => ctx };
}

/** Геометрії, матеріали, їхні текстури й InstancedMesh піддерева. */
function resources(root: THREE.Object3D): Set<Res> {
  const out = new Set<Res>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) out.add(m.geometry);
    for (const mat of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) {
      out.add(mat);
      for (const v of Object.values(mat) as unknown[])
        if (v && (v as THREE.Texture).isTexture) out.add(v as THREE.Texture);
    }
    if ((o as THREE.InstancedMesh).isInstancedMesh) out.add(o as THREE.InstancedMesh);
  });
  return out;
}

const names = (list: { r: Res }[]): string[] => list.map((c) => c.r.constructor.name);

describe('звільнення арени при зміні карти', () => {
  beforeAll(() => {
    vi.stubGlobal('document', { createElement: fakeCanvas });
    vi.stubGlobal('location', { search: '' });
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  test.each(['station', 'desert', 'ice', 'forest'])(
    '%s: своє звільнено, спільне ціле',
    async (id) => {
      // Імпорт після заглушок: модулі арен малюють текстури вже під час завантаження.
      const { buildArena } = await import('../src/render/arena');
      const { buildDesertArena } = await import('../src/render/desertArena');
      const { createAmbience } = await import('../src/render/ambience');
      const build = (): THREE.Group => {
        const map = MAPS[id]!;
        const a = id === 'station' ? buildArena(map) : buildDesertArena(map);
        a.group.add(createAmbience(id).group);
        return a.group;
      };
      const first = build();
      const second = build();
      const a = resources(first);
      const b = resources(second);
      // Позначка shared має збігатися з фактом: спільне — рівно те, що є в обох побудовах.
      const wrong = [...a].filter((r) => isShared(r) !== b.has(r)).map((r) => ({ r }));
      expect(names(wrong)).toEqual([]);

      const counts = [...a].map((r) => {
        const c = { r, n: 0 };
        r.addEventListener('dispose', () => c.n++);
        return c;
      });
      expect(counts.length).toBeGreaterThan(10);
      // Серед свого є й текстури: саме вони текли за старого звільнення.
      expect(counts.some((c) => (c.r as THREE.Texture).isTexture && !isShared(c.r))).toBe(true);
      disposeTree(first);
      expect(names(counts.filter((c) => !isShared(c.r) && c.n !== 1))).toEqual([]);
      expect(names(counts.filter((c) => isShared(c.r) && c.n !== 0))).toEqual([]);
      disposeTree(second);
    },
  );
});
