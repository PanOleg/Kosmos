import { assetUrl } from '../render/assetUrl';
import { gradeRtt, linkPath, linkReport, type LinkInput, type LinkReport } from './linkReport';
import QRCode from 'qrcode';
import type { A11yKey, A11yPrefs } from '../a11y';
import {
  CUSTOM_MODS,
  DEFAULT_SETTINGS,
  MOD_RANGE,
  PRESETS,
  WAVES_RANGE,
  MODIFIERS,
  THREAT_FRAMES,
  type MapId,
  type ModifierId,
  type PresetId,
  type SessionSettings,
} from '@horizon/sim';
import type { LobbyHost } from '../net/lobby';
import { classColor, hexCss } from '../render/palette';
import { isLang, lang, LANGS, onLang, t, type Lang } from './i18n';
import { ACHIEVEMENTS, contractOf, type Progress } from '../meta/progress';
import { MASTERY, difficultyCycle, starCount } from '../meta/ladder';
import { crewLevel } from '../meta/station';
import { masteryGrid } from './stationView';

const IS_MAC =
  /Mac/i.test(globalThis.navigator?.platform ?? '') ||
  /Mac OS X/.test(globalThis.navigator?.userAgent ?? '');

const css = `
.lobby { position: fixed; inset: 0; z-index: 8; display: flex; align-items: center; justify-content: center; gap: 3vw; padding: 0 2vw;
  background: radial-gradient(ellipse at center, rgba(5,6,10,.35), rgba(5,6,10,.85)); color: #e8ecf4; font-family: 'Inter', system-ui, sans-serif;
  font-size: calc(16 * var(--u)); }
.lobby .join { display: flex; flex-direction: column; align-items: center; gap: calc(12 * var(--u)); }
.lobby .title { font-family: 'Exo 2', 'Inter', system-ui, sans-serif; font-size: calc(44 * var(--u)); font-weight: 800; letter-spacing: .22em; color: #ffaa22; text-shadow: 0 0 calc(30 * var(--u)) rgba(255,90,20,.5); }
.lobby .sub { opacity: .65; letter-spacing: .08em; margin-top: calc(-6 * var(--u)); }
/* qrcode ставить полотну інлайновий розмір у px — перекриваємо, щоб QR ріс разом з екраном. */
.lobby canvas { border-radius: calc(12 * var(--u)); background: #fff; padding: calc(10 * var(--u)); box-sizing: content-box;
  width: calc(220 * var(--u)) !important; height: calc(220 * var(--u)) !important; image-rendering: pixelated; }
.lobby .code { font-size: calc(54 * var(--u)); font-weight: 800; letter-spacing: .35em; margin-left: .35em; font-variant-numeric: tabular-nums; }
.lobby .url { opacity: .55; font-size: calc(13 * var(--u)); }
.lobby .watch { opacity: .7; font-size: calc(13 * var(--u)); text-align: center; max-width: calc(300 * var(--u)); }
.lobby .watch b { color: #ffaa22; font-weight: 600; user-select: all; }
.lobby .slots { display: grid; grid-template-columns: repeat(2, calc(230 * var(--u))); gap: calc(14 * var(--u)); }
.lobby .slot { height: calc(120 * var(--u)); border-radius: calc(12 * var(--u)); background: rgba(255,255,255,.05); border: calc(2 * var(--u)) dashed rgba(255,255,255,.15);
  display: flex; flex-direction: column; justify-content: center; padding: calc(14 * var(--u)) calc(16 * var(--u)); gap: calc(6 * var(--u)); }
.lobby .slot.on { border-style: solid; background: rgba(10,12,18,.75); flex-direction: row; align-items: center; gap: calc(10 * var(--u));
  padding: calc(6 * var(--u)) calc(14 * var(--u)) calc(6 * var(--u)) calc(4 * var(--u)); }
.lobby .slot .pt { width: calc(74 * var(--u)); height: calc(108 * var(--u)); object-fit: contain; flex: none; filter: drop-shadow(0 calc(6 * var(--u)) calc(10 * var(--u)) rgba(0,0,0,.5));
  transform: scale(1.55); transform-origin: 50% 45%; }
.lobby .slot .tx { display: flex; flex-direction: column; gap: calc(6 * var(--u)); min-width: 0; }
.lobby .slot .n { font-size: calc(12 * var(--u)); opacity: .55; letter-spacing: .1em; text-transform: uppercase; }
.lobby .slot .c { font-size: calc(18 * var(--u)); font-weight: 800; white-space: nowrap; }
.lobby .slot .s { font-size: calc(13 * var(--u)); opacity: .8; }
.lobby .slot .w { font-size: calc(13 * var(--u)); color: #ffcc40; }
.lobby .linkbar { display: none; margin-top: calc(10 * var(--u)); padding: calc(8 * var(--u)) calc(12 * var(--u)); border-radius: calc(10 * var(--u));
  background: rgba(255,204,64,.12); border: 1px solid rgba(255,204,64,.5); color: #ffcc40; font-size: calc(16 * var(--u)); text-align: center; cursor: pointer; }
.lobby .linkbar.on { display: block; }
/* Поля з боків — щоб рядок не заходив під круглі кнопки «?» і діагностики в куті (40u кожна, help.ts і diagView.ts: разом 106u від краю). */
.lobby .langbtn { position: absolute; left: calc(18 * var(--u)); bottom: calc(16 * var(--u)); height: calc(40 * var(--u)); min-width: calc(40 * var(--u)); padding: 0 calc(10 * var(--u)); border-radius: calc(20 * var(--u));
  border: 1px solid rgba(255,255,255,.3); background: rgba(10,14,26,.7); color: #fff; font: 800 calc(14 * var(--u)) 'Inter', system-ui, sans-serif; cursor: pointer; white-space: nowrap; }
/* Рядок клавіш скорочено до трьох (аналіз UX, T-01); решта — у довідці «Як грати» (H).
   У лівій колонці під адресами: не налазить ні на налаштування, ні на підказку звуку внизу. */
.lobby .keys { opacity: .6; font-size: calc(13 * var(--u)); white-space: nowrap; }
.lobby .settings { margin-top: calc(18 * var(--u)); width: calc(474 * var(--u)); padding: calc(12 * var(--u)) calc(14 * var(--u)); border-radius: calc(12 * var(--u)); background: rgba(10,12,18,.7);
  display: flex; flex-direction: column; gap: calc(10 * var(--u)); font-size: calc(14 * var(--u)); }
.lobby .settings .row { display: flex; align-items: center; gap: calc(8 * var(--u)); }
/* Режимів багато: на вузькому екрані переносяться на другий рядок під першим. */
.lobby .settings .row.wrap { flex-wrap: wrap; row-gap: calc(6 * var(--u)); }
.lobby .settings .row.wrap .grp { display: flex; flex-wrap: wrap; gap: calc(6 * var(--u)) calc(8 * var(--u)); flex: 1; min-width: 0; }
.lobby .settings .lbl { width: calc(110 * var(--u)); opacity: .7; }
.lobby .settings button[data-mod], .lobby .settings button[data-endless], .lobby .settings button[data-rule] { padding: calc(5 * var(--u)) calc(6 * var(--u)); font-size: calc(12 * var(--u)); white-space: nowrap; }
.lobby .settings button { font: inherit; color: inherit; background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.18);
  border-radius: calc(8 * var(--u)); padding: calc(5 * var(--u)) calc(12 * var(--u)); cursor: pointer; }
.lobby .settings button.copper { box-shadow: inset 0 0 0 2px #c87533; }
.lobby .settings button.gold { box-shadow: inset 0 0 0 2px #ffd34d; }
.lobby .settings button:disabled { opacity: .35; cursor: default; }
.lobby .settings button.on { background: #ffaa22; color: #14100a; border-color: #ffaa22; font-weight: 700; }
.lobby .settings .val { min-width: calc(44 * var(--u)); text-align: right; font-variant-numeric: tabular-nums; font-weight: 700; }
.lobby .settings input[type=range] { flex: 1; accent-color: #ffaa22; }
.lobby .settings .adv { display: none; flex-direction: column; gap: calc(6 * var(--u)); }
.lobby .settings.open .adv { display: flex; }
/* Колонка закінчується над кутовими кнопками «≡» і «?» (56u від низу); не влізло — стискається
   лише список досягнень (своя прокрутка), а контракт, рекорди, майстерність і кнопки профілю видно завжди. */
.lobby .crew { min-width: calc(220 * var(--u)); width: calc(300 * var(--u)); max-height: calc(100vh - 140 * var(--u)); overflow: hidden; padding: calc(12 * var(--u)) calc(16 * var(--u)); border-radius: calc(12 * var(--u)); background: rgba(10,12,18,.7); display: flex;
  flex-direction: column; gap: calc(12 * var(--u)); font-size: calc(14 * var(--u)); }
.lobby .crew > * { flex-shrink: 0; }
.lobby .crew h3 { margin: 0; font-size: calc(13 * var(--u)); letter-spacing: .14em; text-transform: uppercase; opacity: .6; }
.lobby .crew .ct { padding: calc(10 * var(--u)) calc(12 * var(--u)); border-radius: calc(10 * var(--u)); background: rgba(255,170,34,.1); border: 1px solid rgba(255,170,34,.35); }
.lobby .crew .ct.done { background: rgba(125,255,176,.1); border-color: rgba(125,255,176,.45); }
.lobby .crew .ct b { display: block; font-size: calc(15 * var(--u)); margin-top: calc(3 * var(--u)); }
.lobby .crew .ct span { font-size: calc(12 * var(--u)); opacity: .7; }
.lobby .crew .rec { display: grid; grid-template-columns: 1fr auto; gap: calc(3 * var(--u)) calc(10 * var(--u)); }
.lobby .crew .rec span { opacity: .65; }
.lobby .crew .rec b { font-variant-numeric: tabular-nums; text-align: right; }
.lobby .crew .board { font-size: calc(12 * var(--u)); opacity: .85; display: flex; flex-direction: column; gap: calc(2 * var(--u)); margin-top: calc(-6 * var(--u)); }
.lobby .crew .note { font-size: calc(12 * var(--u)); padding: calc(8 * var(--u)) calc(10 * var(--u)); border-radius: calc(8 * var(--u)); background: rgba(255,90,60,.14); border: 1px solid rgba(255,120,90,.45); }
.lobby .crew .prof { display: flex; flex-wrap: wrap; gap: calc(6 * var(--u)); margin-top: auto; }
.lobby .crew .prof button { font-size: calc(11 * var(--u)); padding: calc(4 * var(--u)) calc(8 * var(--u)); border-radius: calc(8 * var(--u)); border: 1px solid rgba(255,255,255,.2); background: rgba(255,255,255,.06); color: inherit; cursor: pointer; }
.lobby .crew .ach { display: flex; flex-wrap: wrap; align-content: flex-start; gap: calc(5 * var(--u)); flex-shrink: 1; min-height: calc(48 * var(--u));
  overflow-y: auto; scrollbar-width: thin; }
.lobby .crew .ach i { font-style: normal; font-size: calc(10 * var(--u)); padding: calc(2 * var(--u)) calc(6 * var(--u)); border-radius: calc(99 * var(--u)); background: rgba(255,255,255,.06);
  opacity: .4; }
.lobby .crew .mst { display: grid; grid-template-columns: auto repeat(4, 1fr); gap: calc(2 * var(--u)) calc(6 * var(--u)); font-size: calc(11 * var(--u)); }
.lobby .crew .mst b { font-weight: 400; opacity: .55; text-align: center; }
.lobby .crew .mst span { opacity: .65; }
.lobby .crew .mst i { font-style: normal; text-align: center; opacity: .35; letter-spacing: -.05em; }
.lobby .crew .mst i.on { opacity: 1; color: #ffcc55; }
.lobby .crew .ach i.on { opacity: 1; background: rgba(255,170,34,.2); border: 1px solid rgba(255,170,34,.5); }
/* Вузьке вікно (менше 1024): панелі «Екіпаж» бракує місця — лишається тільки контракт дня
   одним рядком угорі; рекорди й досягнення сховані. */
@media (max-width: 1023px) {
  .lobby .crew { position: absolute; top: calc(10 * var(--u)); left: 50%; transform: translateX(-50%); width: auto;
    min-width: 0; max-width: calc(100vw - 48 * var(--u)); max-height: none; padding: 0; background: none; }
  .lobby .crew > :not(.ct) { display: none; }
  .lobby .crew .ct { padding: calc(6 * var(--u)) calc(14 * var(--u)); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lobby .crew .ct b { display: inline; margin: 0 0 0 calc(8 * var(--u)); }
}
.lobby .start { font-size: calc(18 * var(--u)); font-weight: 700; color: #7dffb0; min-height: calc(24 * var(--u)); text-align: center; }
`;

