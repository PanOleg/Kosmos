import { CAPSULES } from '../config/capsules';
import { emit } from '../events';
import { dcos, dsin, secToTicks, sq } from '../math';
import { createRng, randInt, randRange, type RngState } from '../rng';
import type { Game } from '../state';

/**
 * Капсули в центрі (P-14, пункт 2-04; GDD R157–R164). Частка деталей кожного вбитого ворога
 * йде у вантаж хвилі; капсула з вантажем падає в одну з точок реакторної зали, перед цим на
 * підлозі видно тінь. У бою з головним босом замість деталей падає ремонтна капсула.
 */
export interface CapsuleState {
  /** Деталі у вантажі (вже з множниками хвилі й режиму). */
  cargo: number;
  /** Тик бою хвилі, коли наступна спроба скинути капсулу. */
  next: number;
  /** Тики до приземлення; 0 — капсули в польоті немає. */
  warn: number;
  /** Тривалість попередження — для рендеру тіні. */
  warnTotal: number;
  x: number;
  y: number;
  /** 0 — деталі, 1 — ремонт. */
  kind: number;
  /** Тики, скільки ще лежить ремонтна капсула; 0 — немає. */
  repair: number;
  /** Скільки капсул приземлилось за матч. */
  landed: number;
  /** Окремий потік генератора: вибір точки не зсуває решту випадковостей (R160). */
  rng: RngState;
}

export function createCapsuleState(seed: number): CapsuleState {
  return {
    cargo: 0,
    next: secToTicks(CAPSULES.firstAt),
    warn: 0,
    warnTotal: secToTicks(CAPSULES.warn),
    x: 0,
    y: 0,
    kind: 0,
    repair: 0,
    landed: 0,
    rng: createRng((seed ^ 0x5bd1e995) >>> 0),
  };
}

const isCoreWave = (game: Game) => game.config.waves[game.state.wave.index]?.boss === 'core';

/** Частка деталей ворога, що йде у вантаж у цій хвилі (R157, R158). */
export function capsuleShare(game: Game): number {
  const w = game.state.wave;
  if (w.phase !== 'active' || isCoreWave(game)) return 0;
  const n = w.index + 1;
  if (n < CAPSULES.fromWave) return 0;
  return n === CAPSULES.fullShareWave ? 1 : CAPSULES.share;
}

/** Деталі ворога у вантаж; count — у тих самих одиницях, що й dropParts. */
export function addCargo(game: Game, count: number): void {
  const s = game.state;
  s.capsule.cargo += count * s.wave.partsMul * game.config.rules.partsMul;
}

/** Деталі з капсули: розлітаються навколо точки, лежать partsLife секунд. */
function spillParts(game: Game, x: number, y: number, n: number): number {
  const s = game.state;
  let left = n;
  for (let i = 0; i < s.pickups.length && left > 0; i++) {
    const p = s.pickups[i]!;
    if (p.alive) continue;
    const a = randRange(s.capsule.rng, 0, Math.PI * 2);
    const r = randRange(s.capsule.rng, 0.3, 1) * CAPSULES.scatter;
    p.alive = true;
    p.x = p.px = x + dcos(a) * r;
    p.y = p.py = y + dsin(a) * r;
    p.vx = p.vy = 0;
    p.value = 1;
    p.life = secToTicks(CAPSULES.partsLife);
    p.magnet = -1;
    p.capsule = true;
    left--;
  }
  return n - left;
}

export function updateCapsules(game: Game): void {
  const s = game.state;
  const c = s.capsule;
  const w = s.wave;
  if (w.phase !== 'active') return;
  const core = isCoreWave(game);

  // Ремонтна капсула лежить, доки її не підбере хтось із бійців.
  if (c.repair > 0) {
    c.repair--;
    let best = -1;
    let bestD = CAPSULES.grab * CAPSULES.grab;
    for (const p of s.players) {
      if (p.down) continue;
      const d = sq(p.x - c.x) + sq(p.y - c.y);
      if (d <= bestD) {
        bestD = d;
        best = p.slot;
      }
    }
    if (best >= 0) {
      const r2 = CAPSULES.repair.radius * CAPSULES.repair.radius;
      for (const p of s.players) {
        if (p.down) continue;
        const heal =
          p.slot === best
            ? CAPSULES.repair.heal
            : sq(p.x - c.x) + sq(p.y - c.y) <= r2
              ? CAPSULES.repair.healNear
              : 0;
        if (heal <= 0) continue;
        p.hp = Math.min(p.maxHp, p.hp + heal);
        emit(game.events, 'heal', p.x, p.y, 0, 0, p.slot, best, heal);
      }
      c.repair = 0;
    }
  }

  if (c.warn > 0) {
    if (--c.warn > 0) return;
    c.landed++;
    if (c.kind === 1) {
      c.repair = secToTicks(CAPSULES.partsLife);
      emit(game.events, 'capsuleLand', c.x, c.y, 0, 0, 0, 1);
      return;
    }
    const n = Math.floor(c.cargo);
    c.cargo -= spillParts(game, c.x, c.y, n);
    emit(game.events, 'capsuleLand', c.x, c.y, 0, 0, 0, 0, n);
    return;
  }

  if (w.timer < c.next) return;
  if (core) {
    c.next = w.timer + secToTicks(CAPSULES.repair.every);
    if (c.repair > 0) return;
    launch(game, 1);
    return;
  }
  c.next = w.timer + secToTicks(CAPSULES.every);
  if (c.cargo >= CAPSULES.minCargo) launch(game, 0);
}

function launch(game: Game, kind: number): void {
  const c = game.state.capsule;
  const pts = CAPSULES.points[game.config.map.id] ?? CAPSULES.points.station;
  const [x, y] = pts[randInt(c.rng, 0, pts.length - 1)]!;
  c.x = x;
  c.y = y;
  c.kind = kind;
  c.warn = c.warnTotal;
  emit(game.events, 'capsuleWarn', x, y, 0, 0, 0, kind);
}

/** Непідібрана деталь із капсули повертається у вантаж (R161). */
export function returnToCargo(game: Game, value: number): void {
  game.state.capsule.cargo += value;
}

/**
 * Кінець хвилі (R162): капсула в польоті не падає; залишок вантажу приходить «пилососом» із
 * множником unclaimedMul, у хвилі-передиху — без втрат. Наступна хвиля починає з нуля.
 */
export function capsulesWaveEnd(game: Game): void {
  const s = game.state;
  const c = s.capsule;
  const full = s.wave.index + 1 === CAPSULES.fullShareWave;
  const n = Math.floor(c.cargo * (full ? 1 : CAPSULES.unclaimedMul));
  spillParts(game, 0, 0, n);
  // Деталі з цієї роздачі вантажем не повертаються: пилосос забере всі.
  c.cargo = 0;
  c.warn = 0;
  c.repair = 0;
  c.next = secToTicks(CAPSULES.firstAt);
}
