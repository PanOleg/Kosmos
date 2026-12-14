import { TEAM_ENEMY, TEAM_PLAYER, type Projectile } from '../entities/projectile';
import { raycast } from '../collision/world';
import { emit } from '../events';
import { DT, TICKS_PER_SEC, sq, dcos, dsin } from '../math';
import { randRange } from '../rng';
import type { Game } from '../state';
import { damageEnemy, damagePlayer } from './damage';
import { ABILITIES, type ArcDef } from '../config/classes';
import { hasLineOfSight } from '../collision/world';
import { weaponDamageMul } from './upgrades';
import { isHigh, outOfReach, type Enemy } from '../entities/enemy';
import { AIR_COVER_HEIGHT, KAMIKAZE, SHELL, SPIDER, TURRET } from '../config/enemies';
import { SPIDER_FLIGHT } from '../ai/spider';
import { MOD } from '../config/modules';
import { blast, breakAim, chill, cleanDodge, hasMod, shotMul } from './modules';
import type { Player } from '../entities/player';

/**
 * Множник шкоди залежно від того, куди влучили (kx, ky — напрям руху кулі/дуги):
 * Камікадзе в лоб — 0 (п. 29), Панцир ззаду — ×3 (п. 31), Павук у польоті — ×2 (п. 32).
 */
export function hitMultiplier(e: Enemy, kx: number, ky: number, backstab = false): number {
  const along = kx * e.fx + ky * e.fy;
  // Модуль «Обхід» (2-05): Панцир і турель ззаду ×4, будь-хто інший у спину +20 %.
  const back = backstab ? MOD.backstab.otherMul : 1;
  if (e.type === 'kamikaze') {
    if (e.stun === 0 && along < -KAMIKAZE.frontCos) return 0;
    return along > SHELL.backCos ? back : 1;
  }
  // Куля летить у той самий бік, куди він дивиться, — значить, у спину.
  if (e.type === 'shell')
    return along > SHELL.backCos ? (backstab ? MOD.backstab.armoredMul : SHELL.backMul) : 1;
  if (e.type === 'turret')
    return along > TURRET.backCos ? (backstab ? MOD.backstab.armoredMul : TURRET.backMul) : 1;
  if (e.type === 'spider' && e.ai === SPIDER_FLIGHT) return SPIDER.flightMul;
  return along > SHELL.backCos ? back : 1;
}

/** Після влучання кулі гравця: Придушення, Транквілізатор, Розрив, Рикошет. */
function afterHit(game: Game, p: Player, b: Projectile, e: Enemy, index: number): void {
  if (e.alive && e.type !== 'foreman' && p.abilityT > 0 && p.classId === 'assault')
    if (hasMod(p, 'A_SUPPRESS')) chill(e, MOD.suppress.slow, MOD.suppress.duration);
  if (b.tranq && e.alive) {
    chill(e, MOD.tranq.slow, MOD.tranq.duration);
    breakAim(e);
  }
  if (b.burst) blast(game, b.x, b.y, MOD.burst.radius, MOD.burst.damage, 0, p.slot);
  if (b.bounce && !e.alive) ricochet(game, p, b, index);
}

/** Куля, що вбила, відскакує в найближчого в межах 4 м. */
function ricochet(game: Game, p: Player, b: Projectile, from: number): void {
  const s = game.state;
  const src = s.enemies[from]!;
  let best = -1;
  let bestD = sq(MOD.ricochet.range);
  for (let i = 0; i < s.enemies.length; i++) {
    const o = s.enemies[i]!;
    if (!o.alive || i === from || outOfReach(o)) continue;
    const d2 = sq(o.x - src.x) + sq(o.y - src.y);
    if (d2 < bestD && hasLineOfSight(game.world, src.x, src.y, o.x, o.y)) {
      bestD = d2;
      best = i;
    }
  }
  if (best < 0) return;
  const t = s.enemies[best]!;
  const l = Math.sqrt(bestD) || 1;
  const nb = spawnProjectile(
    game,
    TEAM_PLAYER,
    p.slot,
    src.x,
    src.y,
    (t.x - src.x) / l,
    (t.y - src.y) / l,
    Math.sqrt(b.vx * b.vx + b.vy * b.vy),
    MOD.ricochet.range + 1,
    b.damage * MOD.ricochet.damageMul,
    b.knockback,
    b.radius,
    isHigh(t),
  );
  if (nb) nb.skip = from;
}

