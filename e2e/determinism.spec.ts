import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * TC-004, пункт 1.1-05 (рішення D-009): той самий матч ботів у кожному рушії браузера дає ті
 * самі хеші стану, що й Node. Боти детерміновані від стану, тож «запис входів» — це сід.
 * Еталон — `e2e/determinism.json`; його пише `pnpm vitest run packages/sim/test/crossEngine.test.ts`
 * з UPDATE_HASHES=1 після кожної зміни симуляції.
 */
const ref = JSON.parse(readFileSync(resolve(import.meta.dirname, 'determinism.json'), 'utf8')) as {
  ticks: number;
  every: number;
  runs: { preset: string; map: string; seed: number; classes: string[]; hashes: number[] }[];
};

test('хеші стану збігаються з еталоном Node', async ({ page }) => {
  await page.goto('/?debug&net=local&render=off');
  await page.waitForFunction(() => 'sim' in window, null, { timeout: 30_000 });
  for (const run of ref.runs) {
    const hashes = await page.evaluate(
      ({ run, ticks, every }) => {
        type Sim = {
          createGame: (...a: unknown[]) => { state: { players: unknown[] } };
          step: (g: unknown, i: unknown[]) => void;
          botInput: (g: unknown, slot: number, input: unknown) => void;
          emptyInput: () => unknown;
          hashState: (s: unknown) => number;
          buildConfig: (s: unknown) => unknown;
        };
        const sim = (window as unknown as { sim: Sim }).sim;
        const cfg = sim.buildConfig({ preset: run.preset, custom: null, waves: 9, map: run.map });
        const g = sim.createGame(
          cfg,
          run.seed,
          run.classes.map((c) => ({ classId: c })),
        );
        const inputs = g.state.players.map(() => sim.emptyInput());
        const out: number[] = [];
        for (let t = 1; t <= ticks; t++) {
          for (let i = 0; i < inputs.length; i++) sim.botInput(g, i, inputs[i]);
          sim.step(g, inputs);
          if (t % every === 0) out.push(sim.hashState((g as { state: unknown }).state));
        }
        return out;
      },
      { run, ticks: ref.ticks, every: ref.every },
    );
    expect(hashes, `${run.map}, ${run.preset}, сід ${run.seed}`).toEqual(run.hashes);
  }
});
