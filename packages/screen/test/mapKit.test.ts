import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { MAPS } from '@horizon/sim';
import { shared } from '../src/render/dispose';
import { models, type StaticParts } from '../src/render/models';

// TC-136 (і TC-132): дерева, каміння, перешкоди й вежа карти — набір моделей з однією текстурою.
const MODELS = new URL('../public/models/', import.meta.url);
const COMMON = ['RockA', 'RockB', 'Ridge', 'Wall', 'Mound', 'TreeA', 'TreeB', 'Dune', 'Pebble'];
const NAMES: Record<string, string[]> = {
  station: ['PlanterA', 'PlanterB', 'PlanterC', 'PlanterBox'],
  desert: [...COMMON, 'Fern', 'RigHull', 'RigDrill'],
  ice: [...COMMON, 'Fern', 'RigHull', 'RigDrill'],
  forest: [
    ...['TreeA', 'TreeB', 'TreeC', 'TreeS', 'Pine', 'Bush', 'RockA', 'RockB', 'Pebble', 'Log'],
    ...['Stump', 'Mushroom', 'Wall', 'Altar', 'Fern', 'Shroom1', 'Shroom2', 'Shroom3'],
  ],
};

/** Полотно-заглушка: арена малює процедурні текстури на canvas, якого в node немає. */
function fakeCanvas(): unknown {
  const ctx: unknown = new Proxy(function () {}, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : ctx),
    set: () => true,
    apply: () => ctx,
  });
  return { width: 0, height: 0, getContext: () => ctx };
}

/** Набір із кубиків: кожен предмет — 12 трикутників. */
function fakeKit(names: string[]): StaticParts {
  const meshes = names.map((name) => {
    const geometry = shared(new THREE.BoxGeometry().toNonIndexed());
    const n = geometry.getAttribute('position').count;
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    return { name, geometry, glow: false };
  });
  return {
    hull: meshes[0]!.geometry,
    glow: shared(new THREE.BufferGeometry()),
    map: shared(new THREE.Texture()),
    glowMap: shared(new THREE.Texture()),
    normalMap: shared(new THREE.Texture()),
    meshes,
    entry: { height: 1, static: true },
  };
}

describe('файли наборів', () => {
  const manifest = JSON.parse(readFileSync(new URL('manifest.json', MODELS), 'utf8')) as Record<
    string,
    unknown
  >;

  test.each(Object.keys(NAMES))('%s: усі предмети, одна текстура з рельєфом, бюджет', (map) => {
    const glb = readFileSync(new URL(`prop-${map}/kit.glb`, MODELS));
    const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12))) as {
      nodes: { name: string }[];
      meshes: { primitives: { indices: number; attributes: Record<string, number> }[] }[];
      accessors: { count: number }[];
      materials: { normalTexture?: object; emissiveTexture?: object }[];
    };
    expect(json.nodes.map((n) => n.name).sort()).toEqual([...NAMES[map]!].sort());
    expect(json.materials).toHaveLength(1);
    expect(json.materials[0]!.normalTexture).toBeDefined();
    expect(json.materials[0]!.emissiveTexture).toBeDefined();
    const prims = json.meshes.flatMap((m) => m.primitives);
    expect(prims).toHaveLength(NAMES[map]!.length);
    for (const p of prims) expect(p.attributes.COLOR_0).toBeDefined();
    const tris = prims.reduce((s, p) => s + json.accessors[p.indices]!.count / 3, 0);
    expect(tris).toBeLessThanOrEqual(20000);
    expect(glb.length).toBeLessThanOrEqual(1.7 * 1024 * 1024);
    // Предмети стоять у метрах гри від підлоги: ні підгонки, ні підйому за габаритом.
    expect(manifest[`prop-${map}/kit`]).toMatchObject({
      static: true,
      textured: true,
      scale: 1,
      origin: 'center',
    });
  });
});

