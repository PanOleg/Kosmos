import * as THREE from 'three';
import {
  TICKS_PER_SEC,
  UPGRADES,
  REVIVE,
  abilityReadiness,
  shopOpen,
  upgradePrice,
  wavePreview,
  wholeParts,
  medkitHeal,
  moduleDef,
  rerollPrice,
  BUY_REROLL,
  type Game,
  type Player,
} from '@horizon/sim';
import { MODULE_ICON } from './moduleIcons';
import { classSignSvg, type DroppedInfo, type PauseInfo } from '@horizon/sim/protocol';
import { classColor, hexCss } from '../render/palette';
import { toX, toZ } from '../render/coords';
import { onLang, t } from './i18n';

/** Розмір макета, під який намальовано HUD: одиниця `--u` = 1px саме на 1280×720. */
const BASE_W = 1280;
const BASE_H = 720;

/**
 * Масштаб інтерфейсу для вікна w×h — те саме, що CSS-змінна `--u` в index.html:
 * 1080p ≈ ×1.5, 4K ≈ ×3; у малому вікні не падає нижче 0.8, щоб текст лишався читабельним.
 */
export function uiScale(w: number, h: number): number {
  return Math.min(4, Math.max(0.8, Math.min(w / BASE_W, h / BASE_H)));
}

/**
 * Де на краю екрана малювати стрілку до цілі поза кадром. nx, ny — координати цілі в NDC
 * (−1..1, y вгору), behind — ціль за площиною камери. Повертає null, якщо ціль у кадрі;
 * інакше точку в пікселях (з відступом margin від країв) і кут стрілки (0 = вгору, за годинниковою).
 */
export function edgeMarker(
  nx: number,
  ny: number,
  behind: boolean,
  w: number,
  h: number,
  margin: number,
): { x: number; y: number; angle: number } | null {
  if (!behind && Math.abs(nx) <= 1 && Math.abs(ny) <= 1) return null;
  let sx = behind ? -nx : nx;
  let sy = behind ? -ny : ny;
  const m = Math.max(Math.abs(sx), Math.abs(sy)) || 1;
  sx /= m;
  sy /= m;
  return {
    x: Math.min(w - margin, Math.max(margin, ((sx + 1) / 2) * w)),
    y: Math.min(h - margin, Math.max(margin, ((1 - sy) / 2) * h)),
    angle: Math.atan2(sx, sy),
  };
}

