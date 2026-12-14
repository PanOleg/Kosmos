import { botInput, type Game, type PlayerInput } from '@horizon/sim';
import type { Slot } from '../net/lobby';
import type { InputSource } from './keyboard';

/**
 * Звідки джерела вводу матчу беруть стан екрана (винесено з main.ts, пункт 2-15): поточна гра,
 * останній заклик «Сюди!», чи веде слот бот, годинник.
 */
export interface SourceContext {
  game(): Game | null;
  /** Останній «Сюди!»: хто кличе й до якого моменту (now()). */
  rally(): { slot: number; until: number } | null;
  botControlled(s: Slot): boolean;
  now(): number;
  /** ?debug: window.forceAbility — боти тиснуть здібність, щойно вона готова (огляд ефектів). */
  forceAbility(): boolean;
}

export class BotSource implements InputSource {
  constructor(
    private readonly slot: number,
    private readonly ctx: SourceContext,
  ) {}

  read(out: PlayerInput): void {
    const game = this.ctx.game();
    if (!game) return;
    // «Сюди!» від живого гравця: боти 5 с ідуть до нього.
    const r = this.ctx.rally();
    const caller =
      r && this.ctx.now() < r.until && r.slot !== this.slot ? game.state.players[r.slot] : null;
    botInput(game, this.slot, out, caller && !caller.down ? caller : null);
    if (this.ctx.forceAbility()) out.ability = game.state.tick % 2 === 0;
  }
}

/** Телефон; якщо зв'язку немає довше за поріг — веде бот, повернення — знову телефон. */
export class PhoneSource implements InputSource {
  private readonly bot: BotSource;

  constructor(
    private readonly s: Slot,
    private readonly ctx: SourceContext,
  ) {
    this.bot = new BotSource(s.index, ctx);
  }

  read(out: PlayerInput): void {
    if (this.ctx.botControlled(this.s)) {
      this.bot.read(out);
      return;
    }
    out.move.x = this.s.input.move.x;
    out.move.y = this.s.input.move.y;
    out.ability = this.s.input.ability;
    out.dash = this.s.input.dash;
    out.buy = this.s.input.buy;
  }
}
