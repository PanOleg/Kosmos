import { assetUrl, modelIdsFor } from './assetUrl';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { shared } from './dispose';

/**
 * Готові glTF-моделі замість примітивів (DECISIONS.md, п. 24; вимоги — docs/models/README.md).
 * public/models/manifest.json перелічує наявні моделі; чого там немає — малюється примітивами.
 */
export interface ModelEntry {
  /** Висота в грі, метри: модель масштабується під неї. */
  height: number;
  /** Поворот у градусах, якщо модель дивиться не на +Z. */
  yaw?: number;
  /**
   * Статична модель ворога (DECISIONS.md, п. 45): без скелета й кліпів, замінює примітиви
   * й малюється тим самим InstancedMesh на тип. Меші з «glow» у назві — світне око, решта —
   * корпус з кольорами вершин. Початок координат моделі — центр тіла: зсуваємо лише по висоті.
   */
  static?: boolean;
  /** Разом зі static: корпус із текстурою моделі (uv + map), а не лише з кольорами вершин. */
  textured?: boolean;
  /** Статична: 'feet' (типово) — ставимо на підлогу; 'center' — дрон, висоту дає код. */
  origin?: 'feet' | 'center';
  /** Явний масштаб замість підгонки під height (моделі, змодельовані в одиницях гри). */
  scale?: number;
  /** Гравець: точка дула для спалаху пострілу, координати моделі. */
  muzzle?: [number, number, number];
}

/** Окремий меш статичної моделі: гравцю потрібні частини (ноги розгойдує код). */
export interface StaticMesh {
  name: string;
  geometry: THREE.BufferGeometry;
  glow: boolean;
}

export interface StaticParts {
  hull: THREE.BufferGeometry;
  glow: THREE.BufferGeometry;
  /** Текстура корпусу (запис маніфесту з "textured"): тоді в hull є uv і гладкі нормалі моделі. */
  map: THREE.Texture | null;
  /**
   * Маска світіння корпусу (emissiveTexture моделі, scripts/art/glow_mask.py): колір очей і
   * світних плям, решта чорна. Гра множить її на силу світіння ока екземпляра.
   */
  glowMap: THREE.Texture | null;
  /** Карта рельєфу корпусу (головні боси-звірі, scripts/art/build_beast.py). */
  normalMap?: THREE.Texture | null;
  meshes: StaticMesh[];
  entry: ModelEntry;
}

const staticParts = new Map<string, StaticParts>();

/**
 * Лише позиція, нормаль і колір (RGB): так геометрії однакові з примітивами й зливаються.
 * Для "textured" (згенеровані моделі, scripts/art/bake_enemy.py) лишаються ще uv і нормалі
 * самої моделі, а текстура корпусу йде в map: тип ворога однаково малює один InstancedMesh.
 */
function bakeStatic(
  scene: THREE.Object3D,
  scale: number,
  lift: number,
  entry: ModelEntry,
): StaticParts {
  const meshes: StaticMesh[] = [];
  scene.updateMatrixWorld(true);
  const hull: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  let map: THREE.Texture | null = null;
  let glowMap: THREE.Texture | null = null;
  let normalMap: THREE.Texture | null = null;
  const m = new THREE.Matrix4().makeScale(scale, scale, scale);
  m.premultiply(new THREE.Matrix4().makeTranslation(0, lift * scale, 0));
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', src.getAttribute('position').clone());
    const n = src.getAttribute('position').count;
    const col = new Float32Array(n * 3).fill(1);
    const c = src.getAttribute('color');
    if (c) for (let i = 0; i < n; i++) col.set([c.getX(i), c.getY(i), c.getZ(i)], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const isGlow = /glow/i.test(mesh.name);
    const srcN = src.getAttribute('normal');
    if (entry.textured && srcN) g.setAttribute('normal', srcN.clone());
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(m, mesh.matrixWorld));
    if (!(entry.textured && srcN)) g.computeVertexNormals();
    if (entry.textured) {
      // uv потрібні всім частинам, інакше mergeGeometries відмовиться зливати.
      const uv = src.getAttribute('uv');
      g.setAttribute('uv', uv ? uv.clone() : new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (!isGlow && mat.map && !map) map = shared(mat.map);
      if (!isGlow && mat.emissiveMap && !glowMap) glowMap = shared(mat.emissiveMap);
      if (!isGlow && mat.normalMap && !normalMap) normalMap = shared(mat.normalMap);
    }
    (isGlow ? glow : hull).push(g);
    meshes.push({ name: mesh.name, geometry: g, glow: isGlow });
  });
  const merge = (list: THREE.BufferGeometry[]) =>
    list.length === 0
      ? new THREE.BufferGeometry()
      : list.length === 1
        ? list[0]!
        : mergeGeometries(list)!;
  // Кеш живе всю сесію: наприкінці матчу ці геометрії не звільняються (render/dispose.ts).
  for (const m of meshes) shared(m.geometry);
  return {
    hull: shared(merge(hull)),
    glow: shared(merge(glow)),
    map,
    glowMap,
    normalMap,
    meshes,
    entry,
  };
}