const STORAGE_KEY = 'horizon-settings';

/** Налаштування сесії переживають перезавантаження екрана. */
export function loadSettings(): SessionSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const v = JSON.parse(raw) as Partial<SessionSettings>;
      return {
        preset: v.preset && v.preset in PRESETS ? v.preset : DEFAULT_SETTINGS.preset,
        custom: v.custom && typeof v.custom === 'object' ? v.custom : null,
        waves: typeof v.waves === 'number' ? v.waves : DEFAULT_SETTINGS.waves,
        map: v.map && MAP_ORDER.includes(v.map) ? v.map : 'station',
        modifiers: Array.isArray(v.modifiers)
          ? v.modifiers.filter((m) => MODIFIERS.includes(m))
          : [],
        endless: v.endless === true,
        // Перемикачі карти (3-04): вимкнено лише явним false — старі записи без них «так».
        weather: v.weather !== false,
        events: v.events !== false,
        threat: typeof v.threat === 'number' && v.threat > 0 ? Math.floor(v.threat) : 0,
      };
    }
  } catch {
    /* приватний режим або зіпсований запис — беремо типові */
  }
  return { ...DEFAULT_SETTINGS };
}

function saveSettings(s: SessionSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* не критично */
  }
}

const PRESET_ORDER: PresetId[] = ['easy', 'normal', 'hard'];
const MAP_ORDER: MapId[] = ['station', 'desert', 'ice', 'forest'];

