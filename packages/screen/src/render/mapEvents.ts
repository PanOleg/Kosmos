import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MAP_EVENTS, MAP_EVENT_KIND, type MapEventState } from '@horizon/sim';
import { toX, toZ } from './coords';
import { discard } from './dispose';

/**
 * Позначки подій карт на підлозі (3-04; аналіз левел-дизайнера, 7.3). Лише підлога й низькі
 * декалі, як у інших попереджень (K-005, K-050): заклинений шлюз — червоний хрест, шлях із
 * західного шлюзу — біжучі стрілки; вихор — пунктирна дуга шляху, потім кільце й низький
 * стовп пилу; обвал — білий контур смуги, потім сніговий килим; блукаюче коло — кільце квітів.
 */
export class MapEventRenderer {
  private readonly root = new THREE.Group();
  private readonly cross: THREE.Mesh;
  /** Дві смуги стрілок: від західного й від східного шлюзу. */
  private readonly arrows: THREE.Mesh[];
  private readonly arrowTex: THREE.CanvasTexture;
  private readonly path: THREE.Mesh;
  private readonly whirlRing: THREE.Mesh;
  private readonly whirlDust: THREE.Mesh;
  private readonly snowEdge: THREE.LineSegments;
  private readonly snow: THREE.Mesh;
  private readonly flowers: THREE.Mesh;
  private readonly heal: THREE.Mesh;
  /** Для якої події збудовано дугу шляху вихору. */
  private pathKey = '';

