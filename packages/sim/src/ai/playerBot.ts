import { fighterCount, isArmored } from '../config/classes';
import { CORE_CRANE, CORE_LASER, corePhase1Of, coreZone, gridDistance, inBreath } from './core';
import { CORE, FOREMAN, KAMIKAZE, SNIPER, SPIDER } from '../config/enemies';
import { FOREMAN_STRIKE } from './foreman';
import { SPIDER_FLIGHT, SPIDER_WINDUP } from './spider';
import { SNIPER_AIM } from './sniper';
import { BUY_LIFE, BUY_MEDKIT } from '../protocol';
import { UPGRADES } from '../config/upgrades';
import type { SlowZone } from '../config/map';
import { MAP_EVENTS, MAP_EVENT_KIND } from '../config/mapEvents';
import { slowAtGame } from '../systems/mapEvents';
import { SCOUT_WINDUP } from './scout';
import { KAMI_DIVE, KAMI_WINDUP } from './kamikaze';
import { TEAM_ENEMY } from '../entities/projectile';
import type { PlayerInput } from '../protocol';
import type { Game } from '../state';
import { raycast } from '../collision/world';
import {
  navDir,
  navSharingBlocked,
  navToPoint,
  sampleNav,
  escapeNav,
  buildNav,
  fillGrid,
  NAV_INFLATE,
  type NavField,
} from '../systems/navigation';

/**
 * Навігація ботів до вибраного ворога: окреме поле на гру й слот, перерахунок раз на 30 тиків.
 * Сітка своя, дрібніша за ворожу (0,5 м): на метровій сітці з запасом на тіло ворога вузький
 * прохід між укриттями Прораба закривався, і бот лишався в «кишені» (пункт 1.1-08). Сітку
 * перебудовуємо, коли змінились укриття.
 */
const BOT_CELL = 0.5;
interface BotNavs {
  /** Спільна сітка прохідності; поля слотів ділять її `blocked`. */
  grid: NavField;
  fields: NavField[];
  /** Відбиток укриттів, з якими будували сітку. */
  props: number;
}
const botNavs = new WeakMap<Game, BotNavs>();
function propsPrint(game: Game): number {
  let h = 0;
  for (let i = 0; i < game.state.props.length; i++) {
    const p = game.state.props[i]!;
    if (p.alive) h += (i + 1) * (p.x * 7.31 + p.y * 3.17 + p.rot * 1.13 + p.len);
  }
  return h;
}
function botNav(game: Game, slot: number): NavField {
  let b = botNavs.get(game);
  const print = propsPrint(game);
  if (!b) {
    b = { grid: buildNav(game.world, NAV_INFLATE, BOT_CELL), fields: [], props: print };
    botNavs.set(game, b);
  } else if (b.props !== print) {
    fillGrid(b.grid, game.world, NAV_INFLATE);
    b.props = print;
  }
  return (b.fields[slot] ??= navSharingBlocked(b.grid));
}
import { shopOpen, upgradePrice, wholeParts } from '../systems/upgrades';
import { reviveCost } from '../systems/revive';
import { REVIVE } from '../config/revive';
import { UPGRADE_ORDER } from '../config/upgrades';
import { dasin, dcos, dhypot, dsin, sq } from '../math';

/**
 * Бот-напарник: розробка, тести й підміна гравця, що відключився (DECISIONS.md, п. 57).
 * Читає стан, як побачила б людина, і лише формує PlayerInput — правил не обходить:
 * тримає дистанцію своєї зброї, виходить із підсвічених зон (ракети, крани, стрибок Павука,
 * пікірування, лазер Снайпера) і ухиляється ривком, тримається команди, з малим здоров'ям
 * відступає до Медика, піднімає впалих, збирає деталі, коли спокійно, купує з розумом,
 * а здібність тисне за призначенням класу.
 */
/** Запас до краю зибучих пісків/заметів, який бот тримає, і як далеко дивиться вперед, м. */
const SLOW_MARGIN = 0.6;
const SLOW_LOOK = 4;
const steer = { x: 0, y: 0 };