let installed = false;

/** Екран лобі: QR і код кімнати ліворуч, чотири слоти праворуч. */
export class LobbyView {
  private readonly root = document.createElement('div');
  private readonly slotsEl = document.createElement('div');
  private readonly startEl = document.createElement('div');
  private readonly linkEl = document.createElement('div');
  /** Клік по плашці «Керування може відставати» — відкрити картку зв'язку. */
  onLinkCard: () => void = () => {};
  private readonly codeEl = document.createElement('div');
  private readonly urlEl = document.createElement('div');
  private readonly watchEl = document.createElement('div');
  private readonly qr = document.createElement('canvas');
  private readonly settingsEl = document.createElement('div');
  private readonly crewEl = document.createElement('div');
  private slotsHtml = '';
  settings: SessionSettings = loadSettings();

  constructor(private readonly lobby: LobbyHost) {
    if (!installed) {
      const s = document.createElement('style');
      s.textContent = css;
      document.head.appendChild(s);
      installed = true;
    }
    this.root.className = 'lobby';
    const join = document.createElement('div');
    join.className = 'join';
    join.append(this.titleEl);
    this.codeEl.className = 'code';
    this.urlEl.className = 'url';
    this.watchEl.className = 'watch';
    join.append(this.qr, this.codeEl, this.urlEl, this.watchEl, this.keysEl);
    const right = document.createElement('div');
    this.slotsEl.className = 'slots';
    this.startEl.className = 'start';
    this.settingsEl.className = 'settings';
    this.settingsEl.addEventListener('click', (e) => this.onSettingsClick(e));
    this.settingsEl.addEventListener('input', (e) => this.onSlider(e));
    this.linkEl.className = 'linkbar';
    this.linkEl.addEventListener('click', () => this.onLinkCard());
    right.append(this.slotsEl, this.linkEl, this.settingsEl, this.startEl);
    this.renderSettings();
    this.crewEl.className = 'crew';
    this.crewEl.addEventListener('click', (e) => this.onCrewClick(e));
    this.fileInput.addEventListener('change', () => {
      const f = this.fileInput.files?.[0];
      this.fileInput.value = '';
      if (f) void f.text().then((s) => this.onProfileImport(s));
    });
    // Мова (2-13): кругла кнопка в лівому куті лобі — дзеркально до «≡» і «?»; назва іншої мови.
    this.langEl.className = 'langbtn';
    this.langEl.addEventListener('click', () => {
      const l = this.langEl.dataset.lang;
      if (isLang(l)) this.onLangPick(l);
    });
    this.keysEl.className = 'keys';
    this.root.append(join, right, this.crewEl, this.langEl);
    document.body.appendChild(this.root);
    this.relabel();
    onLang(() => this.relabel());
  }

