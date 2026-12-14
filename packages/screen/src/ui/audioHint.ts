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
      position: 'fixed',
      left: '14px',
      top: '50%',
      transform: 'translateY(-50%)',
      maxWidth: '190px',
      padding: '8px 12px',
      borderRadius: '10px',
      borderLeft: '3px solid #ffaa22',
      background: 'rgba(8,10,16,.78)',
      color: '#e8ecf4',
      font: "13px/1.4 'Inter', system-ui, sans-serif",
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
