import { describe, expect, test } from 'vitest';
import {
  MAP_EVENTS,
  buildConfig,
  createGame,
  emptyInput,
  step,
  stormPhase,
  type Game,
  type MapId,
} from '../src';
import { startWave } from '../src/systems/waves';
import { healRateAt, jamAirlock, slowAtGame } from '../src/systems/mapEvents';
import { secToTicks } from '../src/math';

// Пункт 3-04 (R213, R218, D-014; відповіді автора на Q-021 і Q-026): погода й події карт —
// правила з перемикачами в лобі; змінні зони живуть у стані гри.
const cfg = (map: MapId, extra: { weather?: boolean; events?: boolean } = {}) =>
  buildConfig({ preset: 'normal', custom: null, waves: 9, map, ...extra });

/** Хвиля index (1-based у назвах подій — тут 0-based), фаза бою, таймер 0. */
function atWave(map: MapId, index: number, extra = {}, seed = 3): Game {
  const g = createGame(cfg(map, extra), seed);
  startWave(g, index);
  return g;
}
const tick = (g: Game, n: number) => {
  for (let i = 0; i < n; i++)
    step(
      g,
      g.state.players.map(() => emptyInput()),
    );
};
/** Прокрутити паузу до бою. */
const toActive = (g: Game) => {
  while (g.state.wave.phase === 'pause') tick(g, 1);
};

describe('перемикачі погоди й подій', () => {
  test('типово погода й події ввімкнені, як раніше', () => {
    const r = cfg('desert').rules;
    expect(r.weather).toBe(true);
    expect(r.events).toBe(true);
  });

  test('«Погода карти: ні» — бурі немає', () => {
    const on = atWave('desert', 1);
    const off = atWave('desert', 1, { weather: false });
    for (const g of [on, off]) {
      toActive(g);
      const st = g.config.map.storm!;
      g.state.wave.timer = secToTicks(st.every - st.duration / 2);
    }
    expect(stormPhase(on)).toBe(2);
    expect(stormPhase(off)).toBe(0);
  });

  test('«Події карти: ні» — подія не стається', () => {
    const g = atWave('station', 3, { events: false });
    tick(g, 1);
    toActive(g);
    tick(g, 10);
    expect(g.state.mapEvent.phase).toBe(0);
  });
});

describe('Збій шлюзів (станція)', () => {
  test('у хвилях 4, 6, 8 північний шлюз заклинює: за 3 с до хвилі — попередження', () => {
    const g = atWave('station', 3);
    const warnTicks = secToTicks(MAP_EVENTS.station.warn);
    while (g.state.wave.timer > warnTicks + 1) tick(g, 1);
    expect(g.state.mapEvent.phase).toBe(0);
    tick(g, 2);
    expect(g.state.mapEvent.phase).toBe(1);
    toActive(g);
    tick(g, 1);
    expect(g.state.mapEvent.phase).toBe(2);
  });

  test('групи північного шлюзу виходять по черзі із західного й східного', () => {
    const g = atWave('station', 3);
    toActive(g);
    tick(g, secToTicks(20));
    const north = g.config.map.airlocks[MAP_EVENTS.station.from]!;
    const ground = g.state.enemies.filter((e) => e.alive && !e.air);
    expect(ground.length).toBeGreaterThan(0);
    // Нікого біля північного шлюзу: усі наземні вийшли з інших.
    const nearNorth = ground.filter((e) => Math.hypot(e.x - north.x, e.y - north.y) < 4);
    expect(nearNorth.length).toBe(0);
    // Черга: захід, схід, захід; інші шлюзи не чіпаємо.
    const order = [0, 0, 0].map(() => jamAirlock(g, MAP_EVENTS.station.from));
    expect(order.slice(0, 2).sort()).toEqual([...MAP_EVENTS.station.to].sort());
    expect(order[2]).toBe(order[0]);
    expect(jamAirlock(g, 2)).toBe(2);
  });

  test('у хвилі 5 шлюзи працюють як завжди', () => {
    const g = atWave('station', 4);
    toActive(g);
    tick(g, 5);
    expect(g.state.mapEvent.phase).toBe(0);
  });
});

describe('рухомі зони й блукаюче коло', () => {
  test('піщаний вихор (з третьої хвилі): попередження, 20 с руху по колу, сповільнення ×0.5', () => {
    const g = atWave('desert', 2);
    toActive(g);
    let warned = false;
    let active = 0;
    for (let i = 0; i < secToTicks(60) && !(active && g.state.mapEvent.phase === 0); i++) {
      tick(g, 1);
      if (g.state.mapEvent.phase === 1) warned = true;
      if (g.state.mapEvent.phase === 2) {
        active++;
        const ev = g.state.mapEvent;
        expect(Math.hypot(ev.x, ev.y)).toBeCloseTo(MAP_EVENTS.desert.orbit, 0);
        expect(slowAtGame(g, ev.x, ev.y)).toBe(MAP_EVENTS.desert.mul);
      }
    }
    expect(warned).toBe(true);
    // Повні 20 с — або менше, якщо хвилю зачистили раніше (із кінцем хвилі вихор зникає).
    expect(active).toBeGreaterThan(0);
    expect(
      active === secToTicks(MAP_EVENTS.desert.duration) || g.state.wave.phase !== 'active',
    ).toBe(true);
  });

  test('у другій хвилі вихору ще немає', () => {
    const g = atWave('desert', 1);
    toActive(g);
    tick(g, secToTicks(40));
    expect(g.state.mapEvent.kind === -1 || g.state.mapEvent.phase === 0).toBe(true);
  });

  test('сніговий обвал: смуга перед грядою стає заметом до кінця хвилі', () => {
    const g = atWave('ice', 2);
    toActive(g);
    for (let i = 0; i < secToTicks(40) && g.state.mapEvent.phase !== 2; i++) tick(g, 1);
    const ev = g.state.mapEvent;
    expect(ev.phase).toBe(2);
    expect(slowAtGame(g, ev.x, ev.y)).toBe(MAP_EVENTS.ice.mul);
    // Далеко від смуги — без змін.
    expect(slowAtGame(g, -ev.x, -ev.y)).toBe(1);
  });

  test('блукаюче коло Лісу (з другої хвилі) лікує на одну хвилю', () => {
    const g = atWave('forest', 1);
    tick(g, secToTicks(MAP_EVENTS.forest.warn) + 2);
    const ev = g.state.mapEvent;
    expect(ev.phase).toBe(2);
    expect(healRateAt(g, ev.x, ev.y)).toBe(MAP_EVENTS.forest.rate);
    expect(MAP_EVENTS.forest.points.some((p) => p.x === ev.x && p.y === ev.y)).toBe(true);
  });

  test('у бою з головним босом подій немає', () => {
    const last = cfg('desert').waves.length - 1;
    const g = atWave('desert', last);
    toActive(g);
    tick(g, secToTicks(40));
    expect(g.state.mapEvent.phase).toBe(0);
  });

  test('події не зсувають решту випадковостей: свій потік генератора', () => {
    const a = createGame(cfg('desert'), 9);
    const b = createGame(cfg('desert', { events: false }), 9);
    expect(a.state.rng).toEqual(b.state.rng);
  });
});
