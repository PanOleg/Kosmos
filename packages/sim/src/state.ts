import type { GameConfig } from './config';
import { ENEMIES, type EnemyType } from './config/enemies';
import type { CoverPoints } from './collision/cover';
import type { SpatialHash } from './collision/spatial';
import type { StaticWorld } from './collision/world';
import type { Rocket } from './entities/rocket';
import type { Prop } from './entities/prop';
import type { BossState } from './entities/boss';
import type { CapsuleState } from './systems/capsules';
import type { MapEventState } from './systems/mapEvents';
import type { Perches } from './collision/perches';
import type { Enemy } from './entities/enemy';
import type { Player } from './entities/player';
import type { Pickup } from './entities/pickup';
import type { Projectile } from './entities/projectile';
import type { EventBuffer } from './events';
import type { RngState } from './rng';
import type { NavField } from './systems/navigation';
import type { WaveState } from './systems/waves';

export type MatchPhase = 'playing' | 'won' | 'lost';

/** Усе, що серіалізується й однозначно визначає продовження гри. */
export interface GameState {
  tick: number;
  rng: RngState;
  /** Сід окремого потоку карток модулів (R175): не зсуває генератор ворогів. */
  modSeed: number;
  /** Гарантія рідкісної картки (R171): 1 — міні-боса здолано, 2 — діє в цій паузі. */
  modRare: number;
  phase: MatchPhase;
  players: Player[];
  enemies: Enemy[];
  projectiles: Projectile[];
  pickups: Pickup[];
  rockets: Rocket[];
  /** Укриття Прораба (індекс = динамічний слот світу). */
  props: Prop[];
  enemiesAlive: number;
  wave: WaveState;
  /** Дробовий залишок деталей між дропами. */
  partsCarry: number;
  /** Фінальний бос — Ядро станції. */
  boss: BossState;
  /** Облік ворогів за типом для бестіарію й контрактів (пункт 2-08, R198). */
  tally: EnemyTally;
  /** Капсули в центрі (пункт 2-04). */
  capsule: CapsuleState;
  /** Подія карти й її змінна зона (пункт 3-04). */
  mapEvent: MapEventState;
}

export interface TallyEntry {
  /** Скільки з'явилось. */
  seen: number;
  kills: number;
  /** Знешкоджено ударом у слабке місце (подія `weakHit`). */
  weakKills: number;
}

export type EnemyTally = Record<EnemyType, TallyEntry>;

export function createTally(): EnemyTally {
  const t = {} as EnemyTally;
  for (const k of Object.keys(ENEMIES) as EnemyType[]) t[k] = { seen: 0, kills: 0, weakKills: 0 };
  return t;
}

/**
 * Стан + незмінний контекст + похідні структури, що перебудовуються з GameState
 * (сітка ворогів, поле навігації) + косметичні події кроку.
 * Поле навігації оновлюється раз на кілька тиків; симулює лише хост/сервер, тож
 * відновлення точно з середини інтервалу не потрібне.
 */
export interface Game {
  config: GameConfig;
  world: StaticWorld;
  state: GameState;
  events: EventBuffer;
  hash: SpatialHash;
  nav: NavField;
  /** Друге поле — для широких тіл (Панцир, Прораб), пункт 1.1-06. */
  navWide: NavField;
  cover: CoverPoints;
  perches: Perches;
}
