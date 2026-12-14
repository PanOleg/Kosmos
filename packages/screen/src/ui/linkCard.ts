import { t } from './i18n';
import type { LinkReport } from './linkReport';

/**
 * Картка «Зв'язок із телефонами» (пункт 1.1-16; UX і екрани, розділ 4.2): чесно каже, чому
 * керування може відставати і що з цим зробити. Клавіша C, плашка в лобі; Esc або клік — закрити.
 */
const css = `
.linkcard { position: fixed; inset: 0; z-index: 41; display: none; align-items: center; justify-content: center;
  background: rgba(4,6,12,.82); font-family: 'Inter', system-ui, sans-serif; color: #e8ecf4; }
.linkcard.on { display: flex; }
.linkcard .box { width: min(calc(860 * var(--u)), 92vw); max-height: 90vh; overflow: auto; background: rgba(14,18,30,.96);
  border: 1px solid rgba(255,255,255,.14); border-radius: calc(16 * var(--u)); padding: calc(26 * var(--u)) calc(32 * var(--u)); }
.linkcard h2 { margin: 0 0 calc(14 * var(--u)); font-family: 'Exo 2', 'Inter', system-ui, sans-serif; font-size: calc(28 * var(--u)); letter-spacing: .06em; text-transform: uppercase; }
.linkcard table { width: 100%; border-collapse: collapse; font-size: calc(18 * var(--u)); margin-bottom: calc(14 * var(--u)); }
.linkcard td { padding: calc(4 * var(--u)) calc(8 * var(--u)); }
.linkcard td.num { text-align: right; font-variant-numeric: tabular-nums; }
.linkcard .g-lag, .linkcard .g-bad { color: #ffcc40; }
.linkcard p { margin: 0 0 calc(10 * var(--u)); font-size: calc(18 * var(--u)); line-height: 1.45; }
.linkcard ol { margin: 0 0 calc(10 * var(--u)); padding-left: calc(28 * var(--u)); font-size: calc(18 * var(--u)); line-height: 1.45; }
.linkcard li { margin-bottom: calc(6 * var(--u)); }
.linkcard .foot { margin-top: calc(12 * var(--u)); font-size: calc(16 * var(--u)); opacity: .6; text-align: center; }
`;

/** Розмітка картки за звітом — окремо від DOM, щоб перевірити тестом. */
export function linkCardHtml(r: LinkReport): string {
  const head = `<h2>${t.linkTitle}</h2>`;
  if (r.none) return `${head}<p>${t.linkNone}</p><div class="foot">${t.linkClose}</div>`;
  const rows = r.rows
    .map(
      (x) =>
        `<tr><td>P${x.slot + 1}</td><td>${t.linkPath[x.path] || '—'}</td><td class="num">${
          Number.isNaN(x.rtt) ? '' : `${Math.round(x.rtt)} ${t.unitMs}`
        }</td><td class="g-${x.grade}">${t.linkGrade[x.grade]}</td></tr>`,
    )
    .join('');
  let body: string;
  if (r.allGood) body = `<p>${t.linkAllGood}</p>`;
  else {
    const slow = r.rows.filter((x) => x.grade === 'lag' || x.grade === 'bad');
    const who = slow.length
      ? slow.map((x) => `P${x.slot + 1}`).join(', ')
      : r.rows.map((x) => `P${x.slot + 1}`).join(', ');
    const anyInternet = r.rows.some((x) => x.path === 'internet');
    body = r.banner || anyInternet ? `<p>${r.banner ? t.linkWhy(who) : t.linkWhyOk}</p>` : '';
    if (r.banner) {
      body += `<ol><li>${t.linkStepWifi}</li>${r.macTip ? `<li>${t.linkStepMac}</li>` : ''}<li>${t.linkStepReload}</li></ol>`;
      if (r.adviseKeyboard) body += `<p>${t.linkKeyboard}</p>`;
    } else if (r.macTip) body += `<ol><li>${t.linkStepMac}</li></ol>`;
  }
  return `${head}<table>${rows}</table>${body}<div class="foot">${t.linkClose}</div>`;
}

export class LinkCard {
  private readonly root = document.createElement('div');
  private readonly box = document.createElement('div');
  private html = '';

  constructor() {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    this.root.className = 'linkcard';
    this.box.className = 'box';
    this.root.append(this.box);
    this.root.addEventListener('click', () => this.show(false));
    document.body.append(this.root);
  }

  get open(): boolean {
    return this.root.classList.contains('on');
  }

  show(on: boolean): void {
    this.root.classList.toggle('on', on);
  }

  toggle(): void {
    this.show(!this.open);
  }

  /** Перемальовує лише зміни: затримка оновлюється кожні 200 мс. */
  update(r: LinkReport): void {
    if (!this.open) return;
    const html = linkCardHtml(r);
    if (html !== this.html) {
      this.html = html;
      this.box.innerHTML = html;
    }
  }
}
