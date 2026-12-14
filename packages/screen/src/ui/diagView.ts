import { diag, onDiag } from '../diag';
import { diagPrefs } from '../diagPrefs';
import { onLang, t } from './i18n';

/**
 * Вікно журналу діагностики (DECISIONS.md, п. 69): клавіша L або кнопка «≡» у лобі.
 * Показує події екрана й рядки, які надіслали пульти (позначка «П1…П4»), перемикач надсилання
 * й сторінку «Що в журналі» (пункт 1.1-02).
 */
const css = `
.diag { position: fixed; inset: 0; z-index: 41; display: none; align-items: center; justify-content: center;
  background: rgba(4,6,12,.82); backdrop-filter: blur(6px); font-family: 'Inter', system-ui, sans-serif; color: #e8ecf4; }
.diag.on { display: flex; }
.diag .box { width: min(1100px, 94vw); height: 86vh; display: flex; flex-direction: column; gap: 12px;
  background: rgba(14,18,30,.96); border: 1px solid rgba(255,255,255,.14); border-radius: 16px; padding: 22px 26px; }
.diag h2 { margin: 0; font-size: 22px; letter-spacing: .04em; }
.diag .sub { font-size: 13px; opacity: .6; }
.diag pre { flex: 1; margin: 0; overflow: auto; font: 12.5px/1.5 ui-monospace, Menlo, monospace; white-space: pre-wrap;
  word-break: break-word; background: rgba(0,0,0,.35); border-radius: 10px; padding: 12px 14px; user-select: text; }
.diag .row { display: flex; gap: 10px; align-items: center; }
.diag button { padding: 9px 16px; border-radius: 10px; border: 1px solid rgba(255,255,255,.25);
  background: rgba(255,255,255,.08); color: #fff; font-size: 14px; font-weight: 700; cursor: pointer; }
.diag .note { font-size: 13px; opacity: .7; }
.diag button.on { border-color: rgba(120,220,140,.7); background: rgba(60,160,90,.25); }
.diag .about { flex: 1; overflow: auto; display: none; gap: 14px; flex-direction: column; font-size: 16px; line-height: 1.5; }
.diag .about h3 { margin: 0 0 2px; font-size: 17px; }
.diag .about p { margin: 0; opacity: .85; }
.diag.aboutOn .about { display: flex; }
.diag.aboutOn pre, .diag.aboutOn [data-a="copy"], .diag.aboutOn [data-a="save"] { display: none; }
/* Кнопка — в одиницях --u, у парі з «?» (help.ts): right = 18 + 40 + 8. */
.diagbtn { position: fixed; right: calc(66 * var(--u)); bottom: calc(16 * var(--u)); z-index: 30; width: calc(40 * var(--u)); height: calc(40 * var(--u)); padding: 0; border-radius: 50%;
  border: 1px solid rgba(255,255,255,.3); background: rgba(10,14,26,.7); color: #fff; font-size: calc(18 * var(--u)); font-weight: 800; cursor: pointer; }
`;

export class DiagView {
  private readonly root = document.createElement('div');
  private readonly btn = document.createElement('button');
  private readonly pre: HTMLPreElement;
  private readonly note: HTMLElement;

  constructor() {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    this.root.className = 'diag';
    this.root.innerHTML = `<div class="box"><h2></h2>
<div class="sub"></div>
<pre></pre>
<div class="about"></div>
<div class="row"><button data-a="copy"></button><button data-a="save"></button><button data-a="upload"></button><button data-a="about"></button><span class="note"></span><span style="flex:1"></span><button data-a="close"></button></div></div>`;
    this.pre = this.root.querySelector('pre')!;
    this.note = this.root.querySelector('.note')!;
    this.root.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).dataset.a;
      if (e.target === this.root || a === 'close') this.show(false);
      else if (a === 'copy') void this.copy();
      else if (a === 'save') this.save();
      else if (a === 'upload') diagPrefs.setUpload(!diagPrefs.upload);
      else if (a === 'about') this.setAbout(!this.root.classList.contains('aboutOn'));
    });
    this.btn.className = 'diagbtn';
    this.btn.textContent = '≡';
    this.btn.addEventListener('click', () => this.toggle());
    document.body.append(this.root, this.btn);
    onDiag(() => this.open && this.render());
    diagPrefs.onChange(() => this.renderPrefs());
    this.relabel();
    onLang(() => this.relabel());
  }

  /** Написи чинною мовою (2-13). */
  private relabel(): void {
    this.root.querySelector('.about')!.innerHTML = t.logAboutBlocks
      .map(([h, p]) => `<div><h3>${h}</h3><p>${p}</p></div>`)
      .join('');
    const label = (a: string, text: string) =>
      (this.root.querySelector(`[data-a="${a}"]`)!.textContent = text);
    label('copy', t.diagCopy);
    label('save', t.diagSave);
    label('close', t.diagClose);
    this.btn.title = t.diagButtonTitle;
    this.setAbout(this.root.classList.contains('aboutOn'));
    this.renderPrefs();
  }

  /** Перемикач надсилання й підпис під заголовком — за поточним станом. */
  private renderPrefs(): void {
    const on = diagPrefs.upload;
    const up = this.root.querySelector<HTMLButtonElement>('[data-a="upload"]')!;
    up.classList.toggle('on', on);
    up.textContent = `${on ? '' : '🔇 '}${t.logUpload}`;
    up.setAttribute('aria-pressed', String(on));
    this.root.querySelector('.sub')!.textContent =
      `${t.diagSub} ${on ? t.diagSubOn : t.diagSubOff}`;
  }

  /** Сторінка «Що в журналі» замість рядків журналу. */
  private setAbout(on: boolean): void {
    this.root.classList.toggle('aboutOn', on);
    this.root.querySelector('h2')!.textContent = on ? t.logAboutTitle : t.diagTitle;
    this.root.querySelector('[data-a="about"]')!.textContent = on ? t.diagBack : t.logAbout;
  }

  /** Відкрити одразу сторінку «Що в журналі» (посилання з налаштувань лобі). */
  showAbout(): void {
    this.show(true);
    this.setAbout(true);
  }

  get open(): boolean {
    return this.root.classList.contains('on');
  }

  private render(): void {
    // Якщо читач біля низу — тримаємо низ; прокрутив угору — не смикаємо.
    const stick = this.pre.scrollHeight - this.pre.scrollTop - this.pre.clientHeight < 40;
    this.pre.textContent = diag.text() || t.diagEmpty;
    if (stick) this.pre.scrollTop = this.pre.scrollHeight;
  }

  private async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(diag.text());
      this.note.textContent = t.diagCopied;
    } catch {
      // Екран за http://<LAN-IP> не має доступу до буфера обміну — лишається файл.
      this.note.textContent = t.diagNoClipboard;
    }
  }

  private save(): void {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([diag.text()], { type: 'text/plain' }));
    a.download = `horizon-log-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
    this.note.textContent = t.diagSaved;
  }

  show(on: boolean): void {
    this.root.classList.toggle('on', on);
    this.note.textContent = '';
    this.setAbout(false);
    if (on) {
      this.render();
      this.pre.scrollTop = this.pre.scrollHeight;
    }
  }

  toggle(): void {
    this.show(!this.open);
  }

  /** Кнопку показуємо лише в лобі; клавіша L працює й у матчі. */
  setButtonVisible(on: boolean): void {
    this.btn.style.display = on ? 'block' : 'none';
  }
}