  private readonly titleEl = document.createElement('div');
  private readonly langEl = document.createElement('button');
  private readonly keysEl = document.createElement('div');
  private roomError: string | null = null;
  /** Вибір мови в налаштуваннях (2-13). */
  onLangPick: (lang: Lang) => void = () => {};

  /** Написи, складені один раз, — чинною мовою (після зміни мови). */
  private relabel(): void {
    this.titleEl.innerHTML = `<div class="title">${t.title}</div><div class="sub">${t.scanToJoin}</div>`;
    this.linkEl.textContent = t.linkBanner;
    this.keysEl.textContent = t.lobbyKeys;
    const other = LANGS.find((l) => l !== lang())!;
    this.langEl.dataset.lang = other;
    this.langEl.lang = other;
    this.langEl.textContent = `🌐 ${t.langShort[other]}`;
    this.langEl.title = `${t.langLabel}: ${t.langName[other]}`;
    this.langEl.setAttribute('aria-label', t.langName[other]!);
    if (this.roomError !== null) this.urlEl.textContent = this.roomError || t.connectingServer;
    this.slotsHtml = '';
    this.renderSettings();
    this.renderWatch();
    if (this.lastProgress) this.setProgress(this.lastProgress.p, this.lastProgress.day);
  }

  /** Повідомлення про збереження над панеллю «Екіпаж»; '' — прибрати. */
  private notice = '';
  /** Збереження профілю у файл, відновлення з файлу, стирання (пункт 1.1-03). */
  onProfileExport: () => void = () => {};
  onProfileImport: (text: string) => void = () => {};
  onProfileErase: () => void = () => {};
  /** Меню «Станція» (пункт 2-07). */
  onStation: () => void = () => {};
  private readonly fileInput = Object.assign(document.createElement('input'), {
    type: 'file',
    accept: '.json,application/json',
  });
  private lastProgress: { p: Progress; day: number } | null = null;

