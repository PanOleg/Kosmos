import lines from '../../../../scripts/voice/lines.json';
import { t } from './i18n';

/**
 * Субтитри голосу (пункт 1.1-14, TC-076): той самий текст, що записано у фразі
 * (`scripts/voice/lines.json`), — рядок унизу екрана, поки фраза звучить.
 */
const TEXT = lines as Record<string, string>;

export function subtitleText(id: string): string | null {
  // Інша мова (2-13): переклад зі словника; голос лишається записаним.
  if (Object.hasOwn(t.subtitle, id)) return t.subtitle[id]!;
  return Object.hasOwn(TEXT, id) ? TEXT[id]! : null;
}

const CSS = `
.subs { position: fixed; left: 50%; bottom: calc(110 * var(--u, 1px)); transform: translateX(-50%);
  max-width: 70vw; padding: calc(8 * var(--u, 1px)) calc(18 * var(--u, 1px)); border-radius: calc(10 * var(--u, 1px));
  background: rgba(0, 0, 0, .72); color: #fff; font-family: 'Inter', system-ui, sans-serif; font-weight: 700; text-align: center;
  font-size: calc(24 * var(--u, 1px)); line-height: 1.3; pointer-events: none; z-index: 30;
  opacity: 0; transition: opacity .2s; }
.subs.on { opacity: 1; }
`;

export class Subtitles {
  private readonly el = document.createElement('div');
  private timer = 0;
  enabled = true;

  constructor() {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.append(style);
    this.el.className = 'subs';
    this.el.setAttribute('aria-live', 'polite');
    document.body.append(this.el);
  }

  /** Фраза почала звучати: показати її текст на тривалість запису й ще пів секунди. */
  show(id: string, seconds: number): void {
    const text = subtitleText(id);
    if (!this.enabled || !text) return;
    this.el.textContent = text;
    this.el.classList.add('on');
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.el.classList.remove('on'), (seconds + 0.5) * 1000);
  }

  hide(): void {
    window.clearTimeout(this.timer);
    this.el.classList.remove('on');
  }
}
