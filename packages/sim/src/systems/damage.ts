import { isArmored } from '../config/classes';
import { ENEMIES, FOREMAN } from '../config/enemies';
import { addCargo, capsuleShare } from './capsules';
import type { Enemy } from '../entities/enemy';
import type { Player } from '../entities/player';
import { emit } from '../events';
import type { Game } from '../state';
import { dropParts } from './pickups';
import { onPlayerDown } from './revive';
import { corePhaseDown, onCoreKilled, coreDamageMul } from '../ai/core';
import { MOD, MODULE_INDEX } from '../config/modules';
import { secToTicks } from '../math';
import { blast, cleanDodge, hasMod, MOD_EV_FIRE, teamHas } from './modules';

export function damagePlayer(
  game: Game,
  p: Player,
  amount: number,
  fromX: number,
  fromY: number,
): void {
  if (p.down || amount <= 0) return;
  if (p.invuln > 0) {
    // Чисте ухилення: ривок крізь удар повертає ривок.
    if (p.mods.length > 0) cleanDodge(game, p);
    return;
  }
  if (isArmored(p.classId)) {
    emit(game.events, 'armorBlock', p.x, p.y, fromX, fromY, p.slot);
    return;
  }
  // Щит-сфера Інженера поглинає шкоду першою.
  if (p.shield > 0) {
    const absorbed = Math.min(p.shield, amount);
    p.shield -= absorbed;
    amount -= absorbed;
    if (p.shield <= 0) {
      p.shieldT = 0;
      // Нова: щит-сферу Інженера зламано шкодою — вибух навколо носія.
      const by = game.state.players[p.shieldBy];
      p.shieldBy = -1;
      if (by && hasMod(by, 'E_NOVA'))
        blast(game, p.x, p.y, MOD.nova.radius, MOD.nova.damage, MOD.nova.knock, by.slot);
    }
    emit(game.events, 'armorBlock', p.x, p.y, fromX, fromY, p.slot, 1, absorbed);
    if (amount <= 0) return;
  }
  p.hp -= amount;
  p.stats.damageTaken += amount;
  emit(game.events, 'playerHit', p.x, p.y, fromX, fromY, p.slot, 0, amount);
  if (p.hp <= 0) knockDown(game, p);
  else if (
    p.hp < p.maxHp * MOD.secondWind.below &&
    !p.ms.windUsed &&
    p.mods.length > 0 &&
    hasMod(p, 'M_SECOND_WIND')
  ) {
    // Запасний щит: раз за хвилю, коли здоров'я падає нижче чверті.
    p.ms.windUsed = true;
    p.shield = Math.max(p.shield, MOD.secondWind.shield);
    p.shieldMax = Math.max(p.shield, p.shieldMax);
    p.shieldT = Math.max(p.shieldT, secToTicks(MOD.secondWind.duration));
    p.shieldBy = -1;
    emit(game.events, 'module', p.x, p.y, 0, 0, p.slot, MODULE_INDEX.M_SECOND_WIND, MOD_EV_FIRE);
  }
}

/** Гравець падає незалежно від здоров'я й невразливості (затягнуло в шлюз). */
export function knockDown(game: Game, p: Player): void {
  if (p.down || isArmored(p.classId)) return;
  p.hp = 0;
  p.shield = 0;
  p.shieldT = 0;
  p.down = true;
  p.target = -1;
  onPlayerDown(p);
  emit(game.events, 'playerDown', p.x, p.y, 0, 0, p.slot);
}

