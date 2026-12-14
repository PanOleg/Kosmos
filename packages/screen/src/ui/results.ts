import type { MatchSummary, PlayerSummary } from '@horizon/sim/protocol';
import { classColor, hexCss } from '../render/palette';
import { FINDS } from '../meta/finds';
import { t } from './i18n';
import type { MatchOutcome } from '../meta/progress';

/** Екран після матчу (DECISIONS.md, п. 46): картка на гравця, відзнаки, підсумок команди. */
export interface ResultsView {
  remove(): void;
  /** Секунди до автоповернення в лобі. */
  setCountdown(s: number): void;
}

const css = `
.res { position: fixed; inset: 0; z-index: 20; display: flex; flex-direction: column; align-items: center;
  justify-content: safe center; overflow-y: auto; gap: calc(14 * var(--u)); padding: calc(24 * var(--u)); background: radial-gradient(ellipse at 50% 30%, rgba(20,24,36,.88), rgba(4,5,9,.94));
  color: #e8ecf4; font-family: 'Inter', system-ui, sans-serif; opacity: 0; transition: opacity .6s; }
.res.on { opacity: 1; }
.res h1 { font-family: 'Exo 2', 'Inter', system-ui, sans-serif; margin: 0; font-size: calc(60 * var(--u)); font-weight: 800; letter-spacing: .14em; text-transform: uppercase; color: var(--rc);
  text-shadow: 0 0 calc(34 * var(--u)) color-mix(in srgb, var(--rc) 45%, transparent); }
.res .sub { display: flex; flex-wrap: wrap; justify-content: center; gap: calc(26 * var(--u)); font-size: calc(18 * var(--u)); opacity: .8; letter-spacing: .05em; }
.res .sub b { color: #fff; font-weight: 700; }
.res .cards { display: flex; gap: calc(18 * var(--u)); justify-content: center; max-width: 100%; }
.res .card { box-sizing: border-box; flex: 0 1 calc(288 * var(--u)); min-width: 0; background: rgba(16,19,28,.92); border: 1px solid rgba(255,255,255,.08); border-top: calc(4 * var(--u)) solid var(--c);
  border-radius: calc(12 * var(--u)); padding: calc(16 * var(--u)) calc(18 * var(--u)) calc(14 * var(--u)); box-shadow: 0 calc(10 * var(--u)) calc(30 * var(--u)) rgba(0,0,0,.4); transform: translateY(calc(16 * var(--u))); opacity: 0;
  transition: transform .5s, opacity .5s; }
.res.on .card { transform: none; opacity: 1; }
.res .who { display: flex; align-items: baseline; gap: calc(8 * var(--u)); }
.res .who .n { font-size: calc(13 * var(--u)); opacity: .55; font-weight: 700; }
.res .who .cl { font-size: calc(20 * var(--u)); font-weight: 800; color: var(--c); letter-spacing: .06em; text-transform: uppercase; }
.res .big { display: flex; align-items: baseline; gap: calc(8 * var(--u)); margin: calc(10 * var(--u)) 0 calc(8 * var(--u)); }
.res .big b { font-size: calc(46 * var(--u)); font-weight: 800; font-variant-numeric: tabular-nums; }
.res .big span { font-size: calc(13 * var(--u)); opacity: .6; text-transform: uppercase; letter-spacing: .08em; }
.res .row { display: flex; justify-content: space-between; gap: calc(8 * var(--u)); font-size: calc(15 * var(--u)); padding: calc(4 * var(--u)) 0; border-top: 1px solid rgba(255,255,255,.06); }
.res .row span { opacity: .65; }
.res .row b { font-variant-numeric: tabular-nums; }
.res .aw { display: flex; flex-wrap: wrap; gap: calc(6 * var(--u)); min-height: calc(26 * var(--u)); margin-top: calc(10 * var(--u)); }
.res .aw i { font-style: normal; font-size: calc(12 * var(--u)); font-weight: 700; letter-spacing: .05em; padding: calc(4 * var(--u)) calc(9 * var(--u)); border-radius: calc(99 * var(--u));
  background: color-mix(in srgb, var(--c) 22%, transparent); border: 1px solid color-mix(in srgb, var(--c) 55%, transparent); }
.res .team { display: flex; flex-wrap: wrap; justify-content: center; gap: calc(30 * var(--u)); font-size: calc(15 * var(--u)); opacity: .8; letter-spacing: .04em; }
.res .team b { font-size: calc(20 * var(--u)); color: #fff; margin-left: calc(6 * var(--u)); font-variant-numeric: tabular-nums; }
/* Здобуте — рядами з переносом: після першого матчу рядків буває з десяток, стовпцем вони не влазять. */
.res .meta { display: flex; flex-direction: row; flex-wrap: wrap; justify-content: center; max-width: calc(1100 * var(--u)); gap: calc(6 * var(--u)) calc(8 * var(--u)); }
.res .meta div { font-size: calc(16 * var(--u)); padding: calc(6 * var(--u)) calc(14 * var(--u)); border-radius: calc(99 * var(--u)); background: rgba(255,170,34,.14);
  border: 1px solid rgba(255,170,34,.45); }
.res .meta b { color: #ffcf6a; }
.res .next { font-size: calc(16 * var(--u)); opacity: .9; max-width: calc(760 * var(--u)); text-align: center; }
.res .next b { color: #7dffb0; margin-right: calc(4 * var(--u)); }
.res .foot { font-size: calc(15 * var(--u)); opacity: .65; letter-spacing: .04em; }
.res.tight { gap: calc(9 * var(--u)); padding: calc(14 * var(--u)); }
.res.tight h1 { font-size: calc(46 * var(--u)); }
.res.tight .big { margin: calc(4 * var(--u)) 0; }
.res.tight .big b { font-size: calc(34 * var(--u)); }
.res.tight .row { padding: calc(2 * var(--u)) 0; font-size: calc(14 * var(--u)); }
.res.tight .card { padding: calc(10 * var(--u)) calc(16 * var(--u)) calc(10 * var(--u)); }
.res.tight .aw { margin-top: calc(6 * var(--u)); }
.res.tight .meta div { font-size: calc(14 * var(--u)); padding: calc(4 * var(--u)) calc(12 * var(--u)); }
`;
let styleInstalled = false;

