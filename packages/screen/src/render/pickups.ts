import * as THREE from 'three';
import { TICKS_PER_SEC, type GameState, type Pickup } from '@horizon/sim';
import { PALETTE } from './palette';
import { discard } from './dispose';

/** Деталі: світлі шестерні (як іконка в HUD), обертаються й підстрибують; перед зникненням блимають. */
export class PickupRenderer {
  private readonly mesh: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  constructor(scene: THREE.Scene, capacity: number, mapId = 'station') {
    // На снігу «Кризи» світло-блакитна шестерня зливається з тлом — там вона насичено-помаранчева.
    const snow = mapId === 'ice';
    const color = snow ? PALETTE.partOnSnow : PALETTE.part;
    this.mesh = new THREE.InstancedMesh(
      gearGeometry(),
      new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        // Слабше світіння на снігу: сильне пересвічує помаранчевий до блідо-жовтого.
        emissiveIntensity: snow ? 0.6 : 2.2,
        roughness: 0.3,
        metalness: 0.6,
      }),
      capacity,
    );
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
    // Капсула (P-14): тінь-коло на підлозі не червона — приземлення не шкодить (R160).
    this.shadowMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.shadow = new THREE.Mesh(new THREE.RingGeometry(0.75, 1, 40), this.shadowMat);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.visible = false;
    this.podMat = new THREE.MeshStandardMaterial({
      color: 0xd8dde6,
      emissive: color,
      emissiveIntensity: 0.6,
      roughness: 0.5,
      metalness: 0.5,
    });
    this.pod = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.9), this.podMat);
    this.pod.visible = false;
    scene.add(this.shadow, this.pod);
    this.partColor = color;
  }

  private readonly shadow: THREE.Mesh;
  private readonly shadowMat: THREE.MeshBasicMaterial;
  private readonly pod: THREE.Mesh;
  private readonly podMat: THREE.MeshStandardMaterial;
  private readonly partColor: number;

  /** Капсула: тінь стягується до точки, капсула падає згори; ремонтна лежить і світиться. */
  updateCapsule(c: GameState['capsule'] | undefined, time: number): void {
    if (!c || (c.warn <= 0 && c.repair <= 0)) {
      this.shadow.visible = this.pod.visible = false;
      return;
    }
    const col = c.kind === 1 ? PALETTE.repair : this.partColor;
    this.shadowMat.color.setHex(col);
    this.podMat.emissive.setHex(col);
    if (c.warn > 0) {
      const k = 1 - c.warn / Math.max(1, c.warnTotal);
      this.shadow.visible = this.pod.visible = true;
      const r = 1.8 - k * 0.9;
      this.shadow.scale.set(r, r, r);
      this.shadow.position.set(c.x, 0.04, -c.y);
      this.shadowMat.opacity = 0.35 + 0.3 * Math.abs(Math.sin(time * 6));
      this.pod.position.set(c.x, 0.45 + (1 - k) * (1 - k) * 14, -c.y);
      this.pod.rotation.set(0, time * 2, 0);
      return;
    }
    // Ремонтна капсула лежить: тінь — коло підбирання, ящик пульсує.
    this.shadow.visible = this.pod.visible = true;
    this.shadow.scale.set(1.2, 1.2, 1.2);
    this.shadow.position.set(c.x, 0.04, -c.y);
    this.shadowMat.opacity = 0.5;
    this.pod.position.set(c.x, 0.45 + Math.sin(time * 3) * 0.08, -c.y);
    this.pod.rotation.set(0, time, 0);
    this.podMat.emissiveIntensity = 0.8 + 0.5 * Math.abs(Math.sin(time * 4));
  }

  update(list: Pickup[], alpha: number, time: number): void {
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      const k = list[i]!;
      if (!k.alive) continue;
      // Блимання в останні 3 с.
      if (k.life < 3 * TICKS_PER_SEC && Math.sin(time * 25) < 0) continue;
      const x = k.px + (k.x - k.px) * alpha;
      const y = k.py + (k.y - k.py) * alpha;
      const flying = k.magnet >= 0;
      this.p.set(x, flying ? 0.7 : 0.45 + Math.sin(time * 4 + i) * 0.12, -y);
      // Шестерня стоїть ребром і крутиться — читається як деталь, а не як куля.
      this.e.set(Math.PI / 2 - 0.5, 0, time * 3 + i);
      this.q.setFromEuler(this.e);
      const sc = flying ? 0.8 : 1;
      this.s.set(sc, sc, sc);
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(n++, this.m);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Кінець матчу: знімає меш зі сцени й звільняє його буфери. */
  dispose(): void {
    discard([this.mesh, this.shadow, this.pod]);
  }
}

function gearGeometry(): THREE.BufferGeometry {
  // Профіль шестерні з 8 зубцями, видавлений у товщину.
  const shape = new THREE.Shape();
  const teeth = 8;
  for (let i = 0; i < teeth * 2; i++) {
    const a0 = (i / (teeth * 2)) * Math.PI * 2;
    const a1 = ((i + 1) / (teeth * 2)) * Math.PI * 2;
    const r = i % 2 === 0 ? 0.32 : 0.24;
    if (i === 0) shape.moveTo(Math.cos(a0) * r, Math.sin(a0) * r);
    else shape.lineTo(Math.cos(a0) * r, Math.sin(a0) * r);
    shape.lineTo(Math.cos(a1) * r, Math.sin(a1) * r);
  }
  const hole = new THREE.Path();
  hole.absarc(0, 0, 0.1, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.1, bevelEnabled: false });
  g.translate(0, 0, -0.05);
  return g;
}
