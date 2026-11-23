/**
 * Обмеження голосів за типом звуку. Рій на екрані дає десятки влучань і смертей за секунду;
 * кожен звук — 3–5 вузлів Web Audio в один компресор, і без обмеження бій зливається в кашу.
 *
 * Для кожного типу: мінімальний проміжок між стартами й стеля одночасних голосів; що більше
 * голосів цього типу вже звучить, то тихіший новий. Разові важливі звуки (бос, падіння гравця,
 * сигнали хвиль) сюди не входять і звучать завжди.
 */
export interface VoiceRule {
  /** Мінімум секунд між стартами звуків цього типу. */
  gap: number;
  /** Стеля одночасних голосів типу. */
  max: number;
  /** Скільки секунд один голос вважається «зайнятим» (≈ чутна тривалість звуку). */
  hold: number;
  /** Наскільки кожен уже активний голос приглушує новий: гучність = 1 / (1 + active · soft). */
  soft: number;
}

export const VOICE_RULES = {
  hit: { gap: 0.03, max: 3, hold: 0.05, soft: 0.35 },
  weakHit: { gap: 0.04, max: 3, hold: 0.08, soft: 0.35 },
  ricochet: { gap: 0.04, max: 3, hold: 0.08, soft: 0.35 },
  wallImpact: { gap: 0.04, max: 2, hold: 0.03, soft: 0.3 },
  kill: { gap: 0.05, max: 4, hold: 0.22, soft: 0.45 },
  explosion: { gap: 0.07, max: 3, hold: 0.55, soft: 0.5 },
  enemyShot: { gap: 0.04, max: 4, hold: 0.12, soft: 0.35 },
  enemyAttack: { gap: 0.04, max: 3, hold: 0.08, soft: 0.35 },
  windup: { gap: 0.06, max: 4, hold: 0.3, soft: 0.3 },
} satisfies Record<string, VoiceRule>;

export type VoiceKind = keyof typeof VOICE_RULES;

export class VoiceLimiter {
  private readonly last = new Map<string, number>();
  /** Часи завершення активних голосів за типом. */
  private readonly ends = new Map<string, number[]>();

  constructor(private readonly rules: Record<string, VoiceRule> = VOICE_RULES) {}

  /**
   * Чи грати звук типу kind у момент now (секунди аудіоконтексту). Повертає множник гучності:
   * 0 — пропустити (надто часто або стеля голосів), інакше 0..1 — тихіше, коли вже звучать інші.
   */
  admit(kind: string, now: number): number {
    const rule = this.rules[kind];
    if (!rule) return 1;
    const last = this.last.get(kind);
    // now < last — годинник пішов назад (новий контекст): старі позначки звук не блокують.
    if (last !== undefined && now >= last && now - last < rule.gap) return 0;
    let ends = this.ends.get(kind);
    if (!ends) {
      ends = [];
      this.ends.set(kind, ends);
    }
    // Відкидаємо голоси, що вже відзвучали (на місці, без нового масиву).
    let active = 0;
    for (let i = 0; i < ends.length; i++) {
      const end = ends[i]!;
      if (end > now && end - now <= rule.hold) ends[active++] = end;
    }
    ends.length = active;
    if (active >= rule.max) return 0;
    ends.push(now + rule.hold);
    this.last.set(kind, now);
    return 1 / (1 + active * rule.soft);
  }
}
