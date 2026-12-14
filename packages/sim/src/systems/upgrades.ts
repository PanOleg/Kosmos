import { fighterCount, isArmored } from '../config/classes';
import {
  BUY_LIFE,
  BUY_MEDKIT,
  MAX_UPGRADE_LEVEL,
  OVERFLOW,
  UPGRADES,
  UPGRADE_ORDER,
  type UpgradeId,
} from '../config/upgrades';
import type { Player } from '../entities/player';
import { REVIVE } from '../config/revive';
import { emit } from '../events';
import { secToTicks } from '../math';
import { MOD } from '../config/modules';
import { hasMod, moduleBuy } from './modules';
import type { Game } from '../state';

/** Магазин відкритий у паузі перед хвилею (DECISIONS.md, п. 26). */
export function shopOpen(game: Game): boolean {
  return (
    game.config.rules.shop && game.state.phase === 'playing' && game.state.wave.phase === 'pause'
  );
}

/**
 * Ціна наступного рівня; null — уже максимум. У «Без кінця» (endless) зброя й броня після
 * третього рівня купуються далі, щоразу дорожче (OVERFLOW).
 */
export function upgradePrice(p: Player, id: UpgradeId, endless = false): number | null {
  const lvl = p.upg[id];
  if (lvl < MAX_UPGRADE_LEVEL) return UPGRADES[id].prices[lvl]!;
  if (!endless || id === 'ability') return null;
  return OVERFLOW.basePrice + OVERFLOW.priceStep * (lvl - MAX_UPGRADE_LEVEL);
}

/** Цілі деталі гравця: частки від спільного поділу накопичуються, але купують цілими. */
export function wholeParts(p: Player): number {
  return Math.floor(p.parts + 1e-6);
}

export function weaponDamageMul(p: Player): number {
  const lvl = p.upg.weapon;
  return (
    1 +
    UPGRADES.weapon.damagePerLevel * Math.min(lvl, MAX_UPGRADE_LEVEL) +
    OVERFLOW.damagePerLevel * Math.max(0, lvl - MAX_UPGRADE_LEVEL)
  );
}

/** Перезарядка здібності з урахуванням покращення, тики. */
export function abilityCooldownTicks(game: Game, p: Player): number {
  const base = game.config.classes[p.classId].abilityCooldown;
  return secToTicks(base * (1 - UPGRADES.ability.cooldownPerLevel * p.upg.ability));
}

/** Третій рівень здібності посилює ефект. */
export function abilityBoosted(p: Player): boolean {
  return p.upg.ability >= MAX_UPGRADE_LEVEL;
}

/** Скільки здоров'я повертає аптечка цьому гравцеві (Польовий ремонт — більше). */
export function medkitHeal(p: Player): number {
  return hasMod(p, 'M_FIELD_KIT') ? MOD.fieldKit.heal : UPGRADES.medkit.heal;
}

export function updateUpgrades(game: Game): void {
  const open = shopOpen(game);
  for (const p of game.state.players) {
    const item = p.buyPressed;
    if (item === 0) continue;
    // Картки модулів ідуть перед магазином і не залежать від нього (R167).
    if (moduleBuy(game, p, item) || !open) continue;
    if (item === BUY_LIFE) {
      // Соло: додаткове життя, раз за матч (DECISIONS.md, п. 12).
      const price = REVIVE.soloLifePrice;
      if (
        fighterCount(game.state.players) !== 1 ||
        isArmored(p.classId) ||
        p.lifeBought ||
        wholeParts(p) < price
      ) {
        emit(game.events, 'purchaseFail', p.x, p.y, 0, 0, p.slot, item);
        continue;
      }
      p.parts -= price;
      p.stats.partsSpent += price;
      p.lifeBought = true;
      p.autoRevives++;
      emit(game.events, 'purchase', p.x, p.y, 0, 0, p.slot, item, 1);
      continue;
    }
    if (item === BUY_MEDKIT) {
      const price = UPGRADES.medkit.price;
      if (p.medkitBought || p.down || p.hp >= p.maxHp || wholeParts(p) < price) {
        emit(game.events, 'purchaseFail', p.x, p.y, 0, 0, p.slot, item);
        continue;
      }
      p.parts -= price;
      p.stats.partsSpent += price;
      p.medkitBought = true;
      p.hp = Math.min(p.maxHp, p.hp + medkitHeal(p));
      emit(game.events, 'purchase', p.x, p.y, 0, 0, p.slot, item, 1);
      continue;
    }
    const id = UPGRADE_ORDER[item - 1];
    if (!id) continue;
    const price = upgradePrice(p, id, game.config.endless);
    if (price === null || wholeParts(p) < price) {
      emit(game.events, 'purchaseFail', p.x, p.y, 0, 0, p.slot, item);
      continue;
    }
    p.parts -= price;
    p.stats.partsSpent += price;
    const extra = p.upg[id] >= MAX_UPGRADE_LEVEL;
    p.upg[id]++;
    if (id === 'armor') {
      // Нова броня одразу дає і запас, і поточне здоров'я.
      const hp = extra ? OVERFLOW.hpPerLevel : UPGRADES.armor.hpPerLevel;
      p.maxHp += hp;
      if (!p.down) p.hp += hp;
    }
    emit(game.events, 'purchase', p.x, p.y, 0, 0, p.slot, item, p.upg[id]);
  }
}
