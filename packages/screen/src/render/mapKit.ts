import * as THREE from 'three';
import type { MapDef, Obstacle } from '@horizon/sim';
import { toX, toZ } from './coords';
import { models, type StaticParts } from './models';

/**
 * Набір предметів карти (DECISIONS.md, п. 145): одна модель `prop-<карта>/kit` з іменованими
 * мешами й спільною запеченою текстурою (scripts/art/build_props.py). Арена розставляє копії,
 * а build() зливає їх: усі дерева, каміння й перешкоди — один виклик малювання, край арени — другий.
 * Немає моделі — propKit повертає null, і desertArena.ts складає все з примітивів.
 */
export interface Placement {
  /** Поворот довкола вертикалі, як rot перешкоди. */
  rot?: number;
  /** Масштаб: один на всі осі або [уздовж, упоперек, угору]. */
  s?: number | [number, number, number];
  /** Висота над підлогою. */
  h?: number;
  /** Нахил убік, радіани. */
  tilt?: number;
  /** Без тіні: далекий край арени, куди карта тіней однаково не дістає. */
  far?: boolean;
  /** Яскравість копії: однакові моделі не мають виглядати однаково. */
  tint?: number;
}

/** Сила світіння маски: у темному Лісі світне має розцвітати, удень — лише жевріти. */
const GLOW: Record<string, number> = { forest: 2.4, ice: 2.2, desert: 2.6 };

/** Множник кольору: денне сонце Пустелі втричі яскравіше за світло, під яким запікали текстуру. */
const SHADE: Record<string, number> = { desert: 0.52, ice: 0.9 };

const UP = new THREE.Vector3(0, 1, 0);

export class MapKit {
  private readonly geos = new Map<string, THREE.BufferGeometry>();
  private readonly list: {
    geo: THREE.BufferGeometry;
    m: THREE.Matrix4;
    tint: number;
    far: boolean;
  }[] = [];
  readonly material: THREE.MeshStandardMaterial;

  constructor(sp: StaticParts, mapId: string) {
    for (const m of sp.meshes) this.geos.set(m.name, m.geometry);
    this.material = new THREE.MeshStandardMaterial({
      map: sp.map,
      normalMap: sp.normalMap ?? null,
      emissiveMap: sp.glowMap,
      emissive: sp.glowMap ? 0xffffff : 0x000000,
      emissiveIntensity: GLOW[mapId] ?? 2.2,
      vertexColors: true,
      roughness: 0.85,
      metalness: 0,
      // Листки — одинарні грані, видно їх з обох боків.
      side: THREE.DoubleSide,
    });
    this.material.color.setScalar(SHADE[mapId] ?? 1);
  }

  has(name: string): boolean {
    return this.geos.has(name);
  }

