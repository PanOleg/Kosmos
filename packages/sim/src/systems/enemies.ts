import { fighterCount, isArmored } from '../config/classes';
import { ENEMY_HP_MUL } from '../config/waves';
import { slowAtGame } from './mapEvents';
import { clearHash, insertHash } from '../collision/spatial';
import { raycast, resolveCircle } from '../collision/world';
import { AIR_TYPES, CROWD, ENEMIES, type EnemyType } from '../config/enemies';
import type { Enemy } from '../entities/enemy';
import { emit } from '../events';
import { DT, dhypot, sq, dexp } from '../math';
import { randRange } from '../rng';
import type { Game } from '../state';
import { updateScout } from '../ai/scout';
import {
  sampleNav,
  navDir,
  navOpen,
  navNearestOpen,
  navUnreachable,
  updateNav,
  wideBody,
} from './navigation';
import { clearProps } from './props';
import { updateGunner } from '../ai/gunner';
import { updateWasp } from '../ai/wasp';
import { updateKamikaze } from '../ai/kamikaze';
import { updateSniper } from '../ai/sniper';
import { updateSwarm, SWARM_GROUPS, swarmCenters } from '../ai/swarm';
import { updateShell } from '../ai/shell';
import { updateSpider } from '../ai/spider';
import { updateRepairer } from '../ai/repairer';
import { updateForeman } from '../ai/foreman';
import { updateTurret } from '../ai/turret';
import { updateCore } from '../ai/core';

/** Висота, з якої дрон вилітає з вентиляційного люка й знижується до своєї. */
const DRONE_SPAWN_ALT = 6;
/** Швидкість зміни висоти дрона, м/с: спуск із люка, падіння від ЕМІ, підйом після. */
const DRONE_CLIMB = 4;
/** Висота заглушеного дрона: лежить на підлозі. */
const DRONE_GROUNDED_ALT = 0.4;

/** Бажаний напрям руху від AI (одиничний або нуль), множиться на швидкість ворога. */
export const steer = { x: 0, y: 0 };

const NAV_EVERY = 10;

/**
 * Запобіжник від застрягання наземних ворогів. Поле навігації може «бачити» шлях там, де тіло
 * фізично затиснуте (кишеня між укриттям Прораба й стіною, клітинка «в стіні»): ворог вічно
 * тисне в кут, а хвиля не закінчується. Тому міряємо справжній поступ: якщо ворог іде до цілі
 * (steerTo), але за STUCK_TICKS так і не відійшов від точки на STUCK_MOVE — він застряг.
 * Спершу розсипаються укриття Прораба поруч; не допомогло (або їх немає) — ще за STUCK_TICKS
 * ворога переставляє на найближчу вільну клітинку зі шляхом до гравця, щоразу далі, а
 * наостанок — до шлюзу. Хто стоїть за задумом (в укритті, на опорі, заглушений, у замаху),
 * до цілі не йде й сюди не потрапляє; хто має вільну пряму до гравця — теж (то натовп, не пастка).
 */
export const STUCK_TICKS = 180;
export const STUCK_MOVE = 0.5;
/** Укриття, центр якого не далі за стільки метрів від застряглого, розсипається. */
export const STUCK_PROP_REACH = 5;
/** Крок, на який росте мінімальна відстань кожної наступної перестановки, м. */
const STUCK_HOP = 3;
/** Після стількох перестановок — одразу до шлюзу. */
const STUCK_HOPS = 4;
/** Не ближче за стільки метрів шляху від гравця. */
const STUCK_KEEP_AWAY = 4;
/** Скільки разів запобіжник спрацював (для тестів і діагностики; на симуляцію не впливає). */
export const unstuckStats = { crumbled: 0, moved: 0 };

/** steerTo цього тику вів ворога до цілі, до якої ще далеко. */
let seeking = false;