  setNotice(text: string): void {
    this.notice = text;
    if (this.lastProgress) this.setProgress(this.lastProgress.p, this.lastProgress.day);
  }

  private onCrewClick(e: Event): void {
    const a = (e.target as HTMLElement).closest('button')?.dataset.prof;
    if (a === 'export') this.onProfileExport();
    else if (a === 'import') this.fileInput.click();
    else if (a === 'erase') this.onProfileErase();
    else if (a === 'station') this.onStation();
  }

  /** Панель «Екіпаж»: контракт дня й серія, рекорди, досягнення (DECISIONS.md, п. 48). */
  setProgress(p: Progress, day: number): void {
    this.lastProgress = { p, day };
    this.beaten = new Set(Object.keys(p.records.mapWins).filter((m) => p.records.mapWins[m]! > 0));
    this.openThreat = { ...p.threat };
    this.clampThreat();
    this.renderSettings();
    const c = contractOf(day);
    const done = p.contractDay === day;
    const days = p.contracts.daysPlayed;
    const lvl = crewLevel(p.crew.xp).level;
    const r = p.records;
    const mm = (sec: number) =>
      sec ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : '—';
    const got = ACHIEVEMENTS.filter((a) => p.achievements[a.id] !== undefined).length;
    const chips = ACHIEVEMENTS.map((a) => {
      const [name, desc] = t.achievement[a.id] ?? [a.id, ''];
      const on = p.achievements[a.id] !== undefined;
      return `<i class="${on ? 'on' : ''}" title="${desc}">${on ? '' : '🔒 '}${name}</i>`;
    }).join('');
    this.crewEl.innerHTML = `${this.notice ? `<div class="note">${this.notice}</div>` : ''}<h3>${t.crew} · ${t.crewLevel(lvl)}</h3>
      <div class="ct ${done ? 'done' : ''}"><span>${t.contract}${done ? ` · ${t.contractDone}` : ''}${days ? ` · ${t.daysPlayed(days)}` : ''}</span><b>${t.contractText[c.id] ?? c.id}</b></div>
      <div class="rec">
        <span>${t.recMatches}</span><b>${r.matches}</b>
        <span>${t.recWins}</span><b>${r.wins}</b>
        <span>${t.recBestWave}</span><b>${r.bestWave || '—'}</b>
        <span>${t.recFastest}</span><b>${mm(r.fastestWin)}</b>
        <span>${t.recBestKills}</span><b>${r.bestKills || '—'}</b>
        ${r.endlessBest ? `<span>${t.recEndless}</span><b>${r.endlessBest}</b>` : ''}
      </div>
      ${
        p.board.length
          ? `<h3>${t.boardTitle}</h3><div class="board">${p.board
              .map(
                (b, i) =>
                  `<div>${t.boardRow(i + 1, b.wave, b.players, t.mapName[b.map] ?? b.map)}</div>`,
              )
              .join('')}</div>`
          : ''
      }
      <h3>${t.achievementsOf(got, ACHIEVEMENTS.length)}</h3>
      <div class="ach">${chips}</div>
      <h3>${t.masteryOf(starCount(p), MASTERY.total)}</h3>
      ${masteryGrid(p)}
      <div class="prof"><button data-prof="station">${t.stationOpen}</button><button data-prof="export">${t.profileExport}</button><button data-prof="import">${t.profileImport}</button><button data-prof="erase">${t.profileErase}</button></div>`;
  }

  setRoom(query: string, code: string | null, controllerUrl: string, error = ''): void {
    if (!code) {
      this.roomError = error;
      this.codeEl.textContent = '····';
      this.urlEl.textContent = error || t.connectingServer;
      return;
    }
    this.roomError = null;
    const url = `${controllerUrl}${query}`;
    this.codeEl.textContent = code;
    this.urlEl.textContent = url;
    void QRCode.toCanvas(this.qr, url, {
      width: 220,
      margin: 0,
      color: { dark: '#0b1020', light: '#ffffff' },
    });
  }

