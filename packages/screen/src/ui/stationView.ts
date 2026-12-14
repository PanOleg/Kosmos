import { MASTERY, starCount } from '../meta/ladder';
import type { Progress } from '../meta/progress';
import { FINDS, albumCount } from '../meta/finds';
import { MAP_STAGES, STAGES } from '../meta/stages';
import {
  BESTIARY,
  CREW_REWARDS,
  rewardName,
  DAY_MARKS,
  WEEKLY,
  bestiaryPoints,
  bestiaryTier,
  crewLevel,
  crewStars,
  weeklyValue,
} from '../meta/station';
import { t } from './i18n';

/**
 * Меню «Станція» (пункт 2-07; UX і екрани): рівень екіпажу й нагороди, контракти тижня й
 * зіграні дні, бестіарій і майстерність — поза лобі, щоб лобі лишалось коротким.
 * Відкривається кнопкою в панелі «Екіпаж» або клавішею T; Esc закриває.
 */
const css = `
.station { position: fixed; inset: 0; z-index: 40; display: none; align-items: center; justify-content: center;
  background: rgba(4,6,12,.82); backdrop-filter: blur(calc(6 * var(--u))); font-family: 'Inter', system-ui, sans-serif; color: #e8ecf4; }
.station.on { display: flex; }
.station .box { width: min(calc(1180 * var(--u)), 94vw); max-height: 92vh; overflow: auto; background: rgba(14,18,30,.96);
  border: 1px solid rgba(255,255,255,.14); border-radius: calc(16 * var(--u)); padding: calc(22 * var(--u)) calc(28 * var(--u)); }
.station h2 { margin: 0 0 calc(12 * var(--u)); font-size: calc(26 * var(--u)); letter-spacing: .04em; }
.station h3 { margin: 0 0 calc(6 * var(--u)); font-size: calc(13 * var(--u)); letter-spacing: .12em; text-transform: uppercase; color: #ffcc40; }
.station .cols { display: grid; grid-template-columns: 1fr 1fr; gap: calc(18 * var(--u)) calc(30 * var(--u)); }
.station .lvl { font-size: calc(22 * var(--u)); font-weight: 800; }
.station .bar { height: calc(8 * var(--u)); border-radius: 99px; background: rgba(255,255,255,.1); margin: calc(6 * var(--u)) 0; overflow: hidden; }
.station .bar i { display: block; height: 100%; background: #ffaa22; }
.station .small { font-size: calc(13 * var(--u)); opacity: .7; }
.station ul { margin: calc(4 * var(--u)) 0 0; padding-left: calc(18 * var(--u)); font-size: calc(13 * var(--u)); line-height: 1.5; }
.station .wk { display: grid; grid-template-columns: 1fr auto; gap: calc(2 * var(--u)) calc(10 * var(--u)); font-size: calc(14 * var(--u)); margin-bottom: calc(6 * var(--u)); }
.station .wk.done b { color: #7dffb0; }
.station .wk span { font-size: calc(12 * var(--u)); opacity: .65; grid-column: 1 / -1; }
.station .bst { display: grid; grid-template-columns: auto repeat(4, 1fr); gap: calc(3 * var(--u)) calc(8 * var(--u)); font-size: calc(12 * var(--u)); }
.station .bst b { font-weight: 400; opacity: .55; text-align: center; }
.station .bst span { opacity: .75; }
.station .look { font-size: calc(13 * var(--u)); opacity: .8; margin: calc(-4 * var(--u)) 0 calc(10 * var(--u)); }
.station .alb { display: grid; grid-template-columns: auto 1fr; gap: calc(3 * var(--u)) calc(8 * var(--u)); font-size: calc(12 * var(--u)); }
.station .alb i { font-style: normal; opacity: .4; }
.station .alb i.t3 { opacity: 1; color: #e4f6ff; }
.station .bst i { font-style: normal; text-align: center; opacity: .35; }
.station .bst i.t1 { opacity: .7; } .station .bst i.t2 { opacity: 1; color: #9fd0ff; } .station .bst i.t3 { opacity: 1; color: #ffcc55; }
.station .mst { display: grid; grid-template-columns: auto repeat(4, 1fr); gap: calc(2 * var(--u)) calc(8 * var(--u)); font-size: calc(13 * var(--u)); }
.station .mst b { font-weight: 400; opacity: .55; text-align: center; }
.station .mst i { font-style: normal; text-align: center; opacity: .35; }
.station .mst i.on { opacity: 1; color: #ffcc55; }
.station .foot { margin-top: calc(14 * var(--u)); font-size: calc(13 * var(--u)); opacity: .55; text-align: center; }
`;