export function spawnEnemy(game: Game, type: EnemyType, x: number, y: number, group = -1): number {
  const s = game.state;
  for (let i = 0; i < s.enemies.length; i++) {
    const e = s.enemies[i]!;
    if (e.alive) continue;
    const def = ENEMIES[type];
    const m = game.config.mods;
    s.tally[type].seen++;
    e.alive = true;
    e.gen++;
    e.type = type;
    e.x = e.px = x;
    e.y = e.py = y;
    e.vx = e.vy = 0;
    e.fx = -x;
    e.fy = -y;
    const l = Math.sqrt(e.fx * e.fx + e.fy * e.fy) || 1;
    e.fx /= l;
    e.fy /= l;
    e.radius = def.radius;
    // Боси міцнішають окремо (BOSS_HP_MUL у хвилях); решта — трохи, для команд із трьох-чотирьох.
    const crew =
      type === 'foreman' || type === 'core'
        ? 1
        : ENEMY_HP_MUL[Math.min(fighterCount(s.players), ENEMY_HP_MUL.length - 1)]!;
    e.hp = e.maxHp = Math.round(def.hp * m.enemyHp * crew);
    e.speed = def.speed * m.enemySpeed;
    e.damage = def.damage * m.enemyDamage;
    e.ai = 0;
    e.aiT = 0;
    e.target = -1;
    e.flank = randRange(s.rng, 0, Math.PI * 2);
    e.cover = -1;
    e.stagger = 0;
    e.exposed = false;
    e.stun = 0;
    e.air = AIR_TYPES.has(type);
    e.alt = e.air ? DRONE_SPAWN_ALT : 0;
    e.group = group;
    e.summoned = false;
    e.shots = 0;
    e.tx = x;
    e.ty = y;
    e.ox = x;
    e.oy = y;
    e.shield = 0;
    e.ally = -1;
    e.cd = 0;
    e.t2 = 0;
    e.stuckX = x;
    e.stuckY = y;
    e.stuckT = 0;
    e.stuckN = 0;
    e.chillT = 0;
    e.chillMul = 1;
    e.sparkCd = 0;
    e.staticCd = 0;
    s.enemiesAlive++;
    emit(game.events, 'spawn', x, y, 0, 0, i);
    return i;
  }
  return -1;
}

/**
 * Підкріплення від боса (виклики Прораба, турелі, Скаути й Рій Ядра): як spawnEnemy, але з тим
 * самим множником здоров'я, що й у звичайних ворогів хвилі (нескінченний режим, hpMul).
 */
export function spawnAdd(game: Game, type: EnemyType, x: number, y: number, group = -1): number {
  const i = spawnEnemy(game, type, x, y, group);
  if (i >= 0) {
    const mul = game.config.waves[game.state.wave.index]?.hpMul ?? 1;
    const e = game.state.enemies[i]!;
    if (mul !== 1) e.hp = e.maxHp = Math.round(e.maxHp * mul);
  }
  return i;
}

/**
 * Чи пролізе тіло радіуса r по прямій: центр і два бокові промені на ширину тіла.
 * Тонкий промінь «бачить» прохід повз кут, у який тіло потім упирається назавжди.
 * Скло лабораторії кулі пропускає, а тіла — ні, тому тут shotsOnly=false.
 */
export function canWalk(
  game: Game,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  r = 0.5,
): boolean {
  const w = game.world;
  if (raycast(w, ax, ay, bx, by, false) < 1) return false;
  const dx = bx - ax;
  const dy = by - ay;
  const l = Math.sqrt(dx * dx + dy * dy);
  if (l < 1e-6) return true;
  const nx = (-dy / l) * r;
  const ny = (dx / l) * r;
  return (
    raycast(w, ax + nx, ay + ny, bx + nx, by + ny, false) >= 1 &&
    raycast(w, ax - nx, ay - ny, bx - nx, by - ny, false) >= 1
  );
}

/**
 * Рух до точки: напряму, якщо прохід вільний, інакше по полю навігації.
 * Поле веде до найближчого гравця, а всі цілі ворогів (укриття, кільце оточення) лежать
 * поруч із гравцем — тож спуск по ньому рано чи пізно відкриває пряму дорогу до точки.
 * Якщо поле тут не визначене (шляху немає) — іде навпростець, ковзаючи вздовж стін: стояти
 * вічно ворог не має права.
 */
