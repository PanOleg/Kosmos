import * as THREE from 'three';
import { addTrauma } from './feel';

/**
 * Одна спільна камера: дивиться на центр рамки, що охоплює гравців, під кутом ~58°,
 * відсувається, щоб усі влазили в кадр (хто не вліз на межі віддалення — тому HUD малює стрілку). Тремтіння додається поверх, не впливає на ціль.
 */
export class GameCamera {
  readonly camera: THREE.PerspectiveCamera;
  private readonly focus = new THREE.Vector3();
  private distance = 20;
  private trauma = 0;
  /** «Менше тремтіння» (пункт 1.1-14): камера не трясеться зовсім. */
  calm = false;
  // Нахил ~52° і ближча дистанція — як на концепті hud.jpg: персонажі великі й читаються.
  private readonly offsetDir = new THREE.Vector3(0, Math.sin(0.9), Math.cos(0.9));

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(45, aspect, 0.5, 400);
  }

  /** Точка на підлозі, куди дивиться камера: за нею ходить карта тіней. */
  get focusPoint(): THREE.Vector3 {
    return this.focus;
  }

  /**
   * 0..1, квадратичне згасання дає «удар», а не постійне дрижання.
   * cap — стеля для дрібних подій (постріли, влучання): камера спільна на всіх гравців,
   * тож вони не мають накопичуватись у постійну тряску.
   */
  shake(amount: number, cap = 1): void {
    if (this.calm) return;
    this.trauma = addTrauma(this.trauma, amount, cap);
  }

  update(points: { x: number; z: number }[], count: number, dt: number, time: number): void {
    if (count > 0) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (let i = 0; i < count; i++) {
        const p = points[i]!;
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minZ = Math.min(minZ, p.z);
        maxZ = Math.max(maxZ, p.z);
      }
      // Центр рамки, а не центр мас: віддалення рахується від розмаху рамки, тож і дивитися
      // треба в її середину — інакше одинак далеко від трьох інших випадає з кадру.
      const cx = (minX + maxX) / 2;
      const cz = (minZ + maxZ) / 2;
      const spread = Math.max(maxX - minX, (maxZ - minZ) * 1.4);
      const want = Math.min(52, Math.max(19.5, 16 + spread * 0.95));
      const k = 1 - Math.exp(-dt * 4);
      this.focus.x += (cx - this.focus.x) * k;
      this.focus.z += (cz - this.focus.z) * k;
      this.distance += (want - this.distance) * (1 - Math.exp(-dt * 2));
    }
    const c = this.camera;
    c.position.copy(this.focus).addScaledVector(this.offsetDir, this.distance);
    c.lookAt(this.focus);

    if (this.trauma > 0) {
      const s = this.trauma * this.trauma;
      // Детермінований шум із синусів — плавніший за випадкові числа.
      c.position.x += Math.sin(time * 71.3) * s * 0.5;
      c.position.y += Math.sin(time * 53.1 + 1.3) * s * 0.35;
      c.position.z += Math.sin(time * 61.7 + 2.1) * s * 0.5;
      c.rotation.z += Math.sin(time * 47.9) * s * 0.02;
      this.trauma = Math.max(0, this.trauma - dt * 1.8);
    }
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
