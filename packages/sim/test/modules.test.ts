import { describe, expect, test } from 'vitest';
import {
  BUY_REROLL,
  createGame,
  step,
  spawnEnemy,
  botInput,
  MOD,
  MODULES,
  MODULE_LIST,
  modulePool,
  secToTicks,
  type ClassId,
  type Game,
  type ModuleId,
  type PlayerInput,
  takeSnapshot,
  restoreSnapshot,
  hashState,
  emptyInput,
} from '../src/index';
import { createRng, rand, randInt } from '../src/rng';
import { startWave } from '../src/systems/waves';
import { damageEnemy, damagePlayer } from '../src/systems/damage';
import { hitMultiplier } from '../src/systems/combat';
import { autoPickModules, takeModule } from '../src/systems/modules';
import { UPGRADES } from '../src/config/upgrades';

/** Пункт 2-05 (P-01, R165–R177): модулі, TC-033. */

const idle = (): PlayerInput => ({ move: { x: 0, y: 0 }, ability: false, dash: false, buy: 0 });
const buy = (n: number) => (): PlayerInput => ({ ...idle(), buy: n });

function game(classes: ClassId[] = ['assault'], seed = 3): Game {
  return createGame(
    undefined,
    seed,
    classes.map((classId) => ({ classId })),
  );
}

/** Матч без хвиль — лише те, що ставить тест. */
function arena(classId: ClassId, mods: ModuleId[] = [], x = -18, y = 0): Game {
  const g = createGame(undefined, 5, [{ classId }]);
  g.config = { ...g.config, waves: [] };
  g.state.wave.phase = 'done';
  const p = g.state.players[0]!;
  p.x = p.px = x;
  p.y = p.py = y;
  for (const m of mods) takeModule(g, p, m);
  return g;
}

function run(g: Game, ticks: number, input = idle) {
  for (let i = 0; i < ticks; i++)
    step(
      g,
      g.state.players.map(() => input()),
    );
}

describe('склад модулів (R172–R174)', () => {
  test('модулів не менше мінімуму, у кожного класу — свої', () => {
    expect(MODULE_LIST.length).toBeGreaterThanOrEqual(MODULES.minCount);
    for (const c of ['assault', 'engineer', 'medic', 'tech'] as const)
      expect(MODULE_LIST.filter((d) => d.cls === c).length).toBeGreaterThanOrEqual(
        MODULES.minPerClass,
      );
  });

  test('сила одного модуля й найсильнішої четвірки в межах', () => {
    for (const d of MODULE_LIST) expect(d.power).toBeLessThanOrEqual(MODULES.maxPower);
    for (const c of ['assault', 'engineer', 'medic', 'tech'] as const) {
      const own = MODULE_LIST.filter(
        (d) => (d.cls === 'any' || d.cls === c) && !d.notFor?.includes(c),
      );
      let best = 0;
      const pick = (from: number, taken: typeof own, sum: number) => {
        if (taken.length === MODULES.perMatch) return void (best = Math.max(best, sum));
        for (let i = from; i < own.length; i++) {
          const d = own[i]!;
          if (taken.some((t) => t.excludes?.includes(d.id) || d.excludes?.includes(t.id))) continue;
          pick(i + 1, [...taken, d], sum + d.power);
        }
      };
      pick(0, [], 0);
      expect(best).toBeLessThanOrEqual(MODULES.maxTotalPower + 1e-9);
    }
  });

  test('несумісність узятого прибирає пару з пулу', () => {
    const g = game(['engineer', 'tech']);
    const p = g.state.players[0]!;
    takeModule(g, p, 'M_TWIN_DASH');
    const ids = modulePool(g, p).map((d) => d.id);
    expect(ids).not.toContain('M_TWIN_DASH');
    expect(ids).not.toContain('M_LONG_DASH');
    expect(ids).not.toContain('A_COOLANT');
    expect(ids).toContain('E_NOVA');
  });

  test('одинакові «не для одинака» й Технікові «не для Техніка» не пропонуються', () => {
    const solo = game(['tech']);
    const ids = modulePool(solo, solo.state.players[0]!).map((d) => d.id);
    expect(ids).not.toContain('M_GUARDIAN');
    expect(ids).not.toContain('M_PIERCE');
    expect(ids).not.toContain('M_RICOCHET');
  });
});

