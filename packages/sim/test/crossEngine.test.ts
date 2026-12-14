import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { botInput, buildConfig, createGame, emptyInput, hashState, step } from '../src/index';
import type { ClassId, MapId, PresetId } from '../src/index';

/**
 * Еталон хешів для тесту детермінізму між рушіями (e2e/determinism.spec.ts, TC-004).
 * Тут Node рахує ті самі матчі ботів; UPDATE_HASHES=1 переписує e2e/determinism.json.
 * Без прапорця тест звіряє еталон із кодом: змінили симуляцію — оновіть еталон.
 */
const FILE = resolve(__dirname, '../../../e2e/determinism.json');
const TICKS = 60 * 120;
const EVERY = 600;
const RUNS: { preset: PresetId; map: MapId; seed: number; classes: ClassId[] }[] = [
  { preset: 'normal', map: 'station', seed: 1, classes: ['assault', 'medic', 'engineer'] },
  { preset: 'hard', map: 'desert', seed: 7, classes: ['tech', 'assault'] },
  { preset: 'easy', map: 'ice', seed: 3, classes: ['engineer', 'kid', 'medic', 'tech'] },
  { preset: 'normal', map: 'forest', seed: 5, classes: ['medic'] },
];

function hashes(r: (typeof RUNS)[number]): number[] {
  const g = createGame(
    buildConfig({ preset: r.preset, custom: null, waves: 9, map: r.map }),
    r.seed,
    r.classes.map((c) => ({ classId: c })),
  );
  const inputs = g.state.players.map(() => emptyInput());
  const out: number[] = [];
  for (let t = 1; t <= TICKS; t++) {
    for (let i = 0; i < inputs.length; i++) botInput(g, i, inputs[i]!);
    step(g, inputs);
    if (t % EVERY === 0) out.push(hashState(g.state));
  }
  return out;
}

test('еталон хешів для e2e відповідає симуляції', () => {
  const data = { ticks: TICKS, every: EVERY, runs: RUNS.map((r) => ({ ...r, hashes: hashes(r) })) };
  const text = JSON.stringify(data, null, 2) + '\n';
  if (process.env.UPDATE_HASHES) writeFileSync(FILE, text);
  expect(JSON.parse(readFileSync(FILE, 'utf8'))).toEqual(data);
});