/** kx, ky — напрям відкидання (одиничний), knock — його сила в м/с. */
export function damageEnemy(
  game: Game,
  e: Enemy,
  index: number,
  amount: number,
  kx: number,
  ky: number,
  knock: number,
  bySlot: number,
  /** Влучання в слабке місце (спина Панцира, Павук у польоті) — рендер показує крит. */
  weak = false,
): void {
  if (!e.alive) return;
  // Модифікатор «Скляна гармата»: гравці б'ють сильніше (вороги — теж, через mods).
  if (bySlot >= 0) {
    amount *= game.config.rules.playerDamageMul;
    // Заземлення: заглушені вороги дістають більше від усіх гравців.
    if (e.stun > 0 && teamHas(game, 'T_GROUND')) amount *= MOD.ground.damageMul;
  }
  // Ядро між фазами невразливе: удар видно, але шкоди немає.
  if (e.type === 'core' && game.state.boss.transition > 0) {
    emit(game.events, 'armor', e.x, e.y, -kx, -ky, index);
    return;
  }
  // Щит від Ремонтника поглинає шкоду першим.
  if (e.shield > 0) {
    const absorbed = Math.min(e.shield, amount);
    e.shield -= absorbed;
    amount -= absorbed;
    if (e.shield <= 0) emit(game.events, 'shieldBreak', e.x, e.y, 0, 0, index);
    if (amount <= 0) {
      emit(game.events, 'hit', e.x, e.y, kx, ky, index, bySlot, 0);
      return;
    }
  }
  // Слабкі місця Ядра (P-13): турелі-щит, перевантаження, вікно пульта, спина.
  if (e.type === 'core') amount *= coreDamageMul(game, e, kx, ky);
  e.hp -= amount;
  const p = game.state.players[bySlot];
  if (p) p.stats.damageDealt += amount;
  if (knock > 0) {
    e.vx += kx * knock;
    e.vy += ky * knock;
    e.stagger = Math.max(e.stagger, 3);
  }
  emit(game.events, weak ? 'weakHit' : 'hit', e.x, e.y, kx, ky, index, bySlot, amount);
  if (e.hp <= 0) {
    if (e.type === 'core' && corePhaseDown(game, e, index)) return;
    if (weak) game.state.tally[e.type].weakKills++;
    killEnemy(game, e, index, bySlot);
  }
}

export function killEnemy(game: Game, e: Enemy, index: number, bySlot: number): void {
  e.alive = false;
  e.hp = 0;
  game.state.enemiesAlive--;
  game.state.tally[e.type].kills++;
  const p = game.state.players[bySlot];
  if (p) {
    p.stats.kills++;
    if (p.mods.length > 0 && hasMod(p, 'M_ADRENALINE'))
      p.ms.adrenT = secToTicks(MOD.adrenaline.duration);
  }
  let parts = ENEMIES[e.type].parts;
  if (e.summoned) {
    // Підкріплення боса: деталі лише до стелі за хвилю (I-06).
    const w = game.state.wave;
    parts = Math.max(0, Math.min(parts, FOREMAN.scoutPartsCap - w.summonedParts));
    w.summonedParts += parts;
  }
  emit(game.events, 'kill', e.x, e.y, e.vx, e.vy, index, bySlot, parts);
  // Капсули (P-14): частка деталей іде у вантаж хвилі й прилетить у центр.
  const share = parts > 0 ? capsuleShare(game) : 0;
  if (share > 0) addCargo(game, parts * share);
  if (parts * (1 - share) > 0) dropParts(game, e.x, e.y, parts * (1 - share));
  // Смерть Прораба позбавляє хвилю підкріплення: решта груп не з'явиться (п. 36).
  if (e.type === 'core') {
    const w = game.state.wave;
    const def = game.config.waves[w.index];
    if (def) w.nextGroup = def.groups.length;
    emit(game.events, 'bossDown', e.x, e.y, 0, 0, index, 1);
    onCoreKilled(game);
  }
  if (e.type === 'foreman') {
    const w = game.state.wave;
    const def = game.config.waves[w.index];
    if (def) w.nextGroup = def.groups.length;
    emit(game.events, 'bossDown', e.x, e.y, 0, 0, index);
  }
  for (const pl of game.state.players) if (pl.target === index) pl.target = -1;
}
