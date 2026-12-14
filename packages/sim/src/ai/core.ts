import { fighterCount, isArmored } from '../config/classes';
import { CORE, SWARM, TURRET } from '../config/enemies';
import { CORE_WEAK } from '../config/coreWeak';
import { swarmCount } from '../config/difficulty';
import { PLAYER_COUNT_MUL } from '../config/waves';
import { hasLineOfSight, resolveCircle } from '../collision/world';
import type { CorePhase1 } from '../config/map';
import type { Enemy } from '../entities/enemy';
import type { Player } from '../entities/player';
import { TEAM_ENEMY } from '../entities/projectile';
import { emit } from '../events';
import { DT, secToTicks, dcos, dsin, sq, dhypot, datan2 } from '../math';
import { randInt, randRange } from '../rng';
import type { Game } from '../state';
import { spawnProjectile } from '../systems/combat';
import { damagePlayer, knockDown, killEnemy } from '../systems/damage';
import { SWARM_GROUPS } from './swarm';
import { spawnAdd, steer } from '../systems/enemies';
import { launchRocket } from './shell';

/** Атаки третьої фази по колу (BALANCE.md): ракета → лазер → Рій → кран. */
export const CORE_ROCKETS = 0;
export const CORE_LASER = 1;
export const CORE_SWARM = 2;
export const CORE_CRANE = 3;

/** Скільки Скаутів другої фази може жити водночас (на одного бійця; росте з командою). */
export const CORE_SCOUT_CAP = 12;

/**
 * Ядро станції (DECISIONS.md, п. 41): нерухоме тіло на реакторі, три фази по CORE.hp.
 * Фаза 1 — темрява, турелі зі стін, лазерна сітка. Фаза 2 — шлюзи тягнуть гравців у космос,
 * ракети й Скаути. Фаза 3 — робот чергує атаки попередніх ворогів з паузою 2 с.
 */
export function initCore(game: Game, index: number): void {
  const b = game.state.boss;
  const e = game.state.enemies[index]!;
  e.fx = 0;
  e.fy = -1;
  b.index = index;
  enterPhase(game, 1);
}

function aliveTargets(game: Game): Player[] {
  const up = game.state.players.filter((p) => !p.down);
  // Малюка в непробивній броні бос вибирає, лише коли більше нікого немає.
  const fighters = up.filter((p) => !isArmored(p.classId));
  return fighters.length ? fighters : up;
}

function pick(game: Game): Player | undefined {
  const ps = aliveTargets(game);
  return ps.length ? ps[randInt(game.state.rng, 0, ps.length - 1)] : undefined;
}

function enterPhase(game: Game, phase: number): void {
  const b = game.state.boss;
  b.phase = phase;
  b.grid = 0;
  b.gridT = 0;
  b.airlock = -1;
  b.airlockState = 0;
  b.airlockT = 0;
  b.rocketT = 0;
  b.scoutT = 0;
  b.attack = 0;
  b.attackState = 0;
  b.attackT = 0;
  b.overload = false;
  b.burnT = 0;
  b.console = false;
  b.consoleT = 0;
  b.consoleUsed = false;
  b.weakT = 0;
  b.weakMul = 1;
  b.weakBack = false;
  b.gazeDir = 1;
  b.gazeTurn = 0;
  b.drift = 0;
  for (let i = 0; i < b.gazeHit.length; i++) b.gazeHit[i] = 0;
  const e = game.state.enemies[b.index]!;
  if (phase === 1) spawnWallTurrets(game);
  emit(game.events, 'bossPhase', e.x, e.y, 0, 0, b.index, phase);
}