/**
 * Зони сповільнення для обходу: статичні карти й подія, що діє (3-04). Вихор — коло; смугу
 * обвалу 9×4 м боти бачать трьома колами вздовж неї. Масиви заготовлено: без алокацій.
 */
const dynZones: SlowZone[] = [];
const eventZones: SlowZone[] = [0, 1, 2].map(() => ({ x: 0, y: 0, r: 0, mul: 1 }));
function slowZonesOf(game: Game): SlowZone[] | undefined {
  const base = game.config.map.slowZones;
  const ev = game.state.mapEvent;
  const whirl = ev.kind === MAP_EVENT_KIND.whirl;
  if (ev.phase !== 2 || (!whirl && ev.kind !== MAP_EVENT_KIND.avalanche)) return base;
  dynZones.length = 0;
  if (base) for (const z of base) dynZones.push(z);
  if (whirl) {
    const z = eventZones[0]!;
    z.x = ev.x;
    z.y = ev.y;
    z.r = MAP_EVENTS.desert.radius;
    z.mul = MAP_EVENTS.desert.mul;
    dynZones.push(z);
  } else
    for (let k = 0; k < 3; k++) {
      const z = eventZones[k]!;
      // Уздовж смуги — перпендикуляр до (a, dir).
      z.x = ev.x - ev.dir * (k - 1) * 3;
      z.y = ev.y + ev.a * (k - 1) * 3;
      z.r = 2.3;
      z.mul = MAP_EVENTS.ice.mul;
      dynZones.push(z);
    }
  return dynZones;
}

/**
 * Обхід зон сповільнення: напрямок (ux, uy) одиничний, результат — у steer. Зовні, якщо шлях
 * перетинає зону ближче ніж SLOW_LOOK, — іде по дотичній з ближчого боку; на краю — не дає
 * зайти; усередині — веде назовні найкоротшим шляхом. Повертає true, якщо бот у самій зоні.
 */
function avoidSlow(zones: SlowZone[], px: number, py: number, ux: number, uy: number): boolean {
  let inside = false;
  for (const z of zones) {
    const wx = z.x - px;
    const wy = z.y - py;
    const d = dhypot(wx, wy) || 0.01;
    const R = z.r + SLOW_MARGIN;
    if (d < R) {
      // На краю або всередині: прибираємо рух до центру; усередині ще й штовхаємо назовні.
      const nx = wx / d;
      const ny = wy / d;
      const into = ux * nx + uy * ny;
      if (into > 0) {
        ux -= nx * into;
        uy -= ny * into;
      }
      if (d < z.r) {
        inside = true;
        ux -= nx * 1.5;
        uy -= ny * 1.5;
      } else if (dhypot(ux, uy) < 0.2) {
        // Ішли просто в центр: далі — уздовж краю.
        ux = -ny;
        uy = nx;
      }
    } else {
      const along = wx * ux + wy * uy;
      const cross = wx * uy - wy * ux;
      if (along <= 0 || Math.abs(cross) >= R) continue;
      if (along - Math.sqrt(R * R - cross * cross) > SLOW_LOOK) continue;
      // Дотична до кола з того боку, куди вже хилиться напрямок.
      const a = dasin(R / d) * (cross >= 0 ? 1 : -1);
      const c = dcos(a);
      const sn = dsin(a);
      ux = (wx * c - wy * sn) / d;
      uy = (wx * sn + wy * c) / d;
    }
    const l = dhypot(ux, uy) || 1;
    ux /= l;
    uy /= l;
  }
  steer.x = ux;
  steer.y = uy;
  return inside;
}

/**
 * rally — точка збору («Сюди!» від гравця): бот іде до неї, доки не підійде на 3 м;
 * небезпека й підйом упалих важливіші.
 */
