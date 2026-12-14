import { isArmored, fighterCount } from '../config/classes';
import {
  MOD,
  MODULES,
  MODULE_INDEX,
  MODULE_LIST,
  type ModuleDef,
  type ModuleId,
} from '../config/modules';
import { BUY_REROLL } from '../protocol';
import type { Enemy } from '../entities/enemy';
import { outOfReach } from '../entities/enemy';
import type { Player } from '../entities/player';
import { emit } from '../events';
import { secToTicks, sq } from '../math';
import { createRng, rand, type RngState } from '../rng';
import type { Game } from '../state';
import { SCOUT_CHASE, SCOUT_WINDUP } from '../ai/scout';
import { SNIPER_AIM, SNIPER_HOLD } from '../ai/sniper';
import { damageEnemy } from './damage';
import { wholeParts } from './upgrades';

/** Види подій 'module' (c): картки, узято, перекинуто, деталі замість вибору, модуль спрацював. */
export const MOD_EV_OFFER = 0;
export const MOD_EV_TAKEN = 1;
export const MOD_EV_REROLL = 2;
export const MOD_EV_PARTS = 3;
export const MOD_EV_FIRE = 4;

export function hasMod(p: Player, id: ModuleId): boolean {
  const m = p.mods;
  for (let i = 0; i < m.length; i++) if (m[i] === id) return true;
  return false;
}

/** Хтось у команді має модуль. */
export function teamHas(game: Game, id: ModuleId): boolean {
  for (const p of game.state.players) if (hasMod(p, id)) return true;
  return false;
}

/** Окремий потік від сіда матчу, слота й номера вибору (R175). */
function offerRng(game: Game, p: Player): RngState {
  let h = game.state.modSeed ^ Math.imul(p.slot + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) ^ Math.imul(p.offers + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 13), 0x27d4eb2f) ^ Math.imul(p.rerolls + 1, 0x165667b1);
  return createRng((h ^ (h >>> 16)) >>> 0);
}

/** Що можна запропонувати гравцеві (R172): без узятого, несумісного, «не для» й чужого класу. */
export function modulePool(game: Game, p: Player): ModuleDef[] {
  const solo = fighterCount(game.state.players) === 1;
  return MODULE_LIST.filter((d) => {
    if (d.cls !== 'any' && d.cls !== p.classId) return false;
    if (hasMod(p, d.id)) return false;
    if (d.notFor?.includes(p.classId)) return false;
    if (d.notSolo && solo) return false;
    for (const t of p.mods) {
      if (d.excludes?.includes(t)) return false;
      if (MODULE_LIST[MODULE_INDEX[t]]!.excludes?.includes(d.id)) return false;
    }
    return true;
  });
}

function weight(d: ModuleDef): number {
  return d.rare ? MODULES.rarityWeights.rare : MODULES.rarityWeights.common;
}

function pickWeighted(rng: RngState, list: readonly ModuleDef[]): ModuleDef | undefined {
  let total = 0;
  for (const d of list) total += weight(d);
  let r = rand(rng) * total;
  for (const d of list) {
    r -= weight(d);
    if (r < 0) return d;
  }
  return list[list.length - 1];
}

/**
 * Картки вибору (розділ 9.11 GDD): перша — класовий модуль, решта — спільні; після міні-боса
 * серед карток є рідкісна.
 */
export function buildOffer(game: Game, p: Player, rareGuarantee: boolean): ModuleId[] {
  const rng = offerRng(game, p);
  const pool = modulePool(game, p);
  const own = pool.filter((d) => d.cls !== 'any');
  const common = pool.filter((d) => d.cls === 'any');
  const cards: ModuleDef[] = [];
  const first = pickWeighted(rng, own);
  if (first) cards.push(first);
  while (cards.length < MODULES.cardsPerOffer) {
    let rest = common.filter((d) => !cards.includes(d));
    if (rest.length === 0) rest = own.filter((d) => !cards.includes(d));
    const d = pickWeighted(rng, rest);
    if (!d) break;
    cards.push(d);
  }
  if (rareGuarantee && cards.length > 1 && !cards.some((d) => d.rare)) {
    const rare = common.filter((d) => d.rare && !cards.includes(d));
    const d = pickWeighted(rng, rare);
    if (d) cards[cards.length - 1] = d;
  }
  return cards.map((d) => d.id);
}

/**
 * Чи пропонувати модулі після `done` завершених звичайних хвиль із `total` (R166, розділ 9.11):
 * після кожної другої, крім останньої звичайної. Хвилі з босами не рахуються.
 */
export function offersAfter(done: number, total: number): boolean {
  return done >= MODULES.offerEvery && done % MODULES.offerEvery === 0 && done < total;
}

/**
 * Початок паузи перед хвилею `index`: картки кожному бійцеві (Малюк модулів не обирає, R176).
 * Хто вже вичерпав вибори, дістає деталі. Пауза з вибором довша (R167). Повертає, чи був вибір.
 */
