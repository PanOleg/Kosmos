import * as THREE from 'three';
import type { Enemy, Obstacle } from '@horizon/sim';
import { hiddenBehind, tallEdgeSegments } from './occlusion';
import { toX, toZ } from './coords';
import { PALETTE } from './palette';

/**
 * Пункт 1.1-15. Ворог за високою перешкодою — червоний контур на підлозі поверх усього
 * (depthTest вимкнено), щоб його було видно крізь перешкоду. Видимих ворогів не позначаємо:
 * зайві кільця — шум. Один InstancedMesh на матч, без алокацій у кадрі.
 */
export class HiddenEnemyMarkers {
  readonly mesh: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();

  constructor(
    scene: THREE.Scene,
    capacity: number,
    private readonly obstacles: readonly Obstacle[],
  ) {
    const geo = new THREE.RingGeometry(0.55, 0.75, 24).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: PALETTE.danger,
      transparent: true,
      opacity: 0.85,
      depthTest: false,
      depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, capacity));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  update(enemies: readonly Enemy[], alpha: number, camera: THREE.Camera, time: number): void {
    const cx = camera.position.x;
    const cy = -camera.position.z;
    const ch = camera.position.y;
    // Повільна пульсація: помітно, але не блимає (менше спалахів — теж спокійно).
    const s = 1 + 0.08 * Math.sin(time * 4);
    let n = 0;
    for (let i = 0; i < enemies.length && n < this.mesh.instanceMatrix.count; i++) {
      const e = enemies[i]!;
      if (!e.alive || e.type === 'core') continue;
      const x = e.px + (e.x - e.px) * alpha;
      const y = e.py + (e.y - e.py) * alpha;
      if (!hiddenBehind(x, y, cx, cy, ch, this.obstacles)) continue;
      this.m.makeScale(s * e.radius * 1.6, 1, s * e.radius * 1.6);
      this.m.setPosition(toX(x), 0.05, toZ(y));
      this.mesh.setMatrixAt(n++, this.m);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/**
 * Світла кромка по верху високих перешкод: одна лінія на всю карту. Ледь помітна (п. 145):
 * сильніша висіла в повітрі довкола моделей; ворога за перешкодою показує червоний контур.
 */
export function tallEdges(obstacles: readonly Obstacle[]): THREE.LineSegments {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(tallEdgeSegments(obstacles, TALL), 3));
  const line = new THREE.LineSegments(
    geo,
    new THREE.LineBasicMaterial({ color: 0xe8ecf4, transparent: true, opacity: 0.28 }),
  );
  line.name = 'tall-edges';
  return line;
}

/** Висока перешкода — вища за зріст героя. */
export const TALL = 1.6;
