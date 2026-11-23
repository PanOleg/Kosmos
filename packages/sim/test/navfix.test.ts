import { describe, expect, test } from 'vitest';
import {
  createGame,
  step,
  spawnEnemy,
  buildWaves,
  emptyInput,
  threatOf,
  ENEMIES,
  TEAM_PLAYER,
  type Enemy,
  type Game,
  type ClassId,
} from '../src/index';
import { raycast } from '../src/collision/world';
import { spawnProjectile } from '../src/systems/combat';
import { steer, steerTo } from '../src/systems/enemies';
import { navCell, navUnreachable, updateNav } from '../src/systems/navigation';
import { placeProp } from '../src/systems/props';
import { foremanScoutCap, wallSeals } from '../src/ai/foreman';
import { CORE_SCOUT_CAP } from '../src/ai/core';
import { WASP_ORBIT } from '../src/ai/wasp';
import { SNIPER_HOLD } from '../src/ai/sniper';
import { TURRET_TRACK } from '../src/ai/turret';

/** Матч без хвиль: гравці не стріляють і не вмирають, вороги — лише ті, що поставив тест. */
function setup(classes: ClassId[], seed = 9): Game {
  const g = createGame(
    undefined,
    seed,
    classes.map((classId) => ({ classId })),
  );
  g.config = { ...g.config, waves: [] };
  g.state.wave.phase = 'done';
  const cls = { ...g.config.classes };
  for (const id of classes)
    cls[id] = { ...cls[id], weapon: { ...cls[id].weapon, range: 0 } } as never;
  g.config = { ...g.config, classes: cls };
  for (const p of g.state.players) p.hp = p.maxHp = 1e6;
  return g;
}
const put = (g: Game, slot: number, x: number, y: number) => {
  const p = g.state.players[slot]!;
  p.x = p.px = x;
  p.y = p.py = y;
};
const run = (g: Game, n: number, fn?: (g: Game) => void) => {
  for (let i = 0; i < n; i++) {
    step(g, g.state.players.map(emptyInput));
    fn?.(g);
  }
};
const alive = (g: Game, type: string) => g.state.enemies.filter((e) => e.alive && e.type === type);
const propsAlive = (g: Game) => g.state.props.filter((p) => p.alive).length;

/** Три стіни коробки 3×3 м навколо точки; четверта (східна) замикає її. */
function threeWalls(g: Game, x: number, y: number): void {
  placeProp(g, x, y + 1.5, 0);
  placeProp(g, x, y - 1.5, 0);
  placeProp(g, x - 1.5, y, Math.PI / 2);
}

