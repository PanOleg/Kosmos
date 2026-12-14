import { fighterCount } from '../config/classes';
import { autoPickModules, offerModules } from './modules';
import { jamAirlock } from './mapEvents';
import { groupCount, groupUnits } from '../economy';
import { randInt } from '../rng';
import { BOSS_HP_MUL, PICKUPS } from '../config/waves';
import { AIR_TYPES, SWARM } from '../config/enemies';
import { swarmCount } from '../config/difficulty';
import { SWARM_GROUPS } from './enemies';
import { returnOutPlayers } from './revive';
import { clearProps } from './props';
import { emit } from '../events';
import { secToTicks, dcos, dsin, dhypot } from '../math';
import type { Game } from '../state';
import { spawnEnemy } from './enemies';
import { initCore } from '../ai/core';
import { capsulesWaveEnd } from './capsules';

export type WavePhase = 'pause' | 'active' | 'vacuum' | 'done';

export interface WaveState {
  index: number;
  phase: WavePhase;
  /** Тики до кінця паузи / від старту активної хвилі. */
  timer: number;
  nextGroup: number;
  spawnedTotal: number;
  plannedTotal: number;
  partsMul: number;
  speedMul: number;
  /** Чергування шлюзів для груп з airlock: 'any'. */
  airlockCursor: number;
  /** Лічильник номерів роїв. */
  groupSeq: number;
  /** Прораб: скільки поставив за хвилю (черговість) і скільки з того турелей. */
  builds: number;
  turretsPlaced: number;
  /** Деталі з викликаних Скаутів за цю хвилю (стеля FOREMAN.scoutPartsCap). */
  summonedParts: number;
}

export function createWaveState(): WaveState {
  return {
    index: 0,
    phase: 'pause',
    timer: 0,
    nextGroup: 0,
    spawnedTotal: 0,
    plannedTotal: 0,
    partsMul: 1,
    speedMul: 1,
    airlockCursor: 0,
    groupSeq: 0,
    builds: 0,
    turretsPlaced: 0,
    summonedParts: 0,
  };
}

type EnemyTypeArg = Parameters<typeof spawnEnemy>[1];
const BOSS_TYPES: ReadonlySet<EnemyTypeArg> = new Set(['foreman', 'core']);

/** Скільки окремих ворогів дає група (рій — десяток дронів за одиницю); розрахунок — economy.ts. */
function unitsOf(game: Game, type: EnemyTypeArg, base: number): number {
  return groupUnits(game.config.mods, type, base, fighterCount(game.state.players));
}

/** Склад хвилі для підказки в паузі: типи в порядку появи й скільки їх буде для цієї команди. */
export function wavePreview(game: Game, index: number): { type: EnemyTypeArg; count: number }[] {
  const out: { type: EnemyTypeArg; count: number }[] = [];
  for (const g of game.config.waves[index]?.groups ?? []) {
    const n = unitsOf(game, g.type, g.count);
    const row = out.find((r) => r.type === g.type);
    if (row) row.count += n;
    else out.push({ type: g.type, count: n });
  }
  return out;
}

/** 0 — спокійно, 1 — попередження, 2 — буря. Рахується з таймера хвилі: без власного стану. */
function stormPhaseAt(game: Game, timer: number): 0 | 1 | 2 {
  const st = game.config.map.storm;
  if (!st || timer <= 0 || !game.config.rules.weather) return 0;
  const period = secToTicks(st.every);
  const t = timer % period;
  const start = period - secToTicks(st.duration);
  if (t >= start) return 2;
  if (t >= start - secToTicks(st.warn)) return 1;
  return 0;
}

export function stormPhase(game: Game): 0 | 1 | 2 {
  const w = game.state.wave;
  return w.phase === 'active' ? stormPhaseAt(game, w.timer) : 0;
}

export function startWave(game: Game, index: number): void {
  const w = game.state.wave;
  const def = game.config.waves[index]!;
  w.index = index;
  w.phase = 'pause';
  w.timer = secToTicks(def.pause * game.config.rules.pauseMul);
  w.nextGroup = 0;
  w.spawnedTotal = 0;
  w.plannedTotal = def.groups.reduce((a, g) => a + unitsOf(game, g.type, g.count), 0);
  w.partsMul = def.partsMul;
  w.speedMul = def.speedMul;
  w.builds = 0;
  w.turretsPlaced = 0;
  w.summonedParts = 0;
  // Нова пауза — нова аптечка в магазині; вибулі повертаються.
  for (const p of game.state.players) {
    p.medkitBought = false;
    p.ms.windUsed = false;
  }
  returnOutPlayers(game);
  // Модулі (2-05): після кожної другої хвилі — картки, пауза довша.
  if (index > 0) offerModules(game, index);
  emit(game.events, 'wavePause', 0, 0, 0, 0, index, 0, def.pause);
}