// Розміри нижче записані в одиницях макета: «14u» = 14px на 1280×720 і росте разом з вікном
// (на телевізорі 1080p — 21px, на 4K — 42px). Перед вставкою «u» розгортається в calc(n * var(--u)).
const css = `
.hud { position: fixed; inset: 0; pointer-events: none; font-family: 'Inter', system-ui, sans-serif; color: #e8ecf4; z-index: 6;
  font-size: 22u; }
.hud-top { position: absolute; top: 0; left: 50%; transform: translateX(-50%); box-sizing: border-box; width: 360u; text-align: center;
  padding: 8u 16u 6u; background: linear-gradient(rgba(10,12,18,.88), rgba(10,12,18,.7)); border: 1px solid rgba(255,255,255,.12);
  border-top: none; border-radius: 0 0 12u 12u; letter-spacing: .08em; }
.hud-top .wv { font-size: 22u; font-weight: 700; text-transform: uppercase; opacity: .9; }
.hud-top .pb { height: 6u; margin: 6u 0 4u; background: rgba(255,255,255,.12); border-radius: 3u; overflow: hidden; }
.hud-top .pb > i { display: block; height: 100%; background: #e8323a; box-shadow: 0 0 8u #e8323a; transition: width .2s; }
.hud-top .boss { margin: 4u 0 2u; font-size: 22u; font-weight: 800; letter-spacing: .2em; color: #ffcc40; }
.hud-top .boss .ph { font-size: 22u; letter-spacing: .18em; text-transform: uppercase; }
.hud-top .boss .pb { height: 9u; border: 1px solid rgba(255,204,64,.5); }
.hud-top .boss .pb > i { background: linear-gradient(90deg, #ffb020, #ffdc60); box-shadow: 0 0 10u #ffb020; }
.hud-top .big { font-size: 30u; font-weight: 800; font-variant-numeric: tabular-nums; line-height: 1.1; }
.hud-top .nx { font-size: 22u; opacity: .85; margin-top: 3u; line-height: 1.35; letter-spacing: .04em; }
.hud-top .nx b { color: #ffcc40; font-weight: 700; }
.hud-top .big small { font-size: 22u; font-weight: 600; opacity: .65; margin-left: 6u; letter-spacing: .06em; }
.hud-card { position: absolute; box-sizing: border-box; width: 300u; padding: 8u 10u 8u 66u; min-height: 64u; background: rgba(8,10,16,.72);
  border-radius: 10u; border-left: 4u solid; font-size: 22u; }
.hud-card .pt { position: absolute; left: 8u; top: 8u; width: 48u; height: 48u; border-radius: 8u; background: rgba(255,255,255,.06); }
.hud-card .row { display: flex; justify-content: space-between; align-items: center; gap: 6u; white-space: nowrap; }
.hud-card .cls { font-weight: 700; letter-spacing: .03em; text-transform: uppercase; }
.hud-card .parts { color: #9ff4ff; font-weight: 700; font-variant-numeric: tabular-nums; display: inline-block; }
.hud-card .parts.pop { animation: hudpop .25s ease-out; }
.hud-card.low { animation: hudlow .7s ease-in-out infinite; }
@keyframes hudlow { 50% { background: rgba(150,16,24,.8); box-shadow: 0 0 18u rgba(255,40,40,.55); } }
@keyframes hudpop { 0% { transform: scale(1.6); } 100% { transform: scale(1); } }
.bar { height: 8u; background: rgba(255,255,255,.12); border-radius: 4u; overflow: hidden; margin-top: 6u; }
.bar > i { display: block; height: 100%; transition: width .12s; }
.hud-card .ab { height: 4u; margin-top: 4u; background: rgba(255,255,255,.08); border-radius: 2u; overflow: hidden; }
.hud-card .ab > i { display: block; height: 100%; opacity: .55; }
.hud-card .ab.ready > i { opacity: 1; animation: abpulse 1s ease-in-out infinite; }
@keyframes abpulse { 50% { opacity: .5; } }
/* Низ екрана — одна колонка: панель покращень завжди стоїть НАД рядом нижніх карток (P3, P4),
   тож вони не перекриваються за жодного розміру вікна. Без нижніх карток панель сідає на край. */
.hud-bottom { position: absolute; left: 14u; right: 14u; bottom: 14u; display: flex; flex-direction: column; align-items: center; gap: 10u; }
.hud-brow { align-self: stretch; display: flex; justify-content: space-between; align-items: flex-end; gap: 14u; }
.hud-brow .hud-card { position: relative; flex: none; }
.hud-brow .hud-card.r { margin-left: auto; }
.shop { box-sizing: border-box; max-width: 100%; display: none; gap: 8u; padding: 10u 14u 8u;
  background: rgba(8,10,16,.86); border: 1px solid rgba(255,255,255,.12); border-radius: 12u; }
.shop.on { display: flex; flex-direction: column; }
.shop .ttl { font-size: 22u; letter-spacing: .14em; text-transform: uppercase; opacity: .8; text-align: center; }
.shop .cols { display: flex; gap: 12u; }
.shop .col { box-sizing: border-box; width: 270u; flex: 0 1 auto; min-width: 0; padding: 8u 10u; border-radius: 8u; background: rgba(255,255,255,.05);
  border-top: 3u solid; font-size: 22u; display: grid; gap: 4u; align-content: start; }
.shop .col.flash { animation: shopflash .5s ease-out; }
@keyframes shopflash { 0% { background: rgba(255,255,255,.35); } 100% { background: rgba(255,255,255,.05); } }
.shop .nm { display: flex; justify-content: space-between; gap: 6u; font-weight: 700; white-space: nowrap; }
.shop .ln { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 6u; align-items: center; opacity: .9; white-space: nowrap; }
.shop .ln > span:first-child { overflow: hidden; text-overflow: ellipsis; }
/* Лікування: зелений рядок із поточним здоров'ям; підсвічений, коли гравець поранений. */
.shop .ln.heal { color: #8ff0a4; margin: 3u -6u 0; padding: 2u 6u; border-radius: 6u; }
.shop .ln.heal { grid-template-columns: minmax(0, 1fr) auto; }
.shop .ln.heal > span:first-child { grid-column: 1 / -1; }
.shop .ln.heal .hpv { opacity: .9; }
.shop .ln.heal.want { background: rgba(63,212,90,.2); opacity: 1; box-shadow: inset 0 0 0 1px rgba(63,212,90,.55); }
.shop .pp { display: inline-flex; gap: 3u; }
.shop .pp i { box-sizing: border-box; width: 9u; height: 9u; border-radius: 2u; border: 1.5u solid currentColor; }
.shop .pp i.on { background: currentColor; }
.shop .pr { font-variant-numeric: tabular-nums; color: #9ff4ff; min-width: 34u; text-align: right; }
.shop .sh { font-size: 22u; opacity: .55; text-align: center; }
.hud-card .st { font-size: 22u; font-weight: 800; letter-spacing: .1em; color: #ff6a5a; margin-top: 3u; min-height: 0; }
.hud-card .st:empty { display: none; }
.hud-card .md { display: flex; gap: 4u; font-size: 22u; margin-top: 3u; }
.hud-card .md:empty { display: none; }
.shop .mc { display: grid; grid-template-columns: 30u minmax(0, 1fr); gap: 0 6u; align-items: center; margin: 2u -6u 0; padding: 3u 6u; border-radius: 6u; background: rgba(255,255,255,.04); }
.shop .mc .ic { grid-row: span 2; font-size: 26u; text-align: center; }
.shop .mc b { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.shop .mc small { font-size: 18u; opacity: .75; line-height: 1.15; }
.shop .mc.rare { box-shadow: inset 0 0 0 1px rgba(255,210,90,.7); }
.shop .mc.rare b::after { content: ' ★'; color: #ffd25a; }
.shop .mt { font-size: 20u; letter-spacing: .08em; text-transform: uppercase; opacity: .75; }
/* Мітки над персонажами стоять у (0,0) і їздять через transform: без перерахунку розкладки щокадру. */
.downmark, .pingmark, .over, .arrow, .pmark { position: absolute; left: 0; top: 0; will-change: transform; pointer-events: none; }
.downmark { text-align: center; }
.downmark b { display: block; font-size: 22u; font-weight: 800; color: #ff5a4a; text-shadow: 0 0 8u rgba(255,40,20,.8); animation: downpulse .8s ease-in-out infinite; }
.downmark span { display: block; width: 56u; height: 5u; margin: 3u auto 0; background: rgba(0,0,0,.6); border-radius: 3u; overflow: hidden; }
.downmark i { display: block; height: 100%; width: 0; background: #6aff8a; }
.downmark.rescuing b { color: #6aff8a; text-shadow: 0 0 8u rgba(60,255,120,.8); animation: none; }
@keyframes downpulse { 50% { opacity: .5; } }
.pingmark { display: none; }
.pingmark b { display: block; padding: 4u 12u; border-radius: 99u; font-size: 22u; font-weight: 800; white-space: nowrap;
  letter-spacing: .08em; color: #0a0c12; background: var(--c, #fff); box-shadow: 0 0 18u var(--c, #fff); animation: pingpulse .5s ease-in-out infinite; }
@keyframes pingpulse { 50% { transform: scale(1.18); } }
.over { width: 46u; }
.over .hpb { height: 5u; background: rgba(0,0,0,.55); border-radius: 3u; overflow: hidden; }
.over .hpb > i { display: block; height: 100%; }
/* Знак-форма класу над героєм (пункт 1.1-12): темний обвід — видно й на світлих картах. */
.over .sg { position: absolute; left: 50%; bottom: 100%; transform: translateX(-50%); margin-bottom: 4u; font-size: 24u; line-height: 0;
  filter: drop-shadow(0 0 2u #000) drop-shadow(0 0 1u #000); }
.hud-card .cls .sign, .pmark .sign { vertical-align: -.12em; margin-right: .2em; }
.announce { font-family: 'Exo 2', 'Inter', system-ui, sans-serif; position: absolute; top: 22%; left: 0; right: 0; text-align: center; font-size: 46u; font-weight: 800; letter-spacing: .12em;
  text-transform: uppercase; color: #ffaa22; text-shadow: 0 0 24u rgba(255,90,20,.6); opacity: 0; transition: opacity .25s; }
.announce small { display: block; font-size: 22u; letter-spacing: .1em; color: #e8ecf4; opacity: .85; margin-top: 6u; }
.arrow { width: 0; height: 0; border-left: 7u solid transparent; border-right: 7u solid transparent; border-bottom: 14u solid #ff2a3a;
  margin: -7u 0 0 -7u; opacity: .85; filter: drop-shadow(0 0 4u rgba(255,80,20,.8)); }
/* Гравець поза кадром: кружок «P2» кольору класу на краю екрана зі стрілкою в його бік; упалий — пульсує. */
.pmark { width: 44u; height: 44u; margin: -22u 0 0 -22u; display: none; z-index: 2; }
.pmark b { position: absolute; inset: 0; box-sizing: border-box; display: flex; align-items: center; justify-content: center; border-radius: 50%;
  background: rgba(8,10,16,.88); border: 3u solid var(--c, #fff); color: var(--c, #fff); font-size: 22u; font-weight: 800;
  box-shadow: 0 0 10u var(--c, #fff); }
.pmark i { position: absolute; inset: 0; }
.pmark i::before { content: ''; position: absolute; left: 50%; top: -14u; margin-left: -9u; border-left: 9u solid transparent;
  border-right: 9u solid transparent; border-bottom: 12u solid var(--c, #fff); }
.pmark.down b { animation: pmarkdown .7s ease-in-out infinite; }
@keyframes pmarkdown { 50% { transform: scale(1.22); background: rgba(150,16,24,.9); box-shadow: 0 0 20u #ff3a2a; } }
.pause { position: absolute; inset: 0; z-index: 5; display: none; flex-direction: column; align-items: center; justify-content: center;
  background: rgba(6, 9, 18, .84); backdrop-filter: blur(6px); text-align: center; }
.pause.on { display: flex; }
.pause .pt { font-size: 64u; font-weight: 800; letter-spacing: .2em; }
.pause .ps { font-size: 22u; opacity: .85; margin-top: 10u; letter-spacing: .06em; }
.pause .ph { font-size: 22u; opacity: .6; margin-top: 26u; letter-spacing: .06em; }
.pause.count { background: transparent; backdrop-filter: none; }
.pause.count .pt { font-size: 120u; letter-spacing: 0; text-shadow: 0 0 30u rgba(0,0,0,.6); }
.drops { position: absolute; top: 100u; left: 0; right: 0; display: flex; flex-direction: column; align-items: center; gap: 6u; }
.drops div { background: rgba(10, 14, 26, .75); border: 1px solid rgba(255,255,255,.15); border-radius: 8u; padding: 6u 14u;
  font-size: 22u; letter-spacing: .04em; }
.drops b { color: var(--c, #fff); }
.maptip { position: absolute; top: 124u; left: 50%; transform: translateX(-50%); box-sizing: border-box; width: max-content; max-width: min(640u, 92vw);
  text-align: center; background: rgba(10,14,26,.78); border: 1px solid rgba(255,204,64,.45); border-radius: 10u; padding: 8u 16u;
  font-size: 22u; line-height: 1.4; opacity: 0; transition: opacity .6s; }
.maptip.on { opacity: 1; }
.maptip b { color: #ffcc40; margin-right: 6u; }
/* Підказка керування: між нижніми картками, щоб не лягала на них у вузькому вікні. */
.hud-hint { position: absolute; bottom: 14u; left: 328u; right: 328u; text-align: center; font-size: 22u; opacity: .55; transition: opacity 1s; }
`.replace(/(-?\d*\.?\d+)u\b/g, 'calc($1 * var(--u))');