const mapShort = (m: string) => (t.mapName[m] ?? m).slice(0, 3);

/** Таблиця майстерності «клас × карта» (R200) і рядок наліпок Малюка (R202). */
export function masteryGrid(p: Progress): string {
  const star = (bits: number, i: number) => (bits & (1 << i) ? '★' : '☆');
  const head = MASTERY.maps.map((m) => `<b>${mapShort(m)}</b>`).join('');
  const rows = MASTERY.classes
    .map((c) => {
      const cells = MASTERY.maps
        .map((m) => {
          const bits = p.mastery[`${c}/${m}`] ?? 0;
          return `<i class="${bits ? 'on' : ''}">${star(bits, 0)}${star(bits, 1)}${star(bits, 2)}</i>`;
        })
        .join('');
      return `<span>${t.className[c] ?? c}</span>${cells}`;
    })
    .join('');
  const kid = MASTERY.maps
    .map((m) => {
      const on = p.kidStickers[m] !== undefined;
      return `<i class="${on ? 'on' : ''}">${on ? '●' : '○'}</i>`;
    })
    .join('');
  return `<div class="mst"><span></span>${head}${rows}<span>${t.className.kid ?? 'kid'}</span>${kid}</div>`;
}

function crewBlock(p: Progress): string {
  const lv = crewLevel(p.crew.xp);
  const got = CREW_REWARDS.filter((r) => r.level <= lv.level);
  const next = CREW_REWARDS.find((r) => r.level > lv.level);
  const stars = crewStars(lv.level);
  const days = p.contracts.daysPlayed;
  const mark = DAY_MARKS.find((d) => d > days);
  return `<div><h3>${t.crewLevel(lv.level)}</h3>
    <div class="bar"><i style="width:${Math.round((100 * lv.into) / lv.need)}%"></i></div>
    <div class="small">${t.crewXp(lv.into, lv.need)}</div>
    ${next ? `<div class="small">${t.crewNext(next.level, rewardName(next))}</div>` : ''}
    ${stars ? `<div class="small">${t.crewStars(stars)}</div>` : ''}
    <div class="small" style="margin-top:calc(6 * var(--u))">${t.daysPlayed(days)}${mark ? ` · ${t.dayMarkNext(mark)}` : ''}</div>
    <h3 style="margin-top:calc(12 * var(--u))">${t.crewRewardsTitle}</h3>
    ${got.length ? `<ul>${got.map((r) => `<li>${rewardName(r)}</li>`).join('')}</ul>` : `<div class="small">${t.crewNone}</div>`}
  </div>`;
}

function weeklyBlock(p: Progress): string {
  const c = p.contracts;
  const row = (id: string, progress: number, done: boolean) => {
    const d = WEEKLY.find((w) => w.id === id);
    if (!d) return '';
    const [name, goal] = t.weeklyName[id] ?? [id, ''];
    return `<div class="wk${done ? ' done' : ''}"><b>${done ? '✓ ' : ''}${name}</b><b>${weeklyValue(d, progress)}/${d.target}</b><span>${goal}</span></div>`;
  };
  const now = c.list.filter((e) => e.week === c.week);
  const old = c.list.filter((e) => e.week !== c.week && !e.done);
  return `<div><h3>${t.weeklyTitle}</h3>
    ${now.map((e) => row(e.id, e.progress, e.done)).join('')}
    ${old.length ? `<div class="small" style="margin:calc(8 * var(--u)) 0 calc(4 * var(--u))">${t.weeklyArchive}</div>${old.map((e) => row(e.id, e.progress, false)).join('')}` : ''}
    ${c.seals.length ? `<div class="small">${t.weeklySeals(c.seals.length)}</div>` : ''}
  </div>`;
}

function bestiaryBlock(p: Progress): string {
  let tiers = 0;
  const head = BESTIARY.maps.map((m) => `<b>${mapShort(m)}</b>`).join('');
  const rows = BESTIARY.order
    .map((type) => {
      const cells = BESTIARY.maps
        .map((m) => {
          const e = p.bestiary[`${m}/${type}`];
          const tier = bestiaryTier(type, e);
          tiers += tier;
          if (!tier) return `<i title="${t.bestiaryLocked}">?</i>`;
          const name = t.enemyNameByMap[m]?.[type] ?? t.enemyName[type] ?? type;
          const th = BESTIARY.tiers[type]!;
          const pts = e ? bestiaryPoints(e) : 0;
          const weak = tier >= 2 && t.bestiaryWeak[type] ? ` · ${t.bestiaryWeak[type]}` : '';
          const next = tier < 3 ? ` · ${pts}/${th[tier]}` : '';
          return `<i class="t${tier}" title="${name}: ${t.tierName[tier - 1]}${next}${weak}">${'◆'.repeat(tier)}</i>`;
        })
        .join('');
      return `<span>${t.enemyName[type] ?? type}</span>${cells}`;
    })
    .join('');
  const all = BESTIARY.order.length * BESTIARY.maps.length * 3;
  return `<div><h3>${t.bestiaryOf(tiers, all)}</h3><div class="bst"><span></span>${head}${rows}</div></div>`;
}