/** Турелі «виїжджають зі стін»: рівномірно по колу біля зовнішньої стіни, на вільних місцях. */
function spawnWallTurrets(game: Game): void {
  const n = CORE.wallTurrets;
  for (let k = 0; k < n; k++) {
    const base = (k / n) * Math.PI * 2 + Math.PI / n;
    for (let tryN = 0; tryN < 8; tryN++) {
      const a = base + (tryN % 2 ? 1 : -1) * Math.ceil(tryN / 2) * 0.08;
      const r = CORE.wallTurretR - Math.floor(tryN / 4) * 2;
      const x = dcos(a) * r;
      const y = dsin(a) * r;
      const c = resolveCircle(game.world, x, y, TURRET.radius + 0.3);
      if (sq(c.x - x) + sq(c.y - y) > 0.01) continue;
      const i = spawnAdd(game, 'turret', x, y);
      if (i >= 0) {
        const t = game.state.enemies[i]!;
        t.fx = -dcos(a);
        t.fy = -dsin(a);
      }
      break;
    }
  }
}

/**
 * Удар, що мав би вбити Ядро: на 1–2 фазі воно переходить у наступну з повним запасом.
 * true — шкоду поглинуто переходом.
 */
export function corePhaseDown(game: Game, e: Enemy, index: number): boolean {
  const b = game.state.boss;
  if (b.phase >= 3) return false;
  e.hp = e.maxHp;
  b.transition = secToTicks(CORE.transition);
  // Турелі першої фази вибухають разом зі світлом, що повертається (деталі за них — гравцям).
  if (b.phase === 1)
    for (let i = 0; i < game.state.enemies.length; i++) {
      const t = game.state.enemies[i]!;
      if (t.alive && t.type === 'turret') killEnemy(game, t, i, -1);
    }
  enterPhase(game, b.phase + 1);
  void index;
  return true;
}

/** Смерть Ядра: станція затихає — решта ворогів падає без деталей. */
export function onCoreKilled(game: Game): void {
  const s = game.state;
  s.boss.phase = 0;
  s.boss.index = -1;
  s.boss.airlock = -1;
  s.boss.airlockState = 0;
  s.boss.grid = 0;
  s.boss.drift = 0;
  for (let i = 0; i < s.enemies.length; i++) {
    const o = s.enemies[i]!;
    if (!o.alive) continue;
    o.alive = false;
    o.hp = 0;
    s.enemiesAlive--;
    emit(game.events, 'kill', o.x, o.y, 0, 0, i, -1, 0);
  }
  for (const p of s.players) p.target = -1;
}

export function updateCore(game: Game, e: Enemy, index: number): void {
  const b = game.state.boss;
  steer.x = 0;
  steer.y = 0;
  e.vx = 0;
  e.vy = 0;
  e.stun = 0;
  const tp = e.target >= 0 ? game.state.players[e.target] : undefined;
  if (tp && !tp.down) {
    const d = dhypot(tp.x - e.x, tp.y - e.y) || 1;
    e.fx = (tp.x - e.x) / d;
    e.fy = (tp.y - e.y) / d;
  }
  if (b.transition > 0) {
    b.transition--;
    return;
  }
  updateWeakSpots(game, e);
  if (b.phase === 1) phase1(game, e, index);
  else if (b.phase === 2) phase2(game, e, index);
  else if (b.phase === 3) {
    // Крани застрягли (вікно спини): бос не атакує (R154).
    if (b.weakT > 0 && b.weakBack) return;
    phase3(game, e, index);
  }
}

/** Відстань від точки до найближчого променя сітки. */
export function gridDistance(b: Game['state']['boss'], x: number, y: number): number {
  const d = x * dcos(b.gridAngle) + y * dsin(b.gridAngle) - b.gridOffset;
  const sp = CORE.gridSpacing;
  const m = ((d % sp) + sp) % sp;
  return Math.min(m, sp - m);
}

/**
 * Звір (ліс): замість лазерної сітки — серія ударів лапами. Зона під гравцем підсвічується
 * pawWarn секунд, потім удар; одразу за ним — ще один по іншому гравцеві (pawCombo разів).
 * Стан зони — той самий, що в крана третьої фази (attack/attackState/tx/ty): екран малює,
 * а боти ухиляються тим самим кодом.
 */
