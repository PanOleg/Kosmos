import { describe, expect, test, vi } from 'vitest';
import { DT, buildConfig, createGame, emit, emptyInput } from '@horizon/sim';
import { dispatchMatchEvents, type MatchEventTarget } from '../src/match/events';
import { stepMirrorTicks } from '../src/match/mirrorStep';

// Пункт 2-15: події матчу й крок другого екрана винесено з main.ts — поведінка та сама.
const game = () =>
  createGame(buildConfig({ preset: 'normal', custom: null, waves: 9 }), 1, [
    { classId: 'assault' },
    { classId: 'medic' },
  ]);

describe('події матчу', () => {
  test('покупка, удар і вбивство доходять до пульта, інтерфейсу й лічильника хвилі', () => {
    const g = game();
    g.events.count = 0;
    emit(g.events, 'purchase', 0, 0, 0, 0, 1, 2);
    emit(g.events, 'playerHit', 0, 0, 0, 0, 0, 0, 12);
    emit(g.events, 'kill', 0, 0, 0, 0, 3, 1, 0);
    const target: MatchEventTarget = {
      game: g,
      fx: { handle: vi.fn() } as never,
      abilityR: { handle: vi.fn() } as never,
      hud: { purchased: vi.fn(), announce: vi.fn() } as never,
      waveKills: [0, 0],
    };
    const deps = {
      lobby: { hurt: vi.fn(), bought: vi.fn() },
      sfx: {
        purchase: vi.fn(),
        stationSignal: vi.fn(),
        airlockWarn: vi.fn(),
        airlockOpen: vi.fn(),
      },
      voice: { say: vi.fn() },
    };
    dispatchMatchEvents(target, deps);
    expect(deps.lobby.bought).toHaveBeenCalledWith(1, 2, true);
    expect(deps.sfx.purchase).toHaveBeenCalledWith(true);
    expect(deps.lobby.hurt).toHaveBeenCalledWith(0, 12);
    expect(target.waveKills).toEqual([0, 1]);
    expect((target.fx.handle as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBe(3);
  });
});

describe('крок другого екрана', () => {
  const stop = () => ({ consume: (dt: number) => dt, left: 0 });

  test('без порцій вводу не біжить і не накопичує час', () => {
    const g = game();
    const mc = { available: () => 0, behind: () => false, next: () => true, check: vi.fn() };
    const onStep = vi.fn();
    const acc = stepMirrorTicks(
      { game: g, inputs: [emptyInput(), emptyInput()], fx: { stop: stop() } },
      mc,
      1,
      0,
      onStep,
    );
    expect(onStep).not.toHaveBeenCalled();
    expect(acc).toBeLessThanOrEqual(DT);
    expect(g.state.tick).toBe(0);
  });

  test('відстає — наздоганяє, але не більше 8 кроків за кадр', () => {
    const g = game();
    const mc = { available: () => 100, behind: () => true, next: () => true, check: vi.fn() };
    const onStep = vi.fn();
    stepMirrorTicks(
      { game: g, inputs: [emptyInput(), emptyInput()], fx: { stop: stop() } },
      mc,
      0,
      0,
      onStep,
    );
    expect(onStep).toHaveBeenCalledTimes(8);
    expect(g.state.tick).toBe(8);
    expect(mc.check).toHaveBeenCalledTimes(8);
  });
});
