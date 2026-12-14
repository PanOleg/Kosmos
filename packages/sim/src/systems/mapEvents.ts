import { breathSlowAt } from '../ai/core';
import { MAP_EVENTS, MAP_EVENT_KIND } from '../config/mapEvents';
import { slowAt } from '../config/map';
import { emit } from '../events';
import { dcos, dhypot, dsin, secToTicks, sq } from '../math';
import { createRng, rand, randInt, type RngState } from '../rng';
import type { Game } from '../state';

/**
 * Події карт і змінні зони (пункт 3-04; R213, R218). Подія живе в стані гри, а не в незмінній
 * карті: сповільнення й лікування питають `slowAtGame` і `healRateAt`. Свій потік генератора:
 * вибір точки й часу не зсуває решту випадковостей матчу.
 */
export interface MapEventState {
  /** Код події карти (MAP_EVENT_KIND) або -1 — у карти подій немає чи їх вимкнено. */
  kind: number;
  /** 0 — немає, 1 — попередження, 2 — діє. */
  phase: number;
  /** Для якої хвилі вже вирішено (індекс з нуля), -1 — ще ні. */
  wave: number;
  /** Тик бою хвилі, коли починається попередження; -1 — у цій хвилі події немає. */
  start: number;
  /** Точка зони (центр вихору, смуги, кола) або шлюзу. */
  x: number;
  y: number;
  /** Вихор — початковий кут на колі; обвал — x одиничного вектора від центру до гряди. */
  a: number;
  /** Вихор — напрям обертання ±1; обвал — y того самого вектора. */
  dir: number;
  rng: RngState;
}

export function createMapEventState(seed: number): MapEventState {
  return {
    kind: -1,
    phase: 0,
    wave: -1,
    start: -1,
    x: 0,
    y: 0,
    a: 0,
    dir: 1,
    rng: createRng((seed ^ 0x27d4eb2f) >>> 0),
  };
}

type Defs = typeof MAP_EVENTS;
const defOf = (game: Game) => MAP_EVENTS[game.config.map.id as keyof Defs] as Defs[keyof Defs];

const isCoreWave = (game: Game) => game.config.waves[game.state.wave.index]?.boss === 'core';

function setPhase(game: Game, ph: number): void {
  const ev = game.state.mapEvent;
  if (ev.phase === ph) return;
  if (ph === 1) emit(game.events, 'mapEventWarn', ev.x, ev.y, ev.a, ev.dir, ev.kind);
  else if (ph === 2) emit(game.events, 'mapEvent', ev.x, ev.y, ev.a, ev.dir, ev.kind, 1);
  else if (ev.phase === 2) emit(game.events, 'mapEvent', ev.x, ev.y, ev.a, ev.dir, ev.kind, 0);
  ev.phase = ph;
}

