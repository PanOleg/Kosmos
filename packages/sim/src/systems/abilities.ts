import { ABILITIES, isArmored } from '../config/classes';
import type { Player } from '../entities/player';
import { emit } from '../events';
import { TICKS_PER_SEC, secToTicks } from '../math';
import type { Game } from '../state';
import { SCOUT_CHASE, SCOUT_WINDUP } from '../ai/scout';
import { UPGRADES } from '../config/upgrades';
import { abilityBoosted, abilityCooldownTicks } from './upgrades';

/** Індекс класу в подіях: рендер вибирає ефект за ним. */
export const ABILITY_CLASS_INDEX = { assault: 0, engineer: 1, medic: 2, tech: 3, kid: 4 } as const;

/** 0..1: частка готовності здібності; 1 — можна тиснути. Для кільця на пульті й у HUD. */
export function abilityReadiness(game: Game, p: Player): number {
  if (p.abilityT > 0 || p.overheatT > 0) return 0;
  const total = abilityCooldownTicks(game, p);
  return total > 0 ? Math.max(0, 1 - p.abilityCd / total) : 1;
}

export function updateAbilities(game: Game): void {
  const s = game.state;
  for (const p of s.players) {
    if (p.abilityCd > 0) p.abilityCd--;
    if (p.shieldT > 0 && --p.shieldT === 0) p.shield = 0;
    if (p.overheatT > 0) p.overheatT--;
    if (p.abilityT > 0) {
      p.abilityT--;
      tickActive(game, p);
      if (p.abilityT === 0) endAbility(game, p);
    }
    if (p.down || !p.abilityPressed || p.abilityCd > 0 || p.abilityT > 0 || p.overheatT > 0)
      continue;
    // Малюк здібності не має: кнопка лишається тільки для підйому напарника.
    if (p.classId === 'kid') continue;
    // Перезарядка рахується від натискання; для тривалих здібностей — включно з дією,
    // як у BALANCE (15 с у Штурмовика охоплюють 5 с перевантаження й 2 с перегріву).
    p.abilityCd = abilityCooldownTicks(game, p);
    activate(game, p);
  }
}

function activate(game: Game, p: Player): void {
  const s = game.state;
  const boost = abilityBoosted(p);
  // value — ефективний радіус/довжина для рендеру (з урахуванням посилення).
  const fxSize =
    p.classId === 'tech'
      ? boost
        ? UPGRADES.abilityBoost.empRadius
        : ABILITIES.emp.radius
      : p.classId === 'engineer'
        ? boost
          ? UPGRADES.abilityBoost.shieldRadius
          : ABILITIES.shield.radius
        : 0;
  emit(
    game.events,
    'ability',
    p.x,
    p.y,
    p.fx,
    p.fy,
    p.slot,
    ABILITY_CLASS_INDEX[p.classId],
    fxSize,
  );
  switch (p.classId) {
    case 'assault':
      p.abilityT = secToTicks(
        boost ? UPGRADES.abilityBoost.overloadDuration : ABILITIES.overload.duration,
      );
      break;
    case 'medic':
      p.abilityT = secToTicks(ABILITIES.healField.duration);
      break;
    case 'engineer': {
      // Щит-сфера кожному, хто стоїть поруч, і собі; повторний щит оновлює, а не додається.
      const cfg = ABILITIES.shield;
      const radius = boost ? UPGRADES.abilityBoost.shieldRadius : cfg.radius;
      const hp = boost ? UPGRADES.abilityBoost.shieldHp : cfg.hp;
      for (const o of s.players) {
        if (o.down || isArmored(o.classId)) continue;
        if ((o.x - p.x) ** 2 + (o.y - p.y) ** 2 > radius * radius) continue;
        o.shield = o.shieldMax = hp;
        o.shieldT = secToTicks(cfg.duration);
      }
      break;
    }
    case 'tech': {
      const cfg = ABILITIES.emp;
      const radius = boost ? UPGRADES.abilityBoost.empRadius : cfg.radius;
      const r2 = radius * radius;
      const stun = secToTicks(cfg.stun);
      for (const e of s.enemies) {
        if (!e.alive) continue;
        if ((e.x - p.x) ** 2 + (e.y - p.y) ** 2 > r2) continue;
        // Прораба ланцюжком ЕМІ не втримати: він глухне лише на частку часу.
        e.stun = Math.max(e.stun, e.type === 'foreman' ? Math.round(stun * cfg.bossStunMul) : stun);
        // Замах переривається: заглушений Скаут починає атаку спочатку.
        if (e.type === 'scout' && e.ai === SCOUT_WINDUP) e.ai = SCOUT_CHASE;
      }
      break;
    }
  }
}

function tickActive(game: Game, p: Player): void {
  if (p.classId !== 'medic' || p.down) return;
  const cfg = ABILITIES.healField;
  const r2 = cfg.radius * cfg.radius;
  const amount =
    (abilityBoosted(p) ? UPGRADES.abilityBoost.healPerSecond : cfg.perSecond) / TICKS_PER_SEC;
  // Поле рухається разом із Медиком і лікує всіх живих поруч, включно з ним самим.
  for (const o of game.state.players) {
    if (o.down || o.hp >= o.maxHp) continue;
    if ((o.x - p.x) ** 2 + (o.y - p.y) ** 2 > r2) continue;
    o.hp = Math.min(o.maxHp, o.hp + amount);
  }
}

function endAbility(game: Game, p: Player): void {
  if (p.classId === 'assault') p.overheatT = secToTicks(ABILITIES.overload.overheat);
  emit(game.events, 'abilityEnd', p.x, p.y, 0, 0, p.slot, ABILITY_CLASS_INDEX[p.classId]);
}
