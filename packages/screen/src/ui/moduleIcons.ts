import type { ModuleId } from '@horizon/sim';

/**
 * Значки модулів (2-05, R177): щоб вибрати міг і той, хто не читає. Символи шрифту, без
 * окремих файлів; однакові для обох мов.
 */
export const MODULE_ICON: Readonly<Record<ModuleId, string>> = {
  M_MAGNET: '🧲',
  M_TWIN_DASH: '⏩',
  M_LONG_DASH: '➶',
  M_SHOCK_DASH: '💥',
  M_CLEAN_DODGE: '↺',
  M_SECOND_WIND: '🛡',
  M_FIELD_KIT: '✚',
  M_ADRENALINE: '💓',
  M_STEADY: '⚓',
  M_FOCUS: '🎯',
  M_OPENER: '①',
  M_BACKSTAB: '↩',
  M_PIERCE: '➹',
  M_RICOCHET: '⤳',
  M_GUARDIAN: '🤝',
  M_AVENGER: '⚔',
  M_SPARKS: '✴',
  M_REACTOR: '☢',
  A_COOLANT: '❄',
  A_SUPPRESS: '⏬',
  A_BURST: '✸',
  E_SLUG: '●',
  E_WIDE: '◔',
  E_NOVA: '✺',
  D_BEACON: '📍',
  D_OVERHEAL: '⊕',
  D_TRANQ: '💤',
  T_FORK: '⑂',
  T_GROUND: '⏚',
  T_STATIC: '⚡',
};

/** Картка модуля мовою екрана: значок, назва, опис, рідкість. */
export interface ModuleCard {
  icon: string;
  name: string;
  text: string;
  rare: boolean;
}