export function updateMapEvent(game: Game): void {
  const s = game.state;
  const ev = s.mapEvent;
  const def = defOf(game);
  if (!def || !game.config.rules.events) {
    ev.kind = -1;
    ev.phase = 0;
    return;
  }
  ev.kind = MAP_EVENT_KIND[def.kind];
  const w = s.wave;
  const n = w.index + 1;
  const tps = secToTicks(1);

  if (def.kind === 'jam') {
    const on = (def.waves as readonly number[]).includes(n) && !isCoreWave(game);
    const p = game.config.map.airlocks[def.from]!;
    ev.x = p.x;
    ev.y = p.y;
    let ph = 0;
    if (on && w.phase === 'pause' && w.timer <= secToTicks(def.warn)) ph = 1;
    else if (on && w.phase === 'active') ph = 2;
    setPhase(game, ph);
    return;
  }

  if (def.kind === 'ring') {
    const live =
      (w.phase === 'pause' || w.phase === 'active') && n >= def.fromWave && !isCoreWave(game);
    if (!live) return setPhase(game, 0);
    if (ev.wave !== w.index) {
      ev.wave = w.index;
      ev.start = s.tick;
      const p = def.points[randInt(ev.rng, 0, def.points.length - 1)]!;
      ev.x = p.x;
      ev.y = p.y;
    }
    setPhase(game, s.tick - ev.start < secToTicks(def.warn) ? 1 : 2);
    return;
  }

  // Вихор і обвал — раз за хвилю, у бою, з третьої.
  if (w.phase !== 'active') return setPhase(game, 0);
  if (ev.wave !== w.index) {
    ev.wave = w.index;
    ev.start = -1;
    if (n >= def.fromWave && !isCoreWave(game)) {
      ev.start = w.timer + randInt(ev.rng, def.startMin * tps, def.startMax * tps);
      if (def.kind === 'whirl') {
        ev.a = rand(ev.rng) * Math.PI * 2;
        ev.dir = rand(ev.rng) < 0.5 ? -1 : 1;
        ev.x = dcos(ev.a) * def.orbit;
        ev.y = dsin(ev.a) * def.orbit;
      } else {
        const r = def.ridges[randInt(ev.rng, 0, def.ridges.length - 1)]!;
        const d = dhypot(r.x, r.y);
        ev.x = r.x - (r.x / d) * def.offset;
        ev.y = r.y - (r.y / d) * def.offset;
        // Напрям від центру до гряди — одиничний вектор: x у полі a, y у полі dir.
        ev.a = r.x / d;
        ev.dir = r.y / d;
      }
    }
  }
  if (ev.start < 0) return setPhase(game, 0);
  const dt = w.timer - ev.start;
  const warn = secToTicks(def.warn);
  if (dt < 0) return setPhase(game, 0);
  if (dt < warn) return setPhase(game, 1);
  if (def.kind === 'avalanche') return setPhase(game, 2);
  const run = dt - warn;
  if (run >= secToTicks(def.duration)) return setPhase(game, 0);
  // Вихор іде по колу: кутова швидкість = лінійна / радіус.
  const a = ev.a + ev.dir * (def.speed / def.orbit) * (run / tps);
  ev.x = dcos(a) * def.orbit;
  ev.y = dsin(a) * def.orbit;
  setPhase(game, 2);
}

/** Множник швидкості наземного в точці: статичні зони карти й подія, що діє. */
export function slowAtGame(game: Game, x: number, y: number): number {
  // Замет «Подиху» Єті (3-05) — теж змінна зона.
  let m = Math.min(slowAt(game.config.map, x, y), breathSlowAt(game, x, y));
  const ev = game.state.mapEvent;
  if (ev.phase !== 2) return m;
  if (ev.kind === MAP_EVENT_KIND.whirl) {
    const d = MAP_EVENTS.desert;
    if (sq(x - ev.x) + sq(y - ev.y) < d.radius * d.radius) m = Math.min(m, d.mul);
  } else if (ev.kind === MAP_EVENT_KIND.avalanche) {
    const d = MAP_EVENTS.ice;
    // ev.a, ev.dir — одиничний вектор від центру арени до гряди.
    const dx = x - ev.x;
    const dy = y - ev.y;
    const along = dx * ev.a + dy * ev.dir;
    const across = -dx * ev.dir + dy * ev.a;
    if (Math.abs(along) <= d.halfDepth && Math.abs(across) <= d.halfWidth) m = Math.min(m, d.mul);
  }
  return m;
}

/** Скільки здоров'я за секунду відновлює місце: відьмині кола карти й блукаюче коло. */
export function healRateAt(game: Game, x: number, y: number): number {
  let rate = 0;
  for (const z of game.config.map.healZones ?? [])
    if (sq(x - z.x) + sq(y - z.y) < z.r * z.r) rate = Math.max(rate, z.rate);
  const ev = game.state.mapEvent;
  if (ev.phase === 2 && ev.kind === MAP_EVENT_KIND.ring) {
    const d = MAP_EVENTS.forest;
    if (sq(x - ev.x) + sq(y - ev.y) < d.r * d.r) rate = Math.max(rate, d.rate);
  }
  return rate;
}

/** Збій шлюзів: куди насправді виходить група наземних, що мала вийти зі шлюзу idx. */
export function jamAirlock(game: Game, idx: number): number {
  const ev = game.state.mapEvent;
  if (ev.phase !== 2 || ev.kind !== MAP_EVENT_KIND.jam) return idx;
  const d = MAP_EVENTS.station;
  if (idx !== d.from) return idx;
  // Лічильник черги — у полі a (для збою шлюзів кут не потрібен).
  const k = ev.a % d.to.length;
  ev.a = k + 1;
  return d.to[k]!;
}
