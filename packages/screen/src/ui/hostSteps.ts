import QRCode from 'qrcode';
import { lang, onLang, t, type Lang } from './i18n';

/**
 * Три кроки господаря (пункт 1.1-10; UX і екрани, розділ 4.1): при першому відкритті сайта
 * один наступний крок замість семи блоків лобі. Крок завершує подія, а не кнопка:
 * 1 — звук запрацював; 2 — під'єднався перший гравець; 3 — хтось готовий. Enter — «далі»,
 * Esc або «Показати все лобі» — одразу лобі. Голосові фрази `vo.hostStep*` чекають запису автора.
 */
export const HOST_STEPS_KEY = 'horizon-host-steps';

export interface HostSignals {
  /** Звук на екрані вже працює. */
  sound: boolean;
  /** Скільки гравців (не ботів) у слотах. */
  joined: number;
  /** Скільки з них готові. */
  ready: number;
}

/** Поточний крок 1…3; 4 — усе зроблено. manual — найменший крок, до якого дійшли Enter. */
export function hostStepNow(s: HostSignals, manual: number): number {
  // Пізніша подія зараховує й ранні кроки: телефон міг під'єднатися ще до звуку.
  const auto = s.ready > 0 ? 4 : s.joined > 0 ? 3 : s.sound ? 2 : 1;
  return Math.max(auto, manual);
}

interface Store {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

/** Кроки потрібні, якщо їх ще не пройшли на цьому пристрої; без сховища — щоразу. */
export function hostStepsDue(store: Store | null): boolean {
  try {
    return store?.getItem(HOST_STEPS_KEY) !== '1';
  } catch {
    return true;
  }
}

const css = `
.hoststeps { position: fixed; inset: 0; z-index: 20; display: none; align-items: center; justify-content: center;
  background: rgba(5,7,12,.94); font-family: 'Inter', system-ui, sans-serif; color: #e8ecf4; }
.hoststeps.on { display: flex; }
.hoststeps .box { width: min(calc(980 * var(--u)), 94vw); }
.hoststeps .top { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: calc(28 * var(--u)); }
.hoststeps .name { font-family: 'Exo 2', 'Inter', system-ui, sans-serif; font-size: calc(40 * var(--u)); font-weight: 800; letter-spacing: .22em; color: #ffaa22; }
.hoststeps .n { font-size: calc(22 * var(--u)); opacity: .7; }
.hoststeps .body { display: flex; gap: calc(36 * var(--u)); align-items: center; min-height: calc(260 * var(--u)); }
.hoststeps canvas { width: calc(260 * var(--u)) !important; height: calc(260 * var(--u)) !important; border-radius: calc(12 * var(--u)); background: #fff; padding: calc(10 * var(--u)); flex: none; }
.hoststeps .txt { font-size: calc(30 * var(--u)); line-height: 1.4; }
.hoststeps .sub { margin-top: calc(14 * var(--u)); font-size: calc(22 * var(--u)); opacity: .75; line-height: 1.45; }
.hoststeps .sub b { color: #ffcc40; letter-spacing: .1em; }
.hoststeps .bar { display: flex; justify-content: space-between; gap: calc(16 * var(--u)); margin-top: calc(34 * var(--u)); }
.hoststeps button { font: inherit; font-size: calc(22 * var(--u)); padding: calc(10 * var(--u)) calc(18 * var(--u)); border-radius: calc(10 * var(--u));
  border: 1px solid rgba(255,255,255,.3); background: rgba(255,255,255,.06); color: #e8ecf4; cursor: pointer; }
.hoststeps button.next { border-color: #ffaa22; color: #ffaa22; }
`;

export class HostSteps {
  private readonly root = document.createElement('div');
  private readonly numEl = document.createElement('div');
  private readonly bodyEl = document.createElement('div');
  private readonly qr = document.createElement('canvas');
  private manual = 1;
  private step = 0;
  private bodyKey = '';
  private url = '';
  private code = '';