export function steerTo(game: Game, e: Enemy, tx: number, ty: number): void {
  if (canWalk(game, e.x, e.y, tx, ty, e.radius)) {
    const dx = tx - e.x;
    const dy = ty - e.y;
    const l = Math.sqrt(dx * dx + dy * dy) || 1;
    steer.x = dx / l;
    steer.y = dy / l;
    // Біля самої точки ворог тупцює на місці — це не застрягання.
    seeking = l > 1;
    return;
  }
  seeking = true;
  // Широкі тіла — своїм полем (пункт 1.1-06); де воно не веде (тіло притиснуте до стіни,
  // широкого шляху немає) — спільним, а далі запобіжник застрягання.
  if ((wideBody(e.type) && sampleNav(game.navWide, e.x, e.y)) || sampleNav(game.nav, e.x, e.y)) {
    steer.x = navDir.x;
    steer.y = navDir.y;
  } else {
    const dx = tx - e.x;
    const dy = ty - e.y;
    const l = Math.sqrt(dx * dx + dy * dy);
    steer.x = l > 0.05 ? dx / l : 0;
    steer.y = l > 0.05 ? dy / l : 0;
  }
}

/**
 * Чи замурували укриття Прораба дорогу: шлюз або наземний ворог без шляху до жодного гравця.
 * Перевіряється одразу після перерахунку поля, лише поки стоїть хоч одне укриття.
 */
function propsSealPath(game: Game): boolean {
  const s = game.state;
  if (!s.props.some((p) => p.alive)) return false;
  for (const a of game.config.map.airlocks) {
    const l = dhypot(a.x, a.y) || 1;
    if (navUnreachable(game.nav, a.x - (a.x / l) * 1.5, a.y - (a.y / l) * 1.5)) return true;
  }
  for (const e of s.enemies) {
    // Дрони, турелі, Ядро й павук на стіні чи в стрибку полем не ходять.
    if (!e.alive || e.air || e.alt > 0.5 || e.type === 'turret' || e.type === 'core') continue;
    if (navUnreachable(game.nav, e.x, e.y)) return true;
  }
  return false;
}

/**
 * Облік поступу наземного ворога після руху цього тику (див. STUCK_TICKS).
 * Усе детерміновано: лише стан ворога, поле навігації й геометрія.
 */
function trackStuck(game: Game, e: Enemy): void {
  const dx = e.x - e.stuckX;
  const dy = e.y - e.stuckY;
  if (dx * dx + dy * dy > STUCK_MOVE * STUCK_MOVE) {
    e.stuckX = e.x;
    e.stuckY = e.y;
    e.stuckT = 0;
    return;
  }
  if (!seeking || e.stagger > 0) return;
  if (++e.stuckT % STUCK_TICKS !== 0) return;
  // Вільна пряма до гравця: заважають хіба що свої ж (натовп), і гравець його дістане.
  const p = e.target >= 0 ? game.state.players[e.target] : undefined;
  if (!p || p.down || canWalk(game, e.x, e.y, p.x, p.y, e.radius)) {
    e.stuckT = 0;
    return;
  }
  if (clearProps(game, e.x, e.y, STUCK_PROP_REACH) > 0) {
    unstuckStats.crumbled++;
    // Ще STUCK_TICKS на те, щоб вийти самому; далі — перестановка.
    e.stuckT = STUCK_TICKS;
    return;
  }
  if (e.stuckT < STUCK_TICKS * 2) return;
  let x = e.x;
  let y = e.y;
  if (
    e.stuckN < STUCK_HOPS &&
    navNearestOpen(game.nav, e.x, e.y, e.stuckN * STUCK_HOP, STUCK_KEEP_AWAY, 12)
  ) {
    x = navOpen.x;
    y = navOpen.y;
  } else {
    // Остання надія: шлюз, найближчий до ворога, — звідти дорога є завжди.
    let best = Infinity;
    for (const a of game.config.map.airlocks) {
      const l = dhypot(a.x, a.y) || 1;
      const ax = a.x - (a.x / l) * 1.5;
      const ay = a.y - (a.y / l) * 1.5;
      const d = sq(ax - e.x) + sq(ay - e.y);
      if (d < best) {
        best = d;
        x = ax;
        y = ay;
      }
    }
  }
  const r = resolveCircle(game.world, x, y, e.radius);
  e.x = e.px = e.stuckX = r.x;
  e.y = e.py = e.stuckY = r.y;
  e.vx = e.vy = 0;
  e.stuckT = 0;
  e.stuckN++;
  unstuckStats.moved++;
}

