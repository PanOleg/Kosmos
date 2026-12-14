import type { PlayerInput } from '@horizon/sim';
import type { InputSource } from './keyboard';

/**
 * Геймпад на екрані (пункт 1.1-23, P-11, R137): запасний шлях у гру, коли телефони не
 * з'єднуються. Дає той самий PlayerInput, що й пульт, — жодної переваги. Розкладка —
 * стандартна (W3C Gamepad, `mapping: 'standard'`): Xbox, PlayStation, Switch Pro у Chrome,
 * Firefox і Safari.
 */
export const PAD = {
  a: 0,
  b: 1,
  x: 2,
  y: 3,
  lb: 4,
  rb: 5,
  lt: 6,
  rt: 7,
  back: 8,
  start: 9,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
} as const;

/** Покупки між хвилями в порядку пульта: зброя, броня, здібність, аптечка, запасне життя. */
const BUY = [PAD.x, PAD.y, PAD.lb, PAD.lt, PAD.back] as const;
/** Ривок — B або правий курок і бампер: хто як звик. */
const DASH = [PAD.b, PAD.rb, PAD.rt] as const;
/** Мертва зона стіка: старі стіки дрейфують на 0,1–0,15 у спокої. */
const DEADZONE = 0.2;

export interface PadLike {
  readonly index: number;
  readonly connected: boolean;
  readonly mapping: string;
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean }[];
}

const down = (p: PadLike, b: number): boolean => p.buttons[b]?.pressed === true;

/** Заповнює out з одного геймпада без алокацій. */
export function readPad(p: PadLike, out: PlayerInput): void {
  let x = p.axes[0] ?? 0;
  // Вісь стіка вниз додатна; у симуляції +y — північ, вгору екрана.
  let y = -(p.axes[1] ?? 0);
  const len = Math.sqrt(x * x + y * y);
  if (len < DEADZONE) {
    x = 0;
    y = 0;
  } else {
    // Після мертвої зони рух знову від нуля, а довжина не більша за 1 — як стік пульта.
    const k = Math.min(1, (len - DEADZONE) / (1 - DEADZONE)) / len;
    x *= k;
    y *= k;
  }
  const dx = (down(p, PAD.right) ? 1 : 0) - (down(p, PAD.left) ? 1 : 0);
  const dy = (down(p, PAD.up) ? 1 : 0) - (down(p, PAD.down) ? 1 : 0);
  if (dx !== 0 || dy !== 0) {
    const l = Math.sqrt(dx * dx + dy * dy);
    x = dx / l;
    y = dy / l;
  }
  out.move.x = x;
  out.move.y = y;
  out.ability = down(p, PAD.a);
  out.dash = DASH.some((b) => down(p, b));
  out.buy = 0;
  for (let i = 0; i < BUY.length; i++) if (down(p, BUY[i]!)) out.buy = i + 1;
}

type PadList = () => readonly (PadLike | null)[];

const browserPads: PadList = () =>
  typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];

/** Чи під'єднано геймпад із цим номером. */
export function padConnected(index: number, pads: PadList = browserPads): boolean {
  return pads()[index]?.connected === true;
}

/**
 * Геймпад одного слота. Від'єднали — героя одразу веде запасне джерело (бот), як пульт, що
 * втратив зв'язок; під'єднали знову під тим самим номером — керування повертається.
 */
export class GamepadInput implements InputSource {
  constructor(
    readonly index: number,
    private readonly fallback: InputSource,
    private readonly pads: PadList = browserPads,
  ) {}

  read(out: PlayerInput): void {
    const p = this.pads()[this.index];
    if (p && p.connected) readPad(p, out);
    else this.fallback.read(out);
  }
}

export interface PadPress {
  index: number;
  button: number;
}

/** Натискання кнопок для лобі й меню: лише фронт, утримана кнопка не повторюється. */
export class PadWatcher {
  private readonly prev = new Map<number, boolean[]>();

  poll(pads: readonly (PadLike | null)[] = browserPads()): PadPress[] {
    const out: PadPress[] = [];
    for (const p of pads) {
      if (!p || !p.connected) continue;
      const was = this.prev.get(p.index) ?? [];
      const now = p.buttons.map((b) => b.pressed);
      for (let b = 0; b < now.length; b++)
        if (now[b] && !was[b]) out.push({ index: p.index, button: b });
      this.prev.set(p.index, now);
    }
    for (const i of [...this.prev.keys()])
      if (!pads.some((p) => p && p.connected && p.index === i)) this.prev.delete(i);
    return out;
  }
}