function pawPhase(game: Game, e: Enemy, index: number): void {
  const b = game.state.boss;
  const aggr = game.config.mods.aggression;
  b.attackT++;
  if (b.attackState === 0) {
    // scoutT — скільки ударів серії вже було; між серіями — пауза pawEvery.
    const wait = b.scoutT > 0 ? 0.35 : CORE.pawEvery / aggr;
    if (b.attackT < secToTicks(wait)) return;
    const p = pick(game);
    if (!p) return;
    b.attack = CORE_CRANE;
    b.attackState = 1;
    b.attackT = 0;
    b.tx = p.x;
    b.ty = p.y;
    emit(game.events, 'craneWarn', p.x, p.y, 0, 0, index, 1, CORE.pawWarn);
    return;
  }
  if (b.attackT < secToTicks(CORE.pawWarn)) return;
  const r2 = CORE.pawRadius * CORE.pawRadius;
  for (const o of game.state.players)
    if (!o.down && sq(o.x - b.tx) + sq(o.y - b.ty) <= r2)
      damagePlayer(game, o, CORE.pawDamage * game.config.mods.enemyDamage, b.tx, b.ty);
  emit(game.events, 'craneHit', b.tx, b.ty, 0, 0, index, 1, CORE.pawRadius);
  b.attackState = 0;
  b.attackT = 0;
  b.scoutT = b.scoutT + 1 >= CORE.pawCombo ? 0 : b.scoutT + 1;
  void e;
}

/** Радіус і тривалість попередження зони удару Ядра: лапа першої фази або кран третьої. */
export function coreZone(b: Game['state']['boss']): { radius: number; warn: number } {
  return b.phase === 1
    ? { radius: CORE.pawRadius, warn: CORE.pawWarn }
    : { radius: CORE.craneRadius, warn: CORE.craneWarn };
}

/** Яка перша фаза в цієї карти (R218). */
export function corePhase1Of(game: Game): CorePhase1 {
  return game.config.map.corePhase1 ?? 'grid';
}

/** Чи бачить стовп боса точку: перешкоди від gazeCover м заввишки дають тінь (R218). */
function exposed(game: Game, e: Enemy, x: number, y: number): boolean {
  // Промінь виходить із краю тіла: сам стовп реактора тіні не дає.
  const d = dhypot(x - e.x, y - e.y);
  if (d <= e.radius) return true;
  const k = e.radius / d;
  return hasLineOfSight(game.world, e.x + (x - e.x) * k, e.y + (y - e.y) * k, x, y, CORE.gazeCover);
}

/** Чи накриває промінь «Погляду» точку (обидва промені — одна пряма через центр). */
export function inGaze(
  b: Game['state']['boss'],
  cx: number,
  cy: number,
  x: number,
  y: number,
): boolean {
  const dx = x - cx;
  const dy = y - cy;
  const c = dcos(b.gridAngle);
  const s = dsin(b.gridAngle);
  const along = dx * c + dy * s;
  const perp = -dx * s + dy * c;
  return Math.abs(perp) <= CORE.gazeHalfWidth && Math.abs(along) <= CORE.gazeLength;
}

/** Чи в конусі «Подиху» точка (кут — gridAngle, вершина — центр боса). */
export function inBreath(
  b: Game['state']['boss'],
  cx: number,
  cy: number,
  x: number,
  y: number,
): boolean {
  const dx = x - cx;
  const dy = y - cy;
  const d = dhypot(dx, dy);
  if (d > CORE.breathLength || d < 0.01) return false;
  const cosHalf = dcos(((CORE.breathAngle / 2) * Math.PI) / 180);
  return (dx * dcos(b.gridAngle) + dy * dsin(b.gridAngle)) / d >= cosHalf;
}

