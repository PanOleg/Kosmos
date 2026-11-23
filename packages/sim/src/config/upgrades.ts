/** Покращення з BALANCE.md і DECISIONS.md (п. 26). */
export type UpgradeId = 'weapon' | 'armor' | 'ability';

export { BUY_WEAPON, BUY_ARMOR, BUY_ABILITY, BUY_MEDKIT, BUY_LIFE } from '../protocol';

export const UPGRADE_ORDER: UpgradeId[] = ['weapon', 'armor', 'ability'];

export const UPGRADES = {
  weapon: { prices: [15, 30, 45], damagePerLevel: 0.2 },
  armor: { prices: [15, 30, 45], hpPerLevel: 25 },
  ability: { prices: [20, 35, 50], cooldownPerLevel: 0.2 },
  medkit: { price: 8, heal: 50 },
  /** Посилення здібності на 3-му рівні. */
  abilityBoost: {
    overloadDuration: 7,
    shieldHp: 130,
    shieldRadius: 7,
    healPerSecond: 25,
    empRadius: 9,
  },
};

export const MAX_UPGRADE_LEVEL = 3;

/**
 * «Без кінця»: після третього рівня зброю й броню можна купувати далі — щоразу дорожче й
 * за малий приріст, щоб деталям було куди йти. Здібність лишається на трьох рівнях
 * (перезарядку нескінченно скорочувати не можна).
 */
export const OVERFLOW = {
  basePrice: 60,
  priceStep: 20,
  damagePerLevel: 0.05,
  hpPerLevel: 10,
};
