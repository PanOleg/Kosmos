import { DT, hashState, step, type Game, type PlayerInput } from '@horizon/sim';
import type { MirrorClient } from '../net/mirrorClient';

/** Що крок дзеркала бере з матчу. */
export interface MirrorStepTarget {
  game: Game;
  inputs: PlayerInput[];
  fx: { stop: { consume(dt: number): number; left: number } };
}

/**
 * Крок другого екрана (DECISIONS.md, п. 98; винесено з main.ts, пункт 2-15): прораховує бій
 * з вводу хоста, поки вистачає порцій, звіряє хеш і віддає події. Повертає новий накопичений
 * час: відставання наздоганяє до 8 кроків за кадр, решту часу скидає, щоб не бігти.
 */
export function stepMirrorTicks(
  m: MirrorStepTarget,
  mc: Pick<MirrorClient, 'available' | 'behind' | 'next' | 'check'>,
  dt: number,
  acc: number,
  onStep: () => void,
): number {
  const g = m.game;
  acc += m.fx.stop.consume(dt);
  let steps = 0;
  while (steps < 8 && m.fx.stop.left <= 0 && mc.available(g.state.tick) > 0) {
    const late = mc.behind(g.state.tick);
    if (acc < DT && !late) break;
    if (!mc.next(g.state.tick, m.inputs)) break;
    step(g, m.inputs);
    mc.check(g.state.tick, () => hashState(g.state));
    onStep();
    acc = Math.max(0, acc - DT);
    steps++;
  }
  if (mc.available(g.state.tick) === 0) acc = Math.min(acc, DT);
  if (acc > 6 * DT) acc = 0;
  return acc;
}
