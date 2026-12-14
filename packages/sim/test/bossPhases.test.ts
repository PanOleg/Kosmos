import { describe, expect, test } from 'vitest';
import {
  CORE,
  MAPS,
  buildConfig,
  createGame,
  emptyInput,
  step,
  type Game,
  type MapId,
} from '../src';
import { hasLineOfSight } from '../src/collision/world';
import { startWave } from '../src/systems/waves';
import { slowAtGame } from '../src/systems/mapEvents';
import { secToTicks } from '../src/math';

// Пункт 3-05 (P-12, R218; аналіз левел-дизайнера, 7.4): власні перші фази Сфінкса й Єті.
function coreFight(map: MapId, players = 1): { g: Game; core: number } {
  const cfg = buildConfig({ preset: 'normal', custom: null, waves: 9, map, events: false });
  const g = createGame(
    cfg,
    2,
    Array.from({ length: players }, () => ({ classId: 'assault' as const })),
  );
  const w = cfg.waves.findIndex((x) => x.boss === 'core');
  startWave(g, w);
  g.state.wave.phase = 'active';
  g.state.wave.timer = 0;
  for (let i = 0; i < 5 && g.state.boss.index < 0; i++) step(g, inputs(g));
  const core = g.state.boss.index;
  if (core < 0) throw new Error('бос не з’явився');
  g.state.boss.transition = 0;
  // Турелі першої фази стріляють — прибираємо їх, щоб міряти лише атаку боса.
  for (const e of g.state.enemies)
    if (e.alive && e.type === 'turret') {
      e.alive = false;
      g.state.enemiesAlive--;
    }
  return { g, core };
}
/** Видимість від краю тіла боса, як у симуляції. */
const seen = (g: Game, e: { x: number; y: number; radius: number }, x: number, y: number) => {
  const k = e.radius / Math.hypot(x - e.x, y - e.y);
  return hasLineOfSight(g.world, e.x + (x - e.x) * k, e.y + (y - e.y) * k, x, y, CORE.gazeCover);
};
const inputs = (g: Game) => g.state.players.map(() => emptyInput());
const tick = (g: Game, n: number) => {
  for (let i = 0; i < n; i++) step(g, inputs(g));
};
/** Тримати гравців на місці (боти не ходять, але відкидання від удару зсуває). */
const pin = (g: Game, pos: { x: number; y: number }[]) =>
  g.state.players.forEach((p, i) => {
    p.x = pos[i]!.x;
    p.y = pos[i]!.y;
    p.vx = p.vy = 0;
    p.hp = p.maxHp;
  });

describe('перша фаза за картою', () => {
  test('Пустеля — «Погляд», Крига — «Подих», Ліс — лапи, Станція — сітка', () => {
    expect(MAPS.desert.corePhase1).toBe('gaze');
    expect(MAPS.ice.corePhase1).toBe('breath');
    expect(MAPS.forest.corePhase1).toBe('paws');
    expect(MAPS.station.corePhase1 ?? 'grid').toBe('grid');
  });
});

describe('«Погляд» Сфінкса', () => {
  test('попередження 1,5 с, потім обертання 20°/с', () => {
    const { g } = coreFight('desert');
    const b = g.state.boss;
    pin(g, [{ x: -25, y: -25 }]);
    tick(g, 1);
    expect(b.grid).toBe(1);
    const a0 = b.gridAngle;
    tick(g, secToTicks(CORE.gazeWarn) - 2);
    expect(b.gridAngle).toBe(a0);
    tick(g, secToTicks(1) + 2);
    expect(b.grid).toBe(2);
    expect(Math.abs(b.gridAngle - a0)).toBeCloseTo((CORE.gazeSpeed * Math.PI) / 180, 1);
  });

  test('дотик — 40 шкоди, не частіше разу на секунду; після оберту напрям змінюється', () => {
    const { g, core } = coreFight('desert');
    const b = g.state.boss;
    const e = g.state.enemies[core]!;
    tick(g, secToTicks(CORE.gazeWarn) + 2);
    // Знаходимо відкриту точку на промені за 12 м від центру.
    let spot = { x: 0, y: 0 };
    for (const sgn of [1, -1]) {
      const x = e.x + Math.cos(b.gridAngle + 0.05 * b.gazeDir) * 12 * sgn;
      const y = e.y + Math.sin(b.gridAngle + 0.05 * b.gazeDir) * 12 * sgn;
      if (seen(g, e, x, y)) spot = { x, y };
    }
    expect(spot.x !== 0 || spot.y !== 0).toBe(true);
    const p = g.state.players[0]!;
    let hits = 0;
    for (let i = 0; i < secToTicks(0.9); i++) {
      pin(g, [spot]);
      const hp = p.hp;
      tick(g, 1);
      if (p.hp < hp) hits++;
      if (p.hp < hp) expect(hp - p.hp).toBeCloseTo(CORE.gazeDamage * g.config.mods.enemyDamage, 0);
    }
    expect(hits).toBe(1);
    const dir = b.gazeDir;
    pin(g, [{ x: 50, y: 50 }]);
    tick(g, secToTicks(360 / CORE.gazeSpeed) + 5);
    expect(b.gazeDir).toBe(-dir);
  });

  test('висока перешкода дає тінь', () => {
    const { g, core } = coreFight('desert');
    const b = g.state.boss;
    const e = g.state.enemies[core]!;
    // Точка за високою перешкодою.
    let hidden: { x: number; y: number; a: number } | null = null;
    for (let k = 0; k < 360 && !hidden; k++) {
      const a = (k * Math.PI) / 180;
      const x = e.x + Math.cos(a) * 18;
      const y = e.y + Math.sin(a) * 18;
      if (!seen(g, e, x, y)) hidden = { x, y, a };
    }
    expect(hidden).not.toBeNull();
    tick(g, secToTicks(CORE.gazeWarn) + 2);
    const p = g.state.players[0]!;
    for (let i = 0; i < 30; i++) {
      b.gridAngle = hidden!.a;
      pin(g, [hidden!]);
      tick(g, 1);
      expect(p.hp).toBe(p.maxHp);
    }
  });
});

