import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FLOOR_GLINT_NAME, GLINT, buildDecor } from './decor';
import { contactShadows } from './contact';
import type { MapDef, Obstacle } from '@horizon/sim';
import { PALETTE } from './palette';
import { toX, toZ } from './coords';
import { kitObstacle, propKit } from './mapKit';
import { batchStatic } from './mesh';
import { shared } from './dispose';
import {
  airlockDoor,
  containerSide,
  floorTiles,
  paintedTile,
  withPaintedImage,
  floorWetness,
  hazardStripe,
  reactorBands,
  screenTexture,
  wallPanels,
} from './textures';

export interface ArenaView {
  group: THREE.Group;
  /** focus — куди дивиться камера: карта тіней накриває лише цю ділянку, тож тіні чіткіші. */
  update(time: number, focus?: THREE.Vector3): void;
  /** Темрява фази 1 Ядра: 0 — звичайне світло, 1 — вимкнене (лишаються емісиви й ліхтарі гравців). */
  setDarkness(k: number): void;
  /** Ховає колону й клітку реактора, поки на ньому стоїть Ядро. */
  setReactorVisible(on: boolean): void;
  /** Стадії станції (3-01): рівне робоче світло й мирний декор — у лобі й у паузах. */
  setCalm?(on: boolean): void;
  /** Небо, серпанок, сила оточення й експозиція — у кожної карти свої (п. 49). */
  sky: ArenaSky;
}

export interface ArenaSky {
  background: number;
  fog: number;
  fogDensity: number;
  env: number;
  exposure: number;
  /** Поріг і сила bloom. */
  bloom: [number, number];
  /** Фінальна корекція кольору (post.ts): відтінок тіней, контраст, насиченість, віньєтка. */
  grade: { shadowTint: number; contrast: number; saturation: number; vignette: number };
  /** Множник кольору корпусів ворогів: щоб читались на тлі цієї карти. */
  enemyTint: number;
}

/** Пів-сторони ділянки, яку накриває карта тіней навколо точки погляду камери, м. */
export const SHADOW_HALF = 23;
const MOON_OFFSET = new THREE.Vector3(-30, 40, 10);

// ---- Ручки для підгонки на око ----
/** Планета в ілюмінаторі: множник розміру (1 — як було, радіус 48 м). Центр не рухається. */
const PLANET_SCALE = 1.25;
/** Частка «дихання» відблисків підлоги разом з аварійними лампами (0 — нерухомі). */
const GLINT_FLICKER = 0.1;
/** Скільки відблисків лишається в темряві фази 1 Ядра (лампи-емісиви світять і тоді). */
const GLINT_DARK = 0.4;

/**
 * Карта тіней ходить за камерою (DECISIONS.md, п. 58): 1024 px на 46 м замість 60–68 м —
 * тіні в півтора раза чіткіші без додаткової ціни. Крок 2 м, щоб краї не «пливли» щокадру.
 */
export function followShadow(
  light: THREE.DirectionalLight,
  offset: THREE.Vector3,
  focus?: THREE.Vector3,
): void {
  if (!focus) return;
  const x = Math.round(focus.x / 2) * 2;
  const z = Math.round(focus.z / 2) * 2;
  if (light.target.position.x === x && light.target.position.z === z) return;
  light.target.position.set(x, 0, z);
  light.position.set(x + offset.x, offset.y, z + offset.z);
  light.target.updateMatrixWorld();
}

interface FlickerLight {
  light?: THREE.PointLight;
  base: number;
  phase: number;
  emissive?: THREE.MeshStandardMaterial;
}

const WEST_START = (Math.PI * 3) / 4;
const WEST_LEN = Math.PI / 2;

/**
 * Намальована підлога: сектори за годинниковою (північ, схід, південь, захід) і реакторна зала.
 * metres — скільки метрів арени вкриває одна плитка текстури; gain — множник яскравості (лінійний)
 * (текстури різні за світлотою, а сектори мають лишатися темними, як на концепті hud.jpg).
 */
const FLOOR_PAINT = [
  { name: 'floor-metal', metres: 16, gain: 1.0, mean: 0.0376 },
  { name: 'floor-lab', metres: 16, gain: 0.42, mean: 0.0768 },
  { name: 'floor-greenhouse', metres: 12, gain: 1.15, mean: 0.035 },
  { name: 'floor-deck', metres: 16, gain: 1.0, mean: 0.028 },
  { name: 'floor-reactor', metres: 12, gain: 1.0, mean: 0.0281 },
] as const;

/**
 * Мальована підлога всієї арени — одна картина згори (північ угорі, краї = ±radius), що лягає
 * поверх плиток секторів: колір і бруд беруться з картини, а шви й подряпини плиток лишаються
 * дрібною деталлю (яскравість плитки ÷ її середня). Карти, для яких картини ще немає, — без неї.
 */
const FLOOR_ART: Partial<Record<string, string>> = {};
/** Наскільки плитка проступає крізь картину: 0 — лише картина, 1 — повний контраст плитки. */
const FLOOR_DETAIL = 0.6;

function paintFloor(
  mats: { mat: THREE.MeshStandardMaterial; mean: number }[],
  art: string,
  R: number,
): void {
  const cached = floorArtCache.get(art);
  if (cached) return applyFloorArt(mats, cached, R);
  withPaintedImage(art, (img) => {
    const tex = shared(new THREE.Texture(img));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    floorArtCache.set(art, tex);
    applyFloorArt(mats, tex, R);
  });
}

