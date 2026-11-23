import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { createGame, spawnEnemy, type EnemyType } from '@horizon/sim';
import { discard, disposeTree, isShared, shared } from '../src/render/dispose';
import { EnemyRenderer } from '../src/render/enemies';
import { BossRenderer } from '../src/render/boss';
import { PickupRenderer } from '../src/render/pickups';
import { ProjectileRenderer } from '../src/render/projectiles';
import { PropRenderer, RocketRenderer } from '../src/render/hazards';
import { ParticleSystem } from '../src/render/particles';
import { PlayerView } from '../src/render/players';
import { BOX } from '../src/render/mesh';
import { VoiceLimiter } from '../src/audio/voices';

/** Лічильник подій dispose: three так повідомляє рендереру, що ресурс GPU можна звільнити. */
function watch(res: THREE.EventDispatcher<{ dispose: object }>): { n: number } {
  const c = { n: 0 };
  res.addEventListener('dispose', () => c.n++);
  return c;
}

/** Усі ресурси піддерева: геометрії, матеріали, InstancedMesh. */
function resources(root: THREE.Object3D): Set<THREE.EventDispatcher<{ dispose: object }>> {
  const out = new Set<THREE.EventDispatcher<{ dispose: object }>>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) out.add(m.geometry);
    for (const mat of Array.isArray(m.material) ? m.material : m.material ? [m.material] : [])
      out.add(mat);
    if ((o as THREE.InstancedMesh).isInstancedMesh) out.add(o as THREE.InstancedMesh);
  });
  return out;
}

describe('звільнення ресурсів GPU', () => {
  test('disposeTree звільняє геометрії, матеріали, текстури й InstancedMesh по одному разу', () => {
    const geo = new THREE.BoxGeometry();
    const tex = new THREE.Texture();
    const mat = new THREE.MeshStandardMaterial({ map: tex });
    const root = new THREE.Group();
    // Два меші ділять геометрію й матеріал: dispose має прийти один раз.
    root.add(new THREE.Mesh(geo, mat), new THREE.Mesh(geo, mat));
    const inst = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(),
      new THREE.MeshBasicMaterial(),
      8,
    );
    root.add(inst);
    const line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial());
    root.add(line);
    const counts = [geo, tex, mat, inst, inst.geometry, line.geometry, line.material].map((r) =>
      watch(r as THREE.EventDispatcher<{ dispose: object }>),
    );
    disposeTree(root);
    expect(counts.map((c) => c.n)).toEqual([1, 1, 1, 1, 1, 1, 1]);
  });

  test('спільне між матчами (shared) не чіпає', () => {
    const geo = shared(new THREE.BoxGeometry());
    const tex = shared(new THREE.Texture());
    const sharedMat = shared(new THREE.MeshBasicMaterial());
    // Клон матеріалу моделі: сам — на матч, текстура — з кешу.
    const ownMat = new THREE.MeshStandardMaterial({ map: tex });
    const root = new THREE.Group();
    root.add(new THREE.Mesh(geo, ownMat), new THREE.Mesh(geo, sharedMat));
    const [g, t, sm, om] = [geo, tex, sharedMat, ownMat].map((r) =>
      watch(r as THREE.EventDispatcher<{ dispose: object }>),
    );
    disposeTree(root);
    expect([g!.n, t!.n, sm!.n, om!.n]).toEqual([0, 0, 0, 1]);
    const boxDisposed = watch(BOX);
    disposeTree(new THREE.Mesh(BOX, new THREE.MeshBasicMaterial()));
    expect(boxDisposed.n).toBe(0);
  });

  test('рендерери матчу після dispose нічого не лишають у сцені й звільняють усе своє', () => {
    const scene = new THREE.Scene();
    const game = createGame();
    const players = [new PlayerView(0, 'assault'), new PlayerView(1, 'engineer', 'gold')];
    for (const p of players) scene.add(p.root);
    const enemyR = new EnemyRenderer(scene, game.state.enemies.length);
    const bulletR = new ProjectileRenderer(scene, 32);
    const pickupR = new PickupRenderer(scene, 16);
    const rocketR = new RocketRenderer(scene, 4);
    const propR = new PropRenderer(scene, 2);
    const bossR = new BossRenderer(scene, game.config.map);
    const sparks = new ParticleSystem(scene, 64, {
      additive: true,
      gravity: 0,
      drag: 0,
      bounce: false,
    });
    // Вороги різних типів: з'являються спільні InstancedMesh типів з клонами геометрій.
    const types: EnemyType[] = ['scout', 'gunner', 'wasp', 'shell'];
    types.forEach((t, i) => spawnEnemy(game, t, 5 + i, 3));
    enemyR.update(game.state.enemies, game.state.players, 1, 0.016, 0);

    const owned = [...resources(scene)].map((r) => ({ r, c: watch(r) }));
    expect(owned.length).toBeGreaterThan(20);

    for (const p of players) p.dispose();
    enemyR.dispose();
    bulletR.dispose();
    pickupR.dispose();
    rocketR.dispose();
    propR.dispose();
    bossR.dispose();
    sparks.dispose();

    expect(scene.children.length).toBe(0);
    // Кожен ресурс або звільнено, або він спільний між матчами (тоді подій нуль).
    const leaked = owned.filter(({ r, c }) => c.n === 0 && !isShared(r));
    expect(leaked.map(({ r }) => (r as { type?: string }).type)).toEqual([]);
    // І навпаки: спільне лишилось цілим для наступного матчу.
    expect(owned.filter(({ r, c }) => c.n > 0 && isShared(r))).toEqual([]);
  });

  test("смужки здоров'я: метри світу зблизька, не тонші за 3u здалеку, за камерою цього кадру", () => {
    const scene = new THREE.Scene();
    const game = createGame();
    const r = new EnemyRenderer(scene, game.state.enemies.length);
    const e = game.state.enemies[spawnEnemy(game, 'gunner', 0, 0)]!;
    e.hp = e.maxHp / 2;
    e.px = e.x;
    e.py = e.y;
    const cam = new THREE.PerspectiveCamera(45, 16 / 9, 0.5, 400);
    const fill = scene.children.filter(
      (o) => (o as THREE.InstancedMesh).isInstancedMesh && o.renderOrder === 10,
    )[1] as THREE.InstancedMesh;
    const m = new THREE.Matrix4();
    const scl = new THREE.Vector3();
    /** Товщина заливки на екрані в px для камери на відстані d від ворога. */
    const thickness = (d: number, w: number, h: number): number => {
      // Камеру посунули, але матриці не оновлювали — як у кадрі перед рендером.
      cam.position.set(0, 2.4 + d, 0);
      cam.lookAt(0, 2.4, 0);
      r.updateBars(game.state.enemies, 1, cam, w, h);
      expect(fill.count).toBe(1);
      fill.getMatrixAt(0, m);
      scl.setFromMatrixScale(m);
      return (scl.y / d) * (h / 2) * cam.projectionMatrix.elements[5]!;
    };
    // Зблизька на 720p — розмір у метрах світу: 0.1 м ≈ 4.5 px.
    expect(thickness(19.5, 1280, 720)).toBeCloseTo(4.46, 1);
    // Здалеку смужка не тоншає нижче 3u; на 4K u = 3.
    expect(thickness(60, 1280, 720)).toBeCloseTo(3, 3);
    expect(thickness(120, 3840, 2160)).toBeCloseTo(9, 3);
    r.dispose();
  });

  test('discard знімає зі сцени', () => {
    const scene = new THREE.Scene();
    const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    scene.add(m);
    discard([m]);
    expect(scene.children.length).toBe(0);
  });
});