/** Заголовок результатів; пульт пише той самий (пункт 1.1-22). */
export function resultHeading(sum: MatchSummary): string {
  if (sum.endless) return `${t.resWave} ${sum.wave}`;
  return sum.won ? (t.victoryByMap[sum.map] ?? t.victory) : t.defeat;
}

function card(p: PlayerSummary, i: number): string {
  const c = hexCss(classColor(p.classId));
  const row = (label: string, v: number) =>
    `<div class="row"><span>${label}</span><b data-n="${v}">0</b></div>`;
  const aw = p.awards.map((k) => `<i>${t.award[k] ?? k}</i>`).join('');
  return `<div class="card" style="--c:${c};transition-delay:${0.15 + i * 0.12}s">
    <div class="who"><span class="n">P${i + 1}</span><span class="cl">${t.className[p.classId]}</span></div>
    <div class="big"><b data-n="${p.kills}">0</b><span>${t.colKills}</span></div>
    ${row(t.colParts, p.parts)}${row(t.colRevives, p.revives)}${row(t.colDowns, p.downs)}
    ${row(t.colDamage, p.damageDealt)}${row(t.colTaken, p.damageTaken)}
    <div class="aw">${aw}</div></div>`;
}

export function metaBlock(o: MatchOutcome | undefined, mapId: string): string {
  if (!o) return '';
  const lines: string[] = [];
  // Однорідне здобуте — одним рядком через «·»: «Нове досягнення: …» п'ять разів поспіль
  // не влазить на екран ноутбука й нічого не додає.
  const group = (one: string, many: string, names: string[]) => {
    if (names.length) lines.push(`${names.length > 1 ? many : one}: <b>${names.join(' · ')}</b>`);
  };
  group(
    t.newAchievement,
    t.newAchievements,
    o.newAchievements.map((id) => (t.achievement[id] ?? [id])[0]!),
  );
  const recName: Record<string, string> = {
    bestWave: t.recBestWave,
    fastestWin: t.recFastest,
    bestKills: t.recBestKills,
    endlessBest: t.recEndless,
  };
  for (const r of o.newRecords) lines.push(`${t.newRecord}: <b>${recName[r] ?? r}</b>`);
  if (o.contractDone) lines.push(`<b>${t.contractCompleted}</b>`);
  if (o.crewXp) lines.push(t.crewXpGained(o.crewXp));
  // Кілька рівнів за матч — один рядок з останнім: «2», «3», «4», «5» підряд нічого не додають.
  const lastLevel = o.levelUps?.at(-1);
  if (lastLevel !== undefined) lines.push(`<b>${t.crewLevelUp(lastLevel)}</b>`);
  group(t.crewReward, t.crewRewards, o.rewards ?? []);
  for (const k of o.bestiaryUps ?? []) {
    const [map = '', type = '', tier = '1'] = k.split('/');
    const name = t.enemyNameByMap[map]?.[type] ?? t.enemyName[type] ?? type;
    lines.push(t.bestiaryUp(name, t.mapName[map] ?? map, t.tierName[Number(tier) - 1] ?? tier));
  }
  for (const k of o.newFinds ?? []) {
    const [map = '', kind = '', idx = '0'] = k.split('/');
    const mapName = t.mapName[map] ?? map;
    if (kind === 'find')
      lines.push(`<b>${t.findNew(t.findName[map]?.[Number(idx)] ?? k, mapName)}</b>`);
    else {
      const type = FINDS.cacheTrace[Number(idx)] ?? '';
      const trace = t.enemyNameByMap[map]?.[type] ?? t.enemyName[type] ?? type;
      lines.push(`<b>${t.cacheNew(t.cacheName[map] ?? kind, mapName, trace)}</b>`);
    }
  }
  for (const id of o.weeklyDone ?? [])
    lines.push(`<b>${t.weeklyDone(t.weeklyName[id]?.[0] ?? id)}</b>`);
  if (o.weekSealed) lines.push(`<b>${t.weekSealed}</b>`);
  if (o.dayMark) lines.push(`<b>${t.dayMarkReached(o.dayMark)}</b>`);
  if (o.boardPlace > 0) lines.push(`<b>${t.boardPlace(o.boardPlace)}</b>`);
  if (o.threatOpened > 0)
    lines.push(`<b>${t.threatOpened(o.threatOpened, t.mapName[mapId] ?? mapId)}</b>`);
  // Кілька зірок одного класу на одній карті — лише найвища.
  const best = new Map<string, number>();
  for (const k of o.newStars ?? []) {
    const [cls = '', map = '', star = '1'] = k.split('/');
    const key = `${cls}/${map}`;
    best.set(key, Math.max(best.get(key) ?? 0, Number(star)));
  }
  group(
    t.newStar,
    t.newStars,
    [...best].map(([key, star]) => {
      const [cls = '', map = ''] = key.split('/');
      return t.starName(t.className[cls] ?? cls, t.mapName[map] ?? map, star);
    }),
  );
  if (o.newSticker) lines.push(`<b>${t.newSticker(t.mapName[o.newSticker] ?? o.newSticker)}</b>`);
  return lines.length
    ? `<div class="meta">${lines.map((l) => `<div>${l}</div>`).join('')}</div>`
    : '';
}