/** Одна текстура на картину на весь сеанс: арена перебудовується при кожній зміні карти. */
const floorArtCache = new Map<string, THREE.Texture>();

function applyFloorArt(
  mats: { mat: THREE.MeshStandardMaterial; mean: number }[],
  tex: THREE.Texture,
  R: number,
): void {
  const span = (2 * R).toFixed(2);
  for (const { mat, mean } of mats) {
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.floorArt = { value: tex };
      sh.vertexShader =
        'varying vec2 vArtUv;\n' +
        sh.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vArtUv = vec2(position.x / ${span} + 0.5, -position.z / ${span} + 0.5);`,
        );
      sh.fragmentShader =
        'uniform sampler2D floorArt;\nvarying vec2 vArtUv;\n' +
        sh.fragmentShader.replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          {
            float l = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
            diffuseColor.rgb = texture2D(floorArt, vArtUv).rgb
              * mix(1.0, clamp(l / ${mean.toFixed(4)}, 0.0, 2.5), ${FLOOR_DETAIL.toFixed(2)});
          }`,
        );
    };
    mat.customProgramCacheKey = () => `floor-art-${mean}`;
    mat.needsUpdate = true;
  }
}

export function buildArena(map: MapDef, stage = 0): ArenaView {
  // Стадія 3: пишніші кущі в клумбах (plant() читає це під час побудови).
  plantLush = stage >= 3;
  const g = new THREE.Group();
  /** Клумби моделями з запеченою текстурою; null — з примітивів. */
  const kit = propKit(map.id);
  const R = map.radius;
  const flick: FlickerLight[] = [];
  // Номери контейнерів щоразу з B-01: та сама арена після повернення з іншої карти, і кеш
  // текстур бортів справді спільний між побудовами, а не росте.
  containerSeq = 0;

  // Підлога: металеві плити 2×2 м з швами (як на концепті hud.jpg), чотири сектори різного відтінку.
  const tiles = floorTiles();
  // UV кола покривають діаметр: R повторів = плита 2 м.
  tiles.repeat.set(R, R);
  // Калюжі на всю арену: темне в карті = гладке, там відбиваються лампи.
  const wet = floorWetness();
  const sectorColors = [PALETTE.floor, PALETTE.floorLab, PALETTE.floorGreen, PALETTE.floorDeck];
  // Намальовані плитки секторів (docs/art-in): колір уже в картинці, матеріал лише задає яскравість.
  const painted = FLOOR_PAINT.map((p) => paintedTile(p.name, (2 * R) / p.metres));
  const floorMats: { mat: THREE.MeshStandardMaterial; mean: number }[] = [];
  for (let s = 0; s < 4; s++) {
    // Сектор s центрований на куті π/2 − s·π/2 (північ, схід, південь, захід).
    const mid = Math.PI / 2 - (s * Math.PI) / 2;
    const geo = new THREE.CircleGeometry(R, 32, mid - Math.PI / 4, Math.PI / 2);
    geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        color: painted[s] ? new THREE.Color().setScalar(FLOOR_PAINT[s]!.gain) : sectorColors[s],
        map: painted[s] ?? tiles,
        roughnessMap: wet,
        roughness: 1,
        metalness: 0.5,
      }),
    );
    m.receiveShadow = true;
    m.userData.floor = true;
    floorMats.push({ mat: m.material, mean: FLOOR_PAINT[s]!.mean });
    g.add(m);
  }
  const center = new THREE.Mesh(
    new THREE.CircleGeometry(10, 48).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({
      color: painted[4] ? new THREE.Color().setScalar(FLOOR_PAINT[4]!.gain) : PALETTE.floorCenter,
      map: painted[4] ?? tiles,
      roughnessMap: wet,
      roughness: 0.9,
      metalness: 0.55,
    }),
  );
  center.position.y = 0.005;
  center.receiveShadow = true;
  center.userData.floor = true;
  floorMats.push({ mat: center.material, mean: FLOOR_PAINT[4]!.mean });
  g.add(center);
  const art = FLOOR_ART[map.id];
  if (art) paintFloor(floorMats, art, R);

  // Розмітка: кільця й радіальні лінії — дають масштаб і швидкість на око.
  const lineMat = new THREE.MeshBasicMaterial({
    color: PALETTE.line,
    transparent: true,
    opacity: 0.35,
  });
  for (const r of [10, 20]) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(r - 0.06, r + 0.06, 96).rotateX(-Math.PI / 2),
      lineMat,
    );
    ring.position.y = 0.01;
    g.add(ring);
  }

  // Обшивка станції навколо арени, крім заходу — там ілюмінатор у космос.
  const hull = new THREE.Mesh(
    new THREE.RingGeometry(
      R + 0.4,
      R + 60,
      64,
      1,
      WEST_START + WEST_LEN,
      Math.PI * 2 - WEST_LEN,
    ).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: PALETTE.hull, roughness: 0.9 }),
  );
  hull.position.y = 2.6;
  g.add(hull);

  // Зовнішня стіна сегментами; на заході — низька рама ілюмінатора.
  const segs = 48;
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x6a6e78,
    map: wallPanels(),
    roughness: 0.6,
    metalness: 0.45,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x5a6070,
    roughness: 0.4,
    metalness: 0.6,
  });
  const segLen = ((Math.PI * 2 * R) / segs) * 1.02;
  for (let i = 0; i < segs; i++) {
    const a = ((i + 0.5) / segs) * Math.PI * 2;
    const inWest = angleIn(a, WEST_START, WEST_LEN);
    const h = inWest ? 0.4 : 2.6;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(segLen, h, 0.8), inWest ? frameMat : wallMat);
    wall.position.set(Math.cos(a) * (R + 0.4), h / 2, -Math.sin(a) * (R + 0.4));
    wall.rotation.y = a + Math.PI / 2;
    wall.castShadow = !inWest;
    wall.receiveShadow = true;
    g.add(wall);
  }
  // Скло ілюмінатора: ледь помітний відблиск.
  const glassRing = new THREE.Mesh(
    new THREE.RingGeometry(R + 0.8, R + 14, 48, 1, WEST_START, WEST_LEN).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: 0x6fb8ff,
      transparent: true,
      opacity: 0.05,
      depthWrite: false,
    }),
  );
  glassRing.position.y = 0.3;
  g.add(glassRing);
  // Ребра рами.
  for (let i = 0; i <= 6; i++) {
    const a = WEST_START + (WEST_LEN * i) / 6;
    const rib = new THREE.Mesh(new THREE.BoxGeometry(14, 0.25, 0.3), frameMat);
    rib.position.set(Math.cos(a) * (R + 7.5), 0.3, -Math.sin(a) * (R + 7.5));
    rib.rotation.y = a;
    g.add(rib);
  }

  // Космос: зорі й планета під станцією на заході.
  const stars = makeStars();
  g.add(stars);
  const planet = makePlanet(stage >= 4);
  planet.userData.dynamic = true;
  planet.scale.setScalar(PLANET_SCALE);
  planet.position.set(-R - 55, -70, 0);
  g.add(planet);

  // Перешкоди.
  let reactor: THREE.Object3D | null = null;
  // Сталий розклад клумб: головний і другий екран мають показувати те саме.
  let kitSeed = 7;
  const kitRand = () => (kitSeed = (kitSeed * 16807) % 2147483647) / 2147483647;
  for (const o of map.obstacles) {
    if (kit && o.tag === 'planter' && kitObstacle(kit, o, o.tag, kitRand, plantLush)) continue;
    const obj = makeObstacle(o);
    // Реактор не пакується: у бою з Ядром його ховає тіло боса.
    if (o.kind === 'circle' && o.tag === 'core') {
      obj.userData.dynamic = true;
      reactor = obj;
    }
    g.add(obj);
  }

  // Шлюзи: двері з маркуванням, червоні лампи обабіч, смуга небезпеки на підлозі.
  const stripeTex = hazardStripe();
  const lockLampMat = new THREE.MeshStandardMaterial({
    color: PALETTE.emergencyRed,
    emissive: PALETTE.emergencyRed,
    emissiveIntensity: 2.4,
  });
  for (const a of map.airlocks) {
    const ang = Math.atan2(a.y, a.x);
    const grp = new THREE.Group();
    const doorMat = new THREE.MeshStandardMaterial({
      map: airlockDoor(),
      metalness: 0.5,
      roughness: 0.5,
    });
    const door = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.6, 0.3), [
      wallMat,
      wallMat,
      wallMat,
      wallMat,
      doorMat,
      wallMat,
    ]);
    door.position.y = 1.3;
    grp.add(door);
    for (const side of [-1, 1]) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.25, 1.4, 0.2), lockLampMat);
      lamp.position.set(side * 2.5, 1.4, 0.12);
      grp.add(lamp);
    }
    const stripe = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 0.9).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: stripeTex, roughness: 0.7 }),
    );
    stripe.position.set(0, 0.015, 0.9);
    grp.add(stripe);
    // Двері на стіні, лицем до центру арени.
    grp.position.set(toX(Math.cos(ang) * (R + 0.05)), 0, toZ(Math.sin(ang) * (R + 0.05)));
    grp.rotation.y = Math.atan2(-toX(Math.cos(ang)), -toZ(Math.sin(ang)));
    g.add(grp);
  }
  flick.push({ base: 0, phase: 4.1, emissive: lockLampMat });
  for (const v of map.vents) {
    const vent = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1.3, 6).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x555b66, transparent: true, opacity: 0.5 }),
    );
    vent.position.set(toX(v.x), 0.014, toZ(v.y));
    g.add(vent);
  }

  // Світло. Мало точкових джерел — інтегрована графіка; решту настрою дають емісивні смуги.
  // Розсіяне світло з червонуватим відтінком: станція залита аварійним світлом.
  const hemi = new THREE.HemisphereLight(0x9a8a96, 0x3a1410, 1.25);
  g.add(hemi);
  const moon = new THREE.DirectionalLight(0xb0c0e0, 1.2);
  moon.position.set(-30, 40, 10);
  moon.target.position.set(0, 0, 0);
  moon.castShadow = true;
  moon.shadow.mapSize.set(1024, 1024);
  const sc = moon.shadow.camera;
  sc.left = -SHADOW_HALF;
  sc.right = SHADOW_HALF;
  sc.top = SHADOW_HALF;
  sc.bottom = -SHADOW_HALF;
  sc.near = 1;
  sc.far = 120;
  moon.shadow.bias = -0.0008;
  g.add(moon, moon.target);

  const coreLight = new THREE.PointLight(PALETTE.core, 75, 28, 1.5);
  coreLight.position.set(0, 3, 0);
  g.add(coreLight);
  flick.push({ light: coreLight, base: 75, phase: 0 });

  // Світло секторів за картою-концептом: вантажний — червоне аварійне, лабораторія — холодне
  // блакитне, оранжерея — тепле жовте, палуба — червоне аварійне. По одному джерелу на сектор.
  const sectorLight = [
    PALETTE.emergencyRed,
    PALETTE.labLight,
    PALETTE.workLight,
    PALETTE.emergencyRed,
  ];
  for (let s = 0; s < 4; s++) {
    const a = Math.PI / 2 - (s * Math.PI) / 2;
    const color = sectorLight[s]!;
    // На висоті 8 м: нижче верхівки кущів і контейнерів підходять надто близько й пересвічуються.
    // Стадія 3: оранжерея цвіте — її ліхтар світить як інші.
    const base = s === 2 && stage < 3 ? 45 : 70;
    const l = new THREE.PointLight(color, base, 34, 1.4);
    l.position.set(Math.cos(a) * (R - 9), 8, -Math.sin(a) * (R - 9));
    g.add(l);
    flick.push({ light: l, base, phase: s * 1.7 + 0.3 });
  }

  // Червоні аварійні лампи по периметру стіни (лише емісив, без джерел світла) і жовті
  // робочі смуги внизу — ритм кола, як на концепті.
  const redMat = new THREE.MeshStandardMaterial({
    color: PALETTE.emergencyRed,
    emissive: PALETTE.emergencyRed,
    emissiveIntensity: 2.2,
  });
  const workMat = new THREE.MeshStandardMaterial({
    color: PALETTE.workLight,
    emissive: PALETTE.workLight,
    emissiveIntensity: 1.2,
  });
  const lampGeo = new THREE.BoxGeometry(1.1, 0.35, 0.2);
  const stripGeo = new THREE.BoxGeometry(1.6, 0.08, 0.1);
  // Стадія 1: кожна друга лампа в паузі світить рівним робочим світлом (окремий матеріал).
  const steadyMat = new THREE.MeshStandardMaterial({
    color: PALETTE.emergencyRed,
    emissive: PALETTE.emergencyRed,
    emissiveIntensity: 2.2,
  });
  for (let i = 0; i < 24; i++) {
    const a = ((i + 0.5) / 24) * Math.PI * 2;
    if (angleIn(a, WEST_START, WEST_LEN)) continue;
    const lamp = new THREE.Mesh(lampGeo, i % 2 ? steadyMat : redMat);
    lamp.position.set(Math.cos(a) * (R - 0.05), 2.2, -Math.sin(a) * (R - 0.05));
    lamp.rotation.y = a + Math.PI / 2;
    g.add(lamp);
    const strip = new THREE.Mesh(stripGeo, workMat);
    strip.position.set(Math.cos(a + 0.06) * (R - 0.05), 0.5, -Math.sin(a + 0.06) * (R - 0.05));
    strip.rotation.y = a + Math.PI / 2;
    g.add(strip);
  }
  // Лампи мерехтять окремо від джерел світла: лише емісив.
  flick.push({ base: 0, phase: 2.2, emissive: redMat });
  flick.push({ base: 0, phase: 2.9, emissive: steadyMat });

  // Сонячні панелі назовні корпусу — силует орбітальної станції.
  const panelMat = new THREE.MeshStandardMaterial({
    color: 0x1d3a6e,
    metalness: 0.7,
    roughness: 0.3,
    emissive: 0x0a1a3a,
    emissiveIntensity: 0.5,
  });
  const strutMat = new THREE.MeshStandardMaterial({
    color: 0x555b66,
    metalness: 0.7,
    roughness: 0.5,
  });
  for (const a of [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75]) {
    const grp = new THREE.Group();
    const strut = new THREE.Mesh(new THREE.BoxGeometry(14, 0.4, 0.4), strutMat);
    strut.position.x = 7;
    grp.add(strut);
    for (const off of [-3, 3]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(9, 0.15, 4.5), panelMat);
      panel.position.set(12, 0, off);
      grp.add(panel);
    }
    grp.position.set(Math.cos(a) * (R + 2), 1.5, -Math.sin(a) * (R + 2));
    grp.rotation.y = a;
    g.add(grp);
  }

  g.add(contactShadows(map, 0.6));
  // Наповнення відсіків (труби, розмітка, обладнання, трава, відблиски підлоги) — вже злите
  // у чотири меші.
  const decor = buildDecor(map, stage);
  // Мирний декор стадій 4–5: видно лише в лобі й у паузах (у бою на екрані — тільки бій).
  if (kit) {
    const props = kit.build();
    // Свій матеріал і кольори вершин: у статичні пакети не зливати.
    props.userData.dynamic = true;
    g.add(props);
  }
  const calmDecor = stageDecor(stage);
  // Кіт ховається в бою: не зливати в статичні пакети.
  calmDecor.group.userData.dynamic = true;
  g.add(calmDecor.group);
  g.add(decor);
  const glintMesh = decor.getObjectByName(FLOOR_GLINT_NAME) as THREE.Mesh | undefined;
  const glintMat = glintMesh ? (glintMesh.material as THREE.MeshBasicMaterial) : null;

  // Сотні деталей реквізиту → десятки draw call. Мерехтливі лампи лишаються окремими:
  // їхні матеріали спільні, тож злиття не заважає анімації емісиву.
  // ?nobatch — без злиття, для налагодження вигляду окремих деталей.
  if (!new URLSearchParams(location.search).has('nobatch')) batchStatic(g);

  let dark = 0;
  let calm = true;
  const steadyColor = new THREE.Color(PALETTE.workLight);
  const alarmColor = new THREE.Color(PALETTE.emergencyRed);
  return {
    group: g,
    sky: {
      background: PALETTE.bg,
      fog: 0x0a0507,
      fogDensity: 0.007,
      env: 0.32,
      exposure: 1.1,
      bloom: [0.9, 0.5],
      grade: { shadowTint: 0x330808, contrast: 1.12, saturation: 1.12, vignette: 0.55 },
      enemyTint: 0xffffff,
    },
    setDarkness(k: number) {
      dark = k;
    },
    setReactorVisible(on: boolean) {
      if (reactor) reactor.visible = on;
    },
    setCalm(on: boolean) {
      calm = on;
    },
    update(time: number, focus?: THREE.Vector3) {
      // Стадія 1+: у лобі й паузах реактор і половина ламп світять рівно (відповідь на Q-007).
      const steady = calm && stage >= 1 && dark === 0;
      coreLight.userData.base = steady ? 90 : 75;
      const sc = steady ? steadyColor : alarmColor;
      steadyMat.color.copy(sc);
      steadyMat.emissive.copy(sc);
      calmDecor.update(time, calm && dark === 0);
      followShadow(moon, MOON_OFFSET, focus);
      // У темряві лишається дрібка розсіяного світла, щоб силуети не зникали зовсім.
      const lit = 1 - 0.92 * dark;
      hemi.intensity = 1.25 * (1 - 0.8 * dark);
      moon.intensity = 1.2 * lit;
      planet.rotation.y = time * 0.01;
      stars.rotation.y = time * 0.002;
      // Відблиски на мокрій підлозі ледь «дихають» разом з лампами й пригасають у темряві.
      if (glintMat)
        glintMat.color.setScalar(
          GLINT.gain *
            (1 - GLINT_FLICKER + GLINT_FLICKER * Math.sin(time * 2.1 + 2.2)) *
            (1 - (1 - GLINT_DARK) * dark),
        );
      for (const f of flick) {
        // Мерехтіння: повільна хвиля + рідкісні короткі провали; рівне світло — без них.
        const slow = steady ? 1 : 0.85 + 0.15 * Math.sin(time * 2.1 + f.phase);
        const glitch = !steady && Math.sin(time * 37 + f.phase * 13) > 0.97 ? 0.25 : 1;
        const base = f.light === coreLight ? (coreLight.userData.base as number) : f.base;
        if (f.light) f.light.intensity = base * slow * glitch * lit;
        if (f.emissive) f.emissive.emissiveIntensity = 2 * slow * glitch;
      }
    },
  };
}