/** Верхні картки (P1, P2) стоять у кутах; нижні (P3, P4) — у рядку .hud-brow під панеллю покращень. */
const TOP_SIDES = ['left', 'right'] as const;
const MAX_ARROWS = 10;
/** Частка здоров'я, нижче якої картка гравця б'є тривогу. */
const LOW_HP = 0.3;
let styleInstalled = false;

interface Card {
  el: HTMLDivElement;
  hp: HTMLElement;
  ab: HTMLElement;
  abWrap: HTMLElement;
  parts: HTMLElement;
  status: HTMLElement;
  lastParts: number;
  /** Узяті модулі під карткою (2-05, R168). */
  mods: HTMLElement;
  modsSig: string;
}

/** DOM-шар поверх канви: оновлюється щокадру, але textContent/innerHTML — лише при зміні. */
/**
 * Назва хвилі мовою екрана: бос карти — своїм ім'ям, бос Станції — з словника, звичайна —
 * «Хвиля N» з номером із конфігу (номер не враховує босів, як і раніше).
 */
export function waveTitle(
  def: { name: string; boss?: string },
  mapId: string,
  upperBoss = false,
): string {
  const byMap = def.boss ? t.enemyNameByMap[mapId]?.[def.boss] : undefined;
  if (byMap) return upperBoss ? byMap.toUpperCase() : byMap;
  if (def.boss && t.bossTitle[def.boss]) return t.bossTitle[def.boss]!;
  const n = /\d+/.exec(def.name);
  return n ? t.waveName(Number(n[0])) : def.name;
}

