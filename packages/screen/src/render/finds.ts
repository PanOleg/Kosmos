import * as THREE from 'three';
import { FINDS, FindRun, type FindView } from '../meta/finds';
import { toX, toZ } from './coords';
import { discard } from './dispose';

/** Блиск знахідки — менший і холодніший за колір деталей, щоб не плутати (аналіз, 4.5). */
const SPARK = 0xe4f6ff;
const CACHE = 0xffe2a0;

/**
 * Знахідки й схованки на арені (2-12): блиск на підлозі ближче ніж за 8 м, раз на 2 с; схованки —
 * пласкі декалі, видні завжди; відчинена — промінь світла й заливка, що росте, поки поруч стоять.
 * Без зіткнень, не вище 0.15 м.
 */
export class FindRenderer {
  private readonly root = new THREE.Group();
  private readonly sparkMat = new THREE.MeshBasicMaterial({ color: SPARK, transparent: true });
  private readonly sparks: THREE.Mesh[] = [];
  private readonly caches: THREE.Mesh[] = [];
  private readonly cacheMat: THREE.MeshBasicMaterial;
  private readonly openMat = new THREE.MeshBasicMaterial({
    color: CACHE,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  private readonly beam: THREE.Mesh;
  private readonly fill: THREE.Mesh;
  private chimeAt = 0;

  constructor(scene: THREE.Scene, mapId: string) {
    const pts = FINDS.points[mapId];
    const geo = new THREE.OctahedronGeometry(0.12);
    for (let i = 0; i < FINDS.perMatch; i++) {
      const m = new THREE.Mesh(geo, this.sparkMat);
      m.visible = false;
      this.sparks.push(m);
      this.root.add(m);
    }
    this.cacheMat = new THREE.MeshBasicMaterial({
      color: 0x8a8070,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.RingGeometry(0.75, 0.95, 6);
    for (const p of pts?.caches ?? []) {
      const m = new THREE.Mesh(ring, this.cacheMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(toX(p[0]), 0.03, toZ(p[1]));
      this.caches.push(m);
      this.root.add(m);
    }
    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.9, 6, 16, 1, true),
      new THREE.MeshBasicMaterial({
        color: CACHE,
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.fill = new THREE.Mesh(new THREE.CircleGeometry(0.9, 6), this.openMat);
    this.fill.rotation.x = -Math.PI / 2;
    this.beam.visible = this.fill.visible = false;
    this.root.add(this.beam, this.fill);
    scene.add(this.root);
  }

  /** Повертає близькість найближчої знахідки 0..1 і її x — для дзвіночка. */
  update(run: FindRun, v: FindView, time: number): { near: number; x: number } {
    let n = 0;
    let bestNear = 0;
    let bestX = 0;
    let cacheOpen = false;
    for (const a of run.active) {
      const d = FindRun.nearest(a, v.players);
      if (a.kind === 'cache') {
        cacheOpen = true;
        this.beam.visible = this.fill.visible = true;
        this.beam.position.set(toX(a.x), 3, toZ(a.y));
        this.fill.position.set(toX(a.x), 0.035, toZ(a.y));
        const k = Math.max(0.12, a.open);
        this.fill.scale.setScalar(k);
        (this.beam.material as THREE.MeshBasicMaterial).opacity = 0.14 + 0.08 * Math.sin(time * 3);
        continue;
      }
      const m = this.sparks[n++];
      if (!m) continue;
      const near = Math.max(0, 1 - d / FINDS.revealRadius);
      // Здалеку не видно; поруч — іскра раз на 2 с.
      const blink = Math.max(0, Math.sin(time * Math.PI)) ** 6;
      m.visible = near > 0;
      m.position.set(toX(a.x), 0.12, toZ(a.y));
      m.rotation.y = time * 2;
      m.scale.setScalar(0.6 + 1.2 * blink);
      this.sparkMat.opacity = Math.min(1, near * 2) * (0.35 + 0.65 * blink);
      if (near > bestNear) {
        bestNear = near;
        bestX = a.x;
      }
    }
    for (; n < this.sparks.length; n++) this.sparks[n]!.visible = false;
    if (!cacheOpen) this.beam.visible = this.fill.visible = false;
    return { near: bestNear, x: bestX };
  }

  /** Дзвіночок частішає ближче до знахідки. */
  chimeDue(near: number, time: number): boolean {
    if (near <= 0) return false;
    const gap = 1.6 - near * 1.2;
    if (time - this.chimeAt < gap) return false;
    this.chimeAt = time;
    return true;
  }

  dispose(): void {
    discard([this.root]);
  }
}