function angleIn(a: number, start: number, length: number): boolean {
  const d = (((a - start) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  return d <= length;
}

// Усе на рівні модуля нижче — спільне між побудовами арени (зміна карти в лобі): позначене
// shared(), тож disposeTree старої арени його не чіпає. Створене в buildArena — звільняється.
const containerGeo = shared(new THREE.BoxGeometry(1, 1, 1));
const containerTex = new Map<string, THREE.Texture>();
let containerSeq = 0;
const screenRed = shared(screenTexture('#ff5a3a'));
const screenBlue = shared(screenTexture('#7cc8ff'));
const darkMetal = shared(
  new THREE.MeshStandardMaterial({
    color: 0x2a2d33,
    metalness: 0.6,
    roughness: 0.45,
  }),
);
const trimMat = shared(
  new THREE.MeshStandardMaterial({ color: 0xd0a020, metalness: 0.4, roughness: 0.5 }),
);
const rimStripe = (() => {
  const t = hazardStripe();
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(0.6, 1);
  return shared(t);
})();
const rimMat = shared(
  new THREE.MeshStandardMaterial({
    color: 0x9a9aa0,
    map: rimStripe,
    metalness: 0.4,
    roughness: 0.55,
  }),
);
const tableTop = shared(
  new THREE.MeshStandardMaterial({
    color: 0x8a909c,
    metalness: 0.7,
    roughness: 0.3,
  }),
);
const planterMat = shared(
  new THREE.MeshStandardMaterial({ color: PALETTE.planter, roughness: 0.9 }),
);
const dividerMat = shared(
  new THREE.MeshStandardMaterial({
    color: 0x5a5e68,
    map: shared(wallPanels()),
    roughness: 0.6,
    metalness: 0.45,
  }),
);
const dividerLight = shared(
  new THREE.MeshStandardMaterial({
    color: PALETTE.emergencyRed,
    emissive: PALETTE.emergencyRed,
    emissiveIntensity: 1.8,
  }),
);

const screenMats = new Map<THREE.Texture, THREE.MeshStandardMaterial>();
/** Матеріал екрана кешується за текстурою: однакові матеріали зливаються в один draw call. */
function screenMat(tex: THREE.Texture): THREE.MeshStandardMaterial {
  let m = screenMats.get(tex);
  if (!m) {
    m = shared(
      new THREE.MeshStandardMaterial({
        color: 0x000000,
        emissive: 0xffffff,
        emissiveMap: tex,
        emissiveIntensity: 1.3,
      }),
    );
    screenMats.set(tex, m);
  }
  return m;
}

function makeObstacle(o: Obstacle): THREE.Object3D {
  if (o.kind === 'circle') {
    if (o.tag === 'core') return makeCore(o.r, o.height);
    return makePlanter(o.x, o.y, o.r, o.height);
  }
  const grp = new THREE.Group();
  grp.position.set(toX(o.x), 0, toZ(o.y));
  grp.rotation.y = o.rot;
  const w = o.hw * 2;
  const d = o.hh * 2;
  const box = (
    mat: THREE.Material,
    sx: number,
    sy: number,
    sz: number,
    x = 0,
    y = sy / 2,
    z = 0,
  ) => {
    const m = new THREE.Mesh(containerGeo, mat);
    m.scale.set(sx, sy, sz);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    grp.add(m);
    return m;
  };

  switch (o.tag) {
    case 'container': {
      // Гофрований контейнер із номером і жовтими кутниками (концепти map.jpg і hud.jpg).
      const label = `B-${String(++containerSeq).padStart(2, '0')}`;
      let tex = containerTex.get(label);
      if (!tex) {
        tex = shared(containerSide(label));
        containerTex.set(label, tex);
      }
      const idx = Math.abs(Math.round(o.x * 7 + o.y * 3)) % PALETTE.container.length;
      box(
        new THREE.MeshStandardMaterial({
          color: PALETTE.container[idx],
          map: tex,
          roughness: 0.6,
          metalness: 0.45,
        }),
        w,
        o.height,
        d,
      );
      for (const sx of [-1, 1])
        for (const sz of [-1, 1])
          box(
            trimMat,
            0.12,
            o.height + 0.02,
            0.12,
            (sx * w) / 2,
            (o.height + 0.02) / 2,
            (sz * d) / 2,
          );
      break;
    }
    case 'glass': {
      box(
        new THREE.MeshStandardMaterial({
          color: PALETTE.glass,
          transparent: true,
          opacity: 0.18,
          roughness: 0.05,
          metalness: 0.2,
          emissive: PALETTE.glass,
          emissiveIntensity: 0.12,
          depthWrite: false,
        }),
        w,
        o.height,
        d,
      ).castShadow = false;
      // Металева рама скла: зверху й по краях.
      const long = w > d;
      box(darkMetal, long ? w : 0.12, 0.1, long ? 0.12 : d, 0, o.height, 0);
      for (const e of [-1, 1])
        box(
          darkMetal,
          0.12,
          o.height,
          0.12,
          long ? (e * w) / 2 : 0,
          o.height / 2,
          long ? 0 : (e * d) / 2,
        );
      break;
    }
    case 'table': {
      // Лабораторний стіл: стільниця на тумбі й монітори з холодним світлом.
      box(darkMetal, w * 0.9, o.height - 0.08, d * 0.8);
      box(tableTop, w, 0.08, d, 0, o.height - 0.04, 0);
      const n = Math.max(1, Math.round(Math.max(w, d) / 1.2));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n - 0.5;
        const scr = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.36, 0.04), [
          darkMetal,
          darkMetal,
          darkMetal,
          darkMetal,
          screenMat(screenBlue),
          darkMetal,
        ]);
        scr.position.set(w > d ? t * w : 0, o.height + 0.22, w > d ? -d * 0.25 : t * d);
        if (w <= d) scr.rotation.y = Math.PI / 2;
        grp.add(scr);
      }
      break;
    }
    case 'planter': {
      // Довга грядка з рядом рослин.
      box(planterMat, w, o.height * 0.7, d);
      const n = Math.max(2, Math.round(Math.max(w, d) / 0.7));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n - 0.5;
        const p = plant(0.35 + (i % 3) * 0.06, i);
        p.position.set(w > d ? t * w : 0, o.height * 0.7, w > d ? 0 : t * d);
        grp.add(p);
      }
      break;
    }
    case 'divider': {
      box(dividerMat, w, o.height, d);
      // Червона світна смуга по верху перегородки — ритм аварійного світла.
      box(dividerLight, w * 0.9, 0.06, d + 0.04, 0, o.height + 0.03, 0);
      break;
    }
    case 'rim': {
      // Бортик реакторної зали: метал зі смугою небезпеки й червоною кромкою.
      box(rimMat, w, o.height, d);
      box(dividerLight, w, 0.05, 0.12, 0, o.height + 0.025, 0);
      break;
    }
    default: {
      // Пульт реакторної зали: корпус і нахилений екран аварійного кольору.
      box(darkMetal, w, o.height * 0.8, d);
      const scr = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, 0.04, d * 0.7), [
        darkMetal,
        darkMetal,
        screenMat(screenRed),
        darkMetal,
        darkMetal,
        darkMetal,
      ]);
      scr.position.set(0, o.height * 0.85, 0);
      scr.rotation.x = -0.5;
      grp.add(scr);
    }
  }
  return grp;
}