export class Hud {
  private readonly root = document.createElement('div');
  private readonly top = document.createElement('div');
  private readonly announceEl = document.createElement('div');
  private readonly hint = document.createElement('div');
  private readonly cards: Card[] = [];
  private readonly overs: { el: HTMLDivElement; fill: HTMLElement }[] = [];
  private readonly downs: { el: HTMLDivElement; text: HTMLElement; bar: HTMLElement }[] = [];
  private readonly arrows: HTMLDivElement[] = [];
  private readonly pmarks: { el: HTMLDivElement; arrow: HTMLElement }[] = [];
  private readonly bottom = document.createElement('div');
  private readonly bottomRow = document.createElement('div');
  private announceT = 0;
  private readonly pings: { el: HTMLDivElement; t: number }[] = [];
  private readonly tipEl = document.createElement('div');
  private tips: string[] = [];
  private tipT = 0;
  private readonly shop = document.createElement('div');
  private shopSig = '';
  private readonly pauseEl = document.createElement('div');
  private readonly dropsEl = document.createElement('div');
  private pauseSig = '';
  private readonly v = new THREE.Vector3();
  private lastTop = '';
  private previewFor = -1;
  private preview = '';

  constructor(game: Game) {
    if (!styleInstalled) {
      const style = document.createElement('style');
      style.textContent = css;
      document.head.appendChild(style);
      styleInstalled = true;
    }
    this.root.className = 'hud';
    this.top.className = 'hud-top';
    this.announceEl.className = 'announce';
    this.hint.className = 'hud-hint';
    this.hint.textContent = t.controlsHint;
    onLang(() => (this.hint.textContent = t.controlsHint));
    this.shop.className = 'shop';
    this.pauseEl.className = 'pause';
    this.dropsEl.className = 'drops';
    this.tipEl.className = 'maptip';
    this.bottom.className = 'hud-bottom';
    this.bottomRow.className = 'hud-brow';
    this.bottom.append(this.shop, this.bottomRow);
    this.root.append(
      this.tipEl,
      this.top,
      this.announceEl,
      this.hint,
      this.bottom,
      this.dropsEl,
      this.pauseEl,
    );
    for (const p of game.state.players) {
      const color = hexCss(classColor(p.classId));
      const el = document.createElement('div');
      el.className = 'hud-card';
      el.style.borderColor = color;
      const corner = p.slot % 4;
      const side = TOP_SIDES[corner % 2]!;
      if (corner < 2) {
        el.style[side] = 'calc(14 * var(--u))';
        el.style.top = 'calc(14 * var(--u))';
      } else if (side === 'right') el.classList.add('r');
      el.innerHTML = `${portrait(color)}<div class="row"><span class="cls"><span style="opacity:.6">P${p.slot + 1}</span> <span style="color:${color}">${classSignSvg(p.classId)}${t.className[p.classId]}</span></span><span class="parts">⚙ 0</span></div><div class="bar"><i style="background:${color};width:100%"></i></div><div class="ab"><i style="background:${color}"></i></div><div class="st"></div><div class="md"></div>`;
      (corner < 2 ? this.root : this.bottomRow).appendChild(el);
      this.cards.push({
        el,
        hp: el.querySelector('.bar > i')!,
        ab: el.querySelector('.ab > i')!,
        abWrap: el.querySelector('.ab')!,
        status: el.querySelector('.st')!,
        parts: el.querySelector('.parts')!,
        lastParts: 0,
        mods: el.querySelector('.md')!,
        modsSig: '',
      });
      const over = document.createElement('div');
      over.className = 'over';
      over.innerHTML = `<span class="sg" style="color:${color}">${classSignSvg(p.classId)}</span><div class="hpb"><i style="background:${color}"></i></div>`;
      this.root.appendChild(over);
      this.overs.push({ el: over, fill: over.querySelector('.hpb i')! });
      const ping = document.createElement('div');
      ping.className = 'pingmark';
      ping.style.setProperty('--c', color);
      // Пульсує внутрішній елемент: transform зовнішнього зайнятий позицією.
      ping.innerHTML = `<b>P${p.slot + 1} · ${t.pingHere}</b>`;
      this.root.appendChild(ping);
      this.pings.push({ el: ping, t: 0 });
      const down = document.createElement('div');
      down.className = 'downmark';
      down.innerHTML = '<b></b><span><i></i></span>';
      down.style.display = 'none';
      this.root.appendChild(down);
      this.downs.push({ el: down, text: down.querySelector('b')!, bar: down.querySelector('i')! });
      const pm = document.createElement('div');
      pm.className = 'pmark';
      pm.style.setProperty('--c', color);
      pm.innerHTML = `<i></i><b>${classSignSvg(p.classId)}${p.slot + 1}</b>`;
      this.root.appendChild(pm);
      this.pmarks.push({ el: pm, arrow: pm.querySelector('i')! });
    }
    for (let i = 0; i < MAX_ARROWS; i++) {
      const a = document.createElement('div');
      a.className = 'arrow';
      a.style.display = 'none';
      this.root.appendChild(a);
      this.arrows.push(a);
    }
    document.body.appendChild(this.root);
  }