describe('вибір у паузі (R166–R171, R175, R176)', () => {
  test('картки — після звичайних хвиль 2, 4, 6, 8; перша — класова; пауза довша', () => {
    const g = game(['medic', 'kid']);
    const [p, kid] = g.state.players;
    const offered: number[] = [];
    let normal = 0;
    for (let i = 1; i < g.config.waves.length; i++) {
      if (!g.config.waves[i - 1]!.boss) normal++;
      const before = secToTicks(g.config.waves[i]!.pause * g.config.rules.pauseMul);
      startWave(g, i);
      if (p!.offer.length > 0) {
        offered.push(normal);
        expect(g.state.wave.timer).toBe(before + secToTicks(MODULES.pauseBonus));
        expect(p!.offer).toHaveLength(MODULES.cardsPerOffer);
        expect(new Set(p!.offer).size).toBe(MODULES.cardsPerOffer);
        // Перша — класова, поки класові ще лишились (у Медика їх три).
        const own = modulePool(g, p!).some((d) => d.cls === 'medic');
        if (own) expect(MODULE_LIST.find((d) => d.id === p!.offer[0])!.cls).toBe('medic');
        takeModule(g, p!, p!.offer[0]!);
      } else expect(g.state.wave.timer).toBe(before);
      expect(kid!.offer).toHaveLength(0);
    }
    expect(offered).toEqual(MODULES.offerAfterWaves);
    expect(p!.mods).toHaveLength(MODULES.perMatch);
  });

  test('картки не зсувають генератор ворогів і однакові для того самого сіда', () => {
    const a = game(['assault', 'engineer'], 11);
    const b = game(['assault', 'engineer'], 11);
    const rng = a.state.rng.s;
    startWave(a, 2);
    startWave(b, 2);
    expect(a.state.rng.s).toBe(rng);
    expect(a.state.players[0]!.offer).toEqual(b.state.players[0]!.offer);
  });

  test('кнопка 1–3 бере картку; хто не вибрав — дістає першу наприкінці паузи', () => {
    const g = game(['assault', 'engineer']);
    startWave(g, 2);
    const [a, b] = g.state.players;
    const second = a!.offer[1]!;
    const first = b!.offer[0]!;
    step(g, [buy(2)(), idle()]);
    expect(a!.mods).toEqual([second]);
    expect(a!.offer).toHaveLength(0);
    while (g.state.wave.phase === 'pause') step(g, [idle(), idle()]);
    expect(b!.mods).toEqual([first]);
  });

  test('перекидання коштує 5, 10, 15 деталей, четверте — ні', () => {
    const g = game(['assault']);
    const p = g.state.players[0]!;
    p.parts = 100;
    startWave(g, 2);
    for (const price of MODULES.rerollPrices) {
      const before = p.parts;
      step(g, [buy(BUY_REROLL)()]);
      expect(before - p.parts).toBe(price);
      step(g, [idle()]);
    }
    const before = p.parts;
    step(g, [buy(BUY_REROLL)()]);
    expect(p.parts).toBe(before);
    expect(p.offer).toHaveLength(MODULES.cardsPerOffer);
  });

  test('після міні-боса наступний вибір має рідкісну картку, і перекидання теж', () => {
    const rare = (id: ModuleId) => MODULE_LIST.find((d) => d.id === id)!.rare;
    for (let seed = 1; seed < 20; seed++) {
      const g = game(['tech', 'assault'], seed);
      for (const p of g.state.players) p.parts = 100;
      const boss = g.config.waves.findIndex((w) => w.boss === 'foreman');
      expect(boss).toBeGreaterThan(0);
      let after = false;
      for (let i = 1; i < g.config.waves.length; i++) {
        startWave(g, i);
        if (i === boss + 1) after = true;
        const p = g.state.players[0]!;
        if (p.offer.length === 0) continue;
        if (after) {
          for (const o of g.state.players) expect(o.offer.some(rare)).toBe(true);
          step(g, [buy(BUY_REROLL)(), idle()]);
          expect(p.offer.some(rare)).toBe(true);
          after = false;
        }
        autoPickModules(g);
      }
    }
  });

  test('вибори вичерпано — деталі замість карток', () => {
    const g = game(['assault']);
    const p = g.state.players[0]!;
    p.offers = MODULES.maxOffers;
    startWave(g, 2);
    expect(p.offer).toHaveLength(0);
    expect(p.parts).toBe(MODULES.partsInsteadOfOffer);
  });

  test('боти беруть першу картку й доходять до кінця матчу', () => {
    const g = game(['assault', 'medic'], 4);
    for (const p of g.state.players) p.hp = p.maxHp = 1e9;
    const inputs = g.state.players.map(() => idle());
    while (g.state.phase === 'playing' && g.state.tick < 60 * 1500) {
      for (let i = 0; i < inputs.length; i++) botInput(g, i, inputs[i]!);
      step(g, inputs);
    }
    expect(g.state.phase).toBe('won');
    for (const p of g.state.players) expect(p.mods).toHaveLength(MODULES.perMatch);
  }, 60_000);
});