/** Множник кроку в заметі «Подиху» (1 — замету немає або точка в тіні). */
export function breathSlowAt(game: Game, x: number, y: number): number {
  const b = game.state.boss;
  if (b.drift <= 0 || b.index < 0) return 1;
  const e = game.state.enemies[b.index]!;
  return inBreath(b, e.x, e.y, x, y) && exposed(game, e, x, y) ? CORE.breathMul : 1;
}

/**
 * Сфінкс, «Погляд»: grid 1 — нерухома лінія попередження gazeWarn с; grid 2 — промінь
 * обертається, після повного оберту — знову попередження й зворотний напрям.
 */
function gazePhase(game: Game, e: Enemy, index: number): void {
  const b = game.state.boss;
  b.gridT++;
  for (let i = 0; i < b.gazeHit.length; i++) if (b.gazeHit[i]! > 0) b.gazeHit[i]!--;
  if (b.grid === 0) {
    // Початок фази: промінь стає на випадковий кут.
    b.grid = 1;
    b.gridT = 0;
    b.gridAngle = randRange(game.state.rng, 0, Math.PI);
    b.gazeTurn = 0;
    emit(game.events, 'gridWarn', e.x, e.y, b.gazeDir, 0, index, 1, CORE.gazeWarn);
    return;
  }
  if (b.grid === 1) {
    if (b.gridT < secToTicks(CORE.gazeWarn)) return;
    b.grid = 2;
    b.gridT = 0;
    emit(game.events, 'gridFire', e.x, e.y, 0, 0, index, 1);
  }
  const w = ((CORE.gazeSpeed * Math.PI) / 180) * DT;
  b.gridAngle += b.gazeDir * w;
  b.gazeTurn += w;
  for (const p of game.state.players) {
    // Ривок невразливий: крізь промінь проходять, і відлік паузи шкоди не починається.
    if (p.down || p.invuln > 0 || (b.gazeHit[p.slot] ?? 0) > 0) continue;
    if (!inGaze(b, e.x, e.y, p.x, p.y) || !exposed(game, e, p.x, p.y)) continue;
    damagePlayer(game, p, CORE.gazeDamage * game.config.mods.enemyDamage, p.x, p.y);
    b.gazeHit[p.slot] = secToTicks(CORE.gazeHitEvery);
  }
  if (b.gazeTurn >= Math.PI * 2) {
    b.gazeDir = -b.gazeDir;
    b.gazeTurn = 0;
    b.grid = 1;
    b.gridT = 0;
    emit(game.events, 'gridWarn', e.x, e.y, b.gazeDir, 0, index, 1, CORE.gazeWarn);
  }
}

/** Єті, «Подих»: раз на breathEvery с конус у бік найбільшої купки; після удару — замет. */
function breathPhase(game: Game, e: Enemy, index: number): void {
  const b = game.state.boss;
  const aggr = game.config.mods.aggression;
  if (b.drift > 0) b.drift--;
  b.gridT++;
  if (b.grid === 0) {
    if (b.gridT < secToTicks(CORE.breathEvery / aggr)) return;
    const ps = aliveTargets(game);
    let best: Player | undefined;
    let bestN = -1;
    for (const p of ps) {
      let n = 0;
      for (const o of ps) if (sq(o.x - p.x) + sq(o.y - p.y) <= sq(CORE.breathCluster)) n++;
      if (n > bestN) {
        bestN = n;
        best = p;
      }
    }
    if (!best) return;
    b.grid = 1;
    b.gridT = 0;
    b.gridAngle = datan2(best.y - e.y, best.x - e.x);
    emit(game.events, 'gridWarn', e.x, e.y, 0, 0, index, 2, CORE.breathWarn);
    return;
  }
  if (b.gridT < secToTicks(CORE.breathWarn)) return;
  for (const p of game.state.players)
    if (!p.down && inBreath(b, e.x, e.y, p.x, p.y) && exposed(game, e, p.x, p.y))
      damagePlayer(game, p, CORE.breathDamage * game.config.mods.enemyDamage, e.x, e.y);
  b.drift = secToTicks(CORE.breathDrift);
  b.grid = 0;
  b.gridT = 0;
  emit(game.events, 'gridFire', e.x, e.y, 0, 0, index, 2);
}