describe('sealed nav field (foreman walls)', () => {
  test('walls sealing the player crumble and the enemy walks in instead of standing forever', () => {
    const g = setup(['engineer']);
    put(g, 0, -20, 0);
    threeWalls(g, -20, 0);
    placeProp(g, -18.5, 0, Math.PI / 2);
    const i = spawnEnemy(g, 'scout', -12, 0);
    const e = g.state.enemies[i]!;
    // Умова помилки: поле замкнене, шляху до гравця немає.
    expect(updateNav(g.nav, g.state)).toBe(true);
    expect(navUnreachable(g.nav, e.x, e.y)).toBe(true);
    // Навіть із замкненим полем ворог не стоїть: іде навпростець.
    steerTo(g, e, -20, 0);
    expect(Math.hypot(steer.x, steer.y)).toBeCloseTo(1, 5);
    expect(steer.x).toBeLessThan(0);

    let gone = 0;
    run(g, 20, () => {
      for (let k = 0; k < g.events.count; k++) if (g.events.list[k]!.type === 'propGone') gone++;
    });
    expect(gone).toBe(4);
    expect(propsAlive(g)).toBe(0);
    expect(navUnreachable(g.nav, e.x, e.y)).toBe(false);
    run(g, 60 * 5);
    expect(Math.hypot(e.x + 20, e.y)).toBeLessThan(2.5);
  });

  test('walls that do not cut anything off stay', () => {
    const g = setup(['engineer']);
    put(g, 0, -20, 0);
    threeWalls(g, -20, 0);
    spawnEnemy(g, 'scout', -12, 0);
    run(g, 60);
    expect(propsAlive(g)).toBe(3);
  });

  test('foreman refuses the wall that would seal a player or himself, and leaves no trace', () => {
    const g = setup(['engineer']);
    put(g, 0, -20, 0);
    threeWalls(g, -20, 0);
    const f = g.state.enemies[spawnEnemy(g, 'foreman', -12, 0)]!;
    const blockedBefore = g.nav.blocked.slice();
    expect(wallSeals(g, f, -18.5, 0, Math.PI / 2)).toBe(true);
    // Примірка нічого не залишила: ні в світі, ні в сітці.
    expect(raycast(g.world, -20, 0, -14, 0)).toBe(1);
    expect(g.nav.blocked).toEqual(blockedBefore);
    expect(propsAlive(g)).toBe(3);
    // Стіна у відкритому полі нікого не відрізає.
    expect(wallSeals(g, f, -12, 6, 0)).toBe(false);

    // Дзеркально: Прораб у коробці, гравець зовні — себе теж не замуровує.
    const g2 = setup(['engineer']);
    put(g2, 0, -12, 0);
    threeWalls(g2, -20, 0);
    const f2 = g2.state.enemies[spawnEnemy(g2, 'foreman', -20, 0)]!;
    expect(wallSeals(g2, f2, -18.5, 0, Math.PI / 2)).toBe(true);
  });

  test('a wall that would split the arena is refused even when nobody is inside yet', () => {
    const g = setup(['engineer']);
    put(g, 0, -12, 6);
    threeWalls(g, -20, 0);
    const f = g.state.enemies[spawnEnemy(g, 'foreman', -12, 0)]!;
    expect(wallSeals(g, f, -18.5, 0, Math.PI / 2)).toBe(true);
  });

  test('a player tucked into a corner still gives the wave a path', () => {
    const g = setup(['engineer']);
    // Кут із двох стін; гравець притиснутий у нього — його клітинка й сусідні «в стіні».
    placeProp(g, -20, 1, 0);
    placeProp(g, -21, 0, Math.PI / 2);
    put(g, 0, -20.2, 0.2);
    updateNav(g.nav, g.state);
    expect(navUnreachable(g.nav, -10, -5)).toBe(true);
    updateNav(g.nav, g.state, g.world);
    expect(navUnreachable(g.nav, -10, -5)).toBe(false);
    // Укриття при цьому стоять: дорогу вони не відрізали.
    spawnEnemy(g, 'scout', -10, -5);
    run(g, 30);
    expect(propsAlive(g)).toBe(2);
  });

  test('foreman wave against an idle solo engineer never loses the path', () => {
    const g = createGame(undefined, 1, [{ classId: 'engineer' }]);
    g.config = { ...g.config, waves: buildWaves(9) };
    const w = g.state.wave;
    w.index = 5;
    w.phase = 'active';
    w.timer = 0;
    w.nextGroup = 0;
    const p = g.state.players[0]!;
    let cut = 0;
    let most = 0;
    for (let t = 0; t < 60 * 180; t++) {
      p.hp = p.maxHp = 1e6;
      step(g, [emptyInput()]);
      if (g.state.tick % 10 !== 1) continue;
      most = Math.max(most, g.state.enemiesAlive);
      for (const e of g.state.enemies)
        if (e.alive && !e.air && e.alt <= 0.5 && e.type !== 'turret')
          if (navUnreachable(g.nav, e.x, e.y)) cut++;
    }
    expect(cut).toBe(0);
    expect(most).toBeLessThan(80);
  });
});

