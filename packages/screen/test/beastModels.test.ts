import { afterEach, describe, expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { MAPS } from '@horizon/sim';
import { BossRenderer } from '../src/render/boss';
import { models, type StaticParts } from '../src/render/models';
import { isShared, shared } from '../src/render/dispose';

// TC-135: Ведмідь — модель у двох позах (scripts/art/build_beast.py) замість примітивів.
const MODELS = new URL('../public/models/', import.meta.url);

interface Gltf {
  meshes: { primitives: { attributes: Record<string, number>; indices: number }[] }[];
  accessors: { count: number; min?: number[]; max?: number[] }[];
  materials: { normalTexture?: object; emissiveTexture?: object }[];
}

const manifest = JSON.parse(readFileSync(new URL('manifest.json', MODELS), 'utf8')) as Record<
  string,
  unknown
>;

describe.each(['sit', 'stand'])('файл моделі Ведмедя: %s', (pose) => {
  const file = readFileSync(new URL(`forest/bear-${pose}.glb`, MODELS));
  const gltf = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12))) as Gltf;
  const primitives = gltf.meshes.flatMap((m) => m.primitives);

  test('у бюджеті боса, один виклик малювання, є рельєф і маска світіння', () => {
    expect(primitives).toHaveLength(1);
    expect(gltf.accessors[primitives[0]!.indices]!.count / 3).toBeLessThanOrEqual(8000);
    expect(file.length).toBeLessThanOrEqual(730 * 1024);
    expect(gltf.materials[0]!.normalTexture).toBeDefined();
    expect(gltf.materials[0]!.emissiveTexture).toBeDefined();
    expect(primitives[0]!.attributes.COLOR_0).toBeDefined();
  });

  test('у метрах гри: запис маніфесту з масштабом 1', () => {
    expect(manifest[`forest/bear-${pose}`]).toMatchObject({
      scale: 1,
      static: true,
      textured: true,
    });
  });
});

describe('Ведмідь у грі', () => {
  afterEach(() => void vi.restoreAllMocks());

  const fake = (): StaticParts => {
    const hull = shared(new THREE.BoxGeometry());
    const tex = () => shared(new THREE.Texture());
    return {
      hull,
      glow: shared(new THREE.BufferGeometry()),
      map: tex(),
      glowMap: tex(),
      normalMap: tex(),
      meshes: [],
      entry: { height: 8, static: true },
    };
  };
  const hulls = (scene: THREE.Scene) => {
    const out: THREE.Mesh[] = [];
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.castShadow) out.push(m);
    });
    return out;
  };

  test('обидві пози беруться з моделей; наприкінці матчу кеш моделей цілий', () => {
    const sit = fake();
    const stand = fake();
    vi.spyOn(models, 'staticParts').mockImplementation((id) =>
      id === 'forest/bear-sit' ? sit : id === 'forest/bear-stand' ? stand : null,
    );
    const scene = new THREE.Scene();
    const boss = new BossRenderer(scene, MAPS.forest!);
    const found = hulls(scene);
    expect(found.map((m) => m.geometry)).toEqual([sit.hull, stand.hull]);
    const mat = found[0]!.material as THREE.MeshStandardMaterial;
    expect([mat.map, mat.emissiveMap, mat.normalMap]).toEqual([
      sit.map,
      sit.glowMap,
      sit.normalMap,
    ]);
    const freed = vi.fn();
    sit.map!.addEventListener('dispose', freed);
    let matFreed = 0;
    mat.addEventListener('dispose', () => matFreed++);
    boss.dispose();
    expect(freed).not.toHaveBeenCalled();
    expect(matFreed).toBe(1);
    expect(isShared(sit.hull)).toBe(true);
  });

  test('моделей немає — лишаються примітиви', () => {
    const scene = new THREE.Scene();
    new BossRenderer(scene, MAPS.forest!);
    expect(hulls(scene)).toHaveLength(2);
  });
});
