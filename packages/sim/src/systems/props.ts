import { FOREMAN } from '../config/enemies';
import { clearDynamic, setDynamic } from '../collision/world';
import { emit } from '../events';
import type { Game } from '../state';
import { NAV_INFLATE, NAV_INFLATE_WIDE, refreshNavArea } from './navigation';
import { dcos, dsin, sq } from '../math';

/** Ставить укриття Прораба: стіна поперек напрямку (rot), реєструється у світі й у навігації. */
export function placeProp(game: Game, x: number, y: number, rot: number): boolean {
  const props = game.state.props;
  const slot = props.findIndex((p) => !p.alive);
  if (slot < 0) return false;
  const p = props[slot]!;
  p.alive = true;
  p.x = x;
  p.y = y;
  p.rot = rot;
  p.len = FOREMAN.wallLength;
  p.thick = FOREMAN.wallThick;
  p.height = FOREMAN.wallHeight;
  const o = setDynamic(game.world, slot, x, y, p.len, p.thick, rot, p.height);
  refreshNavArea(game.nav, game.world, NAV_INFLATE, o.minX, o.minY, o.maxX, o.maxY);
  refreshNavArea(game.navWide, game.world, NAV_INFLATE_WIDE, o.minX, o.minY, o.maxX, o.maxY);
  emit(game.events, 'propPlaced', x, y, dcos(rot), dsin(rot), slot);
  return true;
}

/**
 * Наприкінці хвилі з Прорабом укриття розсипаються (DECISIONS.md, п. 36). Якщо задано точку
 * й радіус — лише ті, чий центр у цьому радіусі (запобіжник від застрягання). Повертає кількість.
 */
export function clearProps(game: Game, x = 0, y = 0, reach = Infinity): number {
  const props = game.state.props;
  let gone = 0;
  for (let slot = 0; slot < props.length; slot++) {
    const p = props[slot]!;
    if (!p.alive) continue;
    if (sq(p.x - x) + sq(p.y - y) > reach * reach) continue;
    gone++;
    const o = game.world.obstacles[game.world.dynamicBase + slot]!;
    const box = [o.minX, o.minY, o.maxX, o.maxY] as const;
    clearDynamic(game.world, slot);
    refreshNavArea(game.nav, game.world, NAV_INFLATE, ...box);
    refreshNavArea(game.navWide, game.world, NAV_INFLATE_WIDE, ...box);
    p.alive = false;
    emit(game.events, 'propGone', p.x, p.y, 0, 0, slot);
  }
  return gone;
}
