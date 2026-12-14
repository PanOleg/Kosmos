import type * as THREE from 'three';

/**
 * Тіні для автоякості (DECISIONS.md, п. 44; винесено з main.ts, пункт 2-15). Вимикаючи,
 * запам'ятовує, яким джерелам світла вимкнула тіні, щоб повернути саме їм; вмикаючи,
 * перезбирає шейдери — їх зібрано без тіней, а арену могли змінити, поки тіней не було.
 */
export function setShadows(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  on: boolean,
  off: Set<THREE.Light>,
): void {
  if (on === renderer.shadowMap.enabled) return;
  renderer.shadowMap.enabled = on;
  if (!on) {
    // Без проходу тіней кожен об'єкт малюється один раз, а не двічі.
    scene.traverse((o) => {
      const l = o as THREE.Light;
      if (l.isLight && l.castShadow) {
        l.castShadow = false;
        off.add(l);
      }
    });
    return;
  }
  for (const l of off) l.castShadow = true;
  off.clear();
  scene.traverse((o) => {
    const mat = (o as THREE.Mesh).material;
    if (Array.isArray(mat)) mat.forEach((x) => (x.needsUpdate = true));
    else if (mat) mat.needsUpdate = true;
  });
}