  /** Гравець щось купив — його колонка в панелі коротко блимає. */
  purchased(slot: number): void {
    const col = this.shop.querySelector<HTMLElement>(`.col[data-slot="${slot}"]`);
    if (!col) return;
    col.classList.remove('flash');
    void col.offsetWidth;
    col.classList.add('flash');
  }

  private renderShop(game: Game): void {
    // Картки модулів показуються й без магазину (модифікатор «Без магазину»).
    const open = shopOpen(game) || game.state.players.some((p) => p.offer.length > 0);
    this.shop.classList.toggle('on', open);
    // Підказка керування внизу заважала б панелі.
    if (open) this.hint.style.opacity = '0';
    if (!open) {
      this.shopSig = '';
      return;
    }
    const s = game.state;
    // Перемальовуємо лише при зміні рівнів, деталей чи секунд.
    const sig =
      s.players
        .map(
          (p) =>
            `${p.upg.weapon}${p.upg.armor}${p.upg.ability}${wholeParts(p)}${p.medkitBought}${Math.ceil(p.hp)}${p.offer.join()}`,
        )
        .join('|') + Math.ceil(s.wave.timer / TICKS_PER_SEC);
    if (sig === this.shopSig) return;
    this.shopSig = sig;
    const pips = (n: number) =>
      `<span class="pp">${[0, 1, 2].map((k) => `<i class="${k < n ? 'on' : ''}"></i>`).join('')}</span>`;
    const price = (v: number | null) => (v === null ? t.priceMax : `⚙${v}`);
    const cols = s.players
      .map((p) => {
        const color = hexCss(classColor(p.classId));
        if (p.offer.length > 0)
          return `<div class="col" data-slot="${p.slot}" style="border-color:${color}"><div class="nm"><span style="color:${color}">P${p.slot + 1} ${t.className[p.classId]}</span><span class="pr">⚙ ${wholeParts(p)}</span></div>${offerHtml(p)}</div>`;
        const rows = (['weapon', 'armor', 'ability'] as const)
          .map(
            (id, i) =>
              `<div class="ln"><span>${i + 1} · ${t.upgradeName[id]}</span>${pips(p.upg[id])}<span class="pr">${price(upgradePrice(p, id, game.config.endless))}</span></div>`,
          )
          .join('');
        return `<div class="col" data-slot="${p.slot}" style="border-color:${color}"><div class="nm"><span style="color:${color}">P${p.slot + 1} ${t.className[p.classId]}</span><span class="pr">⚙ ${wholeParts(p)}</span></div>${rows}<div class="ln heal${!p.medkitBought && p.hp < p.maxHp ? ' want' : ''}"><span>4 · ✚ ${t.medkit}</span><span class="hpv">+${medkitHeal(p)} ❤</span><span class="pr">${p.medkitBought ? '✓' : price(UPGRADES.medkit.price)}</span></div>${s.players.length === 1 ? `<div class="ln"><span>5 · ${t.extraLife}</span><span></span><span class="pr">${p.lifeBought ? '✓' : price(REVIVE.soloLifePrice)}</span></div>` : ''}</div>`;
      })
      .join('');
    const flashing = [...this.shop.querySelectorAll('.col.flash')].map(
      (c) => (c as HTMLElement).dataset.slot,
    );
    const choosing = s.players.some((p) => p.offer.length > 0);
    this.shop.innerHTML = `<div class="ttl">${t.shopTitle(Math.ceil(s.wave.timer / TICKS_PER_SEC))}</div><div class="cols">${cols}</div><div class="sh">${choosing ? t.moduleHint : t.shopHint}</div>`;
    for (const slot of flashing)
      this.shop.querySelector(`.col[data-slot="${slot}"]`)?.classList.add('flash');
  }

