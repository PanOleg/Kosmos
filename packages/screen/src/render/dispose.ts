import type * as THREE from 'three';

/**
 * Звільнення ресурсів відеокарти наприкінці матчу. three сам нічого не звільняє: геометрії,
 * матеріали, текстури й буфери InstancedMesh живуть у GPU, доки їм не скажуть dispose().
 *
 * Спільне між матчами (кеш glTF-моделей, геометрії на рівні модуля) позначається shared() —
 * disposeTree його оминає. Забута позначка не ламає гру (three завантажить ресурс знову при
 * наступному показі), але коштує ривка на старті наступного матчу.
 */
const sharedSet = new WeakSet<object>();

/** Позначає ресурс спільним між матчами: disposeTree його не чіпає. Повертає той самий об'єкт. */
export function shared<T extends object>(res: T): T {
  sharedSet.add(res);
  return res;
}

export function isShared(res: object): boolean {
  return sharedSet.has(res);
}

interface Disposable {
  dispose(): void;
}

/**
 * Звільняє все, чим володіє піддерево: геометрії, матеріали з їхніми текстурами, буфери
 * InstancedMesh, текстури кісток скелетів, карти тіней світильників. Кожен ресурс — один раз,
 * навіть якщо на нього посилається кілька мешів. Зі сцени піддерево не знімає.
 */
export function disposeTree(root: THREE.Object3D): void {
  const seen = new Set<object>();
  const free = (res: Disposable | null | undefined): void => {
    if (!res || seen.has(res) || sharedSet.has(res)) return;
    seen.add(res);
    res.dispose();
  };
  const freeMaterial = (mat: THREE.Material | null | undefined): void => {
    if (!mat || seen.has(mat) || sharedSet.has(mat)) return;
    // Текстури — у полях матеріалу (map, emissiveMap…); клони матеріалів моделей ділять їх з кешем.
    for (const v of Object.values(mat) as unknown[])
      if (v && (v as THREE.Texture).isTexture) free(v as THREE.Texture);
    free(mat);
  };
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    free(m.geometry);
    if (Array.isArray(m.material)) m.material.forEach(freeMaterial);
    else freeMaterial(m.material);
    const skinned = o as THREE.SkinnedMesh;
    if (skinned.isSkinnedMesh) free(skinned.skeleton);
    // InstancedMesh: матриці й кольори екземплярів; світло: карта тіней.
    const own = o as unknown as Partial<Disposable> & {
      isInstancedMesh?: boolean;
      isLight?: boolean;
    };
    if ((own.isInstancedMesh || own.isLight) && typeof own.dispose === 'function')
      free(own as Disposable);
  });
}

/** Знімає об'єкти зі сцени й звільняє їхні ресурси. */
export function discard(objects: Iterable<THREE.Object3D>): void {
  for (const o of objects) {
    o.removeFromParent();
    disposeTree(o);
  }
}

interface MemoryInfo {
  info: { memory: { geometries: number; textures: number } };
}

let lastMem: { geometries: number; textures: number } | null = null;

/**
 * Налагодження (?debug): скільки геометрій і текстур лишилось у GPU після матчу й на скільки
 * це більше, ніж після попереднього. Приріст від матчу до матчу — витік.
 */
export function logGpuMemory(renderer: MemoryInfo): void {
  const { geometries, textures } = renderer.info.memory;
  const d = lastMem
    ? ` (геометрій ${fmt(geometries - lastMem.geometries)}, текстур ${fmt(textures - lastMem.textures)} від минулого матчу)`
    : '';
  console.info(`[gpu] після матчу: геометрій ${geometries}, текстур ${textures}${d}`);
  lastMem = { geometries, textures };
}

function fmt(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}