const arcHit = new Int32Array(8);

/**
 * Електродуга Техніка: миттєво б'є ціль і перескакує на найближчих досяжних сусідів (без повторів),
 * кожен стрибок слабший. Події 'arc' — відрізки для рендеру блискавки.
 */
function fireArc(
  game: Game,
  slot: number,
  first: number,
  damage: number,
  knock: number,
  arc: ArcDef,
): void {
  const s = game.state;
  const h = game.hash;
  const p = s.players[slot]!;
  let fromX = p.x + p.fx * 0.7;
  let fromY = p.y + p.fy * 0.7;
  let cur = first;
  let dmg = damage;
  let n = 0;
  const r2 = arc.jumpRange * arc.jumpRange;
  // Розгалуження: ще один стрибок дуги.
  const jumps = arc.jumps + (hasMod(p, 'T_FORK') ? MOD.fork.extraJumps : 0);
  const backstab = hasMod(p, 'M_BACKSTAB');
  for (let jump = 0; jump <= jumps && cur >= 0; jump++) {
    const e = s.enemies[cur]!;
    arcHit[n++] = cur;
    emit(game.events, 'arc', fromX, fromY, e.x, e.y, slot, jump);
    const dx = e.x - fromX;
    const dy = e.y - fromY;
    const l = Math.sqrt(dx * dx + dy * dy) || 1;
    const ex = e.x;
    const ey = e.y;
    const mul = hitMultiplier(e, dx / l, dy / l, backstab);
    // Модулі стрільця — лише для першої цілі дуги.
    const own = jump === 0 ? shotMul(p, e, cur) : 1;
    if (mul === 0) emit(game.events, 'armor', e.x, e.y, -dx / l, -dy / l, cur);
    else damageEnemy(game, e, cur, dmg * mul * own, dx / l, dy / l, knock, slot, mul > 1);
    fromX = ex;
    fromY = ey;
    dmg *= arc.falloff;
    // Наступна ціль — найближча неуражена в радіусі стрибка з прямою видимістю.
    let best = -1;
    let bestD = r2;
    const x0 = Math.max(0, Math.floor((ex - arc.jumpRange + h.half) / h.cell));
    const x1 = Math.min(h.n - 1, Math.floor((ex + arc.jumpRange + h.half) / h.cell));
    const y0 = Math.max(0, Math.floor((ey - arc.jumpRange + h.half) / h.cell));
    const y1 = Math.min(h.n - 1, Math.floor((ey + arc.jumpRange + h.half) / h.cell));
    for (let gy = y0; gy <= y1; gy++)
      for (let gx = x0; gx <= x1; gx++)
        for (let j = h.head[gy * h.n + gx]!; j >= 0; j = h.next[j]!) {
          const o = s.enemies[j]!;
          // Павук на стіні чи контейнері недосяжний і для дуги (DECISIONS.md, п. 32).
          if (!o.alive || outOfReach(o)) continue;
          let seen = false;
          for (let k = 0; k < n; k++) if (arcHit[k] === j) seen = true;
          if (seen) continue;
          const d2 = sq(o.x - ex) + sq(o.y - ey);
          if (d2 < bestD && hasLineOfSight(game.world, ex, ey, o.x, o.y)) {
            bestD = d2;
            best = j;
          }
        }
    cur = best;
  }
  emit(game.events, 'shot', p.x + p.fx * 0.7, p.y + p.fy * 0.7, p.fx, p.fy, slot, 1, 1);
}

export function spawnProjectile(
  game: Game,
  team: number,
  owner: number,
  x: number,
  y: number,
  dx: number,
  dy: number,
  speed: number,
  range: number,
  damage: number,
  knockback: number,
  radius: number,
  air = false,
): Projectile | null {
  const pool = game.state.projectiles;
  for (let i = 0; i < pool.length; i++) {
    const b = pool[i]!;
    if (b.alive) continue;
    b.alive = true;
    b.team = team;
    b.owner = owner;
    b.x = b.px = x;
    b.y = b.py = y;
    b.vx = dx * speed;
    b.vy = dy * speed;
    b.life = Math.ceil((range / speed) * TICKS_PER_SEC);
    b.damage = damage;
    b.knockback = knockback;
    b.radius = radius;
    b.air = air;
    b.pierce = false;
    b.skip = -1;
    b.burst = false;
    b.bounce = false;
    b.tranq = false;
    return b;
  }
  return null;
}