  /** Пауза, відлік до продовження й смужки «P2 без зв'язку» (DECISIONS.md, п. 42). */
  setPause(pause: PauseInfo | null, resumeIn: number, dropped: DroppedInfo[], game: Game): void {
    const sig = JSON.stringify([pause, resumeIn, dropped]);
    if (sig === this.pauseSig) return;
    this.pauseSig = sig;
    const name = (slot: number) => {
      const p = game.state.players[slot];
      const c = p ? hexCss(classColor(p.classId)) : '#fff';
      return `<b style="--c:${c}">P${slot + 1}</b>`;
    };
    this.pauseEl.classList.toggle('on', pause !== null || resumeIn > 0);
    this.pauseEl.classList.toggle('count', pause === null && resumeIn > 0);
    if (pause) {
      const sub = pause.waiting.length
        ? t.pauseWaiting(pause.waiting.map(name).join(', '))
        : pause.by >= 0
          ? t.pausedBy(name(pause.by))
          : '';
      this.pauseEl.innerHTML = `<div class="pt">${t.pauseTitle}</div><div class="ps">${sub}</div><div class="ph">${pause.waiting.length ? t.pauseHintBot : t.pauseHint}</div>`;
    } else if (resumeIn > 0) this.pauseEl.innerHTML = `<div class="pt">${resumeIn}</div>`;
    this.dropsEl.innerHTML = dropped
      .map(
        (d) =>
          `<div>${d.botIn > 0 ? t.dropSoon(name(d.slot), d.botIn) : t.dropBot(name(d.slot))}</div>`,
      )
      .join('');
  }

  /** Підказки про особливості карти: по одній, кожна тримається кілька секунд. */
  showTips(tips: string[]): void {
    this.tips = [...tips];
    this.tipT = 0;
  }

  /** «Сюди!» від гравця: мітка над ним на 3 с. */
  ping(slot: number): void {
    const p = this.pings[slot];
    if (p) p.t = 3;
  }

  announce(title: string, sub = '', seconds = 2.2): void {
    this.announceEl.innerHTML = `${title}${sub ? `<small>${sub}</small>` : ''}`;
    this.announceT = seconds;
  }