  /** Адреса другого екрана для іншого місця (п. 98); порожньо — кімнати ще немає. */
  setWatch(url: string): void {
    this.watchUrl = url;
    this.renderWatch();
  }

  /** Скільки других екранів під'єднано (пункт 1.1-19): господар бачить, хто ще дивиться. */
  setMirrors(n: number): void {
    if (n === this.mirrors) return;
    this.mirrors = n;
    this.renderWatch();
  }

  private watchUrl = '';
  private mirrors = 0;

  private renderWatch(): void {
    const url = this.watchUrl;
    this.watchEl.innerHTML = url
      ? `${t.watchHint} <b>${url}</b>${this.mirrors ? ` · ${t.watchCount(this.mirrors)}` : ''}`
      : '';
  }

  /** Звіт про зв'язок телефонів для плашки й картки (пункт 1.1-16). */
  linkReport(): LinkReport {
    const links: LinkInput[] = [];
    this.lobby.slots.forEach((s, i) => {
      if (s && s.kind === 'phone' && s.link)
        links.push({ slot: i, relay: s.link.relay, rtt: s.rtt });
    });
    return linkReport(links, IS_MAC);
  }

  render(countdown: number | null): void {
    const parts: string[] = [];
    for (let i = 0; i < 4; i++) {
      const s = this.lobby.slots[i];
      if (!s) {
        parts.push(
          `<div class="slot"><div class="n">P${i + 1}</div><div class="s">${t.slotFree}</div></div>`,
        );
        continue;
      }
      const color = s.classId ? hexCss(classColor(s.classId)) : '#888';
      const kind =
        s.kind === 'phone'
          ? '📱'
          : s.kind === 'keyboard'
            ? '⌨'
            : s.kind === 'gamepad'
              ? '🎮'
              : '🤖';
      const conn =
        s.kind === 'phone' && !s.link ? t.slotLost : s.ready ? t.slotReady : t.slotChoosing;
      const ping =
        s.kind === 'phone' && !Number.isNaN(s.rtt) ? ` · ${Math.round(s.rtt)} ${t.unitMs}` : '';
      // Шлях словами (пункт 1.1-16): «напряму» чи «через інтернет», без жаргону.
      const word = s.kind === 'phone' && s.link ? t.linkPath[linkPath(s.link.relay)] : '';
      const relay = word ? ` · ${word}` : '';
      const grade = s.kind === 'phone' && s.link ? gradeRtt(s.rtt) : 'good';
      const slow = grade === 'lag' || grade === 'bad' ? `<div class="w">⚠ ${t.slotSlow}</div>` : '';
      parts.push(
        `<div class="slot on" style="border-color:${color}">${s.classId ? `<img class="pt" src="${assetUrl(`classes/${s.classId}.webp`)}" alt="">` : ''}<div class="tx"><div class="n">P${i + 1} ${kind}</div><div class="c" style="color:${color}">${s.classId ? t.className[s.classId] : '—'}</div><div class="s">${conn}${ping}${relay}</div>${slow}</div></div>`,
      );
    }
    this.linkEl.classList.toggle('on', this.linkReport().banner);
    // Перемальовуємо лише зміни: інакше портрети блимали б щоразу (рендер — кожні 200 мс).
    const html = parts.join('');
    if (html !== this.slotsHtml) {
      this.slotsHtml = html;
      this.slotsEl.innerHTML = html;
    }
    this.startEl.textContent =
      countdown !== null
        ? t.startingIn(Math.ceil(countdown))
        : this.lobby.canStart()
          ? t.pressStart
          : this.lobby.slots.some((s) => s)
            ? t.waitingReady
            : '';
  }

  /** Клавіатура й геймпад: D або X — наступна складність (пресети, далі відкриті рівні загрози). */
  cyclePreset(): void {
    const s = this.settings;
    const d = difficultyCycle(
      { preset: s.preset, threat: s.threat ?? 0 },
      this.openThreat[s.map ?? 'station'] ?? 0,
    );
    s.preset = d.preset;
    s.threat = d.threat;
    s.custom = null;
    this.commit();
  }

  /** Найвищий відкритий рівень загрози на обраній карті (P-02). */
  private openOn(): number {
    return this.openThreat[this.settings.map ?? 'station'] ?? 0;
  }

  /** Обраний рівень не вищий за відкритий на цій карті. */
  private clampThreat(): void {
    const s = this.settings;
    s.threat = Math.max(0, Math.min(s.threat ?? 0, this.openOn()));
    if (s.threat > 0) {
      s.preset = 'normal';
      s.custom = null;
    }
  }

  stepWaves(d: number): void {
    this.settings.waves = Math.min(
      WAVES_RANGE.max,
      Math.max(WAVES_RANGE.min, this.settings.waves + d),
    );
    this.commit();
  }

