import * as THREE from 'three';

/**
 * ?render=off — екран без WebGL і без малювання (DECISIONS.md, п. 140): лобі, мережа, симуляція,
 * HUD і звук працюють, а 3D-кадр порожній. Потрібно наскрізним тестам: у CI немає відеокарти,
 * програмний рендер забирає весь головний потік, а Firefox контексту WebGL не дає зовсім.
 * Реалізовано лише те, чого екран торкається поза `render`; постобробку з ним не вмикати.
 */
export function nullRenderer(domElement: HTMLCanvasElement): THREE.WebGLRenderer {
  const size = new THREE.Vector2();
  let ratio = 1;
  const stub = {
    domElement,
    shadowMap: { enabled: false, type: THREE.PCFShadowMap },
    toneMapping: THREE.NoToneMapping as THREE.ToneMapping,
    toneMappingExposure: 1,
    info: {
      autoReset: true,
      memory: { geometries: 0, textures: 0 },
      render: { calls: 0, triangles: 0 },
      reset(): void {},
    },
    setPixelRatio(value: number): void {
      ratio = value;
    },
    getPixelRatio: (): number => ratio,
    setSize(w: number, h: number): void {
      size.set(w, h);
    },
    getSize: (target: THREE.Vector2): THREE.Vector2 => target.copy(size),
    // Матриці камери справжній рендер оновлює сам; від них залежать написи й смужки над героями.
    render(_scene: THREE.Object3D, camera: THREE.Camera): void {
      camera.updateMatrixWorld();
    },
  };
  return stub as unknown as THREE.WebGLRenderer;
}
