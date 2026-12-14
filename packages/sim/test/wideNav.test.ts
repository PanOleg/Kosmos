import { describe, expect, test } from 'vitest';
import {
  buildConfig,
  createGame,
  DEFAULT_SETTINGS,
  emptyInput,
  spawnEnemy,
  step,
  type Game,
} from '../src/index';
import { resolveCircle } from '../src/collision/world';
import { unstuckStats } from '../src/systems/enemies';
import { SHELL } from '../src/config/enemies';
import type { Obstacle } from '../src/config/map';

// Пункт 1.1-06 (технічний дизайн, розділ 9; аналіз левел-дизайнера, 2.4): широкі тіла
// ходять своїм полем навігації й не застрягають у проходах «для малих».
const MAPS = ['station', 'desert', 'ice', 'forest'] as const;

function arena(map: string, tx: number, ty: number): Game {
  const g = createGame(buildConfig({ ...DEFAULT_SETTINGS, map }), 3, [{ classId: 'engineer' }]);
  g.config = { ...g.config, waves: [] };
  g.state.wave.phase = 'done';
  const cls = { ...g.config.classes };
  cls.engineer = { ...cls.engineer, weapon: { ...cls.engineer.weapon, range: 0 } } as never;
  g.config = { ...g.config, classes: cls };
  const p = g.state.players[0]!;
  p.hp = p.maxHp = 1e6;
  const c = resolveCircle(g.world, tx, ty, 0.5);
  p.x = p.px = c.x;
  p.y = p.py = c.y;
  return g;
}

/** Цілі по всій карті: 8 напрямків × 3 відстані від центру. */
function targets(): [number, number][] {
  const out: [number, number][] = [];
  for (const r of [7, 14, 21])
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      out.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
  return out;
}

describe('широке поле навігації', () => {
  for (const map of MAPS)
    test(`${map}: Панцир від кожного шлюзу доходить до цілей по всій карті без запобіжника`, () => {
      const bad: string[] = [];
      const airlocks = buildConfig({ ...DEFAULT_SETTINGS, map }).map.airlocks;
      for (const [tx, ty] of targets())
        for (let k = 0; k < airlocks.length; k++) {
          const g = arena(map, tx, ty);
          const a = airlocks[k]!;
          const l = Math.hypot(a.x, a.y);
          const i = spawnEnemy(g, 'shell', a.x - (a.x / l) * 1.5, a.y - (a.y / l) * 1.5);
          const e = g.state.enemies[i]!;
          const p = g.state.players[0]!;
          const moved = unstuckStats.moved;
          let near = false;
          for (let t = 0; t < 60 * 40 && !near; t++) {
            step(g, [emptyInput()]);
            // Дійшов — на свою дистанцію стрільби (Панцир стоїть, щойно бачить ціль).
            near = Math.hypot(e.x - p.x, e.y - p.y) < SHELL.holdRange + 1;
          }
          if (!near || unstuckStats.moved !== moved)
            bad.push(
              `шлюз ${k} → (${tx.toFixed(0)}, ${ty.toFixed(0)}): ${near ? 'перестановка' : 'не дійшов'}`,
            );
        }
      expect(bad).toEqual([]);
    });
});

/** Найменша відстань між краями двох перешкод (прямокутник — за кутами й сторонами, наближено). */
function outline(o: Obstacle): [number, number][] {
  if (o.kind === 'circle') {
    const pts: [number, number][] = [];
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      pts.push([o.x + Math.cos(a) * o.r, o.y + Math.sin(a) * o.r]);
    }
    return pts;
  }
  const c = Math.cos(o.rot);
  const s = Math.sin(o.rot);
  const pts: [number, number][] = [];
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const u = -o.hw + (2 * o.hw * i) / steps;
    const v = -o.hh + (2 * o.hh * i) / steps;
    for (const [x, y] of [
      [u, -o.hh],
      [u, o.hh],
      [-o.hw, v],
      [o.hw, v],
    ] as const)
      pts.push([o.x + x * c - y * s, o.y + x * s + y * c]);
  }
  return pts;
}

function gap(a: Obstacle, b: Obstacle): number {
  if (a.kind === 'circle' && b.kind === 'circle')
    return Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r;
  let best = Infinity;
  const pa = outline(a);
  const pb = outline(b);
  for (const [x0, y0] of pa)
    for (const [x1, y1] of pb) best = Math.min(best, Math.hypot(x0 - x1, y0 - y1));
  return best;
}

/**
 * Правило ширини проходу (аналіз левел-дизайнера, 2.4): між двома перешкодами або не менше
 * 2.4 м (діаметр Прораба плюс запас), або менше 0.9 м. Наявні вузькі місця записано як
 * дозволені; тест падає лише на нових.
 */
const NARROW_MIN = 0.9;
const WIDE_MIN = 2.4;

function narrowPairs(map: string): string[] {
  const obs = buildConfig({ ...DEFAULT_SETTINGS, map }).map.obstacles;
  const out: string[] = [];
  for (let i = 0; i < obs.length; i++)
    for (let j = i + 1; j < obs.length; j++) {
      const a = obs[i]!;
      const b = obs[j]!;
      // Грубе відсікання: далекі пари не рахуємо.
      const ra = a.kind === 'circle' ? a.r : Math.hypot(a.hw, a.hh);
      const rb = b.kind === 'circle' ? b.r : Math.hypot(b.hw, b.hh);
      if (Math.hypot(a.x - b.x, a.y - b.y) - ra - rb > WIDE_MIN) continue;
      const d = gap(a, b);
      if (d >= NARROW_MIN && d < WIDE_MIN)
        out.push(
          `${a.tag}@${a.x.toFixed(1)},${a.y.toFixed(1)}~${b.tag}@${b.x.toFixed(1)},${b.y.toFixed(1)}`,
        );
    }
  return out;
}

describe('ширина проходів', () => {
  for (const map of MAPS)
    test(`${map}: нових проходів 0.9–2.4 м немає`, () => {
      expect(narrowPairs(map)).toMatchSnapshot();
    });
});
