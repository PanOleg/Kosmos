import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import * as cfg from '../src/config';

/**
 * Знімок чисел гри для документів (docs/документи/дані/гра.json). Джерело чисел — конфіг
 * симуляції; документи й перевірка даних читають знімок. Тест падає, коли конфіг змінився,
 * а знімок ні: оновити — `UPDATE_DATA=1 pnpm vitest run packages/sim/test/dataSnapshot.test.ts`
 * і звірити документи (`python3 -I docs/документи/дані/перевірка.py`).
 */
const FILE = fileURLToPath(new URL('../../../docs/документи/дані/гра.json', import.meta.url));

/** Лише дані: множини — у відсортовані списки, функції відкидаються, числа — до 6 знаків. */
function plain(v: unknown): unknown {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : String(v);
  if (v instanceof Set) return [...v].sort();
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) if (typeof x !== 'function') out[k] = plain(x);
    return out;
  }
  return v;
}

const src = (file: string, body: object) => ({
  _source: `packages/sim/src/config/${file}`,
  ...body,
});

function countsByType(w: cfg.WaveDef): Record<string, number> {
  const out: Record<string, number> = {};
  for (const g of w.groups) out[g.type] = (out[g.type] ?? 0) + g.count;
  return out;
}

function mapSummary(m: cfg.MapDef) {
  return {
    radius: m.radius,
    obstacles: m.obstacles.length,
    highCover: m.obstacles.filter((o) => o.height >= cfg.AIR_COVER_HEIGHT).length,
    airlocks: m.airlocks.length,
    vents: m.vents.length,
    playerSpawns: m.playerSpawns.length,
    scatterSpawns: m.scatterSpawns === true,
    beasts: m.beasts === true,
    storm: m.storm ?? null,
    slowZones: m.slowZones ?? [],
    healZones: m.healZones ?? [],
  };
}

function snapshot() {
  const order = cfg.buildWaves(cfg.WAVES_RANGE.default);
  return plain({
    _about:
      'Знімок packages/sim/src/config. Не редагувати руками: UPDATE_DATA=1 pnpm vitest run packages/sim/test/dataSnapshot.test.ts',
    player: src('balance.ts', cfg.PLAYER),
    classes: src('classes.ts', cfg.CLASSES),
    abilities: src('classes.ts', cfg.ABILITIES),
    autoaim: src('classes.ts', cfg.AUTOAIM),
    difficulty: src('difficulty.ts', cfg.PRESETS),
    capsules: src('capsules.ts', cfg.CAPSULES),
    coreWeak: src('coreWeak.ts', cfg.CORE_WEAK),
    mapEvents: src('mapEvents.ts', cfg.MAP_EVENTS),
    threat: src('threat.ts', {
      base: cfg.THREAT_BASE,
      levels: cfg.THREAT_LEVELS,
      beyond: cfg.THREAT_BEYOND,
      hardLevel: cfg.THREAT_HARD_LEVEL,
      frames: cfg.THREAT_FRAMES,
      max: cfg.THREAT_MAX,
    }),
    session: src('index.ts', {
      modifiers: cfg.MODIFIERS,
      customMods: cfg.CUSTOM_MODS,
      modRange: cfg.MOD_RANGE,
      wavesRange: cfg.WAVES_RANGE,
      defaultRules: cfg.DEFAULT_RULES,
    }),
    upgrades: src('upgrades.ts', {
      ...cfg.UPGRADES,
      maxLevel: cfg.MAX_UPGRADE_LEVEL,
      overflow: cfg.OVERFLOW,
    }),
    revive: src('revive.ts', cfg.REVIVE),
    pickups: src('waves.ts', cfg.PICKUPS),
    scaling: src('waves.ts', {
      playerCountMul: cfg.PLAYER_COUNT_MUL,
      bossHpMul: cfg.BOSS_HP_MUL,
      enemyHpMul: cfg.ENEMY_HP_MUL,
      endlessExtra: cfg.ENDLESS_EXTRA,
    }),
    enemies: src('enemies.ts', {
      scout: cfg.SCOUT,
      gunner: cfg.GUNNER,
      wasp: cfg.WASP,
      kamikaze: cfg.KAMIKAZE,
      sniper: cfg.SNIPER,
      swarm: cfg.SWARM,
      shell: cfg.SHELL,
      spider: cfg.SPIDER,
      repairer: cfg.REPAIRER,
      turret: cfg.TURRET,
      foreman: cfg.FOREMAN,
      core: cfg.CORE,
      crowd: cfg.CROWD,
      airTypes: cfg.AIR_TYPES,
      robotTypes: cfg.ROBOT_TYPES,
      airCoverHeight: cfg.AIR_COVER_HEIGHT,
    }),
    waves: src('waves.ts', {
      balance: cfg.BALANCE_WAVES.map((w) => ({ ...w, total: countsByType(w) })),
      foreman: { ...cfg.FOREMAN_WAVE, total: countsByType(cfg.FOREMAN_WAVE) },
      core: { ...cfg.CORE_WAVE, total: countsByType(cfg.CORE_WAVE) },
      // Порядок матчу за замовчуванням: звичайні хвилі, Прораб, Ядро.
      order: order.map((w) => w.boss ?? 'wave'),
      pauses: order.map((w) => w.pause),
    }),
    maps: src(
      'map.ts',
      Object.fromEntries(Object.entries(cfg.MAPS).map(([id, m]) => [id, mapSummary(m)])),
    ),
  });
}

test('знімок чисел у docs/документи/дані/гра.json відповідає конфігу', () => {
  const text = JSON.stringify(snapshot(), null, 2) + '\n';
  if (process.env.UPDATE_DATA || !existsSync(FILE)) {
    mkdirSync(dirname(FILE), { recursive: true });
    writeFileSync(FILE, text);
  }
  expect(JSON.parse(readFileSync(FILE, 'utf8'))).toEqual(JSON.parse(text));
});
