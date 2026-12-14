import { creditsHtml } from './credits';
import { onLang, t } from './i18n';

/**
 * Довідка «Як грати» (DECISIONS.md, п. 67): одна сторінка поверх лобі для тих, хто вперше
 * взяв пульт. Клавіша H або кнопка «?» — показати/сховати; Esc теж ховає.
 */
const css = `
.help { position: fixed; inset: 0; z-index: 40; display: none; align-items: center; justify-content: center;
  background: rgba(4,6,12,.82); backdrop-filter: blur(calc(6 * var(--u))); font-family: 'Inter', system-ui, sans-serif; color: #e8ecf4; }
.help.on { display: flex; }
.help .box { width: min(calc(1200 * var(--u)), 96vw); max-height: 90vh; overflow: auto; background: rgba(14,18,30,.96);
  border: 1px solid rgba(255,255,255,.14); border-radius: calc(16 * var(--u)); padding: calc(26 * var(--u)) calc(32 * var(--u)); }
.help h2 { margin: 0 0 calc(14 * var(--u)); font-size: calc(26 * var(--u)); letter-spacing: .04em; }
/* Три стовпці: з клавіатурою блоків десять, у два стовпці вони не влазять у 720 рядків. */
.help .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: calc(14 * var(--u)) calc(28 * var(--u)); }
.help h3 { margin: 0 0 calc(4 * var(--u)); font-size: calc(14 * var(--u)); letter-spacing: .12em; text-transform: uppercase; color: #ffcc40; }
.help p { margin: 0; font-size: calc(14 * var(--u)); line-height: 1.45; opacity: .92; }
.help .cls b { display: inline-block; min-width: calc(96 * var(--u)); }
.help .foot button { font: inherit; color: #ffcc40; background: none; border: 1px solid rgba(255,204,64,.5); border-radius: calc(8 * var(--u)); padding: calc(4 * var(--u)) calc(10 * var(--u)); cursor: pointer; }
.help .credits { display: none; }
.help.cr .credits { display: block; }
.help.cr .guide { display: none; }
.help .credits ul { margin: 0; padding-left: calc(18 * var(--u)); font-size: calc(15 * var(--u)); line-height: 1.5; opacity: .92; }
.help .foot { margin-top: calc(16 * var(--u)); font-size: calc(13 * var(--u)); opacity: .55; text-align: center; }
/* Кутові кнопки — в одиницях --u, як решта інтерфейсу. Поруч ліворуч стоїть така сама кнопка
   діагностики (diagView.ts): її right = 18 + 40 + 8. Міняти обидва місця разом. */
.helpbtn { position: fixed; right: calc(18 * var(--u)); bottom: calc(16 * var(--u)); z-index: 30; width: calc(40 * var(--u)); height: calc(40 * var(--u)); padding: 0; border-radius: 50%;
  border: 1px solid rgba(255,255,255,.3); background: rgba(10,14,26,.7); color: #fff; font-size: calc(20 * var(--u)); font-weight: 800; cursor: pointer; }
`;

const CLASS_COLOR: Record<string, string> = {
  assault: '#ff5a5a',
  engineer: '#ffa040',
  medic: '#5ae08a',
  tech: '#5aa0ff',
};

/** Розмітка довідки чинною мовою (2-13): будується наново після зміни мови. */
function html(): string {
  const block = ([h, p]: [string, string]) => `<div><h3>${h}</h3><p>${p}</p></div>`;
  const [goal, controls, ...rest] = t.helpBlocks;
  const classes = Object.keys(CLASS_COLOR)
    .map((c) => `<b style="color:${CLASS_COLOR[c]}">${t.className[c]}</b> ${t.helpClass[c]}`)
    .join('<br>');
  const last = rest.pop()!;
  return `<div class="box">
<div class="credits">${creditsHtml(typeof __CREDITS__ === 'object' ? __CREDITS__ : [])}
<div class="foot"><button class="back">${t.creditsBack}</button></div></div>
<div class="guide">
<h2>${t.helpTitle}</h2>
<div class="grid">
${block(goal!)}
${block(controls!)}
<div class="cls"><h3>${t.helpClassesTitle}</h3><p>${classes}</p></div>
${rest.map(block).join('\n')}
${block([t.helpGamepadTitle, t.helpGamepad])}
${block([t.helpKeysTitle, t.helpKeys])}
${block(last)}
</div>
<div class="foot"><button class="again">${t.hostAgain}</button> · <button class="cred">${t.creditsButton}</button> · ${t.helpClose}</div>
</div></div>`;
}

export class HelpOverlay {
  /** «Три кроки ще раз» (пункт 1.1-10). */
  onSteps: () => void = () => {};
  private readonly root = document.createElement('div');
  private readonly btn = document.createElement('button');

  constructor() {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    this.root.className = 'help';
    // Один обробник на корінь: розмітку перебудовує зміна мови, кнопки всередині нові.
    this.root.addEventListener('click', (e) => {
      const el = (e.target as Element | null)?.closest?.('.again, .cred, .back');
      if (el?.classList.contains('again')) {
        this.show(false);
        this.onSteps();
      } else if (el?.classList.contains('cred')) this.root.classList.add('cr');
      else if (el?.classList.contains('back')) this.root.classList.remove('cr');
      else this.show(false);
    });
    this.btn.className = 'helpbtn';
    this.btn.textContent = '?';
    this.btn.addEventListener('click', () => this.toggle());
    this.relabel();
    onLang(() => this.relabel());
    document.body.append(this.root, this.btn);
  }

  private relabel(): void {
    this.root.innerHTML = html();
    this.btn.title = t.helpButtonTitle;
  }

  get open(): boolean {
    return this.root.classList.contains('on');
  }

  show(on: boolean): void {
    this.root.classList.toggle('on', on);
    if (!on) this.root.classList.remove('cr');
  }

  toggle(): void {
    this.show(!this.open);
  }

  /** Кнопку «?» показуємо лише в лобі: у матчі вона заважала б картці гравця. */
  setButtonVisible(on: boolean): void {
    this.btn.style.display = on ? 'block' : 'none';
    if (!on) this.show(false);
  }
}