  constructor(
    private readonly store: Store | null,
    private readonly onFullscreen: () => void,
  ) {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    this.root.className = 'hoststeps';
    const box = document.createElement('div');
    box.className = 'box';
    const top = document.createElement('div');
    top.className = 'top';
    this.nameEl.className = 'name';
    this.numEl.className = 'n';
    top.append(this.nameEl, this.numEl);
    this.bodyEl.className = 'body';
    const bar = document.createElement('div');
    bar.className = 'bar';
    const btn = (text: string, cls: string, fn: () => void): HTMLButtonElement => {
      const b = document.createElement('button');
      b.textContent = text;
      b.className = cls;
      b.addEventListener('click', fn);
      return b;
    };
    // Мову видно вже на першому кроці (2-13): кнопка називає іншу мову її ж словом.
    const other = btn('', 'lang', () => this.onLangPick(lang() === 'uk' ? 'en' : 'uk'));
    const full = btn('', '', () => this.onFullscreen());
    const skip = btn('', '', () => this.finish());
    const next = btn('', 'next', () => this.next());
    bar.append(other, full, skip, next);
    const relabel = () => {
      this.nameEl.textContent = t.title;
      const o = lang() === 'uk' ? 'en' : 'uk';
      other.textContent = t.langName[o]!;
      other.lang = o;
      full.textContent = t.hostFull;
      skip.textContent = t.hostSkip;
      next.textContent = t.hostNext;
      this.bodyKey = '';
    };
    relabel();
    onLang(relabel);
    box.append(top, this.bodyEl, bar);
    this.root.append(box);
    document.body.append(this.root);
    if (hostStepsDue(store)) this.root.classList.add('on');
  }

  private readonly nameEl = document.createElement('div');
  /** Інша мова одним натиском (2-13). */
  onLangPick: (l: Lang) => void = () => {};

  get open(): boolean {
    return this.root.classList.contains('on');
  }

  /** «Три кроки ще раз» із довідки. */
  restart(): void {
    this.manual = 1;
    this.step = 0;
    this.bodyKey = '';
    this.root.classList.add('on');
  }

  setRoom(url: string, code: string): void {
    if (url === this.url) return;
    this.url = url;
    this.code = code;
    this.bodyKey = '';
    void QRCode.toCanvas(this.qr, url, {
      width: 260,
      margin: 0,
      color: { dark: '#0b1020', light: '#ffffff' },
    });
  }

  next(): void {
    this.manual = Math.max(this.manual, this.step) + 1;
  }

  /** Закрити й більше не показувати на цьому пристрої. */
  finish(): void {
    this.root.classList.remove('on');
    try {
      this.store?.setItem(HOST_STEPS_KEY, '1');
    } catch {
      /* без сховища кроки покажуться знову — це прийнятно */
    }
  }

  update(s: HostSignals, slotsLine: string): void {
    if (!this.open) return;
    const step = hostStepNow(s, this.manual);
    if (step > 3) {
      this.finish();
      return;
    }
    this.step = step;
    this.numEl.textContent = t.hostStepOf(step);
    const key = `${step}|${this.url}|${s.joined}|${slotsLine}`;
    if (key === this.bodyKey) return;
    this.bodyKey = key;
    this.bodyEl.replaceChildren();
    const txt = document.createElement('div');
    const main = document.createElement('div');
    main.className = 'txt';
    const sub = document.createElement('div');
    sub.className = 'sub';
    if (step === 1) {
      main.textContent = t.hostStep1;
    } else if (step === 2) {
      if (this.url) this.bodyEl.append(this.qr);
      main.textContent = t.hostStep2;
      sub.innerHTML = this.url
        ? `${t.hostNoScan} <b>${this.url.split('?')[0]}</b> ${t.hostEnterCode} <b>${this.code}</b><br>${t.hostJoined(s.joined)}`
        : t.connectingServer;
    } else {
      main.textContent = t.hostStep3;
      sub.textContent = slotsLine;
    }
    txt.append(main, sub);
    this.bodyEl.append(txt);
  }
}
