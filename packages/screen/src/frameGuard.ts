/**
 * Запобіжник журналу для помилок у кадрі: та сама помилка 60 разів на секунду не має заливати
 * журнал (він на 300 рядків і вивантажується в мережу). Перша поява пишеться одразу, далі —
 * не частіше ніж раз на everyMs, з кількістю повторів.
 */
export class ErrorGate {
  private readonly seen = new Map<string, { at: number; skipped: number }>();

  constructor(
    private readonly everyMs = 5000,
    private readonly maxKeys = 20,
  ) {}

  /**
   * @returns null — промовчати; число — скільки разів помилка сталася від попереднього запису
   *          (1 — уперше або без пропусків)
   */
  pass(key: string, now: number): number | null {
    const e = this.seen.get(key);
    if (!e) {
      // Різних помилок забагато — починаємо облік спочатку, пам'ять не росте.
      if (this.seen.size >= this.maxKeys) this.seen.clear();
      this.seen.set(key, { at: now, skipped: 0 });
      return 1;
    }
    if (now - e.at < this.everyMs) {
      e.skipped++;
      return null;
    }
    const count = e.skipped + 1;
    e.at = now;
    e.skipped = 0;
    return count;
  }
}