export function botInput(
  game: Game,
  slot: number,
  out: PlayerInput,
  rally: { x: number; y: number } | null = null,
): void {
  const s = game.state;
  const p = s.players[slot];
  out.ability = false;
  out.dash = false;
  out.buy = 0;
  out.move.x = 0;
  out.move.y = 0;
  if (!p || p.down) return;

  let ax = 0;
  let ay = 0;
  let danger = false;
  const hurt = p.hp < p.maxHp * 0.4;
  // Бажана дистанція — дві третини дальності зброї: Інженер ближче, Медик далі.
  const keep = game.config.classes[p.classId].weapon.range * 0.65;
  let near = 0;
  let drones = 0;
  let kamiAiming = false;
  let dodgeX = 0;
  let dodgeY = 0;
  for (const e of s.enemies) {
    if (!e.alive) continue;
    const dx = p.x - e.x;
    const dy = p.y - e.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < 64) {
      near++;
      if (e.air) drones++;
    }
    // Підсвічені зони ударів: вийти за край, а з глибини — ривком.
    let zr = 0;
    if (e.type === 'foreman' && e.ai >= FOREMAN_STRIKE) zr = FOREMAN.strikeRadius;
    else if (e.type === 'spider' && (e.ai === SPIDER_WINDUP || e.ai === SPIDER_FLIGHT))
      zr = SPIDER.landRadius;
    if (zr > 0) {
      const zx = p.x - e.tx;
      const zy = p.y - e.ty;
      const zd = dhypot(zx, zy) || 0.01;
      if (zd < zr + 1) {
        ax += (zx / zd) * 5;
        ay += (zy / zd) * 5;
        if (zd < zr) danger = true;
      }
    }
    // Лазер Снайпера цілить у нас — крок убік від променя; перед пострілом — ривок.
    if (e.type === 'sniper' && e.ai === SNIPER_AIM && sq(e.tx - p.x) + sq(e.ty - p.y) < 2.5) {
      const d = Math.sqrt(d2) || 1;
      const side = (s.tick >> 6) % 2 === slot % 2 ? 1 : -1;
      ax += (-dy / d) * side * 3;
      ay += (dx / d) * side * 3;
      if (e.aiT > (SNIPER.aim - 0.45) * 60) danger = true;
    }
    // Камікадзе. Під час замаху точка удару йде за гравцем — тікати з неї марно: крок убік і
    // бережемо ривок. Пікірування — пряма: якщо ми біля неї, ривок упоперек (dodge нижче).
    if (e.type === 'kamikaze' && e.ai === KAMI_WINDUP && e.target === slot) kamiAiming = true;
    if (e.type === 'kamikaze' && e.ai === KAMI_DIVE) {
      const along = -(dx * e.fx + dy * e.fy);
      const perp = dx * -e.fy + dy * e.fx;
      // along < 0 — ми попереду нього на лінії польоту.
      const ahead = -along;
      if (ahead > -1 && ahead < 16 && Math.abs(perp) < KAMIKAZE.blastRadius + 1.2) {
        const side = perp >= 0 ? 1 : -1;
        dodgeX += -e.fy * side;
        dodgeY += e.fx * side;
      }
    }
    if (d2 > 144) continue;
    const d = Math.sqrt(d2) || 1;
    // Відштовхування від ближніх ворогів, сильніше впритул. Ремонтник не б'є — від нього
    // не тікаємо (інакше вічна «рівновага» на межі дальності); від Панцира — лише впритул.
    const zone =
      e.type === 'repairer' ? 0 : e.type === 'shell' ? 3 : (hurt ? keep + 2 : keep) + e.radius;
    const k = d < zone ? (zone - d) / zone : 0;
    ax += (dx / d) * k * (hurt ? 3 : 2);
    ay += (dy / d) * k * (hurt ? 3 : 2);
    if (e.type === 'scout' && e.ai === SCOUT_WINDUP && d < 2.5) danger = true;
  }
  // Зони ракет (Панцир, Ядро): видно на підлозі заздалегідь — виходимо.
  for (const r of s.rockets) {
    if (!r.alive) continue;
    const zx = p.x - r.x;
    const zy = p.y - r.y;
    const zd = dhypot(zx, zy) || 0.01;
    if (zd < r.radius + 1) {
      ax += (zx / zd) * 5;
      ay += (zy / zd) * 5;
      if (zd < r.radius && r.t < 30) danger = true;
    }
  }
  // Бос: від відкритого шлюзу — геть (до центру), з променя сітки — убік, у проміжок.
  const boss = s.boss;
  // Удар краном і лазер Ядра третьої фази: та сама логіка зон.
  if (boss.phase > 0 && boss.attackState === 1 && boss.attack === CORE_CRANE) {
    const zx = p.x - boss.tx;
    const zy = p.y - boss.ty;
    const zd = dhypot(zx, zy) || 0.01;
    const zr = coreZone(boss).radius;
    if (zd < zr + 1) {
      ax += (zx / zd) * 5;
      ay += (zy / zd) * 5;
      if (zd < zr) danger = true;
    }
  }
  if (boss.phase === 3 && boss.attackState === 1 && boss.attack === CORE_LASER) {
    if (sq(boss.tx - p.x) + sq(boss.ty - p.y) < 2.5) {
      const l = dhypot(p.x, p.y) || 1;
      ax += (-p.y / l) * 3;
      ay += (p.x / l) * 3;
    }
  }
  if (boss.airlockState > 0 && boss.airlock >= 0) {
    const al = game.config.map.airlocks[boss.airlock]!;
    const d = dhypot(al.x - p.x, al.y - p.y);
    if (d < 16) {
      const l = dhypot(p.x, p.y) || 1;
      ax += (-p.x / l) * 3;
      ay += (-p.y / l) * 3;
      if (d < 4) danger = true;
    }
  }
  const phase1 = boss.phase === 1 && boss.index >= 0 ? corePhase1Of(game) : 'grid';
  const ce = boss.index >= 0 ? s.enemies[boss.index]! : undefined;
  if (phase1 === 'gaze' && ce && boss.grid > 0) {
    // «Погляд» (3-05): у попередженні відходимо від лінії; коли промінь насувається —
    // проскакуємо крізь нього ривком (невразливий), а не тікаємо по колу.
    const c = dcos(boss.gridAngle);
    const sn = dsin(boss.gridAngle);
    const dx = p.x - ce.x;
    const dy = p.y - ce.y;
    const along = dx * c + dy * sn;
    const perp = -dx * sn + dy * c;
    const side = perp >= 0 ? 1 : -1;
    if (boss.grid === 1) {
      if (Math.abs(perp) < CORE.gazeHalfWidth + 0.8) {
        ax += -sn * side * 3;
        ay += c * side * 3;
      }
    } else {
      const rate = along * boss.gazeDir * ((CORE.gazeSpeed * Math.PI) / 180);
      const t = Math.abs(rate) > 0.01 ? perp / rate : 99;
      if (Math.abs(perp) <= CORE.gazeHalfWidth + 0.3 || (t > 0 && t < 0.45)) {
        ax += sn * side * 4;
        ay += -c * side * 4;
        danger = true;
      }
    }
  } else if (phase1 === 'breath' && ce && boss.grid === 1 && inBreath(boss, ce.x, ce.y, p.x, p.y)) {
    // «Подих»: з конуса — убік від його осі, найкоротшим шляхом.
    const c = dcos(boss.gridAngle);
    const sn = dsin(boss.gridAngle);
    const side = -(p.x - ce.x) * sn + (p.y - ce.y) * c >= 0 ? 1 : -1;
    ax += -sn * side * 4;
    ay += c * side * 4;
  } else if (
    phase1 === 'grid' &&
    boss.grid === 1 &&
    gridDistance(boss, p.x, p.y) < CORE.gridHalfWidth + 0.6
  ) {
    const nx = dcos(boss.gridAngle);
    const ny = dsin(boss.gridAngle);
    const side =
      gridDistance(boss, p.x + nx * 0.1, p.y + ny * 0.1) > gridDistance(boss, p.x, p.y) ? 1 : -1;
    ax += nx * side * 3;
    ay += ny * side * 3;
  }
  // Нікого в прицілі — підходимо до найближчого ворога (снайпер висить поза дальністю).
  if (p.target < 0) {
    let nd = Infinity;
    let nx = 0;
    let ny = 0;
    for (const e of s.enemies) {
      if (!e.alive) continue;
      // Велике тіло (Ядро на реакторі) — ідемо до його краю зі свого боку, а не в центр.
      const ed = dhypot(p.x - e.x, p.y - e.y) || 1;
      const off = e.radius > 1.5 ? e.radius + 1 : 0;
      const tx = e.x + ((p.x - e.x) / ed) * off;
      const ty = e.y + ((p.y - e.y) / ed) * off;
      const d2 = sq(tx - p.x) + sq(ty - p.y);
      if (d2 < nd) {
        nd = d2;
        nx = tx;
        ny = ty;
      }
    }
    // Підходить, доки ворог не опиниться в межах дальності власної зброї (у Інженера — 6 м).
    // Ціль не взята (далеко або за укриттям) — підходимо, поки її не візьме автоприціл.
    if (nd < Infinity && nd > 2.5 * 2.5) {
      const d = Math.sqrt(nd);
      let ux = (nx - p.x) / d;
      let uy = (ny - p.y) / d;
      // Пряма закрита (контейнери, скло, бортик) — іде полем навігації до цього ворога.
      if (raycast(game.world, p.x, p.y, nx, ny, false) < 1) {
        const nav = botNav(game, slot);
        if ((s.tick + slot) % 30 === 0 || nav.dist[0] === 0) navToPoint(nav, nx, ny);
        if (sampleNav(nav, p.x, p.y) || escapeNav(nav, p.x, p.y)) {
          ux = navDir.x;
          uy = navDir.y;
        }
      }
      ax += ux * 1.2;
      ay += uy * 1.2;
    }
  }
  for (const b of s.projectiles) {
    if (!b.alive || b.team !== TEAM_ENEMY) continue;
    const dx = p.x - b.x;
    const dy = p.y - b.y;
    const d2 = dx * dx + dy * dy;
    // Куля летить на нас і близько.
    if (d2 < 9 && dx * b.vx + dy * b.vy > 0) {
      danger = true;
      const l = Math.sqrt(b.vx * b.vx + b.vy * b.vy) || 1;
      ax += -b.vy / l;
      ay += b.vx / l;
    }
  }

  // Найближча деталь: тягне, коли не тиснуть.
  let px = 0;
  let py = 0;
  let pd = 1e9;
  for (const k of s.pickups) {
    if (!k.alive) continue;
    // У бою по деталі в зибучі піски не ходимо; коли спокійно — можна.
    if (near > 0 && slowAtGame(game, k.x, k.y) < 1) continue;
    const d = sq(k.x - p.x) + sq(k.y - p.y);
    if (d < pd) {
      pd = d;
      px = k.x;
      py = k.y;
    }
  }
  // Деталі тягнуть, коли спокійно; у бою — ледь-ледь, поранений по них не ходить.
  if (pd < 1e9 && !hurt) {
    const d = Math.sqrt(pd) || 1;
    const w = near === 0 ? 1.2 : pd < 9 ? 0.6 : 0.2;
    ax += ((px - p.x) / d) * w;
    ay += ((py - p.y) / d) * w;
  }

  // Слабкі місця Ядра (P-13): найближчий до пульта шлюзу біжить на нього; коли крани
  // застрягли — заходимо Ядру в спину, навпроти точки удару.
  if (boss.phase === 2 && boss.console && !boss.consoleUsed) {
    let nearest = -1;
    let nd = Infinity;
    for (const o of s.players) {
      if (o.down) continue;
      const d = sq(o.x - boss.consoleX) + sq(o.y - boss.consoleY);
      if (d < nd) {
        nd = d;
        nearest = o.slot;
      }
    }
    if (nearest === p.slot) {
      const d = dhypot(boss.consoleX - p.x, boss.consoleY - p.y) || 1;
      if (d > 0.4) {
        ax += ((boss.consoleX - p.x) / d) * 3;
        ay += ((boss.consoleY - p.y) / d) * 3;
      }
    }
  }
  if (boss.phase === 3 && boss.weakT > 0 && boss.weakBack && boss.index >= 0) {
    const core = s.enemies[boss.index]!;
    const bx = core.x - boss.wx;
    const by = core.y - boss.wy;
    const bl = dhypot(bx, by) || 1;
    const tx = core.x + (bx / bl) * 6;
    const ty = core.y + (by / bl) * 6;
    const d = dhypot(tx - p.x, ty - p.y) || 1;
    if (d > 1) {
      ax += ((tx - p.x) / d) * 1.5;
      ay += ((ty - p.y) / d) * 1.5;
    }
  }

  // Капсули в центрі (P-14): деталі з капсули, капсула в польоті чи ремонтна — ідемо до точки.
  // Поранений іде лише по ремонтну. Приземлення не шкодить, тож під тінь можна (R160).
  const cap = s.capsule;
  let capParts = false;
  if (cap.kind === 0) for (const k of s.pickups) if (k.alive && k.capsule) capParts = true;
  const capWant = cap.repair > 0 || (!hurt && (capParts || (cap.warn > 0 && cap.kind === 0)));
  if (capWant) {
    const d = dhypot(cap.x - p.x, cap.y - p.y) || 1;
    if (d > 1) {
      const w = cap.repair > 0 && hurt ? 2.2 : near === 0 ? 1.6 : 0.7;
      ax += ((cap.x - p.x) / d) * w;
      ay += ((cap.y - p.y) / d) * w;
    }
  }

  // Команда: не відбиватися далі ніж на 7 м від гурту; поранений тулиться до Медика.
  let cx = 0;
  let cy = 0;
  let cn = 0;
  let medic: (typeof s.players)[number] | null = null;
  for (const o of s.players) {
    if (o === p || o.down) continue;
    cx += o.x;
    cy += o.y;
    cn++;
    if (o.classId === 'medic') medic = o;
  }
  if (cn > 0) {
    const tx = hurt && medic ? medic.x : cx / cn;
    const ty = hurt && medic ? medic.y : cy / cn;
    const d = dhypot(tx - p.x, ty - p.y) || 1;
    const limit = hurt && medic ? 3 : 7;
    if (d > limit) {
      const w = Math.min(2, (d - limit) * 0.4) * (hurt ? 1.5 : 1);
      ax += ((tx - p.x) / d) * w;
      ay += ((ty - p.y) / d) * w;
    }
  }

  // Покликали «Сюди!» — іде до того, хто кликав.
  if (rally) {
    const d = dhypot(rally.x - p.x, rally.y - p.y) || 1;
    if (d > 3) {
      ax += ((rally.x - p.x) / d) * 2.5;
      ay += ((rally.y - p.y) / d) * 2.5;
    }
  }

  // Тяжіння до центру, щоб не забиватися в кут.
  ax += -p.x * 0.02;
  ay += -p.y * 0.02;

  // Легке кружляння, щоб не стояти мішенню: детерміновано від тику.
  const t = s.tick * 0.01 + slot * 1.7;
  ax += dcos(t) * 0.25;
  ay += dsin(t) * 0.25;

  // Упалий напарник і деталей вистачає — іде піднімати: тягне сильніше за все, крім небезпеки.
  let rescue = -1;
  if (wholeParts(p) >= reviveCost(game, p)) {
    let rd = Infinity;
    for (const o of s.players) {
      if (o === p || !o.down || o.out) continue;
      const d = sq(o.x - p.x) + sq(o.y - p.y);
      if (d < rd) {
        rd = d;
        rescue = o.slot;
      }
    }
    if (rescue >= 0) {
      const o = s.players[rescue]!;
      const d = Math.sqrt(rd) || 1;
      if (d > REVIVE.range * 0.6) {
        ax = ((o.x - p.x) / d) * 3 + ax * 0.3;
        ay = ((o.y - p.y) / d) * 3 + ay * 0.3;
      } else {
        ax *= 0.1;
        ay *= 0.1;
      }
    }
  }

  // Камікадзе цілиться в нас: ходимо боком до нього, щоб пікірування пройшло повз.
  if (kamiAiming && dodgeX === 0 && dodgeY === 0) {
    const side = slot % 2 ? 1 : -1;
    for (const e of s.enemies)
      if (e.alive && e.type === 'kamikaze' && e.ai === KAMI_WINDUP && e.target === slot) {
        ax += -e.fy * side * 2.5;
        ay += e.fx * side * 2.5;
      }
  }
  // Пікірування по нас: усе інше почекає — ривок упоперек лінії.
  const dodging = dodgeX !== 0 || dodgeY !== 0;
  if (dodging) {
    ax = dodgeX * 10 + ax * 0.2;
    ay = dodgeY * 10 + ay * 0.2;
  }
  const l = Math.sqrt(ax * ax + ay * ay);
  if (l > 0.05) {
    out.move.x = ax / l;
    out.move.y = ay / l;
  }
  // Зибучі піски й замети обходимо по краю. Не тоді, коли рятуємося від удару (вийти із зони
  // ракети важливіше), ідемо піднімати впалого чи спокійно збираємо деталь, що лежить у пісках.
  let stuck = false;
  const calmLoot = near === 0 && pd < 1e9 && slowAtGame(game, px, py) < 1;
  const zones = slowZonesOf(game);
  if (zones && !dodging && !danger && rescue < 0 && !calmLoot) {
    stuck = avoidSlow(zones, p.x, p.y, out.move.x, out.move.y);
    out.move.x = steer.x;
    out.move.y = steer.y;
  }
  // Поки Камікадзе лише цілиться, ривок не витрачаємо на дрібниці. Загрузли під натиском —
  // ривок перетинає піски.
  out.dash = p.dashCd === 0 && (dodging || ((danger || (stuck && near >= 2)) && !kamiAiming));
  // Біля упалого тримає кнопку (підйом), решту логіки здібності пропускає.
  if (
    rescue >= 0 &&
    sq(s.players[rescue]!.x - p.x) + sq(s.players[rescue]!.y - p.y) <= sq(REVIVE.range)
  ) {
    out.ability = true;
    return;
  }

  // Між хвилями (чергуємо натискання, щоб був фронт): спершу аптечка, якщо поранений, і друге
  // життя одинака; далі — найдешевше покращення, за рівної ціни — зброя.
  // Картки модулів (2-05, R170): бот бере першу — класову.
  if (p.offer.length > 0) {
    if (s.tick % 2 === 0) out.buy = 1;
    return;
  }
  if (shopOpen(game) && s.tick % 2 === 0) {
    const parts = wholeParts(p);
    if (p.hp < p.maxHp * 0.6 && !p.medkitBought && parts >= UPGRADES.medkit.price) {
      out.buy = BUY_MEDKIT;
      return;
    }
    if (
      fighterCount(s.players) === 1 &&
      !isArmored(p.classId) &&
      !p.lifeBought &&
      parts >= REVIVE.soloLifePrice
    ) {
      out.buy = BUY_LIFE;
      return;
    }
    let best = 0;
    let bestPrice = Infinity;
    UPGRADE_ORDER.forEach((id, i) => {
      const price = upgradePrice(p, id, game.config.endless);
      if (price !== null && price <= wholeParts(p) && price < bestPrice) {
        bestPrice = price;
        best = i + 1;
      }
    });
    out.buy = best;
  }

  // Здібність: коли поруч тиснуть вороги (або, для Медика, хтось поранений).
  // Ввід — стан кнопки, тож чергуємо true/false, щоб був передній фронт.
  if (p.abilityCd === 0 && p.abilityT === 0 && p.overheatT === 0 && s.tick % 2 === 0) {
    const bossWave = !!game.config.waves[s.wave.index]?.boss && s.wave.phase === 'active';
    switch (p.classId) {
      case 'medic':
        // Поле лікує всіх у радіусі 4 м, і себе теж.
        out.ability = s.players.some(
          (o) => !o.down && o.hp < o.maxHp * 0.65 && sq(o.x - p.x) + sq(o.y - p.y) < 16,
        );
        break;
      case 'tech':
        // ЕМІ валить дронів: двох досить; по наземних — коли тиснуть гуртом.
        out.ability = drones >= 2 || near >= 4;
        break;
      case 'engineer':
        // Щит-сфера — від обстрілу й натовпу.
        out.ability = danger || near >= 3;
        break;
      default:
        // Перевантаження — коли є в кого стріляти: гурт або бос у прицілі.
        out.ability = p.target >= 0 && (near >= 3 || bossWave);
    }
  }
}