interface Loaded {
  gltf: GLTF;
  entry: ModelEntry;
  /** Масштаб і зсув, що ставлять модель ступнями на підлогу в центр. */
  scale: number;
  offset: THREE.Vector3;
}

export interface ModelInstance {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer | null;
  /** Матеріали цього екземпляра (клоновані): для спалаху влучання. */
  materials: THREE.MeshStandardMaterial[];
  play(name: string, fade?: number): void;
  update(dt: number): void;
  /** Спалах влучання 0..1 поверх власного світіння моделі (візори, очі не гаснуть). */
  flash(k: number, r?: number, g?: number, b?: number): void;
}

const loaded = new Map<string, Loaded>();

/** Синоніми назв кліпів: моделі з різних джерел називають їх по-різному. */
const CLIP_ALIASES: Record<string, string[]> = {
  idle: ['idle', 'stand', 'breathing'],
  run: ['run', 'running', 'walk', 'walking', 'jog'],
  shoot: ['shoot', 'shooting', 'fire', 'attack', 'punch'],
  attack: ['attack', 'punch', 'slash', 'shoot', 'fire'],
  dash: ['dash', 'roll', 'dodge', 'jump'],
  down: ['down', 'death', 'die', 'dead'],
  death: ['death', 'die', 'dead'],
  hover: ['hover', 'idle', 'fly'],
};

function findClip(clips: THREE.AnimationClip[], name: string): THREE.AnimationClip | undefined {
  for (const alias of CLIP_ALIASES[name] ?? [name]) {
    const c =
      clips.find((k) => k.name.toLowerCase() === alias) ??
      clips.find((k) => k.name.toLowerCase().includes(alias));
    if (c) return c;
  }
  return undefined;
}

let manifestP: Promise<Record<string, ModelEntry>> | null = null;
/** Ідентифікатор → завантаження, що вже йде або завершилось (пункт 1.1-18). */
const pending = new Map<string, Promise<void>>();
let gltfLoader: GLTFLoader | null = null;

/** public/models/manifest.json; немає — порожній, і все малюється примітивами. */
function loadManifest(): Promise<Record<string, ModelEntry>> {
  manifestP ??= fetch(`${import.meta.env.BASE_URL}models/manifest.json`, { cache: 'no-cache' })
    .then((r) => (r.ok ? (r.json() as Promise<Record<string, ModelEntry>>) : {}))
    .catch(() => ({}));
  return manifestP;
}

async function loadOne(id: string, entry: ModelEntry): Promise<void> {
  if (!gltfLoader) {
    gltfLoader = new GLTFLoader();
    gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  }
  try {
    const gltf = await gltfLoader.loadAsync(assetUrl(`models/${id}.glb`));
    const box = new THREE.Box3().setFromObject(gltf.scene);
    const size = box.getSize(new THREE.Vector3());
    const scale = entry.scale ?? entry.height / Math.max(1e-6, size.y);
    const center = box.getCenter(new THREE.Vector3());
    if (entry.static) {
      staticParts.set(
        id,
        bakeStatic(gltf.scene, scale, entry.origin === 'center' ? 0 : -box.min.y, entry),
      );
      return;
    }
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.receiveShadow = true;
        // Геометрії й текстури оригіналу ділять усі екземпляри: наприкінці матчу
        // звільняються лише клони матеріалів і скелети (render/dispose.ts).
        shared(m.geometry);
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
          shared(mat);
          for (const v of Object.values(mat) as unknown[])
            if (v && (v as THREE.Texture).isTexture) shared(v as THREE.Texture);
        }
      }
    });
    loaded.set(id, {
      gltf,
      entry,
      scale,
      // Явний масштаб — модель уже в метрах гри зі ступнями в нулі (scripts/art/rig_class.py):
      // центрувати за габаритом не можна, бо зброя стирчить уперед і зсунула б тіло назад.
      offset:
        entry.scale !== undefined
          ? new THREE.Vector3()
          : new THREE.Vector3(-center.x, -box.min.y, -center.z),
    });
  } catch (err) {
    console.warn(`[models] ${id}.glb не завантажено, лишаються примітиви`, err);
  }
}

