import * as THREE from 'three';
import { shared } from './dispose';

/**
 * Темний обвід кілець на підлозі (пункт 1.1-15; арт-біблія, розділ 2.4, правило 1; Q-009):
 * на піску й снігу адитивне світіння кільця блідне, а чорна смуга з прозорістю 0,6 довкола
 * лишає його видимим. Світіння не змінюється. На темних картах обвід майже не видно.
 */
const MAT = shared(
  new THREE.MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
  }),
);
const GEO = new Map<string, THREE.BufferGeometry>();

/** Обвід кільця radius inner…outer: смуга зовні й усередині завширшки `pad`. */
export function darkOutline(inner: number, outer: number, pad = 0.06): THREE.Mesh {
  const key = `${inner}:${outer}:${pad}`;
  let geo = GEO.get(key);
  if (!geo) {
    geo = shared(
      new THREE.RingGeometry(Math.max(0, inner - pad), outer + pad, 48).rotateX(-Math.PI / 2),
    );
    GEO.set(key, geo);
  }
  const m = new THREE.Mesh(geo, MAT);
  // Під кільцем: трохи нижче й раніше в черзі малювання.
  m.position.y = -0.004;
  m.renderOrder = -1;
  return m;
}