  private audio: { music: boolean; sfx: boolean; voice: boolean } = {
    music: true,
    sfx: true,
    voice: true,
  };
  /** Клік по перемикачу звуку в лобі. */
  onAudioToggle: (what: 'music' | 'sfx' | 'voice') => void = () => {};

  setAudio(a: { music: boolean; sfx: boolean; voice: boolean }): void {
    this.audio = { ...a };
    this.renderSettings();
  }

  private a11y: A11yPrefs = { subtitles: true, calmFlash: false, calmShake: false };
  /** Перемикачі доступності (пункт 1.1-14). */
  onA11yToggle: (what: A11yKey) => void = () => {};

  setA11y(a: A11yPrefs): void {
    this.a11y = { ...a };
    this.renderSettings();
  }

  private logUpload = true;
  /** Перемикач «Надсилати розробникові» й посилання «Що в журналі?» (пункт 1.1-02). */
  onLogToggle: () => void = () => {};
  onLogAbout: () => void = () => {};

  setLogUpload(on: boolean): void {
    this.logUpload = on;
    this.renderSettings();
  }

  /** Налаштування змінились (зокрема карта — екран перебудовує арену). */
  onSettingsChange: (s: SessionSettings) => void = () => {};

  private commit(): void {
    saveSettings(this.settings);
    this.renderSettings();
    this.onSettingsChange(this.settings);
  }

  /** Карти, на яких екіпаж уже здолав Ядро, — зірочка на кнопці. */
  private beaten = new Set<string>();
  private openThreat: Record<string, number> = {};

  /** Наступна карта по колу (клавіша M). */
  cycleMap(): void {
    const i = MAP_ORDER.indexOf(this.settings.map ?? 'station');
    this.settings.map = MAP_ORDER[(i + 1) % MAP_ORDER.length];
    this.commit();
  }

  private onSettingsClick(e: Event): void {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    if (b.dataset.a11y) {
      this.onA11yToggle(b.dataset.a11y as A11yKey);
    } else if (b.dataset.audio) {
      this.onAudioToggle(b.dataset.audio as 'music' | 'sfx' | 'voice');
    } else if (b.dataset.log === 'upload') {
      this.onLogToggle();
    } else if (b.dataset.log === 'about') {
      this.onLogAbout();
    } else if (b.dataset.map) {
      this.settings.map = b.dataset.map as MapId;
      this.clampThreat();
      this.commit();
    } else if (b.dataset.threat) {
      this.settings.threat = (this.settings.threat ?? 0) + Number(b.dataset.threat);
      this.clampThreat();
      this.commit();
    } else if (b.dataset.preset) {
      if (this.settings.threat) return;
      this.settings.preset = b.dataset.preset as PresetId;
      this.settings.custom = null;
      this.commit();
    } else if (b.dataset.mod) {
      const m = b.dataset.mod as ModifierId;
      const cur = new Set(this.settings.modifiers ?? []);
      if (cur.has(m)) cur.delete(m);
      else cur.add(m);
      this.settings.modifiers = MODIFIERS.filter((x) => cur.has(x));
      this.commit();
    } else if (b.dataset.endless) {
      this.settings.endless = !this.settings.endless;
      this.commit();
    } else if (b.dataset.rule === 'weather' || b.dataset.rule === 'events') {
      const k = b.dataset.rule;
      this.settings[k] = this.settings[k] === false;
      this.commit();
    } else if (b.dataset.waves) this.stepWaves(Number(b.dataset.waves));
    else if (b.dataset.adv) {
      this.settingsEl.classList.toggle('open');
    } else if (b.dataset.reset) {
      this.settings.custom = null;
      this.commit();
    }
  }

  private onSlider(e: Event): void {
    const el = e.target as HTMLInputElement;
    const k = el.dataset.mod as (typeof CUSTOM_MODS)[number] | undefined;
    if (!k) return;
    this.settings.custom = { ...(this.settings.custom ?? {}), [k]: Number(el.value) };
    saveSettings(this.settings);
    const val = el.parentElement?.querySelector('.val');
    if (val) val.textContent = `×${Number(el.value).toFixed(2)}`;
    const p = this.settingsEl.querySelector('.preset-note');
    if (p) p.textContent = t.customized;
  }