export function showResults(
  sum: MatchSummary,
  presetName: string,
  outcome?: MatchOutcome,
  hint = '',
): ResultsView {
  if (!styleInstalled) {
    const st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);
    styleInstalled = true;
  }
  const el = document.createElement('div');
  el.className = 'res';
  // «Без кінця» завжди закінчується падінням екіпажу — підсумок там не поразка, а досягнута хвиля.
  el.style.setProperty('--rc', sum.endless ? '#ffaa22' : sum.won ? '#7dffb0' : '#ff5a3a');
  const total = (f: (p: PlayerSummary) => number) => sum.players.reduce((a, p) => a + f(p), 0);
  const mm = `${Math.floor(sum.seconds / 60)}:${String(sum.seconds % 60).padStart(2, '0')}`;
  el.innerHTML = `
    <h1>${resultHeading(sum)}</h1>
    <div class="sub"><span>${sum.endless ? `∞ ${t.endless}` : `${t.resWave} <b>${sum.wave} / ${sum.waves}</b>`}</span><span>${t.resTime} <b>${mm}</b></span><span>${t.resDifficulty} <b>${presetName}</b></span></div>
    <div class="cards">${sum.players.map(card).join('')}</div>
    ${
      sum.players.length > 1
        ? `<div class="team"><span>${t.teamKills}<b data-n="${total((p) => p.kills)}">0</b></span><span>${t.teamParts}<b data-n="${total((p) => p.parts)}">0</b></span><span>${t.teamRevives}<b data-n="${total((p) => p.revives)}">0</b></span></div>`
        : ''
    }
    ${metaBlock(outcome, sum.map)}
    ${hint ? `<div class="next"><b>${t.hintLabel}:</b> ${hint}</div>` : ''}
    <div class="foot"></div>`;
  document.body.appendChild(el);
  // Не влізло (низький ноутбук, перший матч із купою здобутого) — щільніший варіант.
  if (el.scrollHeight > el.clientHeight) el.classList.add('tight');
  const foot = el.querySelector<HTMLElement>('.foot')!;
  // Цифри «набігають» за ~1.2 с — підсумок читається як подія, а не таблиця.
  const nums = [...el.querySelectorAll<HTMLElement>('[data-n]')];
  const t0 = performance.now() + 350;
  let raf = 0;
  const tick = (now: number) => {
    const k = Math.min(1, Math.max(0, (now - t0) / 1200));
    const e = 1 - (1 - k) ** 3;
    for (const n of nums) n.textContent = String(Math.round(Number(n.dataset.n) * e));
    if (k < 1) raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  requestAnimationFrame(() => el.classList.add('on'));
  return {
    remove() {
      cancelAnimationFrame(raf);
      el.remove();
    },
    setCountdown(s: number) {
      foot.textContent = t.resFoot(s);
    },
  };
}
