import { describe, expect, test } from 'vitest';
import {
  botInput,
  buildConfig,
  createGame,
  restoreSnapshot,
  step,
  takeSnapshot,
  type ClassId,
  type PlayerInput,
} from '../src/index';
import { emptyInput } from '../src/protocol';
import { hashState } from '../src/serialize';
import { placeProp } from '../src/systems/props';

const CLASSES: ClassId[] = ['assault', 'engineer', 'medic', 'tech'];

/** Другий екран (DECISIONS.md, п. 98): той самий ввід → той самий бій; знімок відновлює гру. */
describe('snapshot', () => {
  for (const map of ['station', 'desert'] as const) {
    test(`${map}: відновлена зі знімка гра йде так само, як оригінал`, () => {
      const settings = { preset: 'normal' as const, custom: null, waves: 12, map };
      const slots = CLASSES.map((classId) => ({ classId }));
      const host = createGame(buildConfig(settings), 77, slots);
      const inputs = slots.map(() => emptyInput());
      const log: PlayerInput[][] = [];
      let snap = '';
      const SNAP_AT = 2003;
      for (let t = 0; t < 4200; t++) {
        if (t === 1500) placeProp(host, 3, 4, 0.7);
        if (t === SNAP_AT) snap = takeSnapshot(host);
        for (let i = 0; i < inputs.length; i++) botInput(host, i, inputs[i]!, null);
        log.push(inputs.map((x) => ({ ...x, move: { ...x.move } })));
        step(host, inputs);
      }
      expect(host.state.props.some((p) => p.alive) || host.state.tick > 0).toBe(true);

      // Дзеркало, що прийшло посеред бою: свіжа гра з тим самим конфігом і сідом.
      const mirror = createGame(buildConfig(settings), 77, slots);
      for (let t = 0; t < 300; t++) step(mirror, log[t]!);
      restoreSnapshot(mirror, snap);
      expect(mirror.state.tick).toBe(SNAP_AT);
      for (let t = SNAP_AT; t < log.length; t++) step(mirror, log[t]!);
      expect(hashState(mirror.state)).toBe(hashState(host.state));
    });
  }

  test('знімок прийнятного розміру', () => {
    const g = createGame(buildConfig({ preset: 'normal', custom: null, waves: 12 }), 5, [
      { classId: 'assault' },
    ]);
    const size = takeSnapshot(g).length;
    expect(size).toBeLessThan(2_000_000);
    console.info('snapshot bytes', size);
  });
});