describe('«Подих» Єті', () => {
  test('цілить у купку, б’є 40 один раз, лишає замет на 6 с', () => {
    const { g, core } = coreFight('ice', 3);
    const b = g.state.boss;
    const e = g.state.enemies[core]!;
    // Купка з двох на сході, один на заході; шукаємо відкриті точки.
    const open = (x: number, y: number) => seen(g, e, x, y);
    let pack = { x: 0, y: 0 };
    for (let k = 0; k < 360; k++) {
      const a = (k * Math.PI) / 180;
      const x = Math.cos(a) * 10;
      const y = Math.sin(a) * 10;
      if (open(x, y) && open(x + 0.8, y)) {
        pack = { x, y };
        break;
      }
    }
    expect(pack.x !== 0 || pack.y !== 0).toBe(true);
    const lone = { x: -pack.x, y: -pack.y };
    const pos = [pack, { x: pack.x + 0.8, y: pack.y }, lone];
    for (let i = 0; i < secToTicks(CORE.breathEvery + 1) && b.grid !== 1; i++) {
      pin(g, pos);
      tick(g, 1);
    }
    expect(b.grid).toBe(1);
    for (let i = 0; i < secToTicks(CORE.breathWarn) + 2; i++) {
      pin(g, pos);
      tick(g, 1);
    }
    expect(b.drift).toBeGreaterThan(0);
    expect(slowAtGame(g, pack.x, pack.y)).toBe(CORE.breathMul);
    expect(slowAtGame(g, lone.x, lone.y)).toBe(1);
    tick(g, secToTicks(CORE.breathDrift) + 1);
    expect(slowAtGame(g, pack.x, pack.y)).toBe(1);
  });

  test('шкода: купці — 40, одинакові на протилежному боці — нічого', () => {
    const { g, core } = coreFight('ice', 3);
    const b = g.state.boss;
    const e = g.state.enemies[core]!;
    const open = (x: number, y: number) => seen(g, e, x, y);
    let pack = { x: 0, y: 0 };
    for (let k = 0; k < 360; k++) {
      const a = (k * Math.PI) / 180;
      const x = Math.cos(a) * 10;
      const y = Math.sin(a) * 10;
      if (open(x, y) && open(x + 0.8, y)) {
        pack = { x, y };
        break;
      }
    }
    expect(pack.x !== 0 || pack.y !== 0).toBe(true);
    const pos = [pack, { x: pack.x + 0.8, y: pack.y }, { x: -pack.x, y: -pack.y }];
    while (b.grid !== 1) {
      pin(g, pos);
      tick(g, 1);
    }
    pin(g, pos);
    while (b.grid === 1) tick(g, 1);
    const [a, c, lone] = g.state.players;
    const dmg = CORE.breathDamage * g.config.mods.enemyDamage;
    expect(a!.maxHp - a!.hp).toBeCloseTo(dmg, 0);
    expect(c!.maxHp - c!.hp).toBeCloseTo(dmg, 0);
    expect(lone!.hp).toBe(lone!.maxHp);
  });
});