function phase1(game: Game, e: Enemy, index: number): void {
  const kind = corePhase1Of(game);
  if (kind === 'paws') return pawPhase(game, e, index);
  if (kind === 'gaze') return gazePhase(game, e, index);
  if (kind === 'breath') return breathPhase(game, e, index);
  const b = game.state.boss;
  const aggr = game.config.mods.aggression;
  b.gridT++;
  if (b.grid === 0 && b.gridT >= secToTicks(CORE.gridEvery / aggr)) {
    b.grid = 1;
    b.gridT = 0;
    const angles = [0, Math.PI / 2, Math.PI / 4, (3 * Math.PI) / 4];
    b.gridAngle = angles[randInt(game.state.rng, 0, angles.length - 1)]!;
    b.gridOffset = randRange(game.state.rng, 0, CORE.gridSpacing);
    emit(game.events, 'gridWarn', e.x, e.y, 0, 0, index, 0, CORE.gridWarn);
  } else if (b.grid === 1 && b.gridT >= secToTicks(CORE.gridWarn)) {
    b.grid = 2;
    b.gridT = 0;
    for (const p of game.state.players)
      if (!p.down && gridDistance(b, p.x, p.y) <= CORE.gridHalfWidth)
        damagePlayer(game, p, CORE.gridDamage * game.config.mods.enemyDamage, p.x, p.y);
    emit(game.events, 'gridFire', e.x, e.y, 0, 0, index);
  } else if (b.grid === 2 && b.gridT >= secToTicks(CORE.gridFire)) {
    b.grid = 0;
    b.gridT = 0;
  }
}

function phase2(game: Game, e: Enemy, index: number): void {
  const b = game.state.boss;
  const s = game.state;
  const aggr = game.config.mods.aggression;
  const locks = game.config.map.airlocks;

  // Шлюз: закритий → попередження → відкритий (тягне) → закритий.
  b.airlockT++;
  const closed = CORE.airlockEvery - CORE.airlockOpen - CORE.airlockWarn;
  if (b.airlockState === 0 && b.airlockT >= secToTicks(closed)) {
    const prev = b.airlock;
    let next = randInt(s.rng, 0, locks.length - 1);
    if (next === prev) next = (next + 1) % locks.length;
    b.airlock = next;
    b.airlockState = 1;
    b.airlockT = 0;
    const a = locks[next]!;
    // Пульт шлюзу (R152): коло ближче до центру, від сирени до закриття.
    const al = dhypot(a.x, a.y) || 1;
    const inset = Math.max(0, al - CORE_WEAK.consoleInset) / al;
    b.console = true;
    b.consoleUsed = false;
    b.consoleT = 0;
    b.consoleX = a.x * inset;
    b.consoleY = a.y * inset;
    emit(
      game.events,
      'coreConsole',
      b.consoleX,
      b.consoleY,
      0,
      0,
      next,
      0,
      CORE_WEAK.consoleRadius,
    );
    emit(game.events, 'airlockWarn', a.x, a.y, 0, 0, next, 0, CORE.airlockWarn);
  } else if (b.airlockState === 1 && b.airlockT >= secToTicks(CORE.airlockWarn)) {
    b.airlockState = 2;
    b.airlockT = 0;
    const a = locks[b.airlock]!;
    emit(game.events, 'airlockOpen', a.x, a.y, 0, 0, b.airlock);
  } else if (b.airlockState === 2) {
    const a = locks[b.airlock]!;
    pullPlayers(game, a.x, a.y);
    if (b.airlockT >= secToTicks(CORE.airlockOpen)) {
      b.airlockState = 0;
      b.airlockT = 0;
      b.console = false;
      emit(game.events, 'airlockClose', a.x, a.y, 0, 0, b.airlock);
    }
  }

  if (++b.rocketT >= secToTicks(CORE.rocketEvery / aggr)) {
    b.rocketT = 0;
    const n = Math.max(1, Math.ceil(aliveTargets(game).length / 2));
    for (let k = 0; k < n; k++) {
      const p = pick(game);
      if (p) launchRocket(game, e.x, e.y, p.x, p.y, e.damage);
    }
    emit(game.events, 'enemyShot', e.x, e.y, e.fx, e.fy, index, 3);
  }

  if (++b.scoutT >= secToTicks(CORE.scoutEvery / aggr)) {
    b.scoutT = 0;
    // З шлюзу навпроти відкритого (або будь-якого, якщо всі закриті).
    const li =
      b.airlock >= 0 ? (b.airlock + 2) % locks.length : randInt(s.rng, 0, locks.length - 1);
    const a = locks[li]!;
    const l = dhypot(a.x, a.y) || 1;
    const mul = PLAYER_COUNT_MUL[Math.min(fighterCount(s.players), PLAYER_COUNT_MUL.length - 1)]!;
    const scale = mul * game.config.mods.enemyCount;
    // Стеля живих Скаутів: без неї затягнута фаза заповнювала весь пул ворогів.
    let alive = 0;
    for (const o of s.enemies) if (o.alive && o.type === 'scout') alive++;
    const room = Math.max(0, Math.round(CORE_SCOUT_CAP * scale) - alive);
    const count = Math.min(room, Math.max(1, Math.round(CORE.scoutCount * scale)));
    for (let k = 0; k < count; k++)
      spawnAdd(
        game,
        'scout',
        a.x - (a.x / l) * (1.5 + Math.floor(k / 3) * 1.2) + (-a.y / l) * ((k % 3) - 1) * 1.2,
        a.y - (a.y / l) * (1.5 + Math.floor(k / 3) * 1.2) + (a.x / l) * ((k % 3) - 1) * 1.2,
      );
  }
}

