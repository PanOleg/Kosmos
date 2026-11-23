/**
 * Сила ефектів в одному місці — найшвидший спосіб крутити відчуття.
 *
 * Екран один на чотирьох: усе, що тут «глобальне» (зупинка симуляції, тремтіння камери),
 * дістається всім гравцям одразу й складається. Тому дрібні події (постріл, влучання, звичайне
 * вбивство) мають стелю тремтіння й майже не зупиняють гру, а помітна зупинка лишається для
 * великих моментів: смерть боса, фаза боса, падіння гравця.
 */
export const FEEL = {
  shotShake: 0.012,
  hitShake: 0.015,
  weakHitShake: 0.05,
  /** Стеля тремтіння від пострілів і влучань: 4 гравці стріляють безперервно — це лише «зерно». */
  smallShakeCap: 0.2,
  killShake: 0.16,
  /** Стеля від серії вбивств: рій із 4+ вбивств/с не розгойдує камеру сильніше за це. */
  killShakeCap: 0.45,
  playerHitShake: 0.4,
  playerHitShakeCap: 0.7,
  playerDownShake: 0.6,
  /** Дрібний хіт-стоп (вбивство, вибух, удар крана): один кадр, не частіше ніж раз на cooldown. */
  smallHitStop: 0.02,
  smallHitStopCooldown: 1,
  /** Великі моменти. */
  playerDownHitStop: 0.1,
  bossPhaseHitStop: 0.12,
  bossDownHitStop: 0.15,
  maxHitStop: 0.15,
};

/** Додає тремтіння, але не вище стелі; те, що вже вище (великий вибух), не зменшує. */
export function addTrauma(trauma: number, amount: number, cap = 1): number {
  if (trauma >= cap) return trauma;
  return Math.min(cap, trauma + amount);
}

/**
 * Хіт-стоп: секунди, протягом яких симуляція стоїть (рендер і частинки йдуть далі).
 * Дрібні зупинки мають перерву між собою, тож разом забирають не більше
 * small / (small + cooldown) ≈ 2 % часу — рій не перетворюється на сповільнене кіно.
 */
export class HitStop {
  /** Скільки ще стояти, с. */
  left = 0;
  private cooldown = 0;

  /** Звичайне вбивство, вибух: ледь помітний «клац», і то не частіше за cooldown. */
  small(): void {
    if (this.cooldown > 0) return;
    this.left = Math.max(this.left, FEEL.smallHitStop);
    this.cooldown = FEEL.smallHitStop + FEEL.smallHitStopCooldown;
  }

  /** Великий момент: не складається з попередніми, береться найдовший. */
  big(seconds: number): void {
    this.left = Math.min(FEEL.maxHitStop, Math.max(this.left, seconds));
    // Одразу після великої зупинки дрібні не додаються.
    this.cooldown = Math.max(this.cooldown, this.left + FEEL.smallHitStopCooldown);
  }

  /**
   * Кадр реального часу dt. Повертає, скільки з нього дістається симуляції:
   * залишок кадру після кінця зупинки не губиться.
   */
  consume(dt: number): number {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.left <= 0) return dt;
    const used = Math.min(this.left, dt);
    this.left -= used;
    return dt - used;
  }
}