  /** Ставить копію предмета в точку карти (x, y). */
  put(name: string, x: number, y: number, p: Placement = {}): void {
    const geo = this.geos.get(name);
    if (!geo) return;
    const [sx, sy, sz] = typeof p.s === 'object' ? p.s : [p.s ?? 1, p.s ?? 1, p.s ?? 1];
    const q = new THREE.Quaternion().setFromAxisAngle(UP, p.rot ?? 0);
    if (p.tilt) q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(p.tilt, 0, 0)));
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(toX(x), p.h ?? 0, toZ(y)),
      q,
      new THREE.Vector3(sx, sz, sy),
    );
    this.list.push({ geo, m, tint: p.tint ?? 1, far: p.far ?? false });
  }

  /** Окремий меш предмета (центр карти): геометрія спільна, його рухає арена. */
  mesh(name: string): THREE.Mesh | null {
    const geo = this.geos.get(name);
    if (!geo) return null;
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  /** Усе розставлене — два меші: предмети арени з тінями й край без них. */
  build(): THREE.Group {
    const g = new THREE.Group();
    for (const far of [false, true]) {
      const list = this.list.filter((p) => p.far === far);
      if (list.length) g.add(this.merge(list, !far));
    }
    return g;
  }

  private merge(list: typeof this.list, cast: boolean): THREE.Mesh {
    let n = 0;
    for (const p of list) n += p.geo.getAttribute('position').count;
    const pos = new Float32Array(n * 3);
    const nor = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const uv = new Float32Array(n * 2);
    const v = new THREE.Vector3();
    const nm = new THREE.Matrix3();
    let k = 0;
    for (const { geo, m, tint } of list) {
      nm.getNormalMatrix(m);
      const P = geo.getAttribute('position');
      const N = geo.getAttribute('normal');
      const C = geo.getAttribute('color');
      const U = geo.getAttribute('uv');
      for (let i = 0; i < P.count; i++, k++) {
        v.fromBufferAttribute(P, i)
          .applyMatrix4(m)
          .toArray(pos, k * 3);
        v.fromBufferAttribute(N, i)
          .applyMatrix3(nm)
          .normalize()
          .toArray(nor, k * 3);
        col[k * 3] = C.getX(i) * tint;
        col[k * 3 + 1] = C.getY(i) * tint;
        col[k * 3 + 2] = C.getZ(i) * tint;
        uv[k * 2] = U.getX(i);
        uv[k * 2 + 1] = U.getY(i);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.name = cast ? 'map-kit' : 'map-kit-edge';
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    return mesh;
  }
}

export function propKit(mapId: string): MapKit | null {
  const sp = models.staticParts(`prop-${mapId}/kit`);
  return sp?.map ? new MapKit(sp, mapId) : null;
}

/** Розміри моделей набору, під які їх масштабують (build_props.py ліпить саме в них). */
const ROCK_H = 2.4;
const RIDGE = { w: 8, d: 1.2, h: 3 };
const WALL = { w: 2.1, d: 0.5, h: 0.7 };
const WHOLE: Record<string, { name: string; w: number; d: number; h: number }> = {
  log: { name: 'Log', w: 7, d: 1.4, h: 1.4 },
  stump: { name: 'Stump', w: 1.3, d: 1.3, h: 1 },
  mushroom: { name: 'Mushroom', w: 3.2, d: 2.4, h: 2 },
};

/** Перешкода моделлю набору. false — такої в наборі немає, її складають інакше. */
export function kitObstacle(
  kit: MapKit,
  o: Obstacle,
  tag: string,
  r: () => number,
  lush = false,
): boolean {
  const tint = 0.88 + r() * 0.24;
  if (tag === 'planter') {
    // Клумби Станції; lush — третя стадія карти: кущі пишніші.
    const up = o.height * (lush ? 1.2 : 1);
    if (o.kind === 'circle') {
      const name = ['PlanterA', 'PlanterB', 'PlanterC'][Math.floor(r() * 3)]!;
      if (!kit.has(name)) return false;
      kit.put(name, o.x, o.y, { rot: r() * 6.28, s: [o.r, o.r, up * (0.6 + o.r * 0.35)], tint });
      return true;
    }
    if (!kit.has('PlanterBox')) return false;
    const turn = o.hh > o.hw;
    kit.put('PlanterBox', o.x, o.y, {
      rot: o.rot + (turn ? Math.PI / 2 : 0),
      s: [(turn ? o.hh : o.hw) / 2, turn ? o.hw * 2 : o.hh * 2, up],
      tint,
    });
    return true;
  }
  if (o.kind === 'circle') {
    if (tag === 'rock') {
      const name = r() < 0.5 ? 'RockA' : 'RockB';
      if (!kit.has(name)) return false;
      kit.put(name, o.x, o.y, { rot: r() * 6.28, s: [o.r, o.r, o.height / ROCK_H], tint });
      return true;
    }
    if (tag === 'tree') {
      // Тонкі дерева — своя модель: зменшене велике мало б товстий стовбур.
      const name = o.r < 1 ? 'TreeS' : ['TreeA', 'TreeB', 'TreeC'][Math.floor(r() * 3)]!;
      if (!kit.has(name)) return false;
      const s = o.r < 1 ? o.r / 0.7 : o.r / 1.5;
      kit.put(name, o.x, o.y, { rot: r() * 6.28, s: [s, s, 0.94 + r() * 0.12], tint });
      return true;
    }
    if (tag === 'palm' && kit.has('TreeA')) {
      // Горбок і 1–3 дерева на ньому, як у примітивній версії.
      kit.put('Mound', o.x, o.y, { rot: r() * 6.28, s: [o.r, o.r, 0.8 + o.r * 0.2], tint });
      const n = 1 + Math.round(o.r);
      const a0 = r() * 6.28;
      for (let i = 0; i < n; i++) {
        const a = a0 + (i / n) * Math.PI * 2;
        const d = n === 1 ? 0 : o.r * 0.42;
        kit.put(
          i % 2 ? 'TreeB' : 'TreeA',
          o.x + Math.cos(a) * d,
          o.y + Math.sin(a) * d,
          // Крони нахиляються назовні, а не одна в одну.
          { rot: a, s: 0.82 + r() * 0.24, h: 0.12, tint: 0.88 + r() * 0.24 },
        );
      }
      return true;
    }
    return false;
  }
  const w = o.hw * 2;
  const d = o.hh * 2;
  if (tag === 'rock' && kit.has('Ridge')) {
    kit.put('Ridge', o.x, o.y, {
      rot: o.rot + (r() < 0.5 ? Math.PI : 0),
      s: [w / RIDGE.w, d / RIDGE.d, o.height / RIDGE.h],
      tint,
    });
    return true;
  }
  if (tag === 'sandbag' && kit.has('Wall')) {
    const turn = d > w;
    const long = turn ? d : w;
    const short = turn ? w : d;
    const n = Math.max(1, Math.round(long / WALL.w));
    const rot = o.rot + (turn ? Math.PI / 2 : 0);
    for (let k = 0; k < n; k++) {
      const u = ((k + 0.5) / n - 0.5) * long;
      kit.put('Wall', o.x + Math.cos(rot) * u, o.y + Math.sin(rot) * u, {
        rot: rot + (r() < 0.5 ? Math.PI : 0),
        s: [long / n / WALL.w, short / WALL.d, o.height / WALL.h],
        tint,
      });
    }
    return true;
  }
  const whole = WHOLE[tag];
  if (!whole || !kit.has(whole.name)) return false;
  kit.put(whole.name, o.x, o.y, {
    rot: o.rot + (r() < 0.5 ? Math.PI : 0),
    s: [w / whole.w, d / whole.d, o.height / whole.h],
    tint,
  });
  return true;
}

/** Край арени: узлісся Лісу або скелі й дюни; проходи на місці воріт лишаються вільними. */
export function kitEdge(
  kit: MapKit,
  map: MapDef,
  nearGate: (a: number, w: number) => boolean,
  r: () => number,
): void {
  const R = map.radius;
  const forest = kit.has('Pine');
  const N = forest ? 66 : 64;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 + r() * 0.04;
    if (nearGate(a, 0.09)) continue;
    const at = (d: number): [number, number] => [Math.cos(a) * d, Math.sin(a) * d];
    const tint = 0.8 + r() * 0.35;
    if (forest) {
      // Два ряди: ближній нижчий, дальній вищий — стіна лісу без просвітів.
      const back = i % 2 === 1;
      kit.put('Pine', ...at(R + (back ? 4.2 : 2.2) + r() * 1.2), {
        far: true,
        rot: r() * 6.28,
        s: (back ? 1 : 0.74) + r() * 0.22,
        tint,
      });
      if (!back)
        kit.put('Bush', ...at(R + 0.6 + r() * 0.8), {
          far: true,
          rot: r() * 6.28,
          s: 0.9 + r() * 0.5,
          tint,
        });
      continue;
    }
    if (Math.sin(a) > 0.35) {
      const s = 1.7 + r() * 1.5;
      kit.put(i % 2 ? 'RockA' : 'RockB', ...at(R + 1.6 + r() * 2.4), {
        far: true,
        rot: r() * 6.28,
        s: [s, s, 1.1 + r() * 1.1],
        tint,
      });
    } else
      kit.put('Dune', ...at(R + 3 + r() * 2), {
        far: true,
        rot: a + Math.PI / 2 + (r() - 0.5) * 0.5,
        s: [0.9 + r() * 0.5, 0.9 + r() * 0.4, 0.8 + r() * 0.7],
        tint: 0.94 + r() * 0.1,
      });
  }
  // Дальній план: у Лісі темні пагорби лишаються примітивами, на решті — великі дюни.
  if (!forest)
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2 + r() * 0.1;
      const d = R + 16 + r() * 30;
      kit.put('Dune', Math.cos(a) * d, Math.sin(a) * d, {
        far: true,
        rot: r() * 6.28,
        s: [2.4 + r() * 1.6, 2.2 + r() * 1.4, 1.6 + r() * 1.6],
        tint: 0.92 + r() * 0.1,
      });
    }
}