const plantMats = [0x3f8a3c, 0x4f9a4a, 0x2f7034, 0x5aa850].map((c) =>
  shared(new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, flatShading: true })),
);
const leafGeo = shared(new THREE.IcosahedronGeometry(1, 0));

/** Стадія 3 (оранжерея цвіте): 5 куль листя замість 3 і квіти-цятки; вище кущ не стає. */
let plantLush = false;
// Один матеріал на всі квіти: стадія коштує не більше одного нового виклику малювання.
const flowerMat = shared(
  new THREE.MeshStandardMaterial({
    color: 0xff9cc4,
    emissive: 0xff9cc4,
    emissiveIntensity: 0.25,
    roughness: 0.7,
  }),
);
const flowerGeo = shared(new THREE.TetrahedronGeometry(0.13, 0));

function plant(size: number, seed: number): THREE.Object3D {
  const g = new THREE.Group();
  if (plantLush) {
    // Нижні кулі листя ширше в боки й квіти на них: силует перешкоди не вищає.
    const n = plantMats.length;
    const m = new THREE.Mesh(leafGeo, plantMats[(((seed + 2) % n) + n) % n]!);
    const a = seed * 1.7 + 1;
    m.position.set(Math.cos(a) * size * 0.6, size * 0.4, Math.sin(a) * size * 0.6);
    m.scale.setScalar(size * 0.5);
    g.add(m);
    const fl = new THREE.Mesh(flowerGeo, flowerMat);
    fl.position.set(Math.cos(a) * size * 0.75, size * 0.75, Math.sin(a) * size * 0.75);
    g.add(fl);
  }
  for (let k = 0; k < 3; k++) {
    // Сід буває від'ємним (південь арени), а остача в JS — теж: нормалізуємо індекс.
    const n = plantMats.length;
    const m = new THREE.Mesh(leafGeo, plantMats[(((seed + k) % n) + n) % n]!);
    const a = seed * 2.4 + k * 2.1;
    m.position.set(Math.cos(a) * size * 0.4, size * (0.5 + k * 0.25), Math.sin(a) * size * 0.4);
    m.scale.set(size * 0.6, size * 0.8, size * 0.6);
    m.rotation.set(a, a * 0.7, 0);
    m.castShadow = true;
    g.add(m);
  }
  return g;
}

