/**
 * Розрахунок економіки матчу з чисел конфігу (GDD, розділ 9.4): скільки деталей випадає за
 * хвилю й до головного боса. Без стану гри — для інваріантів (пункт 1.1-07) і вирівнювання
 * доходу між складностями (пункт 1.1-08). Ту саму кількість ворогів у групі рахує система
 * хвиль (`groupUnits`), тож розрахунок і гра не розійдуться.
 */
import { AIR_TYPES, ENEMIES, SWARM, type EnemyType } from './config/enemies';
import { PRESETS, swarmCount, type DifficultyMods } from './config/difficulty';
import { PLAYER_COUNT_MUL, type WaveDef } from './config/waves';
import { UPGRADE_ORDER, UPGRADES } from './config/upgrades';

const BOSSES: ReadonlySet<EnemyType> = new Set(['foreman', 'core']);

/** Скільки груп (роїв, ворогів) з'являється для `fighters` бійців; бос завжди один. */
export function groupCount(
  mods: DifficultyMods,
  type: EnemyType,
  base: number,
  fighters: number,
): number {
  // Бос завжди один; більшій команді він стає міцнішим (DECISIONS.md, п. 39).
  if (BOSSES.has(type)) return base;
  const mul =
    PLAYER_COUNT_MUL[Math.min(fighters, PLAYER_COUNT_MUL.length - 1)]! *
    mods.enemyCount *
    (AIR_TYPES.has(type) ? mods.droneRate : 1);
  return Math.max(1, Math.round(base * mul));
}

/** Скільки окремих ворогів дає група (рій — дрони поштучно). */
export function groupUnits(
  mods: DifficultyMods,
  type: EnemyType,
  base: number,
  fighters: number,
): number {
  const c = groupCount(mods, type, base, fighters);
  return type === 'swarm' ? c * swarmCount(mods, SWARM.count) : c;
}

/** Деталі за хвилю без підкріплень, які кличуть боси, і без `rules.partsMul`. */
export function waveParts(mods: DifficultyMods, wave: WaveDef, fighters: number): number {
  let sum = 0;
  for (const g of wave.groups)
    sum += groupUnits(mods, g.type, g.count, fighters) * ENEMIES[g.type].parts;
  return sum * wave.partsMul;
}

/** Деталі всієї команди за хвилі перед головним босом (Ядром). */
export function partsBeforeCore(
  mods: DifficultyMods,
  waves: readonly WaveDef[],
  fighters: number,
): number {
  let sum = 0;
  for (const w of waves) {
    if (w.boss === 'core') break;
    sum += waveParts(mods, w, fighters);
  }
  return sum;
}

/**
 * Множник деталей, що вирівнює дохід до Ядра з «Нормально» для цієї кількості бійців
 * (R131; GDD, розділ 9.7): «Легко» не лишає команду без покупок, «Важко» не дає купити все.
 * Ручні повзунки складності вирівнюються так само.
 */
export function incomeMul(
  mods: DifficultyMods,
  waves: readonly WaveDef[],
  fighters: number,
): number {
  const here = partsBeforeCore(mods, waves, fighters);
  return here > 0 ? partsBeforeCore(PRESETS.normal, waves, fighters) / here : 1;
}

/** Ціна всього дерева покращень (три гілки по три рівні). */
export function treePrice(): number {
  let sum = 0;
  for (const id of UPGRADE_ORDER) for (const p of UPGRADES[id].prices) sum += p;
  return sum;
}

/** Найменша ціна покращення — перша покупка. */
export function cheapestUpgrade(): number {
  return Math.min(...UPGRADE_ORDER.map((id) => UPGRADES[id].prices[0]!));
}