/** Автоматична стрільба по цілі автоприцілу з упередженням на швидкість цілі. */
export function updatePlayerFire(game: Game): void {
  const s = game.state;
  for (const p of s.players) {
    if (p.fireCd > 0) p.fireCd -= 1;
    if (p.down || p.target < 0 || p.dashT > 0) continue;
    const e = s.enemies[p.target]!;
    const w = game.config.classes[p.classId].weapon;
    let dx = e.x - p.x;
    let dy = e.y - p.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    const t = d / w.projectileSpeed;
    dx += e.vx * t;
    dy += e.vy * t;
    const l = Math.sqrt(dx * dx + dy * dy) || 1;
    dx /= l;
    dy /= l;
    p.fx = dx;
    p.fy = dy;
    // Перегрів після перевантаження: ціль тримаємо, але не стріляємо.
    if (p.fireCd > 0 || p.overheatT > 0) continue;
    const overload = p.classId === 'assault' && p.abilityT > 0 ? ABILITIES.overload.rateMul : 1;
    p.fireCd += TICKS_PER_SEC / (w.rate * overload);
    const arc = game.config.classes[p.classId].arc;
    if (arc) {
      fireArc(game, p.slot, p.target, w.damage * weaponDamageMul(p), w.knockback, arc);
      continue;
    }
    const muzzle = 0.7;
    const ox = p.x + dx * muzzle;
    const oy = p.y + dy * muzzle;
    // Модулі зброї (2-05): Куля й Віяло Інженера міняють дріб; лічильник пострілів.
    let pellets = w.pellets;
    let damage = w.damage;
    let spread = w.spread;
    let range = w.range;
    let knock = w.knockback;
    let burst = false;
    let tranq = false;
    let pierce = false;
    let bounce = false;
    if (p.mods.length > 0) {
      if (hasMod(p, 'E_SLUG')) {
        pellets = MOD.slug.pellets;
        damage = MOD.slug.damage;
        spread = (MOD.slug.spreadDeg * Math.PI) / 180;
        range = MOD.slug.range;
      } else if (hasMod(p, 'E_WIDE')) {
        pellets = MOD.wide.pellets;
        damage = MOD.wide.damage;
        spread = (MOD.wide.spreadDeg * Math.PI) / 180;
        knock = MOD.wide.knockback;
      }
      p.ms.shots++;
      burst = hasMod(p, 'A_BURST') && p.ms.shots % MOD.burst.every === 0;
      tranq = hasMod(p, 'D_TRANQ') && p.ms.shots % MOD.tranq.every === 0;
      pierce = hasMod(p, 'M_PIERCE');
      bounce = hasMod(p, 'M_RICOCHET');
    }
    for (let k = 0; k < pellets; k++) {
      const a =
        pellets > 1
          ? -spread / 2 + (spread * (k + randRange(s.rng, 0.2, 0.8))) / pellets
          : randRange(s.rng, -spread / 2, spread / 2);
      const c = dcos(a);
      const sn = dsin(a);
      const b = spawnProjectile(
        game,
        TEAM_PLAYER,
        p.slot,
        ox,
        oy,
        dx * c - dy * sn,
        dx * sn + dy * c,
        w.projectileSpeed,
        range * 1.1,
        damage * weaponDamageMul(p),
        knock,
        0.12,
        isHigh(e),
      );
      if (b) {
        b.pierce = pierce;
        b.bounce = bounce;
        b.burst = burst && k === 0;
        b.tranq = tranq && k === 0;
      }
    }
    emit(game.events, 'shot', ox, oy, dx, dy, p.slot, 0, pellets);
  }
}

/** t ∈ [0,1] уздовж відрізка a→b до першого торкання кола (cx, cy, r), або 2 якщо мимо. */
function segCircle(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  r: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const fx = ax - cx;
  const fy = ay - cy;
  const c = fx * fx + fy * fy - r * r;
  if (c <= 0) return 0;
  const a = dx * dx + dy * dy;
  if (a < 1e-12) return 2;
  const b = 2 * (fx * dx + fy * dy);
  const disc = b * b - 4 * a * c;
  if (disc < 0) return 2;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : 2;
}