describe('пул виглядів ворогів', () => {
  test('комірка, що змінила тип, бере вигляд із запасу, а не будує новий', () => {
    const scene = new THREE.Scene();
    const game = createGame();
    const r = new EnemyRenderer(scene, game.state.enemies.length);
    const es = game.state.enemies;
    const frame = (): void => r.update(es, game.state.players, 1, 0.016, 0);
    // Дві комірки міняються типами знову й знову, як пул sim під час хвилі.
    let a: EnemyType = 'scout';
    let b: EnemyType = 'gunner';
    for (let k = 0; k < 12; k++) {
      for (const e of es) e.alive = false;
      const ia = spawnEnemy(game, a, 4, 0);
      const ib = spawnEnemy(game, b, -4, 0);
      expect([ia, ib]).toEqual([0, 1]);
      frame();
      [a, b] = [b, a];
    }
    // 2 у комірках + не більше одного запасного на тип; без пулу було б 24 побудови.
    expect(r.visualCount).toBeLessThanOrEqual(4);
    // Запасні вигляди зняті зі сцени: у ній лише активні корені, смужки й InstancedMesh.
    const roots = scene.children.filter((o) => (o as THREE.Group).isGroup);
    expect(roots.length).toBe(2);
    r.dispose();
    expect(scene.children.length).toBe(0);
    expect(r.visualCount).toBe(0);
  });
});

describe('обмеження голосів', () => {
  const rules = { hit: { gap: 0.03, max: 3, hold: 0.1, soft: 0.5 } };

  test('надто часті звуки одного типу пропускаються', () => {
    const v = new VoiceLimiter(rules);
    expect(v.admit('hit', 1)).toBe(1);
    expect(v.admit('hit', 1.01)).toBe(0);
    expect(v.admit('hit', 1.02)).toBe(0);
    expect(v.admit('hit', 1.035)).toBeGreaterThan(0);
  });

  test('що більше голосів звучить, то тихіший новий; стеля голосів не перевищується', () => {
    const v = new VoiceLimiter(rules);
    const g1 = v.admit('hit', 0);
    const g2 = v.admit('hit', 0.03);
    const g3 = v.admit('hit', 0.06);
    expect(g1).toBe(1);
    expect(g2).toBeCloseTo(1 / 1.5);
    expect(g3).toBeCloseTo(1 / 2);
    // Три голоси ще звучать (hold 0.1 с) — четвертий не стартує.
    expect(v.admit('hit', 0.095)).toBe(0);
    // Перший відзвучав — місце звільнилось.
    expect(v.admit('hit', 0.125)).toBeGreaterThan(0);
  });

  test('рій: за секунду безперервних влучань грає обмежена кількість голосів', () => {
    const v = new VoiceLimiter();
    let played = 0;
    for (let i = 0; i < 600; i++) if (v.admit('kill', i / 600) > 0) played++;
    expect(played).toBeLessThanOrEqual(21);
    expect(played).toBeGreaterThanOrEqual(10);
  });

  test('типи незалежні; тип без правила не обмежується', () => {
    const v = new VoiceLimiter(rules);
    expect(v.admit('hit', 5)).toBe(1);
    expect(v.admit('bossDown', 5)).toBe(1);
    expect(v.admit('bossDown', 5)).toBe(1);
  });

  test('годинник пішов назад (новий аудіоконтекст) — звук не блокується', () => {
    const v = new VoiceLimiter(rules);
    for (let i = 0; i < 3; i++) v.admit('hit', 100 + i * 0.03);
    expect(v.admit('hit', 0.5)).toBeGreaterThan(0);
  });
});