  constructor(scene: THREE.Scene) {
    const red = new THREE.MeshBasicMaterial({ color: 0xff3a2a, transparent: true, opacity: 0.85 });
    this.cross = new THREE.Mesh(
      mergeGeometries([
        new THREE.BoxGeometry(3.2, 0.03, 0.5).rotateY(Math.PI / 4),
        new THREE.BoxGeometry(3.2, 0.03, 0.5).rotateY(-Math.PI / 4),
      ])!,
      red,
    );
    // Стрілки: смуга від західного шлюзу до центру, текстура біжить.
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const x = c.getContext('2d')!;
    x.strokeStyle = '#ffb030';
    x.lineWidth = 10;
    x.beginPath();
    // Вістря вгору: після повороту площини — вперед, до центру арени.
    x.moveTo(10, 50);
    x.lineTo(32, 22);
    x.lineTo(54, 50);
    x.stroke();
    this.arrowTex = new THREE.CanvasTexture(c);
    this.arrowTex.wrapT = THREE.RepeatWrapping;
    this.arrowTex.repeat.set(1, 8);
    const arrowGeo = new THREE.PlaneGeometry(1.6, 17.5).rotateX(-Math.PI / 2);
    const arrowMat = new THREE.MeshBasicMaterial({
      map: this.arrowTex,
      transparent: true,
      depthWrite: false,
    });
    this.arrows = [new THREE.Mesh(arrowGeo, arrowMat), new THREE.Mesh(arrowGeo, arrowMat)];
    this.path = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({
        color: 0xff8a2a,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
      }),
    );
    const d = MAP_EVENTS.desert;
    this.whirlRing = new THREE.Mesh(
      new THREE.RingGeometry(d.radius - 0.35, d.radius, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: 0xff7a1a,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      }),
    );
    this.whirlDust = new THREE.Mesh(
      new THREE.CylinderGeometry(d.radius * 0.8, d.radius, 1.6, 20, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x8a5a2a,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    const ice = MAP_EVENTS.ice;
    const plane = new THREE.PlaneGeometry(ice.halfWidth * 2, ice.halfDepth * 2).rotateX(
      -Math.PI / 2,
    );
    this.snowEdge = new THREE.LineSegments(
      new THREE.EdgesGeometry(plane),
      new THREE.LineBasicMaterial({ color: 0xff8a2a, transparent: true }),
    );
    this.snow = new THREE.Mesh(
      plane,
      new THREE.MeshBasicMaterial({
        color: 0xf4faff,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
      }),
    );
    const f = MAP_EVENTS.forest;
    const petals: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 28; k++) {
      const a = (k / 28) * Math.PI * 2;
      petals.push(
        new THREE.OctahedronGeometry(0.16, 0).translate(Math.cos(a) * f.r, 0.12, Math.sin(a) * f.r),
      );
    }
    this.flowers = new THREE.Mesh(
      mergeGeometries(petals)!,
      new THREE.MeshBasicMaterial({ color: 0x9cff6a }),
    );
    this.heal = new THREE.Mesh(
      new THREE.CircleGeometry(f.r, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: 0x2a8a3a,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      }),
    );
    this.root.add(
      this.cross,
      ...this.arrows,
      this.path,
      this.whirlRing,
      this.whirlDust,
      this.snowEdge,
      this.snow,
      this.flowers,
      this.heal,
    );
    for (const o of this.root.children) o.visible = false;
    scene.add(this.root);
  }

  update(ev: MapEventState, airlocks: readonly { x: number; y: number }[], time: number): void {
    for (const o of this.root.children) o.visible = false;
    if (ev.phase === 0) {
      this.pathKey = '';
      return;
    }
    const warn = ev.phase === 1;
    const blink = 0.55 + 0.45 * Math.sin(time * 10);
    if (ev.kind === MAP_EVENT_KIND.jam) {
      const s = MAP_EVENTS.station;
      const n = airlocks[s.from]!;
      // Хрест — на підлозі перед північним шлюзом.
      const nl = Math.hypot(n.x, n.y);
      this.cross.position.set(toX(n.x - (n.x / nl) * 2.2), 0.03, toZ(n.y - (n.y / nl) * 2.2));
      (this.cross.material as THREE.MeshBasicMaterial).opacity = warn ? blink : 0.7;
      this.cross.visible = true;
      // Стрілки від шлюзів, куди підуть заклинені групи, до центру — 17.5 м підлоги.
      s.to.forEach((k, i) => {
        const w = airlocks[k]!;
        const arrows = this.arrows[i]!;
        const wl = Math.hypot(w.x, w.y);
        const ux = -w.x / wl;
        const uy = -w.y / wl;
        arrows.position.set(toX(w.x + ux * 10.5), 0.025, toZ(w.y + uy * 10.5));
        // Довга вісь площини після повороту дивиться в −Z; повертаємо її на (ux, uy).
        arrows.rotation.y = Math.atan2(-ux, uy);
        arrows.visible = true;
      });
      this.arrowTex.offset.y = -time * 0.8;
      return;
    }
    if (ev.kind === MAP_EVENT_KIND.whirl) {
      const d = MAP_EVENTS.desert;
      if (warn) {
        // Пунктир шляху: дуга від поточної точки туди, куди піде вихор.
        const key = `${ev.a.toFixed(3)}:${ev.dir}`;
        if (key !== this.pathKey) {
          this.pathKey = key;
          const len = (d.speed * d.duration) / d.orbit;
          const parts: THREE.BufferGeometry[] = [];
          const n = 14;
          for (let k = 0; k < n; k++) {
            const t0 = ev.a + (ev.dir * (len * k)) / n;
            const t1 = ev.a + (ev.dir * (len * (k + 0.55))) / n;
            // Кільце в площині XY після rotateX(−π/2) дає (cos θ, −sin θ) = toX/toZ точки на колі.
            parts.push(
              new THREE.RingGeometry(
                d.orbit - 0.12,
                d.orbit + 0.12,
                4,
                1,
                Math.min(t0, t1),
                Math.abs(t1 - t0),
              ),
            );
          }
          this.path.geometry.dispose();
          this.path.geometry = mergeGeometries(parts)!.rotateX(-Math.PI / 2);
        }
        this.path.position.set(0, 0.03, 0);
        (this.path.material as THREE.MeshBasicMaterial).opacity = blink;
        this.path.visible = true;
        return;
      }
      this.whirlRing.position.set(toX(ev.x), 0.03, toZ(ev.y));
      this.whirlDust.position.set(toX(ev.x), 0.8, toZ(ev.y));
      this.whirlDust.rotation.y = time * 4;
      this.whirlRing.visible = this.whirlDust.visible = true;
      return;
    }
    if (ev.kind === MAP_EVENT_KIND.avalanche) {
      // ev.a, ev.dir — одиничний вектор від центру до гряди; смуга довгою стороною поперек.
      const rot = Math.atan2(-ev.a, ev.dir);
      for (const o of [this.snowEdge, this.snow]) {
        o.position.set(toX(ev.x), 0.03, toZ(ev.y));
        o.rotation.y = rot;
      }
      // Попередження — помаранчевий контур блимає; замет — білий, з сірим контуром, як чинні.
      const edge = this.snowEdge.material as THREE.LineBasicMaterial;
      edge.color.setHex(warn ? 0xff8a2a : 0x6f8aa6);
      edge.opacity = warn ? blink : 0.9;
      this.snowEdge.visible = true;
      this.snow.visible = !warn;
      return;
    }
    if (ev.kind === MAP_EVENT_KIND.ring) {
      this.flowers.position.set(toX(ev.x), 0, toZ(ev.y));
      this.heal.position.set(toX(ev.x), 0.02, toZ(ev.y));
      // У паузі кільце «виростає».
      this.flowers.scale.setScalar(warn ? 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(time * 3)) : 1);
      this.flowers.visible = true;
      this.heal.visible = !warn;
    }
  }

  dispose(): void {
    discard([this.root]);
  }
}