describe('набір на арені', () => {
  beforeAll(() => {
    vi.stubGlobal('document', { createElement: fakeCanvas });
    vi.stubGlobal('location', { search: '' });
  });
  afterEach(() => void vi.restoreAllMocks());
  afterAll(() => void vi.unstubAllGlobals());

  async function build(map: 'desert' | 'ice' | 'forest') {
    const sp = fakeKit(NAMES[map]!);
    vi.spyOn(models, 'staticParts').mockImplementation((id) =>
      id === `prop-${map}/kit` ? sp : null,
    );
    const { buildDesertArena } = await import('../src/render/desertArena');
    return { sp, arena: buildDesertArena(MAPS[map]!) };
  }

  test.each(['desert', 'ice', 'forest'] as const)(
    '%s: усе розставлене — два меші зі спільним матеріалом, у межах бюджету',
    async (map) => {
      const { arena, sp } = await build(map);
      const near = arena.group.getObjectByName('map-kit') as THREE.Mesh;
      const edge = arena.group.getObjectByName('map-kit-edge') as THREE.Mesh;
      expect(near.castShadow).toBe(true);
      expect(edge.castShadow).toBe(false);
      expect(near.material).toBe(edge.material);
      expect((near.material as THREE.MeshStandardMaterial).map).toBe(sp.map);
      // Кубик — 36 вершин; кожна перешкода, крім центру й згенерованих ящиків, дала хоч один.
      const own = MAPS[map]!.obstacles.filter(
        (o) => !['core', 'crate', 'tent', 'wreck', 'module', 'sled'].includes(o.tag),
      );
      expect(near.geometry.getAttribute('position').count / 36).toBeGreaterThanOrEqual(own.length);
    },
  );

  test('брила стоїть на місці перешкоди й не вища за неї', async () => {
    const { MapKit, kitObstacle } = await import('../src/render/mapKit');
    const kit = new MapKit(fakeKit(['RockA', 'RockB']), 'desert');
    const o = MAPS.desert!.obstacles.find((q) => q.tag === 'rock' && q.kind === 'circle')!;
    expect(kitObstacle(kit, o, 'rock', () => 0)).toBe(true);
    const mesh = kit.build().children[0] as THREE.Mesh;
    mesh.geometry.computeBoundingBox();
    const c = mesh.geometry.boundingBox!.getCenter(new THREE.Vector3());
    expect(c.x).toBeCloseTo(o.x);
    expect(c.z).toBeCloseTo(-o.y);
    const size = mesh.geometry.boundingBox!.getSize(new THREE.Vector3());
    expect(size.y).toBeCloseTo(o.height / 2.4);
  });

  test('вежа: корпус стоїть, крутиться лише бур, ховається все разом', async () => {
    const { arena } = await build('desert');
    const hull = arena.group.getObjectByName('RigHull')!;
    const drill = arena.group.getObjectByName('RigDrill')!;
    arena.update(0.5);
    expect(hull.rotation.y).toBe(0);
    expect(drill.rotation.y).not.toBe(0);
    arena.setReactorVisible(false);
    expect(drill.parent!.visible).toBe(false);
    expect(hull.parent).toBe(drill.parent);
  });

  test.each([1, 2, 3, 4])(
    "стадія карти %i: набір на місці, пам'ять звільняється",
    async (stage) => {
      const { disposeTree } = await import('../src/render/dispose');
      const { buildDesertArena } = await import('../src/render/desertArena');
      for (const map of ['desert', 'ice', 'forest'] as const) {
        const { sp } = await build(map);
        const arena = buildDesertArena(MAPS[map]!, stage);
        const near = arena.group.getObjectByName('map-kit') as THREE.Mesh;
        const freed: string[] = [];
        near.geometry.addEventListener('dispose', () => freed.push('геометрія арени'));
        (near.material as THREE.Material).addEventListener('dispose', () => freed.push('матеріал'));
        // Текстура й форми предметів спільні: наступний матч бере їх із кешу.
        sp.map!.addEventListener('dispose', () => freed.push('спільна текстура'));
        for (const m of sp.meshes) m.geometry.addEventListener('dispose', () => freed.push(m.name));
        disposeTree(arena.group);
        expect(freed.sort()).toEqual(['геометрія арени', 'матеріал']);
      }
    },
  );

  test('без моделі карту складають примітиви', async () => {
    vi.spyOn(models, 'staticParts').mockReturnValue(null);
    const { buildDesertArena } = await import('../src/render/desertArena');
    const arena = buildDesertArena(MAPS.forest!);
    expect(arena.group.getObjectByName('map-kit')).toBeUndefined();
  });
});