describe('ефекти модулів (R165)', () => {
  test('Подвійний ривок: два ривки поспіль', () => {
    const g = arena('assault', ['M_TWIN_DASH']);
    const p = g.state.players[0]!;
    const dash = (): PlayerInput => ({ ...idle(), dash: true });
    let n = 0;
    for (let i = 0; i < 40; i++) {
      step(g, [i % 2 === 0 ? dash() : idle()]);
      for (let k = 0; k < g.events.count; k++) if (g.events.list[k]!.type === 'dash') n++;
    }
    expect(n).toBe(2);
    expect(p.ms.charges).toBe(0);
    run(g, secToTicks(MOD.twinDash.recharge) + 2);
    expect(p.ms.charges).toBe(1);
  });

  test('Довгий ривок: дистанція 5,5 м', () => {
    const g = arena('assault', ['M_LONG_DASH'], -20, 0);
    const p = g.state.players[0]!;
    p.fx = 1;
    p.fy = 0;
    step(g, [{ ...idle(), dash: true }]);
    run(g, secToTicks(MOD.longDash.duration));
    expect(p.x + 20).toBeGreaterThan(MOD.longDash.distance - 0.5);
  });

  test('Польовий ремонт: аптечка повертає 80', () => {
    const g = game(['engineer']);
    const p = g.state.players[0]!;
    takeModule(g, p, 'M_FIELD_KIT');
    p.hp = 10;
    p.parts = 50;
    step(g, [buy(4)()]);
    expect(p.hp).toBe(10 + MOD.fieldKit.heal);
    expect(MOD.fieldKit.heal).toBeGreaterThan(UPGRADES.medkit.heal);
  });

  test("Запасний щит: раз за хвилю нижче чверті здоров'я", () => {
    const g = arena('engineer', ['M_SECOND_WIND']);
    const p = g.state.players[0]!;
    damagePlayer(g, p, p.maxHp * 0.8, p.x + 1, p.y);
    expect(p.shield).toBe(MOD.secondWind.shield);
    p.shield = 0;
    damagePlayer(g, p, 1, p.x + 1, p.y);
    expect(p.shield).toBe(0);
  });

  test('Охолодження: перегрів 1 с замість 2', () => {
    const g = arena('assault', ['A_COOLANT']);
    const p = g.state.players[0]!;
    step(g, [{ ...idle(), ability: true }]);
    while (p.abilityT > 0) step(g, [idle()]);
    expect(p.overheatT).toBeLessThanOrEqual(secToTicks(MOD.coolant.overheat));
    expect(p.overheatT).toBeGreaterThan(0);
  });

  test('Куля Інженера: три дробини замість шести', () => {
    const g = arena('engineer', ['E_SLUG']);
    spawnEnemy(g, 'gunner', -13, 0);
    let pellets = 0;
    for (let i = 0; i < 120 && pellets === 0; i++) {
      step(g, [idle()]);
      for (let k = 0; k < g.events.count; k++) {
        const ev = g.events.list[k]!;
        if (ev.type === 'shot') pellets = ev.value;
      }
    }
    expect(pellets).toBe(MOD.slug.pellets);
  });

  test("Охоронець: підйом удвічі швидше, піднятий — із 75 % здоров'я", () => {
    const g = arena('assault', []);
    const two = createGame(undefined, 5, [{ classId: 'assault' }, { classId: 'medic' }]);
    two.config = { ...two.config, waves: [] };
    two.state.wave.phase = 'done';
    const [a, b] = two.state.players;
    takeModule(two, a!, 'M_GUARDIAN');
    a!.x = a!.px = b!.x = b!.px = -18;
    a!.y = a!.py = 0;
    b!.y = b!.py = 1;
    a!.parts = 100;
    damagePlayer(two, b!, 1e6, 0, 0);
    expect(b!.down).toBe(true);
    let t = 0;
    while (b!.down && t < 600) {
      step(two, [{ ...idle(), ability: true }, idle()]);
      t++;
    }
    expect(t).toBeLessThanOrEqual(secToTicks(1.5) + 2);
    expect(b!.hp).toBe(Math.round(b!.maxHp * MOD.guardian.hpFrac));
    expect(g).toBeTruthy();
  });

  test('Перший постріл: повний ворог дістає +60 %', () => {
    const hitOf = (mods: ModuleId[]) => {
      const g = arena('medic', mods);
      spawnEnemy(g, 'shell', -10, 0);
      for (let i = 0; i < 200; i++) {
        step(g, [idle()]);
        for (let k = 0; k < g.events.count; k++) {
          const ev = g.events.list[k]!;
          if (ev.type === 'hit' || ev.type === 'weakHit') return ev.value;
        }
      }
      return 0;
    };
    const base = hitOf([]);
    expect(base).toBeGreaterThan(0);
    expect(hitOf(['M_OPENER']) / base).toBeCloseTo(MOD.opener.damageMul, 5);
  });

  test('Розгалуження: дуга Техніка робить на стрибок більше', () => {
    const arcs = (mods: ModuleId[]) => {
      const g = arena('tech', mods);
      for (let k = 0; k < 6; k++) spawnEnemy(g, 'shell', -12 + k * 1.2, 0);
      for (let i = 0; i < 200; i++) {
        step(g, [idle()]);
        let n = 0;
        for (let k = 0; k < g.events.count; k++) if (g.events.list[k]!.type === 'arc') n++;
        if (n > 0) return n;
      }
      return 0;
    };
    expect(arcs(['T_FORK'])).toBe(arcs([]) + MOD.fork.extraJumps);
  });

  test('Магніт: деталі за 3,5 м тягнуться до гравця', () => {
    const g = arena('assault', ['M_MAGNET']);
    const plain = arena('assault', []);
    for (const x of [g, plain]) {
      const pk = x.state.pickups[0]!;
      pk.alive = true;
      pk.x = pk.px = -18 + 3;
      pk.y = pk.py = 0;
      pk.value = 1;
      pk.life = 600;
      pk.magnet = -1;
      run(x, 90);
    }
    expect(g.state.players[0]!.stats.partsCollected).toBe(1);
    expect(plain.state.players[0]!.stats.partsCollected).toBe(0);
  });

  test("Пробій: куля б'є ще одну ціль за першою", () => {
    const hits = (mods: ModuleId[]) => {
      const g = arena('medic', mods);
      for (const x of [-12, -9]) {
        const e = g.state.enemies[spawnEnemy(g, 'shell', x, 0)]!;
        e.hp = e.maxHp = 1e6;
      }
      // Рахуємо влучання першої кулі: перший постріл і ще пів секунди польоту.
      let n = 0;
      let shot = -1;
      for (let i = 0; i < 120; i++) {
        step(g, [idle()]);
        for (let k = 0; k < g.events.count; k++) {
          const t = g.events.list[k]!.type;
          if (t === 'shot' && shot < 0) shot = i;
          if ((t === 'hit' || t === 'weakHit') && shot >= 0 && i - shot < 10) n++;
        }
      }
      return n;
    };
    expect(hits([])).toBe(1);
    expect(hits(['M_PIERCE'])).toBe(2);
  });

  test('Ударний ривок: ворог на шляху дістає 30', () => {
    const g = arena('assault', ['M_SHOCK_DASH'], -20, 0);
    const p = g.state.players[0]!;
    p.fx = 1;
    p.fy = 0;
    const i = spawnEnemy(g, 'shell', -18, 0);
    const e = g.state.enemies[i]!;
    e.hp = e.maxHp = 1000;
    step(g, [{ ...idle(), dash: true }]);
    run(g, 15);
    expect(1000 - e.hp).toBeGreaterThanOrEqual(MOD.shockDash.damage);
  });

  test('Статичний слід: ворог, що його перетнув, глухне', () => {
    const g = arena('tech', ['T_STATIC'], -20, 0);
    const p = g.state.players[0]!;
    p.fx = 1;
    p.fy = 0;
    const i = spawnEnemy(g, 'scout', -17, 0.2);
    step(g, [{ ...idle(), dash: true }]);
    run(g, 12);
    expect(g.state.enemies[i]!.stun).toBeGreaterThan(0);
  });

  test('Заземлення: заглушені дістають +30 % від усіх', () => {
    const dmg = (mods: ModuleId[]) => {
      const g = arena('tech', mods);
      const i = spawnEnemy(g, 'shell', -5, 5);
      const e = g.state.enemies[i]!;
      e.hp = e.maxHp = 1000;
      e.stun = 100;
      damageEnemy(g, e, i, 10, 1, 0, 0, 0);
      return 1000 - e.hp;
    };
    expect(dmg(['T_GROUND']) / dmg([])).toBeCloseTo(MOD.ground.damageMul, 5);
  });

  test('Обхід: Панцир ззаду ×4 замість ×3', () => {
    const e = { type: 'shell', fx: 1, fy: 0, stun: 0, ai: 0 } as never;
    expect(hitMultiplier(e, 1, 0, true)).toBe(MOD.backstab.armoredMul);
    expect(hitMultiplier(e, 1, 0, false)).toBe(3);
    const s = { type: 'scout', fx: 1, fy: 0, stun: 0, ai: 0 } as never;
    expect(hitMultiplier(s, 1, 0, true)).toBe(MOD.backstab.otherMul);
    expect(hitMultiplier(s, -1, 0, true)).toBe(1);
  });

  test('Нова: зламаний щит-сфера вибухає навколо носія', () => {
    const g = arena('engineer', ['E_NOVA']);
    const p = g.state.players[0]!;
    const i = spawnEnemy(g, 'shell', p.x + 1.5, p.y);
    const e = g.state.enemies[i]!;
    e.hp = e.maxHp = 1000;
    p.shield = p.shieldMax = 10;
    p.shieldT = 100;
    p.shieldBy = 0;
    damagePlayer(g, p, 20, p.x + 1, p.y);
    expect(1000 - e.hp).toBe(MOD.nova.damage);
  });

  test('Надлікування: зайве лікування поля стає щитом', () => {
    const g = arena('medic', ['D_OVERHEAL']);
    const p = g.state.players[0]!;
    step(g, [{ ...idle(), ability: true }]);
    run(g, 120);
    expect(p.shield).toBeGreaterThan(0);
    expect(p.shield).toBeLessThanOrEqual(MOD.overheal.max);
  });

  test('Маяк: поле стоїть там, де ввімкнене', () => {
    const g = arena('medic', ['D_BEACON']);
    const p = g.state.players[0]!;
    const x0 = p.x;
    step(g, [{ ...idle(), ability: true }]);
    run(g, 30, () => ({ ...idle(), move: { x: 1, y: 0 } }));
    expect(p.ms.fieldX).toBe(x0);
    expect(p.abilityT).toBeGreaterThan(0);
  });

  test('Транквілізатор: четвертий постріл сповільнює ціль', () => {
    const g = arena('medic', ['D_TRANQ']);
    const i = spawnEnemy(g, 'shell', -10, 0);
    const e = g.state.enemies[i]!;
    e.hp = e.maxHp = 1e6;
    run(g, 120);
    expect(e.chillMul).toBeCloseTo(1 - MOD.tranq.slow, 5);
  });

  test('Іскри: Скаут, що вдарив упритул, дістає шкоду', () => {
    const g = arena('engineer', ['M_SPARKS']);
    const p = g.state.players[0]!;
    p.hp = p.maxHp = 1e6;
    const i = spawnEnemy(g, 'scout', p.x + 1, p.y);
    const e = g.state.enemies[i]!;
    e.hp = e.maxHp = 1e6;
    let hit = false;
    for (let k = 0; k < 600 && !hit; k++) {
      step(g, [idle()]);
      hit = p.stats.damageTaken > 0;
    }
    expect(hit).toBe(true);
    // Інженер теж стріляє: шкода Іскор — серед ударів по Скауту з силою 20.
    expect(e.sparkCd).toBeGreaterThan(0);
  });

  test("Розрив: кожен п'ятий постріл Штурмовика б'є всіх поруч із ціллю", () => {
    const g = arena('assault', ['A_BURST']);
    const a = spawnEnemy(g, 'shell', -10, 0);
    const b = spawnEnemy(g, 'shell', -10, 1);
    for (const i of [a, b]) g.state.enemies[i]!.hp = g.state.enemies[i]!.maxHp = 1e6;
    run(g, 120);
    expect(g.state.enemies[b]!.hp).toBeLessThan(1e6);
  });
});