/** Альбом карт (2-12): знайдене кольорове, решта — силуети. */
function albumBlock(p: Progress): string {
  let total = 0;
  const rows = Object.keys(FINDS.points)
    .map((map) => {
      const e = p.album[map] ?? { finds: 0, caches: 0 };
      const c = albumCount(p, map);
      total += c.finds + c.caches;
      const items = (t.findName[map] ?? [])
        .map((name, i) =>
          e.finds & (1 << i) ? `<i class="t3" title="${name}">●</i>` : `<i title="?">○</i>`,
        )
        .join('');
      return `<span>${t.mapName[map] ?? map}</span><span>${items} · ${t.albumCaches(c.caches)}</span>`;
    })
    .join('');
  const all = Object.keys(FINDS.points).length * 12;
  return `<div><h3>${t.albumOf(total, all)}</h3><div class="alb">${rows}</div></div>`;
}

/** Уся сторінка «Станції» з профілю. */
/** Що показати в рядку вигляду: карта з лобі, її стадія й час доби. */
export interface StationLook {
  mapId: string;
  now: number;
  open: number;
  /** Зірки карти; null — станція (стадії за рівнем екіпажу). */
  stars: number | null;
  /** Вибраний час доби; -1 — випадково з відкритих. */
  variant: number;
  variants: number[];
}
const NO_LOOK: StationLook = {
  mapId: 'station',
  now: 0,
  open: 0,
  stars: null,
  variant: -1,
  variants: [0],
};

function lookLine(l: StationLook): string {
  const station = l.stars === null;
  const names = station ? t.stageName : (t.mapStageName[l.mapId] ?? []);
  const parts = [t.stageLine(t.mapName[l.mapId] ?? l.mapId, l.now, names[l.now] ?? '')];
  if (station) {
    const next = STAGES.station.levels[l.open + 1];
    if (next) parts.push(t.stageNext(next));
  } else {
    const next = MAP_STAGES.thresholds[l.open + 1];
    parts.push(next ? t.starsNext(l.stars ?? 0, next) : t.starsAll(l.stars ?? 0));
  }
  if (l.open > 0) parts.push(t.stagePick);
  if (l.variants.length > 1) {
    const v = l.variant === -1 ? t.todRandom : (t.todName[l.mapId]?.[l.variant] ?? '');
    parts.push(t.todLine(v));
  }
  return `<div class="look">${parts.join(' · ')}</div>`;
}

export function stationHtml(p: Progress, l: StationLook = NO_LOOK): string {
  const look = lookLine(l);
  return `<div class="box"><h2>${t.stationTitle}</h2>${look}<div class="cols">
    ${crewBlock(p)}${weeklyBlock(p)}${bestiaryBlock(p)}${albumBlock(p)}
    <div><h3>${t.masteryOf(starCount(p), MASTERY.total)}</h3>${masteryGrid(p)}</div>
  </div><div class="foot">${t.stationClose}</div></div>`;
}

export class StationOverlay {
  private readonly root = document.createElement('div');
  private progress: Progress | null = null;
  private look: StationLook = NO_LOOK;

  constructor() {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    this.root.className = 'station';
    this.root.addEventListener('click', () => this.show(false));
    document.body.append(this.root);
  }

  get open(): boolean {
    return this.root.classList.contains('on');
  }

  setProgress(p: Progress): void {
    this.progress = p;
    if (this.open) this.root.innerHTML = stationHtml(p, this.look);
  }

  /** Вигляд карти з лобі (3-01, 3-02): стадія, зірки, час доби. */
  setLook(look: StationLook): void {
    this.look = look;
    if (this.open && this.progress) this.root.innerHTML = stationHtml(this.progress, look);
  }

  show(on: boolean): void {
    if (on && this.progress) this.root.innerHTML = stationHtml(this.progress, this.look);
    this.root.classList.toggle('on', on);
  }

  toggle(): void {
    this.show(!this.open);
  }
}
