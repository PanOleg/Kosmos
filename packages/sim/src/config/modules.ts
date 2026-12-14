import type { ClassId } from './balance';

/**
 * Модулі (P-01, пункт беклогу 2-05, R165–R177). Склад, рідкість, сила й несумісність — з
 * `docs/документи/дані/пропозиції.json` (блок `modules`); числа ефектів — з того самого
 * переліку. Що додано понад перелік (сила відкидання, ширина сліду), позначено коментарем
 * і записано в DECISIONS 138.
 */
export type ModuleId =
  | 'M_MAGNET'
  | 'M_TWIN_DASH'
  | 'M_LONG_DASH'
  | 'M_SHOCK_DASH'
  | 'M_CLEAN_DODGE'
  | 'M_SECOND_WIND'
  | 'M_FIELD_KIT'
  | 'M_ADRENALINE'
  | 'M_STEADY'
  | 'M_FOCUS'
  | 'M_OPENER'
  | 'M_BACKSTAB'
  | 'M_PIERCE'
  | 'M_RICOCHET'
  | 'M_GUARDIAN'
  | 'M_AVENGER'
  | 'M_SPARKS'
  | 'M_REACTOR'
  | 'A_COOLANT'
  | 'A_SUPPRESS'
  | 'A_BURST'
  | 'E_SLUG'
  | 'E_WIDE'
  | 'E_NOVA'
  | 'D_BEACON'
  | 'D_OVERHEAL'
  | 'D_TRANQ'
  | 'T_FORK'
  | 'T_GROUND'
  | 'T_STATIC';

export interface ModuleDef {
  id: ModuleId;
  /** 'any' — спільний; інакше — модуль одного класу. */
  cls: ClassId | 'any';
  rare: boolean;
  /** Оцінка сили з аналізу (частка до сили бійця), для межі R173. */
  power: number;
  excludes?: ModuleId[];
  /** Класи, яким модуль не пропонується. */
  notFor?: ClassId[];
  /** Не пропонується, коли боєць один. */
  notSolo?: boolean;
}

const m = (
  id: ModuleId,
  cls: ModuleDef['cls'],
  rare: boolean,
  power: number,
  extra: Partial<ModuleDef> = {},
): ModuleDef => ({ id, cls, rare, power, ...extra });

export const MODULE_LIST: readonly ModuleDef[] = [
  m('M_MAGNET', 'any', false, 0.02),
  m('M_TWIN_DASH', 'any', false, 0.08, { excludes: ['M_LONG_DASH'] }),
  m('M_LONG_DASH', 'any', false, 0.06, { excludes: ['M_TWIN_DASH'] }),
  m('M_SHOCK_DASH', 'any', false, 0.07, { excludes: ['T_STATIC'] }),
  m('M_CLEAN_DODGE', 'any', true, 0.08),
  m('M_SECOND_WIND', 'any', false, 0.1),
  m('M_FIELD_KIT', 'any', false, 0.06),
  m('M_ADRENALINE', 'any', false, 0.05, { excludes: ['M_STEADY'] }),
  m('M_STEADY', 'any', false, 0.1, { excludes: ['M_ADRENALINE'] }),
  m('M_FOCUS', 'any', false, 0.1, { excludes: ['M_OPENER'] }),
  m('M_OPENER', 'any', false, 0.1, { excludes: ['M_FOCUS'] }),
  m('M_BACKSTAB', 'any', true, 0.1),
  m('M_PIERCE', 'any', true, 0.12, { excludes: ['M_RICOCHET', 'A_BURST'], notFor: ['tech'] }),
  m('M_RICOCHET', 'any', true, 0.1, { excludes: ['M_PIERCE'], notFor: ['tech'] }),
  m('M_GUARDIAN', 'any', false, 0.05, { notSolo: true }),
  m('M_AVENGER', 'any', true, 0.06, { notSolo: true }),
  m('M_SPARKS', 'any', false, 0.05),
  m('M_REACTOR', 'any', false, 0.08),
  m('A_COOLANT', 'assault', true, 0.12),
  m('A_SUPPRESS', 'assault', false, 0.06),
  m('A_BURST', 'assault', true, 0.12, { excludes: ['M_PIERCE'] }),
  m('E_SLUG', 'engineer', true, 0.1, { excludes: ['E_WIDE'] }),
  m('E_WIDE', 'engineer', false, 0.06, { excludes: ['E_SLUG'] }),
  m('E_NOVA', 'engineer', false, 0.07),
  m('D_BEACON', 'medic', false, 0.1),
  m('D_OVERHEAL', 'medic', true, 0.1),
  m('D_TRANQ', 'medic', false, 0.07),
  m('T_FORK', 'tech', false, 0.09),
  m('T_GROUND', 'tech', true, 0.11),
  m('T_STATIC', 'tech', false, 0.07, { excludes: ['M_SHOCK_DASH'] }),
];