describe('модулі й другий екран, довільні набори (TC-094, TC-096)', () => {
  test('дзеркало зі знімка бачить ті самі картки й лишається в такті', () => {
    const slots = [{ classId: 'assault' as const }, { classId: 'tech' as const }];
    const host = createGame(undefined, 21, slots);
    for (const p of host.state.players) p.hp = p.maxHp = 1e9;
    const inputs = slots.map(() => emptyInput());
    const log: PlayerInput[][] = [];
    let snap = '';
    let offerAt = -1;
    let offers: string[][] = [];
    for (let t = 0; t < 60 * 400 && offerAt < 0; t++) {
      if (t === 600) snap = takeSnapshot(host);
      for (let i = 0; i < inputs.length; i++) botInput(host, i, inputs[i]!);
      // Мить появи карток — їх і звіряємо з дзеркалом.
      if (host.state.players[0]!.offer.length > 0) {
        offerAt = t;
        offers = host.state.players.map((p) => [...p.offer]);
      }
      log.push(inputs.map((x) => ({ ...x, move: { ...x.move } })));
      step(host, inputs);
    }
    expect(offerAt).toBeGreaterThan(600);
    for (let t = 0; t < 600; t++) step(host, [idle(), idle()]);
    const mirror = createGame(undefined, 21, slots);
    restoreSnapshot(mirror, snap);
    for (let t = 600; t < log.length; t++) {
      if (t === offerAt) expect(mirror.state.players.map((p) => [...p.offer])).toEqual(offers);
      step(mirror, log[t]!);
    }
    for (let t = 0; t < 600; t++) step(mirror, [idle(), idle()]);
    expect(hashState(mirror.state)).toBe(hashState(host.state));
  }, 60_000);

  test('випадкові набори модулів і входи: без NaN, у межах, детерміновано', () => {
    const classes: ClassId[] = ['assault', 'engineer', 'medic', 'tech'];
    const runOnce = (seed: number) => {
      const r = createRng(seed);
      const g = game(classes.slice(0, 1 + (seed % 4)), seed);
      for (const p of g.state.players)
        for (let k = 0; k < MODULES.perMatch; k++) {
          const pool = modulePool(g, p);
          if (pool.length > 0) takeModule(g, p, pool[randInt(r, 0, pool.length - 1)]!.id);
        }
      const inputs = g.state.players.map(() => idle());
      for (let t = 0; t < 2500 && g.state.phase === 'playing'; t++) {
        for (const inp of inputs) {
          inp.move.x = rand(r) * 2 - 1;
          inp.move.y = rand(r) * 2 - 1;
          inp.dash = rand(r) < 0.1;
          inp.ability = rand(r) < 0.1;
          inp.buy = rand(r) < 0.05 ? randInt(r, 0, 6) : 0;
        }
        step(g, inputs);
      }
      for (const p of g.state.players) {
        for (const v of [p.x, p.y, p.hp, p.parts, p.shield]) expect(Number.isFinite(v)).toBe(true);
        expect(p.hp).toBeLessThanOrEqual(p.maxHp);
        expect(p.parts).toBeGreaterThanOrEqual(0);
      }
      let alive = 0;
      for (const e of g.state.enemies)
        if (e.alive) {
          alive++;
          expect(Number.isFinite(e.x + e.y + e.hp)).toBe(true);
          expect(e.chillMul).toBeGreaterThan(0);
        }
      expect(alive).toBe(g.state.enemiesAlive);
      return hashState(g.state);
    };
    for (let seed = 1; seed <= 8; seed++) expect(runOnce(seed)).toBe(runOnce(seed));
  }, 60_000);
});
