import { isArmored } from '../config/classes';
import { MOD } from '../config/modules';
import { hasMod } from './modules';
import { PICKUPS } from '../config/waves';
import { resolveCircle } from '../collision/world';
import { emit } from '../events';
import { DT, secToTicks, dcos, dsin, sq } from '../math';
import { randRange } from '../rng';
import type { Game } from '../state';
import { returnToCargo } from './capsules';

export function dropParts(game: Game, x: number, y: number, count: number): void {
  const s = game.state;
  const total = count * s.wave.partsMul * game.config.rules.partsMul;
  // Дробовий залишок (рій, множники) накопичується й не губиться.
  s.partsCarry += total;
  let n = Math.floor(s.partsCarry);
  s.partsCarry -= n;
  for (let i = 0; i < s.pickups.length && n > 0; i++) {
    const p = s.pickups[i]!;
    if (p.alive) continue;
    const a = randRange(s.rng, 0, Math.PI * 2);
    const sp = randRange(s.rng, 0.4, 1) * PICKUPS.scatter;
    p.alive = true;
    p.x = p.px = x;
    p.y = p.py = y;
    p.vx = dcos(a) * sp;
    p.vy = dsin(a) * sp;
    p.value = 1;
    p.life = secToTicks(PICKUPS.life);
    p.magnet = -1;
    p.capsule = false;
    n--;
  }
}

/** Малюк деталей не збирає й не отримує частку — хіба що грають самі Малюки. */
function collects(game: Game, p: { classId: Parameters<typeof isArmored>[0] }): boolean {
  return !isArmored(p.classId) || game.state.players.every((o) => isArmored(o.classId));
}

export function updatePickups(game: Game): void {
  const s = game.state;
  const cfg = game.config.player;
  const grab2 = cfg.pickupRadius * cfg.pickupRadius;
  const lock2 = grab2 * cfg.pickupLockMul * cfg.pickupLockMul;
  const magnet2 = MOD.magnet.radius * MOD.magnet.radius;
  for (const p of s.pickups) {
    if (!p.alive) continue;
    p.px = p.x;
    p.py = p.y;
    if (--p.life <= 0) {
      p.alive = false;
      if (p.capsule && s.wave.phase === 'active') returnToCargo(game, p.value);
      continue;
    }
    // Магніт тримає одного гравця, доки той поруч: без перетягування між двома.
    // Під час «пилососа» після хвилі радіус необмежений.
    const vacuum = s.wave.phase === 'vacuum';
    const held = p.magnet >= 0 ? s.players[p.magnet] : undefined;
    const lock =
      held && held.mods.length > 0 && hasMod(held, 'M_MAGNET')
        ? magnet2 * cfg.pickupLockMul * cfg.pickupLockMul
        : lock2;
    if (!held || held.down || (!vacuum && sq(held.x - p.x) + sq(held.y - p.y) > lock)) {
      p.magnet = -1;
      let bestD = Infinity;
      for (const pl of s.players) {
        if (pl.down || !collects(game, pl)) continue;
        const d = sq(pl.x - p.x) + sq(pl.y - p.y);
        // Магніт (2-05) тягне деталі здалеку.
        const reach = pl.mods.length > 0 && hasMod(pl, 'M_MAGNET') ? magnet2 : grab2;
        if (d < bestD && (vacuum || d < reach)) {
          bestD = d;
          p.magnet = pl.slot;
        }
      }
    }
    if (p.magnet >= 0) {
      const pl = s.players[p.magnet]!;
      const dx = pl.x - p.x;
      const dy = pl.y - p.y;
      // Нульова відстань — теж торкання (а не «1 м» через захист від ділення на нуль).
      const dist = Math.sqrt(dx * dx + dy * dy);
      const d = dist || 1;
      if (dist <= cfg.pickupTouch) {
        collect(game, p.magnet, p.value, p.x, p.y);
        p.alive = false;
        continue;
      }
      const sp = vacuum ? cfg.pickupMagnetSpeed * 1.6 : cfg.pickupMagnetSpeed;
      p.vx = (dx / d) * sp;
      p.vy = (dy / d) * sp;
    } else {
      p.vx *= 0.9;
      p.vy *= 0.9;
    }
    // Під час «пилососа» деталі летять до гравця над перешкодами: інакше застрягли б за бортиком.
    if (vacuum) {
      p.x += p.vx * DT;
      p.y += p.vy * DT;
      continue;
    }
    const r = resolveCircle(game.world, p.x + p.vx * DT, p.y + p.vy * DT, 0.2);
    p.x = r.x;
    p.y = r.y;
  }
}

function collect(game: Game, slot: number, value: number, x: number, y: number): void {
  const s = game.state;
  let alive = 0;
  for (const p of s.players) if (!p.down && collects(game, p)) alive++;
  const shared = alive > 1 ? value * PICKUPS.sharedFraction : 0;
  const picker = s.players[slot]!;
  picker.parts += value - shared;
  picker.stats.partsCollected += value;
  if (shared > 0)
    for (const p of s.players) if (!p.down && collects(game, p)) p.parts += shared / alive;
  emit(game.events, 'pickup', x, y, 0, 0, slot, 0, value);
}
