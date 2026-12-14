import { creditsHtml } from './credits';
import { t } from './i18n';

/**
 * Довідка «Як грати» (DECISIONS.md, п. 67): одна сторінка поверх лобі для тих, хто вперше
 * взяв пульт. Клавіша H або кнопка «?» — показати/сховати; Esc теж ховає.
 */
const css = `
.help { position: fixed; inset: 0; z-index: 40; display: none; align-items: center; justify-content: center;
  background: rgba(4,6,12,.82); backdrop-filter: blur(calc(6 * var(--u))); font-family: 'Inter', system-ui, sans-serif; color: #e8ecf4; }
.help.on { display: flex; }
.help .box { width: min(calc(980 * var(--u)), 92vw); max-height: 90vh; overflow: auto; background: rgba(14,18,30,.96);
  border: 1px solid rgba(255,255,255,.14); border-radius: calc(16 * var(--u)); padding: calc(26 * var(--u)) calc(32 * var(--u)); }
.help h2 { margin: 0 0 calc(14 * var(--u)); font-size: calc(26 * var(--u)); letter-spacing: .04em; }
.help .grid { display: grid; grid-template-columns: 1fr 1fr; gap: calc(14 * var(--u)) calc(34 * var(--u)); }
.help h3 { margin: 0 0 calc(4 * var(--u)); font-size: calc(14 * var(--u)); letter-spacing: .12em; text-transform: uppercase; color: #ffcc40; }
.help p { margin: 0; font-size: calc(15 * var(--u)); line-height: 1.5; opacity: .92; }
.help .cls b { display: inline-block; min-width: calc(96 * var(--u)); }
.help .foot button { font: inherit; color: #ffcc40; background: none; border: 1px solid rgba(255,204,64,.5); border-radius: calc(8 * var(--u)); padding: calc(4 * var(--u)) calc(10 * var(--u)); cursor: pointer; }
.help .credits { display: none; }
.help.cr .credits { display: block; }
.help.cr .guide { display: none; }
.help .credits ul { margin: 0; padding-left: calc(18 * var(--u)); font-size: calc(15 * var(--u)); line-height: 1.5; opacity: .92; }
.help .foot { margin-top: calc(16 * var(--u)); font-size: calc(13 * var(--u)); opacity: .55; text-align: center; }
/* Кутові кнопки — в одиницях --u, як решта інтерфейсу. Поруч ліворуч стоїть така сама кнопка
   діагностики (diagView.ts): її right = 18 + 40 + 8; рядок підказки лобі (lobby.ts, .hint) має
   бічні поля 124u, тож під кнопки не заходить. Міняти всі три місця разом. */
.helpbtn { position: fixed; right: calc(18 * var(--u)); bottom: calc(16 * var(--u)); z-index: 30; width: calc(40 * var(--u)); height: calc(40 * var(--u)); padding: 0; border-radius: 50%;
  border: 1px solid rgba(255,255,255,.3); background: rgba(10,14,26,.7); color: #fff; font-size: calc(20 * var(--u)); font-weight: 800; cursor: pointer; }
`;

const html = `<div class="box">
<div class="credits">${creditsHtml(typeof __CREDITS__ === 'object' ? __CREDITS__ : [])}
<div class="foot"><button class="back">${t.creditsBack}</button></div></div>
<div class="guide">
<h2>Як грати</h2>
<div class="grid">
<div><h3>Мета</h3><p>Разом відбити всі хвилі й здолати Ядро. Програш — коли впали всі одразу.</p></div>
<div><h3>Керування з телефона</h3><p>Ліва половина екрана — рух, різкий рух пальцем — ривок. Праворуч — здібність. Стрільба автоматична: персонаж сам цілить у найближчого ворога.</p></div>
<div class="cls"><h3>Класи</h3><p><b style="color:#ff5a5a">Штурмовик</b> гвинтівка; перевантаження — шквал вогню.<br><b style="color:#ffa040">Інженер</b> дробовик зблизька; накриває щитом усіх поруч; сильний проти натовпу впритул і великих цілей.<br><b style="color:#5ae08a">Медик</b> пістолет здалеку; поле лікує всіх поруч; сильний проти далеких стрілків-дронів.<br><b style="color:#5aa0ff">Технік</b> дуга б'є кількох; ЕМІ глушить дронів; сильний проти роїв і тих, хто вибухає.</p></div>
<div><h3>Упав напарник</h3><p>Підійдіть і тримайте кнопку здібності — це коштує деталей. Не встигли — він повернеться на початку наступної хвилі.</p></div>
<div><h3>Деталі й магазин</h3><p>З ворогів падають деталі ⚙ — більшість ділиться порівну між усіма, рахунок у кожного свій. Між хвилями відкривається магазин: зброя, броня, здібність, аптечка.</p></div>
<div><h3>Небезпека на підлозі</h3><p>Червоні кола й лінії — туди зараз ударить. Вийдіть із зони або перетніть її ривком. У Панцира й Турелі слабке місце ззаду.</p></div>
<div><h3>Корисне</h3><p>📣 на пульті — покликати напарників «Сюди!». ⏸ (утримати) — пауза. Якщо зв'язок зник, персонажа тимчасово веде бот.</p></div>
<div><h3>${t.helpGamepadTitle}</h3><p>${t.helpGamepad}</p></div>
<div><h3>Карти й режими</h3><p>Пустеля: зибучі піски й бурі, вороги з усіх боків. Крига: замети й хуртовини. Режими в лобі ускладнюють матч; «Без кінця» — хвилі після Ядра.</p></div>
</div>
<div class="foot"><button class="again">${t.hostAgain}</button> · <button class="cred">${t.creditsButton}</button> · H або Esc — закрити</div>
</div></div>`;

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
    this.root.innerHTML = html;
    this.root.addEventListener('click', () => this.show(false));
    this.root.querySelector('.again')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.show(false);
      this.onSteps();
    });
    this.root.querySelector('.cred')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.root.classList.add('cr');
    });
    this.root.querySelector('.back')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.root.classList.remove('cr');
    });
    this.btn.className = 'helpbtn';
    this.btn.textContent = '?';
    this.btn.title = 'Як грати (H)';
    this.btn.addEventListener('click', () => this.toggle());
    document.body.append(this.root, this.btn);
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