export function updateProjectiles(game: Game): void {
  const s = game.state;
  const h = game.hash;
  for (let i = 0; i < s.projectiles.length; i++) {
    const b = s.projectiles[i]!;
    if (!b.alive) continue;
    b.px = b.x;
    b.py = b.y;
    const nx = b.x + b.vx * DT;
    const ny = b.y + b.vy * DT;
    const wallT = raycast(game.world, b.x, b.y, nx, ny, true, b.air ? AIR_COVER_HEIGHT : 0);
    let hitT = wallT;
    let hitIdx = -1;

    if (b.team === TEAM_PLAYER) {
      const x0 = Math.max(0, Math.floor((Math.min(b.x, nx) - 1 + h.half) / h.cell));
      const x1 = Math.min(h.n - 1, Math.floor((Math.max(b.x, nx) + 1 + h.half) / h.cell));
      const y0 = Math.max(0, Math.floor((Math.min(b.y, ny) - 1 + h.half) / h.cell));
      const y1 = Math.min(h.n - 1, Math.floor((Math.max(b.y, ny) + 1 + h.half) / h.cell));
      for (let gy = y0; gy <= y1; gy++)
        for (let gx = x0; gx <= x1; gx++)
          for (let j = h.head[gy * h.n + gx]!; j >= 0; j = h.next[j]!) {
            const e = s.enemies[j]!;
            // Куля по дрону летить над наземними, куля по наземному — під дронами.
            if (!e.alive || isHigh(e) !== b.air || outOfReach(e) || j === b.skip) continue;
            const t = segCircle(b.x, b.y, nx, ny, e.x, e.y, e.radius + b.radius);
            if (t < hitT) {
              hitT = t;
              hitIdx = j;
            }
          }
      // Ядро завбільшки з кілька клітинок сітки: центр далеко від кулі — перевіряємо окремо.
      const bi = s.boss.index;
      if (bi >= 0 && !b.air && bi !== b.skip) {
        const c = s.enemies[bi]!;
        if (c.alive) {
          const t = segCircle(b.x, b.y, nx, ny, c.x, c.y, c.radius + b.radius);
          if (t < hitT) {
            hitT = t;
            hitIdx = bi;
          }
        }
      }
    } else {
      for (const p of s.players) {
        if (p.down) continue;
        const t = segCircle(b.x, b.y, nx, ny, p.x, p.y, game.config.player.radius + b.radius);
        if (t < hitT) {
          hitT = t;
          hitIdx = p.slot;
        }
      }
    }

    if (hitT < 1) {
      b.x = b.x + (nx - b.x) * hitT;
      b.y = b.y + (ny - b.y) * hitT;
      b.alive = false;
      const sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy) || 1;
      const kx = b.vx / sp;
      const ky = b.vy / sp;
      if (hitIdx >= 0 && b.team === TEAM_PLAYER) {
        const e = s.enemies[hitIdx]!;
        const owner = s.players[b.owner];
        const mods = !!owner && owner.mods.length > 0;
        const mul = hitMultiplier(e, kx, ky, mods && hasMod(owner, 'M_BACKSTAB'));
        if (mul === 0) emit(game.events, 'armor', b.x, b.y, -kx, -ky, hitIdx);
        else {
          const own = mods ? shotMul(owner, e, hitIdx) : 1;
          damageEnemy(game, e, hitIdx, b.damage * mul * own, kx, ky, b.knockback, b.owner, mul > 1);
          if (mods) afterHit(game, owner, b, e, hitIdx);
        }
        // Пробій: куля летить далі й б'є ще одного з половиною шкоди.
        if (b.pierce && mul !== 0) {
          b.pierce = false;
          b.bounce = false;
          b.burst = false;
          b.tranq = false;
          b.damage *= MOD.pierce.damageMul;
          b.skip = hitIdx;
          b.alive = true;
        }
      } else if (hitIdx >= 0 && b.team === TEAM_ENEMY) {
        const p = s.players[hitIdx]!;
        // Ривок «пропускає» кулю крізь себе — невразливість, а не промах.
        if (p.invuln > 0) {
          if (p.mods.length > 0) cleanDodge(game, p);
          b.alive = true;
          b.x = nx;
          b.y = ny;
        } else damagePlayer(game, p, b.damage, b.px, b.py);
      } else {
        emit(game.events, 'impact', b.x, b.y, kx, ky, b.team);
      }
      continue;
    }
    b.x = nx;
    b.y = ny;
    if (--b.life <= 0) b.alive = false;
  }
}
