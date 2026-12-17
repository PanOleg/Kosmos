import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';

// TC-133, TC-134: ігрові моделі героїв (scripts/art/build_hero.py) — бюджет, скелет, кліпи, дуло.
const MODELS = new URL('../public/models/', import.meta.url);

interface Gltf {
  meshes: { primitives: { attributes: Record<string, number>; indices: number }[] }[];
  accessors: { count: number; min?: number[]; max?: number[] }[];
  animations: { name: string }[];
  skins: { joints: number[] }[];
  nodes: { name: string }[];
  materials: { normalTexture?: object; emissiveTexture?: object }[];
}

const manifest = JSON.parse(readFileSync(new URL('manifest.json', MODELS), 'utf8')) as Record<
  string,
  { height: number; scale: number; muzzle: [number, number, number] }
>;

describe.each([
  ['Штурмовик', 'assault'],
  ['Інженер', 'engineer'],
  ['Медик', 'medic'],
  ['Технік', 'tech'],
  ['Малюк', 'kid'],
])('модель героя: %s (TC-133, TC-134)', (_name, id) => {
  const file = readFileSync(new URL(`${id}.glb`, MODELS));
  const gltf = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12))) as Gltf;
  const entry = manifest[id]!;
  const primitives = gltf.meshes.flatMap((m) => m.primitives);

  test('тіло разом зі зброєю в бюджеті героя й малюється одним викликом', () => {
    const triangles = primitives.reduce((n, p) => n + gltf.accessors[p.indices]!.count / 3, 0);
    expect(triangles).toBeLessThanOrEqual(8000);
    expect(primitives).toHaveLength(1);
    expect(file.length).toBeLessThanOrEqual(730 * 1024);
  });

  test("має п'ять кліпів, які вмикає гра, і кістку зброї", () => {
    expect(gltf.animations.map((a) => a.name).sort()).toEqual([
      'dash',
      'down',
      'idle',
      'run',
      'shoot',
    ]);
    const bones = gltf.skins[0]!.joints.map((j) => gltf.nodes[j]!.name);
    expect(bones).toContain('weapon');
  });

  test('деталі запечено: рельєф і маска світіння', () => {
    expect(gltf.materials[0]!.normalTexture).toBeDefined();
    expect(gltf.materials[0]!.emissiveTexture).toBeDefined();
  });

  test('спалах пострілу — на кінці дула', () => {
    const front = Math.max(
      ...primitives.map((p) => gltf.accessors[p.attributes.POSITION!]!.max![2]!),
    );
    expect(Math.abs(entry.muzzle[2] - front * entry.scale)).toBeLessThan(0.03);
  });
});
