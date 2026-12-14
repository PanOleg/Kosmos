import { onLang, t } from './i18n';

/**
 * Підказка «звук чекає на жест»: браузер не дає звуку, доки на самому екрані (ноутбук, телевізор)
 * не натиснуть клавішу чи не торкнуться. Матч, запущений лише з телефонів, інакше мовчить без
 * жодного пояснення. Показується і в лобі, і в матчі; кліки крізь неї проходять.
 */
export class AudioHint {
  private readonly el: HTMLDivElement;
  private shown = false;

  constructor() {
    this.el = document.createElement('div');
    this.el.textContent = t.audioHint;
    onLang(() => (this.el.textContent = t.audioHint));
    Object.assign(this.el.style, {
      // Внизу посередині, між кутовими картками гравців і під магазином: не закриває ні QR
      // у лобі, ні магазину між хвилями. Розмір — у масштабі екрана (--u), як решта написів.
      position: 'fixed',
      left: '50%',
      bottom: 'calc(14 * var(--u, 1px))',
      transform: 'translateX(-50%)',
      maxWidth: 'calc(600 * var(--u, 1px))',
      padding: 'calc(7 * var(--u, 1px)) calc(14 * var(--u, 1px))',
      borderRadius: 'calc(10 * var(--u, 1px))',
      border: '1px solid rgba(255,170,34,.6)',
      background: 'rgba(8,10,16,.82)',
      color: '#e8ecf4',
      textAlign: 'center',
      font: "calc(14 * var(--u, 1px))/1.4 'Inter', system-ui, sans-serif",
      pointerEvents: 'none',
      // Над лобі (8) і HUD (6), під довідкою й журналом (30).
      zIndex: '9',
      opacity: '0',
      transition: 'opacity .4s',
    });
    document.body.appendChild(this.el);
  }

  set(visible: boolean): void {
    if (visible === this.shown) return;
    this.shown = visible;
    this.el.style.opacity = visible ? '1' : '0';
  }
}

/** Чи показувати підказку: звук комусь потрібен, а контекст не грає. */
export function needsAudioHint(
  running: boolean,
  prefs: { music: boolean; sfx: boolean; voice: boolean },
): boolean {
  return !running && (prefs.music || prefs.sfx || prefs.voice);
}