/** Відкритий шлюз тягне всіх, хто стоїть; хто дотягся до нього — падає біля шлюзу (п. 14). */
function pullPlayers(game: Game, ax: number, ay: number): void {
  const r = game.config.player.radius;
  for (const p of game.state.players) {
    if (p.down || isArmored(p.classId)) continue;
    const dx = ax - p.x;
    const dy = ay - p.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    if (d <= CORE.suckRadius) {
      knockDown(game, p);
      // Лежить біля шлюзу, усередині арени — напарник може підняти.
      const l = dhypot(ax, ay) || 1;
      const c = resolveCircle(game.world, ax - (ax / l) * 3, ay - (ay / l) * 3, r);
      p.x = p.px = c.x;
      p.y = p.py = c.y;
      emit(game.events, 'sucked', p.x, p.y, ax, ay, p.slot);
      continue;
    }
    const c = resolveCircle(
      game.world,
      p.x + (dx / d) * CORE.pull * DT,
      p.y + (dy / d) * CORE.pull * DT,
      r,
    );
    p.x = c.x;
    p.y = c.y;
  }
}

function phase3(game: Game, e: Enemy, index: number): void {
  const b = game.state.boss;
  const s = game.state;
  const aggr = game.config.mods.aggression;
  b.attackT++;
  if (b.attackState === 0) {
    if (b.attackT < secToTicks(CORE.attackPause / aggr)) return;
    b.attackT = 0;
    const p = pick(game);
    if (!p) return;
    switch (b.attack) {
      case CORE_ROCKETS:
        for (let k = 0; k < CORE.volley; k++) {
          const t = k === 0 ? p : (pick(game) ?? p);
          const a = randRange(s.rng, 0, Math.PI * 2);
          const off = k === 0 ? 0 : randRange(s.rng, 1.5, 3);
          launchRocket(game, e.x, e.y, t.x + dcos(a) * off, t.y + dsin(a) * off, e.damage);
        }
        emit(game.events, 'enemyShot', e.x, e.y, e.fx, e.fy, index, 3);
        b.attack = (b.attack + 1) % 4;
        return;
      case CORE_LASER:
        b.attackState = 1;
        e.target = p.slot;
        b.tx = p.x;
        b.ty = p.y;
        emit(game.events, 'enemyWindup', e.x, e.y, p.x, p.y, index, 5, CORE.laserAim);
        return;
      case CORE_SWARM: {
        let small = 0;
        for (const o of s.enemies) if (o.alive && o.type === 'swarm') small++;
        if (small < CORE.swarmCap) {
          const v = game.config.map.vents[randInt(s.rng, 0, game.config.map.vents.length - 1)]!;
          const group = s.wave.groupSeq++ % SWARM_GROUPS;
          const size = swarmCount(game.config.mods, SWARM.count);
          for (let i = 0; i < size; i++) {
            const ang = (i / size) * Math.PI * 2;
            spawnAdd(game, 'swarm', v.x + dcos(ang) * 1.2, v.y + dsin(ang) * 1.2, group);
          }
          emit(game.events, 'enemyWindup', e.x, e.y, v.x, v.y, index, 9, 0);
        }
        b.attack = (b.attack + 1) % 4;
        return;
      }
      case CORE_CRANE:
        b.attackState = 1;
        b.tx = p.x;
        b.ty = p.y;
        emit(game.events, 'craneWarn', p.x, p.y, 0, 0, index, 1, CORE.craneWarn);
        return;
    }
    return;
  }

  // Замах триває: лазер стежить за ціллю до останніх 0.3 с, кран уже зафіксований.
  if (b.attack === CORE_LASER) {
    const p = s.players[e.target];
    const total = secToTicks(CORE.laserAim);
    if (p && !p.down && b.attackT < total - secToTicks(0.3)) {
      b.tx = p.x;
      b.ty = p.y;
    }
    if (b.attackT >= total) {
      const dx = b.tx - e.x;
      const dy = b.ty - e.y;
      const l = Math.sqrt(dx * dx + dy * dy) || 1;
      spawnProjectile(
        game,
        TEAM_ENEMY,
        index,
        e.x + (dx / l) * (e.radius + 0.3),
        e.y + (dy / l) * (e.radius + 0.3),
        dx / l,
        dy / l,
        CORE.laserSpeed,
        60,
        CORE.laserDamage * game.config.mods.enemyDamage,
        0,
        0.3,
      );
      emit(game.events, 'enemyShot', e.x, e.y, dx / l, dy / l, index, 2);
      finish(b);
    }
    return;
  }
  if (b.attack === CORE_CRANE && b.attackT >= secToTicks(CORE.craneWarn)) {
    const r2 = CORE.craneRadius * CORE.craneRadius;
    let landed = false;
    for (const o of s.players)
      if (!o.down && sq(o.x - b.tx) + sq(o.y - b.ty) <= r2) {
        damagePlayer(game, o, CORE.craneDamage * game.config.mods.enemyDamage, b.tx, b.ty);
        landed = true;
      }
    emit(game.events, 'craneHit', b.tx, b.ty, 0, 0, index, 1, CORE.craneRadius);
    finish(b);
    // Промах: крани застрягають, спина навпроти точки удару вразлива (R154).
    if (!landed) {
      openWeak(game, e, CORE_WEAK.backWindow, CORE_WEAK.backMul, true);
      b.wx = b.tx;
      b.wy = b.ty;
    }
  }
}