function makePlanter(x: number, y: number, r: number, h: number): THREE.Object3D {
  // Клумба: бетонна чаша й густий кущ із кількох куп листя різних відтінків.
  const grp = new THREE.Group();
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.05, h * 0.6, 20), planterMat);
  pot.position.y = h * 0.3;
  pot.castShadow = pot.receiveShadow = true;
  grp.add(pot);
  const n = 5 + Math.round(r * 3);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + x;
    const rr = i === 0 ? 0 : r * 0.55;
    const p = plant(r * (i === 0 ? 1.1 : 0.7), i + Math.round(y));
    p.position.set(Math.cos(a) * rr, h * 0.6, Math.sin(a) * rr);
    grp.add(p);
  }
  grp.position.set(toX(x), 0, toZ(y));
  return grp;
}

function makeCore(r: number, h: number): THREE.Object3D {
  // Реактор: колона зі смугами енергії (не суцільна пляма під bloom), клітка зі стійок і кілець.
  const g = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(r, r * 1.15, 0.8, 32),
    new THREE.MeshStandardMaterial({ color: 0x2b2d33, metalness: 0.7, roughness: 0.4 }),
  );
  base.position.y = 0.4;
  base.receiveShadow = base.castShadow = true;
  g.add(base);
  const bands = reactorBands();
  bands.repeat.set(1, 2);
  const column = new THREE.Mesh(
    new THREE.CylinderGeometry(r * 0.55, r * 0.55, h, 24, 1, true),
    new THREE.MeshStandardMaterial({
      color: 0x200404,
      emissive: 0xffffff,
      emissiveMap: bands,
      emissiveIntensity: 1.6,
    }),
  );
  column.position.y = h / 2;
  g.add(column);
  const metal = new THREE.MeshStandardMaterial({ color: 0x6a6e78, metalness: 0.8, roughness: 0.3 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.18, h + 0.6, 0.18), metal);
    strut.position.set(Math.cos(a) * r * 0.72, (h + 0.6) / 2, Math.sin(a) * r * 0.72);
    strut.castShadow = true;
    g.add(strut);
  }
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.75, 0.1, 8, 32), metal);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 1.2 + i * 1.2;
    g.add(ring);
  }
  // Верхнє кільце замість суцільної кришки: згори видно світло колони.
  const cap = new THREE.Mesh(new THREE.TorusGeometry(r * 0.72, 0.16, 8, 32), metal);
  cap.rotation.x = Math.PI / 2;
  cap.position.y = h + 0.6;
  g.add(cap);
  // Смуга небезпеки навколо основи.
  const stripeTex = hazardStripe();
  stripeTex.wrapS = THREE.RepeatWrapping;
  stripeTex.repeat.set(8, 1);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(r * 1.2, r * 1.45, 48).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: stripeTex, roughness: 0.7 }),
  );
  ring.position.y = 0.02;
  g.add(ring);
  return g;
}