export const models = {
  has(id: string): boolean {
    return loaded.has(id) || staticParts.has(id);
  },

  /** Запис маніфесту завантаженої скінованої моделі; null — немає. */
  entry(id: string): ModelEntry | null {
    return loaded.get(id)?.entry ?? null;
  },

  /** Статична модель ворога замість примітивів; null — немає. */
  staticParts(id: string): StaticParts | null {
    return staticParts.get(id) ?? null;
  },

  /**
   * Завантажує моделі карти (пункт 1.1-18): герої, базові вороги й бос — завжди, набори
   * `<карта>/…` — лише своєї. Уже завантажене чи те, що вантажиться, вдруге не качається.
   * Помилки окремих файлів не валять гру: модель просто лишається примітивом.
   * Повертає ідентифікатори, завантажені цим викликом.
   */
  async loadMap(mapId: string): Promise<string[]> {
    const manifest = await loadManifest();
    const ids = modelIdsFor(Object.keys(manifest), mapId).filter((id) => !pending.has(id));
    for (const id of ids) pending.set(id, loadOne(id, manifest[id]!));
    await Promise.all(modelIdsFor(Object.keys(manifest), mapId).map((id) => pending.get(id)));
    return ids.filter((id) => loaded.has(id) || staticParts.has(id));
  },

  /**
   * Решту карт — лише в кеш браузера й service worker, без розбору: розбір моделей посеред
   * бою зірвав би кадри (K-089), а при виборі іншої карти файли вже будуть на місці.
   */
  async prefetchOthers(): Promise<void> {
    const manifest = await loadManifest();
    for (const id of Object.keys(manifest)) {
      if (pending.has(id)) continue;
      try {
        const r = await fetch(assetUrl(`models/${id}.glb`), { priority: 'low' } as RequestInit);
        await r.arrayBuffer();
      } catch {
        return; // мережі немає — не наполягаємо
      }
    }
  },

  /** @deprecated лишено для другорядних сторінок: завантажує все. */
  async load(): Promise<string[]> {
    const manifest = await loadManifest();
    const ids = Object.keys(manifest).filter((id) => !pending.has(id));
    for (const id of ids) pending.set(id, loadOne(id, manifest[id]!));
    await Promise.all([...pending.values()]);
    return [...loaded.keys(), ...staticParts.keys()];
  },

  instantiate(id: string): ModelInstance | null {
    const l = loaded.get(id);
    if (!l) return null;
    // SkeletonUtils.clone коректно копіює скінінг; звичайний clone() ділив би один скелет на всіх.
    const inner = SkeletonUtils.clone(l.gltf.scene);
    inner.position.copy(l.offset);
    const pivot = new THREE.Group();
    pivot.add(inner);
    pivot.scale.setScalar(l.scale);
    pivot.rotation.y = THREE.MathUtils.degToRad(l.entry.yaw ?? 0);
    const root = new THREE.Group();
    root.add(pivot);

    const materials: THREE.MeshStandardMaterial[] = [];
    const baseEmissive: THREE.Color[] = [];
    // Матеріали з маскою світіння (візор, вогні зброї): emissive множиться на маску, тож спалах
    // від удару додаємо окремою uniform поверх — інакше блимали б лише світні пікселі.
    const flashU: ({ value: THREE.Color } | null)[] = [];
    inner.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const clone = (mat: THREE.Material) => {
        const c = mat.clone() as THREE.MeshStandardMaterial;
        if ('emissive' in c) {
          materials.push(c);
          baseEmissive.push(c.emissive.clone());
          let u: { value: THREE.Color } | null = null;
          if (c.emissiveMap) {
            // Маска в моделі запечена з силою 1 — у грі під світлом арени це ледь помітно.
            c.emissiveIntensity = 2.2;
            const uf = { value: new THREE.Color(0, 0, 0) };
            u = uf;
            c.onBeforeCompile = (sh) => {
              sh.uniforms.uFlash = uf;
              sh.fragmentShader = sh.fragmentShader
                .replace('void main() {', 'uniform vec3 uFlash;\nvoid main() {')
                .replace(
                  '#include <emissivemap_fragment>',
                  '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uFlash;',
                );
            };
            c.customProgramCacheKey = () => 'flashMask';
          }
          flashU.push(u);
        }
        return c;
      };
      m.material = Array.isArray(m.material) ? m.material.map(clone) : clone(m.material);
    });

    const clips = l.gltf.animations;
    const mixer = clips.length > 0 ? new THREE.AnimationMixer(inner) : null;
    let current: THREE.AnimationAction | null = null;
    let currentName = '';
    return {
      root,
      mixer,
      materials,
      play(name: string, fade = 0.15) {
        if (!mixer || name === currentName) return;
        currentName = name;
        const clip = findClip(clips, name);
        if (!clip) return;
        const next = mixer.clipAction(clip);
        next.reset().fadeIn(fade).play();
        current?.fadeOut(fade);
        current = next;
      },
      update(dt: number) {
        mixer?.update(dt);
      },
      flash(k: number, r = 1, g = 1, b = 1) {
        for (let i = 0; i < materials.length; i++) {
          const u = flashU[i];
          if (u) {
            u.value.setRGB(k * r, k * g, k * b);
            continue;
          }
          const base = baseEmissive[i]!;
          materials[i]!.emissive.setRGB(base.r + k * r, base.g + k * g, base.b + k * b);
        }
      },
    };
  },
};