export function updateWaves(game: Game): void {
  const s = game.state;
  const w = s.wave;
  const waves = game.config.waves;
  if (w.phase === 'done') return;
  const def = waves[w.index]!;

  // Після зачистки: деталі злітаються до гравців, потім наступна хвиля або перемога.
  if (w.phase === 'vacuum') {
    let left = 0;
    for (const p of s.pickups) if (p.alive) left++;
    if (--w.timer > 0 && left > 0) return;
    if (w.index + 1 < waves.length) startWave(game, w.index + 1);
    else {
      w.phase = 'done';
      s.phase = 'won';
    }
    return;
  }

  if (w.phase === 'pause') {
    if (--w.timer > 0) return;
    autoPickModules(game);
    w.phase = 'active';
    w.timer = 0;
    emit(game.events, 'waveStart', 0, 0, 0, 0, w.index);
    return;
  }

  w.timer++;
  // Буря карти: попередження й початок/кінець — подіями для екрана й голосу.
  const st = stormPhase(game);
  const prev = stormPhaseAt(game, w.timer - 1);
  if (st !== prev) {
    if (st === 1) emit(game.events, 'stormWarn', 0, 0, 0, 0, 0);
    else emit(game.events, 'storm', 0, 0, 0, 0, st === 2 ? 1 : 0);
  }
  while (w.nextGroup < def.groups.length) {
    const g = def.groups[w.nextGroup]!;
    const due = w.timer >= secToTicks(g.at) || s.enemiesAlive < def.pressureBelow;
    if (!due) break;
    spawnGroup(
      game,
      g.type,
      groupCount(game.config.mods, g.type, g.count, fighterCount(s.players)),
      g.airlock,
    );
    w.nextGroup++;
  }

  if (w.nextGroup >= def.groups.length && s.enemiesAlive === 0) {
    // b=1 — це була остання хвиля.
    emit(game.events, 'waveCleared', 0, 0, 0, 0, w.index, w.index + 1 >= waves.length ? 1 : 0);
    w.phase = 'vacuum';
    w.timer = secToTicks(PICKUPS.vacuum);
    capsulesWaveEnd(game);
    clearProps(game);
  }
}

/** Нескінченний режим: хвилі після Ядра мають міцніших ворогів. */
function scaleHp(game: Game, en: { hp: number; maxHp: number }): void {
  const mul = game.config.waves[game.state.wave.index]?.hpMul ?? 1;
  if (mul !== 1) en.hp = en.maxHp = Math.round(en.maxHp * mul);
}

function spawnGroup(
  game: Game,
  type: EnemyTypeArg,
  count: number,
  airlock: number | 'any' | 'center',
): void {
  const w = game.state.wave;
  const air = AIR_TYPES.has(type);
  if (airlock === 'center') {
    // Реакторна зала: на півночі від ядра, всередині бортика.
    for (let k = 0; k < count; k++) {
      // Ядро — на самому реакторі; решта — на півночі від нього, усередині бортика.
      const e =
        type === 'core'
          ? spawnEnemy(game, type, 0, 0)
          : spawnEnemy(game, type, (k - (count - 1) / 2) * 2.5, 6.5);
      if (e >= 0) {
        const en = game.state.enemies[e]!;
        en.speed *= w.speedMul;
        if (BOSS_TYPES.has(type)) {
          const n = fighterCount(game.state.players);
          en.hp = en.maxHp = Math.round(
            en.maxHp * BOSS_HP_MUL[Math.min(n, BOSS_HP_MUL.length - 1)]!,
          );
        }
        scaleHp(game, en);
        if (type === 'core') initCore(game, e);
        w.spawnedTotal++;
      }
    }
    return;
  }
  // Наземні — зі шлюзів, дрони — з вентиляційних люків у стелі (PROMPT, «Сетинг»).
  const points = air ? game.config.map.vents : game.config.map.airlocks;
  const raw = airlock === 'any' ? w.airlockCursor++ % points.length : airlock % points.length;
  // Збій шлюзів (3-04): групи заклинених воріт виходять з інших.
  const idx = air ? raw : jamAirlock(game, raw);
  // Розосереджена поява (DECISIONS.md, п. 64): групу ділимо на частини, кожна виходить з іншої
  // точки — щоб хвилю не можна було перестріляти в одному проході.
  if ((game.config.map.scatterSpawns || game.config.rules.scatter) && count > 1) {
    const chunk = type === 'swarm' ? 1 : count <= 6 ? Math.ceil(count / 2) : 3;
    let at = idx;
    for (let left = count; left > 0; left -= chunk) {
      spawnAt(game, type, Math.min(chunk, left), points[at]!);
      at = (at + randInt(game.state.rng, 1, points.length - 1)) % points.length;
    }
    return;
  }
  spawnAt(game, type, count, points[idx]!);
}

function spawnAt(game: Game, type: EnemyTypeArg, count: number, a: { x: number; y: number }): void {
  const w = game.state.wave;
  const add = (x: number, y: number, group = -1) => {
    const e = spawnEnemy(game, type, x, y, group);
    if (e >= 0) {
      game.state.enemies[e]!.speed *= w.speedMul;
      scaleHp(game, game.state.enemies[e]!);
      w.spawnedTotal++;
    }
  };
  if (type === 'swarm') {
    for (let k = 0; k < count; k++) {
      const group = w.groupSeq++ % SWARM_GROUPS;
      const size = swarmCount(game.config.mods, SWARM.count);
      for (let i = 0; i < size; i++) {
        const ang = (i / size) * Math.PI * 2;
        add(a.x + dcos(ang) * 1.2 + k * 2, a.y + dsin(ang) * 1.2, group);
      }
    }
    return;
  }
  // Група виходить віялом, усередину арени.
  const inX = -a.x / (dhypot(a.x, a.y) || 1);
  const inY = -a.y / (dhypot(a.x, a.y) || 1);
  const sideX = -inY;
  const sideY = inX;
  for (let k = 0; k < count; k++) {
    const row = Math.floor(k / 3);
    const col = (k % 3) - 1;
    add(
      a.x + inX * (1.5 + row * 1.2) + sideX * col * 1.2,
      a.y + inY * (1.5 + row * 1.2) + sideY * col * 1.2,
    );
  }
}