export function offerModules(game: Game, index: number): boolean {
  const waves = game.config.waves;
  const s = game.state;
  const prev = waves[index - 1];
  if (!prev) return false;
  if (prev.boss) {
    if (prev.boss !== 'core') s.modRare = 1;
    return false;
  }
  let done = 0;
  let total = 0;
  for (let i = 0; i < waves.length; i++)
    if (!waves[i]!.boss) {
      total++;
      if (i < index) done++;
    }
  if (!offersAfter(done, total)) return false;
  if (s.modRare > 0) s.modRare = 2;
  let any = false;
  for (const p of s.players) {
    if (isArmored(p.classId)) continue;
    if (p.offers >= MODULES.maxOffers) {
      p.parts += MODULES.partsInsteadOfOffer;
      emit(game.events, 'module', p.x, p.y, 0, 0, p.slot, -1, MOD_EV_PARTS);
      continue;
    }
    p.offer = buildOffer(game, p, s.modRare === 2);
    p.offers++;
    if (p.offer.length === 0) continue;
    any = true;
    emit(game.events, 'module', p.x, p.y, 0, 0, p.slot, -1, MOD_EV_OFFER);
  }
  if (any) s.wave.timer += secToTicks(MODULES.pauseBonus);
  return any;
}

export function takeModule(game: Game, p: Player, id: ModuleId): void {
  p.mods.push(id);
  p.offer = [];
  if (id === 'M_TWIN_DASH') {
    p.ms.charges = MOD.twinDash.charges;
    p.ms.chargeT = 0;
  }
  emit(game.events, 'module', p.x, p.y, 0, 0, p.slot, MODULE_INDEX[id], MOD_EV_TAKEN);
}

/** Ціна наступного перекидання; null — більше не можна. */
export function rerollPrice(p: Player): number | null {
  return MODULES.rerollPrices[p.rerolls] ?? null;
}

/**
 * Кнопки магазину, поки є картки: 1–3 — узяти картку, BUY_REROLL — перекинути. Повертає true,
 * якщо натискання витрачено на вибір (решту бере магазин).
 */
export function moduleBuy(game: Game, p: Player, item: number): boolean {
  if (p.offer.length === 0) return false;
  if (item >= 1 && item <= p.offer.length) {
    takeModule(game, p, p.offer[item - 1]!);
    return true;
  }
  if (item !== BUY_REROLL) return false;
  const price = rerollPrice(p);
  if (price === null || wholeParts(p) < price) {
    emit(game.events, 'purchaseFail', p.x, p.y, 0, 0, p.slot, item);
    return true;
  }
  p.parts -= price;
  p.stats.partsSpent += price;
  p.rerolls++;
  p.offer = buildOffer(game, p, game.state.modRare === 2);
  emit(game.events, 'module', p.x, p.y, 0, 0, p.slot, -1, MOD_EV_REROLL);
  return true;
}

/** Кінець паузи: хто не вибрав, дістає першу картку (R170). */
export function autoPickModules(game: Game): void {
  for (const p of game.state.players) if (p.offer.length > 0) takeModule(game, p, p.offer[0]!);
  if (game.state.modRare === 2) game.state.modRare = 0;
}

/** Множник шкоди пострілу від модулів стрільця (Опора, Фокус, Перший постріл, Реактор, Месник). */
export function shotMul(p: Player, e: Enemy, index: number): number {
  if (p.mods.length === 0) return 1;
  const ms = p.ms;
  let m = 1;
  if (hasMod(p, 'M_STEADY') && ms.stillT >= secToTicks(MOD.steady.after)) m *= MOD.steady.damageMul;
  if (hasMod(p, 'M_FOCUS')) {
    if (ms.focusIdx === index) ms.focusN = Math.min(MOD.focus.maxStacks, ms.focusN + 1);
    else {
      ms.focusIdx = index;
      ms.focusN = 0;
    }
    m *= 1 + MOD.focus.perHit * ms.focusN;
  }
  if (hasMod(p, 'M_OPENER') && e.hp >= e.maxHp) m *= MOD.opener.damageMul;
  if (hasMod(p, 'M_REACTOR') && sq(p.x) + sq(p.y) < sq(MOD.reactor.radius))
    m *= MOD.reactor.damageMul;
  if (ms.avengeT > 0) m *= MOD.avenger.damageMul;
  return m;
}

/** Множник швидкості руху (Адреналін, Месник). */
export function speedMul(p: Player): number {
  let m = 1;
  if (p.ms.adrenT > 0) m *= MOD.adrenaline.speedMul;
  if (p.ms.avengeT > 0) m *= MOD.avenger.speedMul;
  return m;
}

/** Сповільнити ворога (Придушення, Транквілізатор); Ядро не рухається й так. */
export function chill(e: Enemy, slow: number, sec: number): void {
  if (e.type === 'core') return;
  e.chillMul = Math.min(e.chillMul, 1 - slow);
  e.chillT = Math.max(e.chillT, secToTicks(sec));
}

/** Транквілізатор збиває прицілювання Снайпер-дрону. */
export function breakAim(e: Enemy): void {
  if (e.type === 'sniper' && e.ai === SNIPER_AIM) {
    e.ai = SNIPER_HOLD;
    e.aiT = 0;
    e.exposed = false;
  }
}