function finish(b: Game['state']['boss']): void {
  b.attackState = 0;
  b.attackT = 0;
  b.attack = (b.attack + 1) % 4;
}

/** Вікно вразливості боса: множник шкоди на час; для спини — лише задня половина. */
function openWeak(game: Game, e: Enemy, sec: number, mul: number, back: boolean): void {
  const b = game.state.boss;
  b.weakT = secToTicks(sec);
  b.weakMul = mul;
  b.weakBack = back;
  e.exposed = true;
  emit(game.events, 'coreExposed', e.x, e.y, b.tx - e.x, b.ty - e.y, b.index, back ? 1 : 0, sec);
}

/** Щокроку: вікно вразливості, перегорання турелей (фаза 1), пульт шлюзу (фаза 2). */
function updateWeakSpots(game: Game, e: Enemy): void {
  const b = game.state.boss;
  const s = game.state;
  if (b.weakT > 0 && --b.weakT === 0) {
    b.weakMul = 1;
    b.weakBack = false;
    e.exposed = false;
  }
  if (b.phase === 1 && !b.overload && b.transition <= 0) {
    // Запобіжник (R151): одна турель — з найменшим здоров'ям — перегорає без деталей.
    if (++b.burnT >= secToTicks(CORE_WEAK.turretBurnoutEvery)) {
      b.burnT = 0;
      let worst = -1;
      for (let i = 0; i < s.enemies.length; i++) {
        const t = s.enemies[i]!;
        if (t.alive && t.type === 'turret' && (worst < 0 || t.hp < s.enemies[worst]!.hp)) worst = i;
      }
      if (worst >= 0) {
        const t = s.enemies[worst]!;
        t.alive = false;
        t.hp = 0;
        s.enemiesAlive--;
        emit(game.events, 'kill', t.x, t.y, 0, 0, worst, -1, 0);
      }
    }
    if (wallTurretsAlive(game) === 0) {
      b.overload = true;
      emit(game.events, 'coreShieldDown', e.x, e.y, 0, 0, b.index);
    }
  }
  if (b.phase === 2 && b.console && !b.consoleUsed) {
    const r2 = CORE_WEAK.consoleRadius * CORE_WEAK.consoleRadius;
    let on = false;
    for (const p of s.players)
      if (!p.down && sq(p.x - b.consoleX) + sq(p.y - b.consoleY) <= r2) on = true;
    b.consoleT = on ? b.consoleT + 1 : 0;
    if (b.consoleT >= secToTicks(CORE_WEAK.consoleStand)) {
      // Шлюз закривається; бос втрачає частку здоров'я фази й відкривається на вікно.
      b.consoleUsed = true;
      b.console = false;
      const a = game.config.map.airlocks[b.airlock];
      b.airlockState = 0;
      b.airlockT = 0;
      if (a) emit(game.events, 'airlockClose', a.x, a.y, 0, 0, b.airlock);
      e.hp = Math.max(1, e.hp - e.maxHp * CORE_WEAK.consoleHpShare);
      openWeak(game, e, CORE_WEAK.consoleWindow, CORE_WEAK.consoleMul, false);
    }
  }
}

function wallTurretsAlive(game: Game): number {
  let n = 0;
  for (const t of game.state.enemies) if (t.alive && t.type === 'turret') n++;
  return n;
}

/**
 * Множник шкоди по Ядру (R148–R154): турелі-щит, перевантаження, вікно пульта, спина.
 * kx, ky — напрям польоту кулі (від стрільця до боса). Межі — CORE_WEAK.
 */
export function coreDamageMul(game: Game, e: Enemy, kx: number, ky: number): number {
  const b = game.state.boss;
  let mul = 1;
  if (b.phase === 1) {
    const alive = b.overload ? 0 : wallTurretsAlive(game);
    mul = alive === 0 ? CORE_WEAK.overloadMul : 1 - CORE_WEAK.shieldPerTurret * alive;
  }
  if (b.weakT > 0) {
    if (!b.weakBack) mul = Math.max(mul, b.weakMul);
    else if (kx * (b.wx - e.x) + ky * (b.wy - e.y) > 0) mul = Math.max(mul, b.weakMul);
  }
  return Math.min(CORE_WEAK.maxDamageMul, Math.max(CORE_WEAK.minDamageMul, mul));
}
