import * as THREE from 'three';
import { ABILITIES, MOD, hasMod, type Game, type GameEvent } from '@horizon/sim';
import type { Sfx } from '../audio/sfx';
import type { GameCamera } from './camera';
import type { ParticleSystem } from './particles';
import { classColor } from './palette';
import { toX, toZ } from './coords';

const ARC_POOL = 12;
const ARC_POINTS = 9;
const ARC_LIFE = 0.09;
const EMP_TIME = 0.35;

interface Arc {
  line: THREE.Line;
  life: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

/**
 * Візуал здібностей класів. Стан (поле, глушіння) читається зі state щокадру,
 * миттєві ефекти (дуга, хвиля ЕМІ) — з подій. На симуляцію не впливає.
 */
export class AbilityRenderer {
  private readonly arcs: Arc[] = [];
  private nextArc = 0;
  private readonly heal: THREE.Mesh[] = [];
  private readonly emp: { mesh: THREE.Mesh; t: number }[] = [];
  private stunTick = 0;

  constructor(
    scene: THREE.Scene,
    private readonly sparks: ParticleSystem,
    private readonly sfx: Sfx,
    private readonly cam: GameCamera,
    players: number,
  ) {
    const techBlue = new THREE.Color(classColor('tech'))
      .lerp(new THREE.Color(0xffffff), 0.35)
      .multiplyScalar(3);
    for (let i = 0; i < ARC_POOL; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_POINTS * 3), 3));
      const line = new THREE.Line(
        geo,
        new THREE.LineBasicMaterial({
          color: techBlue,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      line.frustumCulled = false;
      line.visible = false;
      scene.add(line);
      this.arcs.push({ line, life: 0, ax: 0, az: 0, bx: 0, bz: 0 });
    }
    const medic = new THREE.Color(classColor('medic'));
    for (let i = 0; i < players; i++) {
      const r = ABILITIES.healField.radius;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(r - 0.12, r, 64).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({
          color: medic.clone().multiplyScalar(1.6),
          transparent: true,
          opacity: 0.7,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      const fill = new THREE.Mesh(
        new THREE.CircleGeometry(r, 48).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({
          color: medic,
          transparent: true,
          opacity: 0.08,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      ring.add(fill);
      ring.position.y = 0.04;
      ring.visible = false;
      scene.add(ring);
      this.heal.push(ring);
    }
    for (let i = 0; i < 2; i++) {
      const mesh = new THREE.Mesh(
        new THREE.RingGeometry(0.85, 1, 64).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({
          color: techBlue,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      mesh.position.y = 0.3;
      mesh.visible = false;
      scene.add(mesh);
      this.emp.push({ mesh, t: 1 });
    }
  }

  handle(e: GameEvent): void {
    const X = toX(e.x);
    const Z = toZ(e.y);
    switch (e.type) {
      case 'arc': {
        const a = this.arcs[this.nextArc]!;
        this.nextArc = (this.nextArc + 1) % ARC_POOL;
        a.ax = X;
        a.az = Z;
        a.bx = toX(e.x2);
        a.bz = toZ(e.y2);
        a.life = ARC_LIFE;
        this.sparks.burst(3, a.bx, 0.9, a.bz, 1, 0, 4, Math.PI * 2, 0.15, 0.12, 0x9fd0ff);
        if (e.b === 0) this.sfx.arc();
        break;
      }
      case 'ability':
        this.sfx.ability(e.b);
        if (e.b === 3) {
          // ЕМІ: ударна хвиля до радіуса дії.
          const w = this.emp.find((x) => x.t >= 1) ?? this.emp[0]!;
          w.t = 0;
          w.mesh.position.x = X;
          w.mesh.position.z = Z;
          w.mesh.visible = true;
          this.cam.shake(0.35);
          this.sparks.burst(30, X, 0.6, Z, 1, 0, 10, Math.PI * 2, 0.4, 0.2, 0x9fd0ff);
        } else if (e.b === 0) {
          this.sparks.burst(18, X, 1, Z, 1, 0, 6, Math.PI * 2, 0.3, 0.16, 0xffa040);
        } else if (e.b === 1) {
          // Щит-сфери: хвиля іскор до радіуса дії.
          this.sparks.burst(
            36,
            X,
            0.8,
            Z,
            1,
            0,
            e.value * 1.6,
            Math.PI * 2,
            0.45,
            0.2,
            classColor('engineer'),
          );
        } else if (e.b === 2) {
          this.sparks.burst(20, X, 0.4, Z, 1, 0, 5, Math.PI * 2, 0.5, 0.18, classColor('medic'));
        }
        break;
      case 'abilityEnd':
        if (e.b === 0) this.sfx.overheat();
        break;
    }
  }

  update(game: Game, dt: number, time: number): void {
    const s = game.state;

    for (const a of this.arcs) {
      if (a.life <= 0) {
        a.line.visible = false;
        continue;
      }
      a.life -= dt;
      a.line.visible = true;
      // Нова ламана щокадру: дуга «тріщить», а не висить статичною лінією.
      const pos = a.line.geometry.getAttribute('position') as THREE.BufferAttribute;
      const dx = a.bx - a.ax;
      const dz = a.bz - a.az;
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len;
      const nz = dx / len;
      for (let i = 0; i < ARC_POINTS; i++) {
        const t = i / (ARC_POINTS - 1);
        const jitter = i === 0 || i === ARC_POINTS - 1 ? 0 : (Math.random() - 0.5) * 0.5;
        pos.setXYZ(
          i,
          a.ax + dx * t + nx * jitter,
          0.9 + (Math.random() - 0.5) * 0.25 * Math.sin(t * Math.PI),
          a.az + dz * t + nz * jitter,
        );
      }
      pos.needsUpdate = true;
      (a.line.material as THREE.LineBasicMaterial).opacity = Math.min(1, a.life / ARC_LIFE + 0.3);
    }

    for (let i = 0; i < this.heal.length; i++) {
      const ring = this.heal[i]!;
      const p = s.players[i];
      const on = !!p && p.classId === 'medic' && p.abilityT > 0 && !p.down;
      ring.visible = on;
      if (!on) continue;
      // Маяк (2-05): поле стоїть там, де ввімкнене, і ширше.
      const beacon = hasMod(p, 'D_BEACON');
      const fx = beacon ? p.ms.fieldX : p.x;
      const fy = beacon ? p.ms.fieldY : p.y;
      const size = beacon ? MOD.beacon.radius / ABILITIES.healField.radius : 1;
      ring.position.x = toX(fx);
      ring.position.z = toZ(fy);
      const pulse = (1 + Math.sin(time * 6) * 0.02) * size;
      ring.scale.set(pulse, 1, pulse);
      if (Math.random() < 0.6) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * ABILITIES.healField.radius * size;
        this.sparks.emit(
          toX(fx) + Math.cos(a) * r,
          0.1,
          toZ(fy) + Math.sin(a) * r,
          0,
          1.6,
          0,
          0.7,
          0.14,
          classColor('medic'),
        );
      }
    }

    for (const w of this.emp) {
      if (w.t >= 1) {
        w.mesh.visible = false;
        continue;
      }
      w.t = Math.min(1, w.t + dt / EMP_TIME);
      const r = ABILITIES.emp.radius * (0.15 + 0.85 * Math.sqrt(w.t));
      w.mesh.scale.set(r, 1, r);
      (w.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - w.t;
    }

    // Заглушені: сині іскри над головою, як «зірочки» після удару.
    this.stunTick += dt;
    if (this.stunTick > 0.12) {
      this.stunTick = 0;
      for (const e of s.enemies)
        if (e.alive && e.stun > 0)
          this.sparks.emit(
            toX(e.x) + (Math.random() - 0.5) * 0.6,
            1.8,
            toZ(e.y) + (Math.random() - 0.5) * 0.6,
            0,
            1.2,
            0,
            0.3,
            0.1,
            0x9fd0ff,
          );
    }

    // Перевантаження: іскри від Штурмовика; перегрів — дим.
    for (const p of s.players) {
      if (p.classId !== 'assault' || p.down) continue;
      if (p.abilityT > 0 && Math.random() < 0.5)
        this.sparks.emit(
          toX(p.x + p.fx * 0.8),
          1.1,
          toZ(p.y + p.fy * 0.8),
          (Math.random() - 0.5) * 2,
          1.5,
          (Math.random() - 0.5) * 2,
          0.25,
          0.1,
          0xffa040,
        );
      if (p.overheatT > 0 && Math.random() < 0.4)
        this.sparks.emit(
          toX(p.x + p.fx * 0.6),
          1.2,
          toZ(p.y + p.fy * 0.6),
          0,
          1.4,
          0,
          0.6,
          0.22,
          0x3a3a3a,
        );
    }
  }
}