/** Номер модуля в переліку — для подій і рендеру. */
export const MODULE_INDEX: Readonly<Record<ModuleId, number>> = Object.fromEntries(
  MODULE_LIST.map((d, i) => [d.id, i]),
) as Record<ModuleId, number>;

export function moduleDef(id: string): ModuleDef | undefined {
  const i = (MODULE_INDEX as Record<string, number | undefined>)[id];
  return i === undefined ? undefined : MODULE_LIST[i];
}

/** Правила вибору (R166–R175, розділ 9.11 GDD). */
export const MODULES = {
  minCount: 24,
  minPerClass: 3,
  rarityWeights: { common: 3, rare: 1 },
  maxPower: 0.15,
  maxTotalPower: 0.5,
  perMatch: 4,
  maxOffers: 6,
  /** Вибір — після кожної другої хвилі: 2, 4, 6, 8 у стандартному матчі з 9 хвиль. */
  offerEvery: 2,
  offerAfterWaves: [2, 4, 6, 8],
  cardsPerOffer: 3,
  pauseBonus: 6,
  rerollPrices: [5, 10, 15],
  partsInsteadOfOffer: 10,
};

/** Числа ефектів модулів. Час — секунди, відстань — метри. */
export const MOD = {
  magnet: { radius: 3.5 },
  twinDash: { charges: 2, recharge: 2 },
  longDash: { distance: 5.5, duration: 0.28 },
  /** Сила відкидання — наша (у переліку лише «відкидає»). */
  shockDash: { damage: 30, width: 1.2, knock: 8 },
  cleanDodge: { cooldown: 3 },
  secondWind: { below: 0.25, shield: 30, duration: 4 },
  fieldKit: { heal: 80 },
  adrenaline: { speedMul: 1.2, duration: 2 },
  steady: { after: 1, damageMul: 1.15 },
  focus: { perHit: 0.03, maxStacks: 5 },
  opener: { damageMul: 1.6 },
  backstab: { armoredMul: 4, otherMul: 1.2 },
  pierce: { damageMul: 0.5 },
  ricochet: { range: 4, damageMul: 0.6 },
  guardian: { holdMul: 0.5, hpFrac: 0.75 },
  avenger: { damageMul: 1.25, speedMul: 1.15, after: 5 },
  sparks: { damage: 20, cooldown: 0.5 },
  reactor: { radius: 10.5, damageMul: 1.12 },
  coolant: { overheat: 1 },
  suppress: { slow: 0.3, duration: 1 },
  burst: { every: 5, damage: 8, radius: 1.5 },
  slug: { pellets: 3, damage: 16, spreadDeg: 10, range: 10 },
  wide: { pellets: 8, damage: 6, spreadDeg: 36, knockback: 0.9 },
  /** Сила відкидання — наша, як в ударного ривка. */
  nova: { damage: 30, radius: 3, knock: 8 },
  beacon: { radius: 6, duration: 7 },
  overheal: { max: 30, duration: 6 },
  tranq: { every: 4, slow: 0.4, duration: 2 },
  fork: { extraJumps: 1 },
  ground: { damageMul: 1.3 },
  /** Ширина сліду — наша: як смуга ударного ривка. */
  static: { duration: 2, stun: 0.7, cooldown: 3, width: 1.2 },
};