function pickTarget(game: Game, e: Enemy): number {
  let best = -1;
  let bestD = Infinity;
  // Малюка в непробивній броні беруть за ціль, лише коли більше нікого немає.
  let spare = -1;
  let spareD = Infinity;
  for (const p of game.state.players) {
    if (p.down) continue;
    const d = (p.x - e.x) * (p.x - e.x) + (p.y - e.y) * (p.y - e.y);
    if (isArmored(p.classId)) {
      if (d < spareD) {
        spareD = d;
        spare = p.slot;
      }
    } else if (d < bestD) {
      bestD = d;
      best = p.slot;
    }
  }
  return best >= 0 ? best : spare;
}

export function updateEnemies(game: Game): void {
  const s = game.state;
  if (s.tick % NAV_EVERY === 0) {
    if (updateNav(game.nav, s, game.world) && propsSealPath(game)) {
      // Запобіжник від вічної зупинки хвилі: укриття, що відрізали дорогу, розсипаються.
      clearProps(game);
      updateNav(game.nav, s, game.world);
    }
    updateNav(game.navWide, s, game.world);
  }

  const h = game.hash;
  clearHash(h);
  for (let i = 0; i < s.enemies.length; i++) {
    const e = s.enemies[i]!;
    if (e.alive) insertHash(h, i, e.x, e.y);
  }

  swarmCenters(game);

  for (let i = 0; i < s.enemies.length; i++) {
    const e = s.enemies[i]!;
    if (!e.alive) continue;
    e.px = e.x;
    e.py = e.y;
    // Ціль перевибирається рідко й розкидано за індексом — не всі разом в одному тику.
    if ((s.tick + i) % 30 === 0 || e.target < 0 || s.players[e.target]?.down)
      e.target = pickTarget(game, e);

    steer.x = 0;
    steer.y = 0;
    seeking = false;
    // Таймери модулів гравців (2-05): сповільнення, Іскри, статичний слід.
    if (e.chillT > 0 && --e.chillT === 0) e.chillMul = 1;
    if (e.sparkCd > 0) e.sparkCd--;
    if (e.staticCd > 0) e.staticCd--;
    // Заглушений ЕМІ: стоїть, не атакує, вразливий (автоприціл бере його охочіше).
    if (e.stun > 0 && e.type !== 'core') {
      e.stun--;
      // Вразливість тримається, лише поки діє ЕМІ; далі її веде власний AI ворога.
      e.exposed = e.stun > 0;
      // Заглушений дрон падає на підлогу (DECISIONS.md, п. 29).
      if (e.air) e.alt = Math.max(DRONE_GROUNDED_ALT, e.alt - DRONE_CLIMB * 2 * DT);
    } else {
      if (e.air) {
        const cruise = (ENEMIES[e.type] as { altitude?: number }).altitude ?? 2;
        const d = cruise - e.alt;
        e.alt += Math.sign(d) * Math.min(Math.abs(d), DRONE_CLIMB * DT);
      }
      switch (e.type) {
        case 'scout':
          updateScout(game, e, i);
          break;
        case 'gunner':
          updateGunner(game, e, i);
          break;
        case 'wasp':
          updateWasp(game, e, i);
          break;
        case 'kamikaze':
          updateKamikaze(game, e, i);
          break;
        case 'sniper':
          updateSniper(game, e, i);
          break;
        case 'swarm':
          updateSwarm(game, e, i);
          break;
        case 'shell':
          updateShell(game, e, i);
          break;
        case 'spider':
          updateSpider(game, e, i);
          break;
        case 'repairer':
          updateRepairer(game, e, i);
          break;
        case 'foreman':
          updateForeman(game, e, i);
          break;
        case 'turret':
          updateTurret(game, e, i);
          break;
        case 'core':
          updateCore(game, e, i);
          break;
      }
      if (!e.alive) continue;
    }
    // Ядро вросло в реактор: ні відкидання, ні розштовхування.
    if (e.type === 'core') continue;

    // Наземні в'язнуть у пісках і заметах так само, як гравці; дрони — ні.
    const slow = (e.air ? 1 : slowAtGame(game, e.x, e.y)) * e.chillMul;
    let wx = steer.x * e.speed * slow;
    let wy = steer.y * e.speed * slow;
    // Панцир повертає корпус сам, повільно; решта дивиться, куди йде.
    if ((wx !== 0 || wy !== 0) && e.type !== 'shell' && e.type !== 'turret') {
      e.fx = steer.x;
      e.fy = steer.y;
    }

    // Розштовхування: сусіди з тієї ж і суміжних клітинок.
    let sx = 0;
    let sy = 0;
    const cx = Math.floor((e.x + h.half) / h.cell);
    const cy = Math.floor((e.y + h.half) / h.cell);
    for (let oy = -1; oy <= 1; oy++) {
      const gy = cy + oy;
      if (gy < 0 || gy >= h.n) continue;
      for (let ox = -1; ox <= 1; ox++) {
        const gx = cx + ox;
        if (gx < 0 || gx >= h.n) continue;
        for (let j = h.head[gy * h.n + gx]!; j >= 0; j = h.next[j]!) {
          if (j === i) continue;
          const o = s.enemies[j]!;
          // Дрони розштовхуються лише з дронами, наземні — з наземними.
          if (o.air !== e.air) continue;
          const dx = e.x - o.x;
          const dy = e.y - o.y;
          const min = (e.radius + o.radius) * CROWD.separation;
          const d2 = dx * dx + dy * dy;
          if (d2 >= min * min || d2 < 1e-8) continue;
          const d = Math.sqrt(d2);
          const k = (min - d) / min;
          sx += (dx / d) * k;
          sy += (dy / d) * k;
        }
      }
    }
    wx += sx * CROWD.strength;
    wy += sy * CROWD.strength;

    if (e.stagger > 0) {
      e.stagger--;
      // Під час відкидання AI не керує: швидкість лише згасає.
      e.vx *= 0.85;
      e.vy *= 0.85;
    } else {
      const k = 1 - dexp(-DT * 12);
      e.vx += (wx - e.vx) * k;
      e.vy += (wy - e.vy) * k;
    }

    // Павук на стіні чи в стрибку теж іде над перешкодами.
    if (e.air || e.alt > 0.5) {
      // Дрони пролітають над перешкодами; тримаються лише в межах арени.
      e.x += e.vx * DT;
      e.y += e.vy * DT;
      const maxR = game.world.radius - e.radius - 0.5;
      const d2 = e.x * e.x + e.y * e.y;
      if (d2 > maxR * maxR) {
        const k = maxR / Math.sqrt(d2);
        e.x *= k;
        e.y *= k;
      }
    } else {
      const r = resolveCircle(game.world, e.x + e.vx * DT, e.y + e.vy * DT, e.radius);
      e.x = r.x;
      e.y = r.y;
      // Турель стоїть за задумом; Павук, що дереться до опори, має власний запобіжник.
      if (e.type !== 'turret' && !(e.type === 'spider' && e.cover >= 0)) trackStuck(game, e);
    }
  }
}

/** Напрям до точки для дрона: по прямій, перешкоди не заважають. */
export function flyTo(e: Enemy, tx: number, ty: number, k = 1): void {
  const dx = tx - e.x;
  const dy = ty - e.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d < 0.05) {
    steer.x = 0;
    steer.y = 0;
    return;
  }
  // Сповільнення біля точки, щоб не тремтіти навколо неї.
  const m = k * Math.min(1, d / 1.5);
  steer.x = (dx / d) * m;
  steer.y = (dy / d) * m;
}

export { SWARM_GROUPS };
