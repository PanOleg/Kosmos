import { clearDynamic, setDynamic } from './collision/world';
import { NAV_INFLATE, NAV_INFLATE_WIDE, refreshNavArea } from './systems/navigation';
import type { Game, GameState } from './state';
import { fromBase64, packValue, toBase64, unpackValue } from './binary';

/**
 * Знімок для другого екрана (DECISIONS.md, п. 98): стан плюс поле навігації. Поле
 * перераховується лише раз на кілька тиків, тож без нього відновлена гра розійшлася б
 * із хостом до найближчого перерахунку.
 */
export interface Snapshot {
  state: GameState;
  /** nav.dist, той самий порядок клітинок. */
  nav: number[];
  /** navWide.dist — поле широких тіл (пункт 1.1-06). */
  navWide: number[];
}

/** Знімок у бінарному вигляді (binary.ts), закодований base64 для JSON-каналу (пункт 2-15). */
export function takeSnapshot(game: Game): string {
  const snap: Snapshot = {
    state: game.state,
    nav: Array.from(game.nav.dist),
    navWide: Array.from(game.navWide.dist),
  };
  return toBase64(packValue(snap));
}

/**
 * Ставить гру в стан знімка: та сама карта й налаштування, що й у хоста (createGame з тим
 * самим конфігом). Укриття Прораба переносяться у світ і в навігацію; решта похідного
 * (сітка ворогів, центри роїв) будується на початку кожного кроку сама.
 */
export function restoreSnapshot(game: Game, data: string): void {
  const snap = unpackValue(fromBase64(data)) as Snapshot;
  const w = game.world;
  for (let slot = 0; slot < game.state.props.length; slot++) {
    const o = w.obstacles[w.dynamicBase + slot]!;
    if (!o.active) continue;
    const box = [o.minX, o.minY, o.maxX, o.maxY] as const;
    clearDynamic(w, slot);
    refreshNavArea(game.nav, w, NAV_INFLATE, ...box);
    refreshNavArea(game.navWide, w, NAV_INFLATE_WIDE, ...box);
  }
  game.state = snap.state;
  for (let slot = 0; slot < snap.state.props.length; slot++) {
    const p = snap.state.props[slot]!;
    if (!p.alive) continue;
    const o = setDynamic(w, slot, p.x, p.y, p.len, p.thick, p.rot, p.height);
    refreshNavArea(game.nav, w, NAV_INFLATE, o.minX, o.minY, o.maxX, o.maxY);
    refreshNavArea(game.navWide, w, NAV_INFLATE_WIDE, o.minX, o.minY, o.maxX, o.maxY);
  }
  game.nav.dist.set(snap.nav);
  game.navWide.dist.set(snap.navWide);
  game.events.count = 0;
}
