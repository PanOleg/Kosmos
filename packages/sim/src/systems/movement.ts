import { healRateAt, slowAtGame } from './mapEvents';
import { resolveCircle } from '../collision/world';
import { DT, secToTicks } from '../math';
import type { PlayerInput } from '../protocol';
import type { Game } from '../state';
import { emit } from '../events';
import { MOD } from '../config/modules';
import { hasMod, speedMul } from './modules';

export function updatePlayers(game: Game, inputs: readonly PlayerInput[]): void {
  const cfg = game.config.player;
  const dashTicks = secToTicks(cfg.dash.duration);
  const dashSpeed = cfg.dash.distance / cfg.dash.duration;
  const maxDv = cfg.accel * DT;

  for (const p of game.state.players) {
    p.px = p.x;
    p.py = p.y;
    const inp = inputs[p.slot];
    if (p.down || !inp) {
      p.vx = 0;
      p.vy = 0;
      p.abilityPressed = false;
      p.buyPressed = 0;
      if (inp) {
        p.prevDash = inp.dash;
        p.prevAbility = inp.ability;
        // Упалий теж може купувати між хвилями — зручно, поки чекає на підйом.
        const buy = inp.buy | 0;
        p.buyPressed = buy !== 0 && buy !== p.prevBuy ? buy : 0;
        p.prevBuy = buy;
      }
      continue;
    }

    // Відьмині кола лісу: живий гравець усередині повільно відновлює здоров'я.
    // І блукаюче коло — подія карти (3-04).
    if (p.hp < p.maxHp) {
      const rate = healRateAt(game, p.x, p.y);
      if (rate > 0) p.hp = Math.min(p.maxHp, p.hp + rate * DT);
    }

    let mx = inp.move.x;
    let my = inp.move.y;
    const ml = Math.sqrt(mx * mx + my * my);
    if (ml > 1) {
      mx /= ml;
      my /= ml;
    }

    if (p.dashCd > 0) p.dashCd--;
    if (p.invuln > 0) p.invuln--;

    // Модулі ривка (2-05): довгий — далі й довше; подвійний — два заряди.
    const long = hasMod(p, 'M_LONG_DASH');
    const twin = hasMod(p, 'M_TWIN_DASH');
    const dTicks = long ? secToTicks(MOD.longDash.duration) : dashTicks;
    const dSpeed = long ? MOD.longDash.distance / MOD.longDash.duration : dashSpeed;
    const ms = p.ms;
    if (twin) {
      if (ms.charges < MOD.twinDash.charges && --ms.chargeT <= 0) {
        ms.charges++;
        ms.chargeT = ms.charges < MOD.twinDash.charges ? secToTicks(MOD.twinDash.recharge) : 0;
      }
      p.dashCd = p.dashT > 0 ? p.dashT : ms.charges > 0 ? 0 : ms.chargeT;
    }

    // Ривок за переднім фронтом кнопки: пакет несе стан, а не подію.
    if (inp.dash && !p.prevDash && p.dashCd === 0 && p.dashT === 0) {
      let dx = mx;
      let dy = my;
      if (ml < 0.1) {
        dx = p.fx;
        dy = p.fy;
      } else {
        const l = Math.sqrt(dx * dx + dy * dy);
        dx /= l;
        dy /= l;
      }
      p.dashDx = dx;
      p.dashDy = dy;
      p.dashT = dTicks;
      if (twin) {
        if (ms.charges === MOD.twinDash.charges) ms.chargeT = secToTicks(MOD.twinDash.recharge);
        ms.charges--;
        p.dashCd = dTicks;
      } else p.dashCd = secToTicks(cfg.dash.cooldown) + dTicks;
      if (cfg.dash.invulnerable) p.invuln = Math.max(p.invuln, dTicks);
      if (p.mods.length > 0) {
        ms.shock.fill(-1);
        if (hasMod(p, 'T_STATIC')) {
          ms.stX0 = ms.stX1 = p.x;
          ms.stY0 = ms.stY1 = p.y;
        }
      }
      emit(game.events, 'dash', p.x, p.y, dx, dy, p.slot);
    }
    p.prevDash = inp.dash;
    p.abilityPressed = inp.ability && !p.prevAbility;
    p.prevAbility = inp.ability;
    const buy = inp.buy | 0;
    p.buyPressed = buy !== 0 && buy !== p.prevBuy ? buy : 0;
    p.prevBuy = buy;

    // Опора: скільки стоїть на місці.
    if (ml < 0.1 && p.dashT === 0) ms.stillT++;
    else ms.stillT = 0;
    const run = cfg.speed * (p.mods.length > 0 ? speedMul(p) : 1);

    if (p.dashT > 0) {
      p.dashT--;
      p.vx = p.dashDx * dSpeed;
      p.vy = p.dashDy * dSpeed;
      // Після ривка лишаємо звичайну швидкість, щоб не було «гальмування в стіну».
      if (p.dashT === 0) {
        p.vx = p.dashDx * run;
        p.vy = p.dashDy * run;
      }
    } else {
      // Зибучі піски й замети сповільнюють крок; ривок їх перетинає.
      const slow = slowAtGame(game, p.x, p.y);
      const tx = mx * run * slow;
      const ty = my * run * slow;
      let dvx = tx - p.vx;
      let dvy = ty - p.vy;
      const dl = Math.sqrt(dvx * dvx + dvy * dvy);
      if (dl > maxDv) {
        dvx = (dvx / dl) * maxDv;
        dvy = (dvy / dl) * maxDv;
      }
      p.vx += dvx;
      p.vy += dvy;
      // Без цілі персонаж дивиться, куди біжить.
      if (p.target < 0 && ml > 0.1) {
        p.fx = mx / ml;
        p.fy = my / ml;
      }
    }

    const r = resolveCircle(game.world, p.x + p.vx * DT, p.y + p.vy * DT, cfg.radius);
    p.x = r.x;
    p.y = r.y;
    // Статичний слід тягнеться за ривком і живе ще 2 с після нього.
    if (p.dashT > 0 && p.mods.length > 0 && hasMod(p, 'T_STATIC')) {
      ms.stX1 = p.x;
      ms.stY1 = p.y;
      ms.stT = secToTicks(MOD.static.duration);
    }
  }
}