  /**
   * alpha — частка тіка між останніми двома кроками симуляції: мітки над гравцями беруть ту саму
   * інтерпольовану позицію, що й моделі (render/players.ts), інакше тремтять на 50/120 Гц.
   */
  update(game: Game, camera: THREE.Camera, dt: number, alpha = 1): void {
    const s = game.state;
    const w = s.wave;
    const def = game.config.waves[w.index];
    let topText = '';
    if (def) {
      const left = Math.max(0, w.plannedTotal - w.spawnedTotal) + s.enemiesAlive;
      // Смужка: у паузі — відлік, у бою — частка знищених.
      const prog =
        w.phase === 'pause'
          ? 1 - w.timer / (def.pause * TICKS_PER_SEC)
          : w.plannedTotal > 0
            ? 1 - left / w.plannedTotal
            : 1;
      const big =
        w.phase === 'pause'
          ? `${Math.ceil(w.timer / TICKS_PER_SEC)} ${t.unitSec}<small>${t.untilWave}</small>`
          : `${left}<small>${t.enemiesWord}</small>`;
      // Бос карти має своє ім'я (у лісі — Вовк і Ведмідь).
      const title = waveTitle(def, game.config.map.id, true);
      topText = `<div class="wv">${title}</div><div class="pb"><i style="width:${Math.round(prog * 100)}%"></i></div><div class="big">${big}</div>`;
      // У паузі — хто йде наступною хвилею: можна готуватися й купувати під склад.
      if (w.phase === 'pause') {
        if (this.previewFor !== w.index) {
          this.previewFor = w.index;
          const names = t.enemyNameByMap[game.config.map.id] ?? {};
          this.preview = wavePreview(game, w.index)
            .map((r) => {
              const nm = names[r.type] ?? t.enemyName[r.type] ?? r.type;
              return r.type === 'foreman' || r.type === 'core'
                ? `<b>${nm}</b>`
                : `${nm}\u00a0×${r.count}`; // «×9» не відривається від назви на новий рядок
            })
            .join(' · ');
        }
        topText += `<div class="nx">${t.nextWave}: ${this.preview}</div>`;
      }
      // Міні-бос: окрема жовта смуга здоров'я під лічильником.
      if (def.boss && w.phase === 'active') {
        const b = s.enemies.find((e) => e.alive && e.type === def.boss);
        const phase =
          def.boss === 'core' && s.boss.phase > 0
            ? `<div class="ph">${t.bossPhase(s.boss.phase)}${s.boss.transition > 0 ? ` · ${t.bossShift}` : ''}</div>`
            : '';
        if (b)
          topText += `<div class="boss">${phase}<div class="pb"><i style="width:${Math.ceil((b.hp / b.maxHp) * 100)}%"></i></div></div>`;
      }
    }
    if (topText !== this.lastTop) {
      this.top.innerHTML = topText;
      this.lastTop = topText;
    }

    const W = window.innerWidth;
    const H = window.innerHeight;
    const u = uiScale(W, H);
    // Камеру щойно посунули, а її матриці оновить лише рендер: без цього мітки відстають на кадр.
    camera.updateMatrixWorld();
    const v = this.v;
    /** Точка світу → пікселі екрана; результат лишається у v (z > 1 — за камерою). */
    const project = (x: number, h: number, y: number): string => {
      v.set(toX(x), h, toZ(y)).project(camera);
      return `translate3d(${(((v.x + 1) / 2) * W).toFixed(2)}px,${(((1 - v.y) / 2) * H).toFixed(2)}px,0)`;
    };
    for (const p of s.players) {
      const c = this.cards[p.slot]!;
      c.hp.style.width = `${(p.hp / p.maxHp) * 100}%`;
      // Готовність здібності: заповнюється під час перезарядки, пульсує, коли можна тиснути.
      const ready = abilityReadiness(game, p);
      c.ab.style.width = `${ready * 100}%`;
      c.abWrap.classList.toggle('ready', ready >= 1);
      const parts = Math.floor(p.parts + 1e-6);
      if (parts !== c.lastParts) {
        c.parts.textContent = `⚙ ${parts}`;
        // Перезапуск CSS-анімації: зняти клас, змусити reflow, повернути.
        c.parts.classList.remove('pop');
        void c.parts.offsetWidth;
        c.parts.classList.add('pop');
        c.lastParts = parts;
      }
      const msig = p.mods.join() + p.offer.length;
      if (msig !== c.modsSig) {
        c.modsSig = msig;
        c.mods.innerHTML = p.mods
          .map((id) => `<span title="${t.moduleText[id]?.[0] ?? id}">${MODULE_ICON[id]}</span>`)
          .join('');
      }
      c.el.style.opacity = p.out ? '0.35' : p.down ? '0.6' : '1';
      // Мало здоров'я — картка пульсує червоним: напарники бачать, кого прикрити.
      c.el.classList.toggle('low', !p.down && p.hp < p.maxHp * LOW_HP);
      // Статус у картці: скільки лишилось до вибування або що вибув.
      const status = p.out
        ? t.outUntilWave
        : p.down
          ? t.downFor(Math.ceil(p.bleedT / TICKS_PER_SEC))
          : '';
      if (c.status.textContent !== status) c.status.textContent = status;
      // Позиція між тіками — та сама, що в моделі гравця.
      const ix = p.px + (p.x - p.px) * alpha;
      const iy = p.py + (p.y - p.py) * alpha;
      const o = this.overs[p.slot]!;
      o.el.style.transform = `${project(ix, 2.4, iy)} translate(-50%, 0)`;
      o.fill.style.width = `${(p.hp / p.maxHp) * 100}%`;
      o.el.style.display = p.down ? 'none' : 'block';
      const pg = this.pings[p.slot]!;
      if (pg.t > 0) {
        pg.t -= dt;
        pg.el.style.transform = `${project(ix, 3.3, iy)} translate(-50%, -100%)`;
      }
      pg.el.style.display = pg.t > 0 ? 'block' : 'none';
      // Над упалим: відлік і прогрес підйому, якщо хтось піднімає.
      const dn = this.downs[p.slot]!;
      const showDown = p.down && !p.out;
      dn.el.style.display = showDown ? 'block' : 'none';
      if (showDown) {
        dn.el.style.transform = `${project(ix, 1.6, iy)} translate(-50%, -100%)`;
        const rescuer = s.players.find((q) => q.reviving === p.slot);
        const prog = rescuer ? rescuer.reviveT / (REVIVE.hold * TICKS_PER_SEC) : 0;
        dn.text.textContent = `✚ ${Math.ceil(p.bleedT / TICKS_PER_SEC)}`;
        dn.bar.style.width = `${prog * 100}%`;
        dn.el.classList.toggle('rescuing', !!rescuer);
      }
      // Камера не віддаляється безмежно: хто не вліз у кадр (живий чи впалий) — тому мітка на краю.
      const pm = this.pmarks[p.slot]!;
      project(ix, 1.2, iy);
      const edge = p.out ? null : edgeMarker(v.x, v.y, v.z > 1, W, H, 40 * u);
      pm.el.style.display = edge ? 'block' : 'none';
      if (edge) {
        pm.el.style.transform = `translate3d(${edge.x.toFixed(2)}px,${edge.y.toFixed(2)}px,0)`;
        pm.arrow.style.transform = `rotate(${edge.angle.toFixed(3)}rad)`;
        pm.el.classList.toggle('down', p.down);
      }
    }

    // Стрілки на краях екрана до ворогів поза кадром.
    let n = 0;
    for (const e of s.enemies) {
      if (!e.alive || n >= MAX_ARROWS) continue;
      v.set(toX(e.x), 0.8, toZ(e.y)).project(camera);
      const edge = edgeMarker(v.x, v.y, v.z > 1, W, H, 28 * u);
      if (!edge) continue;
      const a = this.arrows[n++]!;
      a.style.display = 'block';
      a.style.transform = `translate3d(${edge.x.toFixed(1)}px,${edge.y.toFixed(1)}px,0) rotate(${edge.angle.toFixed(3)}rad)`;
    }
    for (let i = n; i < MAX_ARROWS; i++) this.arrows[i]!.style.display = 'none';

    if (this.tipT > 0) {
      this.tipT -= dt;
      if (this.tipT <= 0.6) this.tipEl.classList.remove('on');
    } else if (this.tips.length && s.tick > 3 * TICKS_PER_SEC) {
      this.tipEl.innerHTML = `<b>!</b>${this.tips.shift()!}`;
      this.tipEl.classList.add('on');
      this.tipT = 6;
    }
    if (this.announceT > 0) {
      this.announceT -= dt;
      this.announceEl.style.opacity = this.announceT > 0 ? '1' : '0';
    }
    if (s.tick > 8 * TICKS_PER_SEC) this.hint.style.opacity = '0';
    this.renderShop(game);
  }

