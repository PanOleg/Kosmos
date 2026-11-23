import type { PlayerInput } from '@horizon/sim/protocol';

/** Скільки тактів відправки пропускаємо між пакетами незмінного вводу (30 Гц → 10 Гц). */
export const IDLE_EVERY = 3;
/** Скільки разів поспіль повторюємо змінений ввід на випадок втрати пакета. */
export const CHANGE_REPEATS = 2;

/** Відбиток вводу: однаковий, доки гравець нічого помітного не змінив. */
export function inputSignature(inp: PlayerInput): number {
  return (
    Math.round(inp.move.x * 40) * 4096 +
    Math.round(inp.move.y * 40) * 32 +
    (inp.ability ? 1 : 0) +
    (inp.dash ? 2 : 0) +
    inp.buy * 4
  );
}

/**
 * Трафік (DECISIONS.md, п. 74): незмінний ввід (палець стоїть або відпущений) — 10 разів на
 * секунду замість 30; будь-яка зміна йде одразу й ще двічі поспіль на випадок втрати пакета.
 * Викликається раз на такт відправки (30 Гц) і каже, чи слати пакет цього такту.
 */
export class InputThrottle {
  private lastSig = NaN;
  private repeats = 0;
  private idleTicks = 0;

  shouldSend(sig: number): boolean {
    if (sig !== this.lastSig) {
      this.lastSig = sig;
      this.repeats = CHANGE_REPEATS;
    } else if (this.repeats > 0) this.repeats--;
    else if (++this.idleTicks < IDLE_EVERY) return false;
    this.idleTicks = 0;
    return true;
  }
}
