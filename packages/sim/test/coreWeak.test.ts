import { describe, expect, test } from 'vitest';
import { CORE_WEAK, buildConfig, createGame, emptyInput, step, type Game } from '../src';
import { corePhaseDown } from '../src/ai/core';
import { damageEnemy } from '../src/systems/damage';
import { startWave } from '../src/systems/waves';
import { secToTicks } from '../src/math';

// Пункт 2-03 (P-13, R148–R156): слабкі місця Ядра.
function coreFight(seed = 1): { g: Game; core: number } {
  const cfg = buildConfig({ preset: 'normal', custom: null, waves: 9 });
  const g = createGame(cfg, seed);
  const w = cfg.waves.findIndex((x) => x.boss === 'core');
  startWave(g, w);
  g.state.wave.phase = 'active';
  g.state.wave.timer = 0;
  for (let i = 0; i < 5 && g.state.boss.index < 0; i++) step(g, [emptyInput()]);
  const core = g.state.boss.index;
  if (core < 0) throw new Error('Ядро не з’явилось');
  g.state.boss.transition = 0;
  return { g, core };
}
const hit = (g: Game, core: number, amount: number, kx = 1, ky = 0) => {
  const e = g.state.enemies[core]!;
  const before = e.hp;
  damageEnemy(g, e, core, amount, kx, ky, 0, 0);
  return before - e.hp;
};
const turrets = (g: Game) => g.state.enemies.filter((e) => e.alive && e.type === 'turret');

describe('слабкі місця Ядра', () => {
  test('фаза 1: кожна жива турель знімає 10 % шкоди; без турелей — перевантаження ×2', () => {
    const { g, core } = coreFight();
    const n = turrets(g).length;
    expect(n).toBe(6);
    expect(hit(g, core, 100)).toBeCloseTo(100 * Math.max(CORE_WEAK.minDamageMul, 1 - 0.1 * n), 5);
    for (const t of turrets(g).slice(0, 3)) t.alive = false;
    g.state.enemiesAlive -= 3;
    expect(hit(g, core, 100)).toBeCloseTo(70, 5);
    for (let i = 0; i < g.state.enemies.length; i++) {
      const t = g.state.enemies[i]!;
      if (t.alive && t.type === 'turret') damageEnemy(g, t, i, 9999, 1, 0, 0, 0);
    }
    step(g, [emptyInput()]);
    expect(g.state.boss.overload).toBe(true);
    expect(hit(g, core, 100)).toBeCloseTo(100 * CORE_WEAK.overloadMul, 5);
  });

  test('фаза 1: турель перегорає сама кожні 15 с і не лишає деталей', () => {
    const { g } = coreFight();
    g.state.players[0]!.x = 0;
    g.state.players[0]!.y = -12;
    const n = turrets(g).length;
    const pickups = () => g.state.pickups.filter((p) => p.alive).length;
    const p0 = pickups();
    for (let i = 0; i < secToTicks(CORE_WEAK.turretBurnoutEvery) + 1; i++) {
      g.state.players[0]!.hp = g.state.players[0]!.maxHp;
      g.state.players[0]!.fireCd = 999; // не стріляє: рахуємо лише перегорання
      step(g, [emptyInput()]);
    }
    expect(turrets(g).length).toBe(n - 1);
    expect(pickups()).toBe(p0);
  });

  test('фаза 2: пульт біля шлюзу закриває його, знімає 10 % здоров’я фази й відкриває вікно ×2', () => {
    const { g, core } = coreFight();
    corePhaseDown(g, g.state.enemies[core]!, core);
    g.state.boss.transition = 0;
    const b = g.state.boss;
    const inp = [emptyInput()];
    const p = g.state.players[0]!;
    for (let i = 0; i < 60 * 12 && b.airlockState !== 1; i++) {
      p.hp = p.maxHp;
      step(g, inp);
    }
    expect(b.airlockState).toBe(1);
    expect(b.console).toBe(true);
    const e = g.state.enemies[core]!;
    const hp0 = e.hp;
    for (let i = 0; i < secToTicks(CORE_WEAK.consoleStand) + 2; i++) {
      p.x = b.consoleX;
      p.y = b.consoleY;
      p.hp = p.maxHp;
      step(g, inp);
    }
    expect(b.airlockState).toBe(0);
    expect(b.console).toBe(false);
    expect(hp0 - e.hp).toBeGreaterThanOrEqual(e.maxHp * CORE_WEAK.consoleHpShare);
    expect(b.weakT).toBeGreaterThan(0);
    expect(hit(g, core, 100)).toBeCloseTo(100 * CORE_WEAK.consoleMul, 5);
  });

  test('фаза 3: промах кранами відкриває спину ×3 на 3 с; влучання — ні', () => {
    const { g, core } = coreFight();
    const e = g.state.enemies[core]!;
    corePhaseDown(g, e, core);
    corePhaseDown(g, e, core);
    const b = g.state.boss;
    b.transition = 0;
    expect(b.phase).toBe(3);
    // Імітуємо промах: кран б'є туди, де нікого немає.
    b.attack = 3;
    b.attackState = 1;
    b.attackT = 9999;
    b.tx = 20;
    b.ty = 0;
    g.state.players[0]!.x = -20;
    step(g, [emptyInput()]);
    expect(b.weakT).toBeGreaterThan(0);
    // Кран бив у +x, спина — половина −x: стрілець там стоїть і куля летить у бік +x.
    expect(hit(g, core, 100, 1, 0)).toBeCloseTo(100 * CORE_WEAK.backMul, 5);
    expect(hit(g, core, 100, -1, 0)).toBeCloseTo(100, 5);
    // Бос у вікні не атакує.
    const t0 = b.attackT;
    step(g, [emptyInput()]);
    expect(b.attackState).toBe(0);
    expect(b.attackT).toBe(t0);
  });

  test('фаза 3: влучання кранами вікна не дає', () => {
    const { g, core } = coreFight();
    const e = g.state.enemies[core]!;
    corePhaseDown(g, e, core);
    corePhaseDown(g, e, core);
    const b = g.state.boss;
    b.transition = 0;
    const p = g.state.players[0]!;
    b.attack = 3;
    b.attackState = 1;
    b.attackT = 9999;
    b.tx = p.x;
    b.ty = p.y;
    step(g, [emptyInput()]);
    expect(b.weakT).toBe(0);
  });
});