/** Ривок крізь удар (зону чи кулю) повертає ривок — не частіше ніж раз на 3 с. */
export function cleanDodge(game: Game, p: Player): void {
  if (p.dashT === 0 || p.ms.cleanCd > 0 || !hasMod(p, 'M_CLEAN_DODGE')) return;
  if (hasMod(p, 'M_TWIN_DASH')) p.ms.charges = Math.min(MOD.twinDash.charges, p.ms.charges + 1);
  else p.dashCd = Math.min(p.dashCd, p.dashT);
  p.ms.cleanCd = secToTicks(MOD.cleanDodge.cooldown);
  emit(game.events, 'module', p.x, p.y, 0, 0, p.slot, MODULE_INDEX.M_CLEAN_DODGE, MOD_EV_FIRE);
}

/** Іскри: ворог, що вдарив упритул, дістає шкоду. */
export function meleeSparks(game: Game, p: Player, e: Enemy, index: number): void {
  if (!e.alive || e.sparkCd > 0 || !hasMod(p, 'M_SPARKS')) return;
  e.sparkCd = secToTicks(MOD.sparks.cooldown);
  const dx = e.x - p.x;
  const dy = e.y - p.y;
  const l = Math.sqrt(dx * dx + dy * dy) || 1;
  damageEnemy(game, e, index, MOD.sparks.damage, dx / l, dy / l, 0, p.slot);
}

/** Вибух навколо точки: Розрив, Нова. */
export function blast(
  game: Game,
  x: number,
  y: number,
  radius: number,
  damage: number,
  knock: number,
  bySlot: number,
): void {
  const s = game.state;
  const r2 = radius * radius;
  for (let i = 0; i < s.enemies.length; i++) {
    const e = s.enemies[i]!;
    if (!e.alive || outOfReach(e)) continue;
    const d2 = sq(e.x - x) + sq(e.y - y);
    if (d2 > sq(radius + e.radius) && d2 > r2) continue;
    const l = Math.sqrt(d2) || 1;
    damageEnemy(game, e, i, damage, (e.x - x) / l, (e.y - y) / l, knock, bySlot);
  }
}

/** Відстань² від точки до відрізка. */
function segDist2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return sq(px - ax - dx * t) + sq(py - ay - dy * t);
}

/** Щотіку після руху гравців: таймери модулів, ударний ривок, статичний слід, Месник. */
export function updateModules(game: Game): void {
  const s = game.state;
  let anyDown = -1;
  for (const o of s.players) if (o.down && !isArmored(o.classId)) anyDown = o.slot;
  for (const p of s.players) {
    if (p.mods.length === 0) continue;
    const ms = p.ms;
    if (ms.cleanCd > 0) ms.cleanCd--;
    if (ms.adrenT > 0) ms.adrenT--;
    if (hasMod(p, 'M_AVENGER')) {
      let other = false;
      if (anyDown >= 0) for (const o of s.players) if (o !== p && o.down) other = true;
      if (other && !p.down) ms.avengeT = secToTicks(MOD.avenger.after);
      else if (ms.avengeT > 0) ms.avengeT--;
    }
    if (p.down) continue;
    if (p.dashT > 0 && hasMod(p, 'M_SHOCK_DASH')) shockDash(game, p);
    if (ms.stT > 0) {
      ms.stT--;
      staticTrail(game, p);
    }
  }
}

function shockDash(game: Game, p: Player): void {
  const s = game.state;
  const half = MOD.shockDash.width / 2;
  const hit = p.ms.shock;
  for (let i = 0; i < s.enemies.length; i++) {
    const e = s.enemies[i]!;
    if (!e.alive || e.air || outOfReach(e)) continue;
    if (sq(e.x - p.x) + sq(e.y - p.y) > sq(half + e.radius + game.config.player.radius)) continue;
    let k = 0;
    while (k < hit.length && hit[k] !== -1 && hit[k] !== i) k++;
    if (k >= hit.length || hit[k] === i) continue;
    hit[k] = i;
    damageEnemy(game, e, i, MOD.shockDash.damage, p.dashDx, p.dashDy, MOD.shockDash.knock, p.slot);
  }
}

function staticTrail(game: Game, p: Player): void {
  const s = game.state;
  const ms = p.ms;
  const half = MOD.static.width / 2;
  const stun = secToTicks(MOD.static.stun);
  for (const e of s.enemies) {
    if (!e.alive || e.air || e.staticCd > 0) continue;
    if (e.type === 'foreman' || e.type === 'core') continue;
    if (segDist2(e.x, e.y, ms.stX0, ms.stY0, ms.stX1, ms.stY1) > sq(half + e.radius)) continue;
    e.stun = Math.max(e.stun, stun);
    e.staticCd = secToTicks(MOD.static.cooldown);
    if (e.type === 'scout' && e.ai === SCOUT_WINDUP) e.ai = SCOUT_CHASE;
  }
}
