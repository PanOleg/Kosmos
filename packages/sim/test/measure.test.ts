import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'vitest';
import {
  UPGRADES,
  UPGRADE_ORDER,
  botInput,
  buildConfig,
  createGame,
  emptyInput,
  step,
  type ClassId,
  type MapId,
  type ModifierId,
  type Player,
  type PresetId,
} from '../src/index';

/**
 * Замір балансу ботами (пункт 1.1-07; CLAUDE.md: «зміну балансу підтверджуй заміром ботами»).
 * У звичайному прогоні тестів пропускається — це хвилини. Запуск:
 *   pnpm measure                       — усі пресети, 1–4 бійці, 5 сідів
 *   MEASURE_SEEDS=10 pnpm measure      — більше сідів
 *   MEASURE_THREAT=7 pnpm measure      — рівень загрози (пресет тоді не діє)
 *   MEASURE_MAP=desert pnpm measure    — інша карта
 *   MEASURE_MODS=rich pnpm measure     — модифікатори через кому
 * Звіт — docs/документи/дані/замір-ботів.md (або MEASURE_OUT).
 */
const RUN = !!process.env.MEASURE;
const SEEDS = Number(process.env.MEASURE_SEEDS) || 5;
const MAP = (process.env.MEASURE_MAP || 'station') as MapId;
const THREAT = Number(process.env.MEASURE_THREAT) || 0;
const MODS = (process.env.MEASURE_MODS || '').split(',').filter(Boolean) as ModifierId[];
/** MEASURE_EVENTS=0 — без подій карт (3-04), для порівняння «до» і «після». */
const EVENTS = process.env.MEASURE_EVENTS !== '0';
const OUT =
  process.env.MEASURE_OUT || resolve(__dirname, '../../../docs/документи/дані/замір-ботів.md');
/** MEASURE_PRESETS=hard — лише вибрані пресети. */
const PRESETS: PresetId[] = process.env.MEASURE_PRESETS
  ? (process.env.MEASURE_PRESETS.split(',') as PresetId[])
  : ['easy', 'normal', 'hard'];
const TEAMS: ClassId[][] = [
  ['assault'],
  ['assault', 'medic'],
  ['assault', 'medic', 'engineer'],
  ['assault', 'medic', 'engineer', 'tech'],
];
const MAX_TICKS = 60 * 60 * 30;

function treeShare(p: Player): number {
  let spent = 0;
  let total = 0;
  for (const id of UPGRADE_ORDER)
    UPGRADES[id].prices.forEach((price, lvl) => {
      total += price;
      if (lvl < p.upg[id]) spent += price;
    });
  return spent / total;
}

interface Run {
  won: boolean;
  wave: number;
  minutes: number;
  /** Деталей на бійця до початку хвилі Ядра. */
  partsBeforeCore: number;
  /** Номер хвилі (з 1), після якої перша покупка. */
  firstBuyWave: number;
  tree: number;
  downs: number;
}

function play(preset: PresetId, team: ClassId[], seed: number): Run {
  const config = buildConfig({
    preset,
    custom: null,
    waves: 9,
    map: MAP,
    modifiers: MODS,
    threat: THREAT,
    events: EVENTS,
  });
  const g = createGame(
    config,
    seed,
    team.map((c) => ({ classId: c })),
  );
  const inputs = g.state.players.map(() => emptyInput());
  const coreIndex = config.waves.findIndex((w) => w.boss === 'core');
  let partsBeforeCore = -1;
  let firstBuyWave = 0;
  let t = 0;
  while (g.state.phase === 'playing' && t < MAX_TICKS) {
    for (let i = 0; i < inputs.length; i++) botInput(g, i, inputs[i]!);
    step(g, inputs);
    t++;
    const w = g.state.wave;
    if (partsBeforeCore < 0 && w.index === coreIndex)
      partsBeforeCore =
        g.state.players.reduce((a, p) => a + p.stats.partsCollected, 0) / team.length;
    if (!firstBuyWave && g.state.players.some((p) => p.stats.partsSpent > 0))
      firstBuyWave = w.index + (w.phase === 'pause' ? 0 : 1);
  }
  const ps = g.state.players;
  return {
    won: g.state.phase === 'won',
    wave: g.state.wave.index + 1,
    minutes: t / 3600,
    partsBeforeCore,
    firstBuyWave,
    tree: ps.reduce((a, p) => a + treeShare(p), 0) / ps.length,
    downs: ps.reduce((a, p) => a + p.stats.downs, 0),
  };
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const f1 = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : '—');

test.skipIf(!RUN)('замір ботами', { timeout: 60 * 60 * 1000 }, () => {
  const rows: string[] = [];
  for (const preset of PRESETS)
    for (const team of TEAMS) {
      const runs = Array.from({ length: SEEDS }, (_, i) => play(preset, team, i + 1));
      const reached = runs.filter((r) => r.partsBeforeCore >= 0).map((r) => r.partsBeforeCore);
      const buys = runs.filter((r) => r.firstBuyWave > 0).map((r) => r.firstBuyWave);
      rows.push(
        `| ${preset} | ${team.length} | ${runs.filter((r) => r.won).length}/${runs.length} | ` +
          `${f1(avg(runs.map((r) => r.wave)))} | ${f1(avg(runs.map((r) => r.minutes)))} | ` +
          `${f1(avg(reached))} | ${f1(avg(buys))} | ` +
          `${Math.round(avg(runs.map((r) => r.tree)) * 100)} % | ${f1(avg(runs.map((r) => r.downs)))} |`,
      );
    }
  const md = `# Замір балансу ботами

Згенеровано \`pnpm measure\` (packages/sim/test/measure.test.ts). Руками не правити.

- Карта: ${MAP}; рівень загрози: ${THREAT}; модифікатори: ${MODS.length ? MODS.join(', ') : 'немає'}; хвиль: 9; сідів на рядок: ${SEEDS}.
- Склад: 1 — Штурмовик; 2 — + Медик; 3 — + Інженер; 4 — + Технік. Усі гравці — боти.
- «Деталей до Ядра» — зібрано за матч на бійця до початку хвилі Ядра (лише матчі, що дійшли до Ядра).
- «Перша покупка» — номер хвилі, після якої хтось уперше купив покращення.

| Пресет | Бійців | Перемог | Хвиля | Хвилин | Деталей до Ядра | Перша покупка | Куплено дерева | Падінь |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
${rows.join('\n')}
`;
  writeFileSync(OUT, md);
});