function makeStars(): THREE.Points {
  const n = 1500;
  const pos = new Float32Array(n * 3);
  // Детермінізм рендеру не потрібен, але хай зоряне небо однакове між запусками.
  let s = 12345;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 40 + rnd() * 160;
    pos[i * 3] = Math.cos(a) * r;
    pos[i * 3 + 1] = -20 - rnd() * 120;
    pos[i * 3 + 2] = Math.sin(a) * r;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return new THREE.Points(
    geo,
    new THREE.PointsMaterial({ color: 0xc8d4ff, size: 0.35, sizeAttenuation: true }),
  );
}

function makePlanet(alive = false): THREE.Object3D {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#2a3f6a');
  grad.addColorStop(0.5, '#5a7aa8');
  grad.addColorStop(1, '#1d2b4a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);
  // Смуги хмар.
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(${200 + (i % 3) * 15}, ${210 + (i % 2) * 20}, 240, ${0.05 + (i % 5) * 0.03})`;
    const y = (i * 37) % 256;
    ctx.fillRect(0, y, 512, 3 + (i % 7));
  }
  // Стадія 4 «Жива планета»: материки й океани, хмари поверх.
  if (alive) {
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = i % 3 ? 'rgba(70, 150, 90, 0.55)' : 'rgba(120, 170, 80, 0.5)';
      ctx.beginPath();
      ctx.ellipse(
        (i * 97) % 512,
        40 + ((i * 61) % 180),
        18 + (i % 5) * 9,
        9 + (i % 4) * 6,
        i,
        0,
        7,
      );
      ctx.fill();
    }
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.fillRect((i * 53) % 512, (i * 29) % 256, 40 + (i % 6) * 10, 4);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const g = new THREE.Group();
  const planet = new THREE.Mesh(
    new THREE.SphereGeometry(48, 48, 32),
    new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 1,
      emissive: 0x1a2a50,
      emissiveIntensity: 0.4,
    }),
  );
  planet.rotation.z = 0.3;
  g.add(planet);
  const atmo = new THREE.Mesh(
    new THREE.SphereGeometry(50, 48, 32),
    new THREE.MeshBasicMaterial({
      color: 0x6fa8ff,
      transparent: true,
      opacity: 0.12,
      side: THREE.BackSide,
    }),
  );
  g.add(atmo);
  return g;
}

/**
 * Мирний декор стадій станції 4–5 (3-01; аналіз левел-дизайнера, 5.2): кіт (стадія 4) і емблема
 * на підлозі (стадія 5) — по одному виклику малювання. Кіт видно лише в лобі й у паузах.
 * Човників за бортом немає: вони були б другим викликом стадії 5 понад бюджет. Кіт лежить на столі лабораторії (22, 9.5): на підлозі робот-прибиральник був би
 * силуетом ворога. Емблема — на підлозі зали поза реактором, не вище 0.02 м.
 */
function stageDecor(stage: number): {
  group: THREE.Group;
  update(time: number, calm: boolean): void;
} {
  const group = new THREE.Group();
  if (stage < 4) return { group, update() {} };
  const fur = new THREE.MeshStandardMaterial({
    color: 0xd08a3c,
    roughness: 0.9,
    flatShading: true,
  });
  // Кіт із примітивів, злитий в одну геометрію: один виклик малювання.
  const parts = [
    new THREE.SphereGeometry(0.28, 8, 6).scale(1.3, 0.55, 0.85),
    new THREE.SphereGeometry(0.15, 8, 6).translate(0.3, 0.06, 0.08),
    new THREE.TorusGeometry(0.22, 0.04, 4, 10, Math.PI)
      .rotateX(Math.PI / 2)
      .translate(-0.05, -0.05, 0),
    ...[-1, 1].map((s) =>
      new THREE.ConeGeometry(0.05, 0.09, 4).translate(0.32, 0.18, 0.08 + s * 0.07),
    ),
  ].map((p) => (p.index ? p.toNonIndexed() : p));
  for (const p of parts) p.deleteAttribute('uv');
  const cat = new THREE.Mesh(mergeGeometries(parts)!, fur);
  const body = cat;
  cat.position.set(toX(22), 0.9 + 0.15, toZ(9.5));
  cat.rotation.y = 0.4;
  group.add(cat);

  if (stage >= 5) {
    // Емблема екіпажу: кільце з чотирма зірками навколо реактора.
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const x = c.getContext('2d')!;
    x.strokeStyle = 'rgba(255, 214, 120, 0.9)';
    x.lineWidth = 10;
    x.beginPath();
    x.arc(128, 128, 112, 0, Math.PI * 2);
    x.stroke();
    x.fillStyle = 'rgba(255, 214, 120, 0.9)';
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      x.beginPath();
      for (let j = 0; j < 10; j++) {
        const rr = j % 2 ? 7 : 16;
        const b = a + (j * Math.PI) / 5;
        x.lineTo(
          128 + Math.cos(a) * 112 + Math.cos(b) * rr,
          128 + Math.sin(a) * 112 + Math.sin(b) * rr,
        );
      }
      x.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const emblem = new THREE.Mesh(
      new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      }),
    );
    emblem.position.y = 0.02;
    group.add(emblem);
  }
  return {
    group,
    update(time: number, calm: boolean) {
      cat.visible = calm;
      // Кіт дихає: ледь помітно.
      body.scale.y = 1 + 0.05 * Math.sin(time * 1.6);
    },
  };
}