  destroy(): void {
    this.root.remove();
  }
}

/** Картки вибору модуля в колонці гравця (R168): значок, назва, опис; рідкісна — із зіркою. */
function offerHtml(p: Player): string {
  const cards = p.offer
    .map((id, i) => {
      const [name, text] = t.moduleText[id] ?? [id, ''];
      const rare = moduleDef(id)?.rare ? ' rare' : '';
      return `<div class="mc${rare}"><span class="ic">${MODULE_ICON[id]}</span><b>${i + 1} · ${name}</b><small>${text}</small></div>`;
    })
    .join('');
  const price = rerollPrice(p);
  const reroll =
    price === null
      ? ''
      : `<div class="ln"><span>${BUY_REROLL} · ${t.moduleReroll}</span><span></span><span class="pr">⚙${price}</span></div>`;
  return `<div class="mt">${t.moduleTitle}</div>${cards}${reroll}`;
}

/** Портрет класу: шолом із візором кольору класу (SVG, як іконки на концепті hud.jpg). */
function portrait(color: string): string {
  return `<svg class="pt" viewBox="0 0 46 46"><rect width="46" height="46" rx="8" fill="rgba(255,255,255,.05)"/>
    <path d="M9 40 Q9 30 23 30 Q37 30 37 40 Z" fill="#2b2f37"/>
    <ellipse cx="23" cy="19" rx="12" ry="12.5" fill="${color}"/>
    <rect x="13" y="16" width="20" height="6" rx="3" fill="#dff6ff" opacity=".9"/>
    <rect x="13" y="16" width="20" height="6" rx="3" fill="${color}" opacity=".35"/></svg>`;
}