describe('summon caps and wave hp multiplier', () => {
  test('foreman stops summoning at the cap, however long he lives', () => {
    const g = setup(['assault']);
    put(g, 0, -20, 0);
    spawnEnemy(g, 'foreman', -20, 12);
    let most = 0;
    run(g, 60 * 90, () => {
      // Скаути безсмертні: перевіряємо саме стелю, а не те, як швидко їх вибивають.
      for (const e of alive(g, 'scout')) e.hp = e.maxHp;
      most = Math.max(most, alive(g, 'scout').length);
    });
    expect(foremanScoutCap(g)).toBe(9);
    expect(most).toBe(9);
    expect(foremanScoutCap(setup(['assault', 'assault', 'assault', 'kid']))).toBe(13);
  });

  test('core phase 2 scouts are capped', () => {
    const g = setup(['assault'], 7);
    g.config = { ...g.config, waves: buildWaves(9) };
    const w = g.state.wave;
    w.index = g.config.waves.length - 1;
    w.phase = 'active';
    w.timer = 0;
    w.nextGroup = 0;
    step(g, [emptyInput()]);
    const c = g.state.enemies[g.state.boss.index]!;
    spawnProjectile(g, TEAM_PLAYER, 0, c.x - 5, c.y, 1, 0, 45, 10, 1e6, 0, 0.12);
    const p = g.state.players[0]!;
    // Гравець стоїть на місці (шлюз його не затягує) і нікого не вбиває.
    const hold = () => {
      p.x = p.px = -12;
      p.y = p.py = -12;
      p.hp = p.maxHp;
      p.down = false;
    };
    run(g, 10, hold);
    expect(g.state.boss.phase).toBe(2);
    let most = 0;
    run(g, 60 * 90, () => {
      hold();
      most = Math.max(most, alive(g, 'scout').length);
    });
    expect(most).toBe(CORE_SCOUT_CAP);
  });

  test('boss adds get the endless-mode hp multiplier of the wave', () => {
    const waves = buildWaves(9);
    // Прораб: виклик Скаутів і турель.
    const g = setup(['assault']);
    g.config = { ...g.config, waves: [{ ...waves[5]!, hpMul: 2 }] };
    g.state.wave.index = 0;
    put(g, 0, -20, 0);
    spawnEnemy(g, 'foreman', -20, 12);
    run(g, 60 * 13);
    expect(alive(g, 'scout').length).toBeGreaterThan(0);
    for (const e of alive(g, 'scout')) expect(e.maxHp).toBe(ENEMIES.scout.hp * 2);
    expect(alive(g, 'turret').length).toBeGreaterThan(0);
    for (const e of alive(g, 'turret')) expect(e.maxHp).toBe(ENEMIES.turret.hp * 2);

    // Ядро: турелі зі стін.
    const b = createGame(undefined, 7, [{ classId: 'assault' }]);
    b.config = { ...b.config, waves: [{ ...waves[waves.length - 1]!, hpMul: 2 }] };
    b.state.wave.index = 0;
    b.state.wave.phase = 'active';
    b.state.wave.timer = 0;
    b.state.wave.nextGroup = 0;
    step(b, [emptyInput()]);
    expect(alive(b, 'turret').length).toBe(6);
    for (const e of alive(b, 'turret')) expect(e.maxHp).toBe(ENEMIES.turret.hp * 2);
  });
});

describe('kid and the nav field', () => {
  test('the kid seeds the field only when no fighter stands', () => {
    const g = setup(['assault', 'kid']);
    put(g, 0, 15, 0);
    put(g, 1, -15, 0);
    updateNav(g.nav, g.state);
    expect(g.nav.dist[navCell(g.nav, 15, 0)]).toBe(0);
    expect(g.nav.dist[navCell(g.nav, -15, 0)]).toBeGreaterThan(20);
    g.state.players[0]!.down = true;
    updateNav(g.nav, g.state);
    expect(g.nav.dist[navCell(g.nav, -15, 0)]).toBe(0);
  });
});

describe('exposed flag ends with the exposing state', () => {
  /** Крутить гру, поки ворог не побуває вразливим і не повернеться у спокійний стан. */
  function cycle(g: Game, e: Enemy, calm: number): boolean {
    let seen = false;
    for (let t = 0; t < 60 * 20; t++) {
      step(g, g.state.players.map(emptyInput));
      if (e.exposed) seen = true;
      else if (seen && e.ai === calm) return true;
    }
    return false;
  }

  test('wasp, sniper and turret', () => {
    const g = setup(['assault']);
    put(g, 0, -20, 0);
    const wasp = g.state.enemies[spawnEnemy(g, 'wasp', -14, 0)]!;
    expect(cycle(g, wasp, WASP_ORBIT)).toBe(true);
    expect(threatOf(wasp)).toBe(ENEMIES.wasp.threat);

    const g2 = setup(['assault']);
    put(g2, 0, -10, 0);
    const sniper = g2.state.enemies[spawnEnemy(g2, 'sniper', 6, 0)]!;
    expect(cycle(g2, sniper, SNIPER_HOLD)).toBe(true);

    const g3 = setup(['assault']);
    put(g3, 0, -20, 0);
    const turret = g3.state.enemies[spawnEnemy(g3, 'turret', -20, 8)]!;
    turret.fx = 0;
    turret.fy = -1;
    expect(cycle(g3, turret, TURRET_TRACK)).toBe(true);
  });

  test('EMP stun exposes only while it lasts', () => {
    const g = setup(['assault']);
    put(g, 0, -20, 0);
    const e = g.state.enemies[spawnEnemy(g, 'shell', 10, 0)]!;
    e.stun = 5;
    run(g, 3);
    expect(e.exposed).toBe(true);
    run(g, 3);
    expect(e.stun).toBe(0);
    expect(e.exposed).toBe(false);
  });
});