  private renderSettings(): void {
    const s = this.settings;
    const base = PRESETS[s.preset];
    const threat = s.threat ?? 0;
    const lock = threat > 0 ? ` disabled title="${t.threatLocksPreset}"` : '';
    const presets = PRESET_ORDER.map(
      (p) =>
        `<button data-preset="${p}" class="${p === s.preset && !threat ? 'on' : ''}"${lock}>${t.preset[p]}</button>`,
    ).join('');
    const open = this.openOn();
    const threatRow = open
      ? `<div class="row"><span class="lbl">${t.threatLabel}</span><button data-threat="-1">−</button><span class="val">${threat || t.threatOff}</span><button data-threat="1">+</button><span style="opacity:.6;margin-left:auto">${threat ? t.threatLocksPreset : ''}</span></div>`
      : '';
    const sliders = CUSTOM_MODS.map((k) => {
      const v = s.custom?.[k] ?? base[k];
      return `<div class="row"><span class="lbl">${t.modName[k]}</span><input type="range" min="${MOD_RANGE.min}" max="${MOD_RANGE.max}" step="0.05" value="${v}" data-mod="${k}"><span class="val">×${v.toFixed(2)}</span></div>`;
    }).join('');
    const advOpen = this.settingsEl.classList.contains('open');
    const maps = MAP_ORDER.map((m) => {
      // Пройдений рівень загрози — на один нижчий за відкритий (R187); рамка — мідь і золото.
      const passed = Math.max(0, (this.openThreat[m] ?? 0) - 1);
      const frame =
        passed >= THREAT_FRAMES.gold ? ' gold' : passed >= THREAT_FRAMES.copper ? ' copper' : '';
      const title = passed ? t.threatPassed(passed) : this.beaten.has(m) ? t.mapBeaten : '';
      const mark = passed ? ` ★${passed}` : this.beaten.has(m) ? ' ★' : '';
      return `<button data-map="${m}" class="${m === (s.map ?? 'station') ? 'on' : ''}${frame}"${title ? ` title="${title}"` : ''}>${t.mapName[m]}${mark}</button>`;
    }).join('');
    const active = new Set(s.modifiers ?? []);
    const mods =
      MODIFIERS.map(
        (m) =>
          `<button data-mod="${m}" class="${active.has(m) ? 'on' : ''}" title="${t.modDesc[m]}">${t.modName2[m]}</button>`,
      ).join('') +
      `<button data-rule="weather" class="${s.weather !== false ? 'on' : ''}" title="${t.weatherDesc}">${t.weatherRule}</button>` +
      `<button data-rule="events" class="${s.events !== false ? 'on' : ''}" title="${t.eventsDesc}">${t.eventsRule}</button>` +
      `<button data-endless="1" class="${s.endless ? 'on' : ''}" title="${t.endlessDesc}" style="margin-left:auto">∞ ${t.endless}</button>`;
    const audio = (['music', 'sfx', 'voice'] as const)
      .map(
        (k) =>
          `<button data-audio="${k}" class="${this.audio[k] ? 'on' : ''}">${this.audio[k] ? '' : '🔇 '}${t.audioName[k]}</button>`,
      )
      .join('');
    const a11y = (['subtitles', 'calmFlash', 'calmShake'] as const)
      .map(
        (k) =>
          `<button data-a11y="${k}" class="${this.a11y[k] ? 'on' : ''}" aria-pressed="${this.a11y[k]}">${t.a11yName[k]}</button>`,
      )
      .join('');
    this.settingsEl.innerHTML = `<div class="row"><span class="lbl">${t.mapLabel}</span>${maps}</div>
<div class="row"><span class="lbl">${t.soundLabel}</span>${audio}</div>
<div class="row"><span class="lbl">${t.a11yLabel}</span>${a11y}</div>
<div class="row"><span class="lbl">${t.logLabel}</span><button data-log="upload" class="${this.logUpload ? 'on' : ''}" aria-pressed="${this.logUpload}">${this.logUpload ? '' : '🔇 '}${t.logUpload}</button><button data-log="about">${t.logAbout}</button></div>
<div class="row wrap"><span class="lbl">${t.modsLabel}</span><div class="grp">${mods}</div></div>
${threatRow}<div class="row"><span class="lbl">${t.difficulty}</span>${presets}<span class="preset-note" style="opacity:.6;margin-left:auto">${s.custom ? t.customized : ''}</span></div>
<div class="row"><span class="lbl">${t.wavesLabel}</span><button data-waves="-1">−</button><span class="val">${s.waves}</span><button data-waves="1">+</button><button data-adv="1" style="margin-left:auto">${t.advanced}</button></div>
<div class="adv">${threat ? '' : sliders}<div class="row"><button data-reset="1">${t.resetCustom}</button></div></div>`;
    this.settingsEl.classList.toggle('open', advOpen);
  }

  show(on: boolean): void {
    this.root.style.display = on ? 'flex' : 'none';
  }
}
