import {
  CLASS_COLOR,
  INPUT_PACKET_SIZE,
  PING_PACKET_SIZE,
  PKT_PING,
  PKT_PONG,
  PROTOCOL_VERSION,
  encodeInput,
  encodePing,
  type ClassId,
  type ControllerMessage,
  type PlayerInput,
  type ScreenMessage,
  type ScreenPhase,
  type ShopInfo,
  type ModuleOfferInfo,
  type UiLang,
  BUY_MEDKIT,
  BUY_LIFE,
  BUY_REROLL,
  parsePeerServer,
  peerQuery,
  classSignSvg,
} from '@horizon/sim/protocol';
import { ControllerNet } from './net';
import { LocalNet } from './localNet';
import type { ClientTransport } from './transport';
import { Joystick } from './joystick';
import { InputThrottle, inputSignature } from './inputThrottle';
import { ClassSelect, CLASS_META } from './classSelect';
import {
  FlashLimiter,
  ShopGuard,
  connHint,
  DASH_TIP_MS,
  SHOP_TIP_FROM_PAUSE,
  SHOP_TIP_PAUSES,
  shopTipDue,
  TIPS,
  tipHoldMs,
  hasAbility,
  hasShop,
  resultTitle,
} from './rules';

import { PAD_LANG_KEY, isUiLang, padLang, setPadLang, t } from './i18n';
import { diag, onDiag, startUpload, watchPage } from './diag';
import { diagPrefs } from './diagPrefs';
// Спільний з екраном клієнт service worker (пункт 1.1-17): той самий файл, щоб правила не розійшлися.
import { SwUpdater } from '../../screen/src/sw/register';
import { blip, enterFullscreen, hurt, lockPage, onUserGesture, setPlayerColor } from './feedback';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** Написи розмітки чинною мовою (2-13): `data-i18n` — текст, `data-i18n-aria` — підпис. */
function applyStatic(): void {
  const dict = t as unknown as Record<string, unknown>;
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    const v = dict[el.dataset.i18n!];
    if (typeof v === 'string') el.textContent = v;
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n-aria]')) {
    const v = dict[el.dataset.i18nAria!];
    if (typeof v === 'string') el.setAttribute('aria-label', v);
  }
  document.documentElement.lang = padLang();
}

function savePadLang(l: UiLang): void {
  try {
    localStorage.setItem(PAD_LANG_KEY, l);
  } catch {
    /* без сховища мова прийде з екрана при наступному з'єднанні */
  }
}

// Мова до першого з'єднання — збережена на телефоні; далі її задає екран.
try {
  const saved = localStorage.getItem(PAD_LANG_KEY);
  if (isUiLang(saved)) setPadLang(saved);
} catch {
  /* немає сховища — українська */
}
applyStatic();
const SEND_HZ = 30;

lockPage();
document.addEventListener('pointerdown', (e) => void onUserGesture(e.target), { capture: true });

type View = 'join' | 'connecting' | 'lobby' | 'match' | 'results' | 'full';
let view: View | '' = '';
function show(v: View): void {
  if (v !== view) diag.add('пульт', `екран пульта: ${v}`);
  view = v;
  for (const el of document.querySelectorAll('.view'))
    el.classList.toggle('on', el.id === `v-${v}`);
  syncDiagButton();
}

// Журнал зв'язку (DECISIONS.md, п. 69): кнопка — там, де гравець застряг, і в паузі.
watchPage('пульт');
startUpload(
  'controller',
  () => (new URLSearchParams(location.search).get('room') ?? '').toUpperCase(),
  () => diagPrefs.upload,
);
function syncDiagButton(): void {
  const stuck =
    view === 'join' ||
    view === 'connecting' ||
    view === 'full' ||
    view === 'lobby' ||
    $('reconnect').classList.contains('on') ||
    $('paused').classList.contains('on');
  document.body.classList.toggle('diag-btn', stuck);
}
{
  const pre = $('diag-text');
  const render = () => {
    pre.textContent = diag.text();
    pre.scrollTop = pre.scrollHeight;
  };
  $('diag-open').addEventListener('click', () => {
    $('diag').classList.add('on');
    render();
  });
  $('diag-close').addEventListener('click', () => $('diag').classList.remove('on'));
  $('diag-copy').addEventListener('click', () => {
    const done = (ok: boolean) => ($('diag-copy').textContent = ok ? t.copied : t.copyManual);
    if (navigator.clipboard)
      navigator.clipboard.writeText(diag.text()).then(
        () => done(true),
        () => done(false),
      );
    else done(false);
  });
  onDiag(() => $('diag').classList.contains('on') && render());
}

const params = new URLSearchParams(location.search);
const room = (params.get('room') ?? '').toUpperCase();

if (!room) {
  show('join');
  const input = $<HTMLInputElement>('code');
  const go = () => {
    const c = input.value.trim().toUpperCase();
    if (c.length !== 4) {
      $('join-err').textContent = t.codeLen;
      return;
    }
    location.search = `?room=${c}${params.get('net') === 'local' ? '&net=local' : ''}${peerQuery(parsePeerServer(params.get('peer')))}`;
  };
  $('join').addEventListener('click', go);
  input.addEventListener('keydown', (e) => e.key === 'Enter' && go());
} else {
  run(room);
}

function run(room: string): void {
  show('connecting');
  $('conn-msg').textContent = t.room(room);
  // Токен повернення в слот. sessionStorage переживає оновлення сторінки; localStorage — ще
  // й нову вкладку (гравець після обриву часто сканує QR заново). У локальному режимі
  // розробки вкладки одного браузера — різні гравці, тож там спільного сховища немає.
  const tokenKey = `horizon-token-${room}`;
  const shared = params.get('net') !== 'local';
  const loadToken = (): string => {
    try {
      return (
        sessionStorage.getItem(tokenKey) ?? (shared ? localStorage.getItem(tokenKey) : null) ?? ''
      );
    } catch {
      return '';
    }
  };
  const saveToken = (t: string): void => {
    try {
      sessionStorage.setItem(tokenKey, t);
      if (shared) localStorage.setItem(tokenKey, t);
    } catch {
      // приватний режим без сховища — повернення в слот зробить екран за вільним місцем
    }
  };
  // Service worker пульта (пункт 1.1-17): сторінка відкривається миттєво й без інтернету.
  // Нова версія сама сторінку не перехоплює: лише за кнопкою «Оновити сторінку».
  const swUpdater = new SwUpdater((text) => diag.add('пульт', text));
  if (import.meta.env.PROD) swUpdater.start('/controller/sw.js', '/controller/');
  // ?net=local — без мережі, через BroadcastChannel з екраном на тому ж origin.
  const net: ClientTransport =
    params.get('net') === 'local' ? new LocalNet(room) : new ControllerNet(room);
  let slot = -1;
  let phase: ScreenPhase = 'lobby';
  let ready = false;
  let classId: ClassId | null = null;
  let abilityPressed = false;
  let ghostUsed = false;

  const classSelect = new ClassSelect($('classes'), (c) => {
    // Дотик по своїй картці знімає роль: клас звільняється для іншого гравця.
    const drop = c === classId;
    blip(drop ? 440 : 660, 0.06);
    diag.add('пульт', drop ? `знімаю роль ${c}` : `прошу роль ${c}`);
    net.send({ t: 'class', classId: drop ? null : c });
  });
  $('again').addEventListener('click', () => {
    blip(880, 0.08);
    net.send({ t: 'again' });
  });
  $('ready').addEventListener('click', () => {
    // Повний екран, де браузер дозволяє (Android): адресний рядок не забирає місце в пальців.
    void enterFullscreen();
    blip(ready ? 440 : 880, 0.08);
    net.send({ t: 'ready', ready: !ready });
  });

  // Магазин: кнопка «тримається» 200 мс — кілька пакетів ненадійного каналу, симуляція бере фронт.
  let buyItem = 0;
  let buyUntil = 0;
  const shopEl = $('shop');
  const medkitBtn = $<HTMLButtonElement>('medkit');
  const shopGuard = new ShopGuard();
  /** Картка модуля, яку зараз переглядають (2-05, UX 4.5): другий дотик по ній — вибір. */
  let preview = 0;
  const pressBuy = (item: number, el: HTMLElement) => {
    if ((el as HTMLButtonElement).disabled) return;
    // Палець лежав на правій половині, коли відкрився магазин, — це не покупка (TC-058).
    if (item !== BUY_LIFE && !shopGuard.canBuy(performance.now())) return;
    if (el.classList.contains('card') && preview !== item) {
      preview = item;
      for (const b of document.querySelectorAll<HTMLElement>('.buy.card'))
        b.classList.toggle('sel', b === el);
      navigator.vibrate?.(15);
      return;
    }
    preview = 0;
    buyItem = item;
    buyUntil = performance.now() + 200;
    el.classList.add('press');
    setTimeout(() => el.classList.remove('press'), 120);
  };
  for (const b of document.querySelectorAll<HTMLButtonElement>('.buy'))
    b.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      pressBuy(Number(b.dataset.item), b);
    });
  medkitBtn.addEventListener('pointerdown', () => pressBuy(BUY_MEDKIT, medkitBtn));
  const rerollBtn = $<HTMLButtonElement>('reroll');
  rerollBtn.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    pressBuy(BUY_REROLL, rerollBtn);
  });
  const lifeBtn = $<HTMLButtonElement>('life');
  lifeBtn.addEventListener('pointerdown', () => pressBuy(BUY_LIFE, lifeBtn));

  // Пауза: утримати кнопку 0.5 с, щоб не поставити випадково долонею.
  // «Сюди!»: мітка над своїм персонажем на екрані. Екран приймає не частіше ніж раз на 2 с.
  let pingAt = 0;
  let pingedTimer = 0;
  $('ping').addEventListener('click', () => {
    if (performance.now() - pingAt < 2000) return;
    pingAt = performance.now();
    blip(990, 0.08);
    navigator.vibrate?.(30);
    net.send({ t: 'ping' });
  });
  const pauseBtn = $('pause');
  let holdTimer = 0;
  const holdEnd = () => {
    window.clearTimeout(holdTimer);
    pauseBtn.classList.remove('hold');
  };
  pauseBtn.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    pauseBtn.setPointerCapture(e.pointerId);
    pauseBtn.classList.add('hold');
    holdTimer = window.setTimeout(() => {
      holdEnd();
      navigator.vibrate?.(30);
      blip(520, 0.08);
      net.send({ t: 'pause', on: true });
    }, 500);
  });
  pauseBtn.addEventListener('pointerup', holdEnd);
  pauseBtn.addEventListener('pointercancel', holdEnd);
  // Звук на екрані: музика / звуки / озвучка окремо — з будь-якого пульта на паузі.
  $('audio').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-audio]');
    if (!b) return;
    blip(620, 0.05);
    net.send({ t: 'audio', what: b.dataset.audio as 'music' | 'sfx' | 'voice' });
  });
  // Режим для лівші: зони руху й здібності міняються місцями; вибір живе на цьому телефоні.
  const LEFTY_KEY = 'horizon-lefty';
  const setLefty = (on: boolean) => {
    document.body.classList.toggle('lefty', on);
    $('lefty').classList.toggle('on', on);
  };
  try {
    setLefty(localStorage.getItem(LEFTY_KEY) === '1');
  } catch {
    // Приватний режим: просто без збереження.
  }
  // «Менше спалахів» (пункт 1.1-14): червоний спалах при шкоді вимкнено; вибір — на телефоні.
  const CALM_KEY = 'horizon-calm';
  const flash = new FlashLimiter();
  const setCalm = (on: boolean) => {
    flash.enabled = !on;
    $('calm').classList.toggle('on', on);
  };
  try {
    setCalm(localStorage.getItem(CALM_KEY) === '1');
  } catch {
    // Приватний режим: просто без збереження.
  }
  $('calm').addEventListener('click', () => {
    const on = flash.enabled;
    setCalm(on);
    blip(620, 0.05);
    try {
      localStorage.setItem(CALM_KEY, on ? '1' : '0');
    } catch {
      // Не критично.
    }
  });
  $('lefty').addEventListener('click', () => {
    const on = !document.body.classList.contains('lefty');
    setLefty(on);
    blip(620, 0.05);
    try {
      localStorage.setItem(LEFTY_KEY, on ? '1' : '0');
    } catch {
      // Не критично.
    }
  });
  $('resume').addEventListener('click', () => {
    blip(880, 0.08);
    net.send({ t: 'pause', on: false });
  });
  // «Чекати»: відключеного напарника не віддаємо боту — матч стає на паузу до його повернення.
  $('drops').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-slot]');
    if (!b) return;
    blip(660, 0.06);
    net.send({ t: 'wait', slot: Number(b.dataset.slot) });
  });
  let pauseSig = '';
  const renderPause = (m: Extract<ScreenMessage, { t: 'status' }>) => {
    const inMatch = m.phase === 'match';
    const sig = JSON.stringify([inMatch, m.pause, m.resumeIn, m.dropped, m.audio]);
    if (sig === pauseSig) return;
    pauseSig = sig;
    const p = inMatch ? m.pause : null;
    const counting = inMatch && !p && m.resumeIn > 0;
    const el = $('paused');
    el.classList.toggle('on', !!p || counting);
    el.classList.toggle('count', counting);
    syncDiagButton();
    $('resume').hidden = !p;
    $('audio').hidden = !p;
    for (const b of document.querySelectorAll<HTMLElement>('#audio button'))
      b.classList.toggle('on', !!m.audio?.[b.dataset.audio as 'music' | 'sfx' | 'voice']);
    if (p) {
      const who = (n: number[]) => n.map((i) => `P${i + 1}`).join(', ');
      $('paused-title').textContent = t.pause;
      $('paused-sub').textContent = p.waiting.length
        ? t.pausedWaiting(who(p.waiting))
        : p.by >= 0
          ? p.by === slot
            ? t.pausedByMe
            : t.pausedBy(p.by + 1)
          : '';
      $('resume').textContent = p.waiting.length ? t.resumeBot : t.resume;
    } else if (counting) {
      $('paused-title').textContent = String(m.resumeIn);
      $('paused-sub').textContent = '';
    }
    $('drops').innerHTML = inMatch
      ? m.dropped
          .map(
            (d) =>
              `<div>${d.botIn > 0 ? t.dropBotIn(d.slot + 1, d.botIn) : t.dropBot(d.slot + 1)}<button data-slot="${d.slot}">${t.dropWait}</button></div>`,
          )
          .join('')
      : '';
  };

  const BUY_ICONS = ['⦿', '⛨', '✦'];
  const BUY_KEYS = ['weapon', 'armor', 'abilityUpg'] as const;
  /** Картки модулів (2-05, R168): три кнопки магазину стають картками, аптечку змінює «перекинути». */
  const renderModules = (mods: ModuleOfferInfo, parts: number) => {
    shopEl.hidden = false;
    ability.style.display = 'none';
    medkitBtn.hidden = true;
    lifeBtn.hidden = true;
    rerollBtn.hidden = mods.reroll === null;
    if (mods.reroll !== null) {
      rerollBtn.disabled = parts < mods.reroll;
      $('reroll-price').textContent = `⚙ ${mods.reroll}`;
    }
    $('shop-title').textContent = t.moduleTitle;
    $('shop-time').textContent = String(mods.secondsLeft);
    document.querySelectorAll<HTMLButtonElement>('.buy').forEach((b, i) => {
      const c = mods.cards[i];
      b.hidden = !c;
      if (!c) return;
      b.classList.add('card');
      b.classList.toggle('rare', c.rare);
      b.classList.toggle('sel', preview === i + 1);
      b.querySelector('.bi')!.textContent = c.icon;
      const bn = b.querySelector<HTMLElement>('.bn')!;
      bn.textContent = c.name;
      const small = document.createElement('small');
      small.textContent = c.text;
      bn.append(small);
      b.querySelector('.pips')!.innerHTML = '';
      b.querySelector('.bp')!.textContent = c.rare ? '★' : '';
      b.disabled = false;
    });
  };
  const renderShop = (shop: ShopInfo | null, parts: number, hp: number, maxHp: number) => {
    const fullHp = hp >= maxHp;
    const open = shop !== null;
    shopEl.hidden = !open;
    ability.style.display = open ? 'none' : '';
    medkitBtn.hidden = !open;
    rerollBtn.hidden = true;
    lifeBtn.hidden = !shop || shop.life === null;
    $('shop-title').textContent = t.shopUpgrades;
    document.querySelectorAll<HTMLButtonElement>('.buy').forEach((b, i) => {
      if (!b.classList.contains('card')) return;
      preview = 0;
      b.classList.remove('card', 'rare', 'sel');
      b.hidden = false;
      b.querySelector('.bi')!.textContent = BUY_ICONS[i]!;
      b.querySelector('.bn')!.textContent = t[BUY_KEYS[i]!];
    });
    if (!shop) return;
    if (shop.life !== null) {
      lifeBtn.disabled = parts < shop.life;
      $('life-price').textContent = String(shop.life);
    }
    $('shop-time').textContent = String(shop.secondsLeft);
    document.querySelectorAll<HTMLButtonElement>('.buy').forEach((b, i) => {
      const lvl = shop.levels[i]!;
      const price = shop.prices[i] ?? null;
      b.querySelector('.pips')!.innerHTML = [0, 1, 2]
        .map((k) => `<i class="${k < lvl ? 'on' : ''}"></i>`)
        .join('');
      b.querySelector('.bp')!.textContent = price === null ? t.priceMax : `⚙ ${price}`;
      b.disabled = price === null || parts < price;
    });
    // Аптечка при повному здоров'ї не потрібна — симуляція її однаково відхилить.
    const used = shop.medkit === null;
    const poor = !used && parts < shop.medkit!;
    medkitBtn.disabled = used || poor || fullHp;
    // Зрозуміло, що буде й чому не можна: скільки поверне, або причина відмови.
    const gain = Math.min(shop.medkitHeal ?? 50, Math.max(0, maxHp - hp));
    $('medkit-note').textContent = used
      ? t.medkitUsed
      : fullHp
        ? t.hpFull
        : poor
          ? t.medkitPoor(gain)
          : t.medkitGain(gain, hp, maxHp);
    $('medkit-price').textContent = used ? '✓' : `⚙ ${shop.medkit}`;
    medkitBtn.classList.toggle('want', !medkitBtn.disabled && hp < maxHp * 0.6);
  };

  // Навчання (DECISIONS.md, п. 56): підказки по одній у першому матчі на цьому телефоні;
  // кожна зникає, щойно гравець зробив описане, і більше не з'являється.
  const TIPS_KEY = 'horizon-tips';
  const tipsSeen = new Set<string>(
    (() => {
      try {
        return JSON.parse(localStorage.getItem(TIPS_KEY) ?? '[]') as string[];
      } catch {
        return [];
      }
    })(),
  );
  if (tipsSeen.has('move')) {
    // Досвідчений гравець: зона руху одразу лише тьмяний орієнтир.
    ghostUsed = true;
    $('ghost').classList.add('used');
  }
  const tipShownAt = new Map<string, number>();
  const learn = (id: string) => {
    if (tipsSeen.has(id)) return;
    tipsSeen.add(id);
    try {
      localStorage.setItem(TIPS_KEY, JSON.stringify([...tipsSeen]));
    } catch {
      /* не критично */
    }
  };
  // Паузи з магазином у цьому матчі: перша — до першої хвилі (пункт 1.1-10).
  let shopPauses = 0;
  let shopWas = false;
  const renderTip = (m: Extract<ScreenMessage, { t: 'status' }>) => {
    const now = performance.now();
    if (m.phase !== 'match') shopPauses = 0;
    const shopNow = m.phase === 'match' && !!m.shop;
    if (shopNow && !shopWas) {
      shopPauses++;
      // Побачив підказку в трьох паузах — досить, навіть без покупки.
      if (shopPauses >= SHOP_TIP_FROM_PAUSE + SHOP_TIP_PAUSES) learn('shop');
    }
    shopWas = shopNow;
    const shownFor = (id: string) => {
      if (!tipShownAt.has(id)) tipShownAt.set(id, now);
      return now - tipShownAt.get(id)!;
    };
    let text = '';
    if (m.phase !== 'match' || m.down || m.pause) text = '';
    else if (!tipsSeen.has('move')) text = '';
    else if (m.revive && !tipsSeen.has('revive')) text = TIPS.revive;
    else if (m.shop && hasShop(m.classId) && !tipsSeen.has('shop') && shopTipDue(shopPauses))
      text = TIPS.shop;
    else if (m.shop) text = '';
    else if (!tipsSeen.has('aim')) {
      text = TIPS.aim;
      if (shownFor('aim') > tipHoldMs(TIPS.aim)) learn('aim');
    } else if (!tipsSeen.has('dash')) {
      // Зникає лише після ривка (стік його зараховує); у кожній хвилі — знову на початку.
      if (shownFor(`dash${m.wave}`) < DASH_TIP_MS) text = TIPS.dash;
    } else if (
      !m.shop &&
      !m.revive &&
      m.ability >= 1 &&
      !tipsSeen.has('ability') &&
      m.classId &&
      hasAbility(m.classId)
    )
      text = TIPS.ability(CLASS_META[m.classId].ability);
    // Підказка відіграла, щойно її привід зник.
    if (!m.revive && tipShownAt.has('revive')) learn('revive');
    if (m.revive && !tipsSeen.has('revive')) shownFor('revive');
    const el = $('tip');
    el.hidden = text === '';
    if (text && el.textContent !== text) el.textContent = text;
  };

  // Вібрація на події, які легко пропустити, дивлячись на телевізор (де браузер її вміє —
  // Android; iPhone Safari вібрації не дає): здібність готова, підбір деталей, напарник упав
  // поруч, початок хвилі.
  const hp = { ability: 1, parts: 0, revive: false, shop: false, partsAt: 0 };
  const haptics = (m: Extract<ScreenMessage, { t: 'status' }>) => {
    if (m.phase !== 'match' || m.down) return;
    const now = performance.now();
    if (m.ability >= 1 && hp.ability < 1 && hasAbility(m.classId)) navigator.vibrate?.(25);
    if (m.parts > hp.parts && !m.shop && now - hp.partsAt > 250) {
      navigator.vibrate?.(8);
      hp.partsAt = now;
    }
    if (m.revive && !hp.revive) navigator.vibrate?.([40, 50, 40]);
    if (!m.shop && hp.shop) navigator.vibrate?.(70);
    hp.ability = m.ability;
    hp.parts = m.parts;
    hp.revive = !!m.revive;
    hp.shop = !!m.shop;
  };

  const stick = new Joystick($('left'), $('base'), $('knob'), () => {
    blip(520, 0.05, 0.08);
    navigator.vibrate?.(12);
    if (tipsSeen.has('aim')) learn('dash');
  });
  const ability = $('ability');
  const right = $('right');
  right.addEventListener('pointerdown', () => {
    // У паузі права половина — магазин, здібність не тиснеться.
    if (!shopEl.hidden) return;
    abilityPressed = true;
    if (ability.classList.contains('ready')) learn('ability');
    ability.classList.add('press');
    blip(330, 0.08);
  });
  const release = () => {
    abilityPressed = false;
    ability.classList.remove('press');
  };
  right.addEventListener('pointerup', release);
  right.addEventListener('pointercancel', release);
  right.addEventListener('pointerleave', release);

  const applyClass = (c: ClassId | null) => {
    if (c === classId) return;
    classId = c;
    setPlayerColor(c ? CLASS_COLOR[c] : null);
    $('ability-icon').innerHTML = c ? classSignSvg(c) : '';
    $('cls').innerHTML = c ? `${classSignSvg(c)} ${CLASS_META[c].name}` : '';
  };

  const applyPhase = (p: ScreenPhase) => {
    phase = p;
    if (p === 'lobby') show('lobby');
    else if (p === 'match') show('match');
    else show('results');
  };

  // Якщо за 8 с з'єднання немає — підказка за ознакою (пункт 1.1-16; UX, розділ 7), а не
  // вічне «Під'єднання…». Ознаки змінюються, тож текст оновлюємо, доки лінії немає.
  const host = location.hostname;
  const localPage = host === 'localhost' || /^[\d.]+$/.test(host) || host.includes(':');
  const updateHint = (): void => {
    $('conn-hint-text').textContent =
      t.connHint[
        connHint({ local: localPage, signaling: net.signalingOpen, unavailable: net.unavailable })
      ];
  };
  let hintTimer = 0;
  const slowHint = window.setTimeout(() => {
    if (net.state === 'open') return;
    updateHint();
    $('conn-hint').hidden = false;
    hintTimer = window.setInterval(updateHint, 2000);
  }, 8000);
  $('conn-retry').addEventListener('click', () => net.retryNow());
  net.onState = (s) => {
    $('reconnect').classList.toggle('on', s === 'lost');
    syncDiagButton();
    if (s === 'connecting') show('connecting');
    if (s === 'open') {
      window.clearTimeout(slowHint);
      window.clearInterval(hintTimer);
      $('conn-hint').hidden = true;
    }
  };

  // Відмова екрана (місць немає, матч уже йде) — не глухий кут: пульт сам проситься знову
  // кожні кілька секунд і показує відлік; кнопка «Спробувати ще» — те саме негайно.
  // Лінія після відмови лишається відкритою, тож повтор — це ще одне привітання нею ж.
  const hello = (): ControllerMessage => ({
    t: 'hello',
    v: PROTOCOL_VERSION,
    token: loadToken(),
    build: __BUILD_ID__,
  });
  let fullReason = '';
  let retryTimer = 0;
  let retryTries = 0;
  const stopRetry = () => {
    window.clearInterval(retryTimer);
    retryTimer = 0;
    retryTries = 0;
  };
  /** Відлік до наступної спроби; `quiet` — перша секунда лишає напис «Пробую ще раз…». */
  const scheduleRetry = (quiet = false) => {
    window.clearInterval(retryTimer);
    // Перші спроби частіше, далі рідше: матч може тривати довго.
    let left = retryTries < 5 ? 4 : 10;
    const tick = () => {
      if (view !== 'full') return stopRetry();
      if (left <= 0) return retryNow();
      $('full-status').textContent = t.nextTry(left);
      left--;
    };
    retryTimer = window.setInterval(tick, 1000);
    if (!quiet) tick();
  };
  const retryNow = () => {
    retryTries++;
    if (net.state === 'open') {
      $('full-status').textContent = t.tryingAgain;
      net.send(hello());
    } else $('full-status').textContent = t.noScreenLink;
    // Відповідь «відмова» запустить відлік заново, «прийнято» — зупинить; якщо ж відповідь
    // загубилась, пульт однаково спробує ще.
    scheduleRetry(true);
  };
  $('full-retry').addEventListener('click', () => {
    blip(660, 0.06);
    if (fullReason === 'version') void swUpdater.refresh();
    else retryNow();
  });

  net.onMessage = (m: ScreenMessage) => {
    switch (m.t) {
      case 'welcome':
        diag.add('пульт', `екран прийняв: гравець ${m.slot + 1}`);
        stopRetry();
        flushLog();
        slot = m.slot;
        saveToken(m.token);
        break;
      case 'full': {
        // Журнал не засмічуємо: повторні відмови з тієї самої причини не пишемо.
        if (view !== 'full' || m.reason !== fullReason)
          diag.add('пульт', `екран відмовив: ${m.reason}`);
        fullReason = m.reason;
        show('full');
        $('full-msg').textContent =
          m.reason === 'inMatch'
            ? t.fullInMatch
            : m.reason === 'version'
              ? t.fullVersion
              : t.fullFull;
        // Різні версії повтором не лікуються — лише оновленням сторінки.
        $('full-retry').textContent = m.reason === 'version' ? t.reload : t.retry;
        if (m.reason === 'version') {
          stopRetry();
          $('full-status').textContent = '';
        } else scheduleRetry();
        break;
      }
      case 'lobby': {
        // Мова — з екрана (2-13): пульт перемикається й пам'ятає її на телефоні.
        if (isUiLang(m.lang) && setPadLang(m.lang)) {
          savePadLang(m.lang);
          applyStatic();
          classSelect.relabel();
        }
        // Вимикач журналу — з екрана; пульт запам'ятовує його й до наступного з'єднання.
        if (typeof m.logUpload === 'boolean') diagPrefs.setUpload(m.logUpload);
        if (m.phase !== phase || !document.querySelector('.view.on')) applyPhase(m.phase);
        if (phase === 'lobby') show('lobby');
        const me = m.slots.find((s) => s.slot === slot);
        if (me) {
          applyClass(me.classId);
          ready = me.ready;
          $('ready').classList.toggle('on', ready);
          $('ready').textContent = ready ? t.readyOn : t.ready;
        }
        classSelect.render(slot, m.slots);
        $('lobby-title').textContent = me?.classId
          ? t.lobbyTitleClass(slot + 1, CLASS_META[me.classId].name)
          : t.lobbyTitlePick(slot + 1);
        $<HTMLButtonElement>('ready').disabled = !me?.classId;
        break;
      }
      case 'status': {
        if (m.phase !== phase) applyPhase(m.phase);
        applyClass(m.classId);
        $<HTMLElement>('hp').style.width = `${m.maxHp > 0 ? (m.hp / m.maxHp) * 100 : 0}%`;
        $('parts').textContent = String(m.parts);
        {
          // Мало здоров'я (< 30%): рамка пульсує, а на вході в небезпечну зону — подвійна вібрація.
          const low = m.phase === 'match' && !m.down && m.maxHp > 0 && m.hp < m.maxHp * 0.3;
          if (low && !document.body.classList.contains('lowhp')) navigator.vibrate?.([60, 60, 60]);
          document.body.classList.toggle('lowhp', low);
        }
        $('down').style.display = m.down ? 'block' : 'none';
        document.body.classList.toggle('isdown', !!m.down);
        if (m.down)
          $('down').innerHTML =
            m.bleed < 0
              ? `${t.out}<small>${t.outSub}</small>`
              : `${t.downFor(m.bleed)}<small>${t.downSub}</small>`;
        // Поруч упалий напарник: кнопка здібності — «підняти» з ціною й кільцем утримання.
        const rv = m.revive;
        ability.classList.toggle('revive', !!rv && rv.affordable);
        ability.classList.toggle('poor', !!rv && !rv.affordable);
        ability.classList.toggle('ready', !rv && m.ability >= 1 && hasAbility(m.classId));
        ability.classList.toggle('none', !rv && !hasAbility(m.classId));
        // Знак-форма класу (пункт 1.1-12); «підняти» — свій значок.
        const icon = rv ? '✚' : m.classId ? classSignSvg(m.classId) : '';
        if ($('ability-icon').innerHTML !== icon) $('ability-icon').innerHTML = icon;
        $('ability-label').textContent = rv
          ? rv.affordable
            ? t.reviveBtn(rv.cost)
            : t.reviveNeed(rv.cost)
          : m.classId
            ? CLASS_META[m.classId].ability.toUpperCase()
            : '';
        const ring = rv ? rv.progress : m.ability;
        $('ring').setAttribute('stroke-dasharray', `${Math.round(ring * 100)} 100`);
        // Малюк деталей не збирає: магазину йому не показуємо (пункт 1.1-11, Q-016).
        const shop = hasShop(m.classId) ? m.shop : null;
        shopGuard.update(shop !== null, performance.now());
        if (m.modules) {
          shopGuard.update(true, performance.now());
          renderModules(m.modules, m.parts);
        } else renderShop(shop, m.parts, m.hp, m.maxHp);
        $('hp-num').textContent = m.maxHp > 0 ? `${m.hp}/${m.maxHp}` : '';
        renderPause(m);
        renderTip(m);
        haptics(m);
        break;
      }
      case 'hurt':
        // Спалах не частіше раза на пів секунди (TC-074).
        if (flash.allow(performance.now())) hurt(m.amount);
        break;
      case 'pinged': {
        // Напарник кличе: коротка потрійна вібрація й напис на 2,5 с.
        navigator.vibrate?.([30, 40, 30, 40, 30]);
        const el = $('pinged');
        el.textContent = t.pinged(m.slot + 1);
        el.classList.add('on');
        window.clearTimeout(pingedTimer);
        pingedTimer = window.setTimeout(() => el.classList.remove('on'), 2500);
        break;
      }
      case 'results': {
        // Власна картка гравця; спільна таблиця — на великому екрані.
        const sum = m.summary;
        const me = sum.players[m.slot];
        $('res-title').textContent = resultTitle(sum);
        $('res-sub').textContent = t.resSub(
          sum.wave,
          sum.waves,
          `${Math.floor(sum.seconds / 60)}:${String(sum.seconds % 60).padStart(2, '0')}`,
        );
        $('res-stats').innerHTML = me
          ? [
              [t.statKills, me.kills],
              [t.statParts, me.parts],
              [t.statRevives, me.revives],
              [t.statDowns, me.downs],
            ]
              .map(([l, v]) => `<div><b>${v}</b><span>${l}</span></div>`)
              .join('')
          : '';
        $('res-awards').innerHTML = (me?.awards ?? [])
          .map((k) => `<i>${t.award[k] ?? k}</i>`)
          .join('');
        navigator.vibrate?.(sum.won ? [60, 60, 120] : 200);
        break;
      }
      case 'bought': {
        const btn =
          m.item === BUY_MEDKIT
            ? $('medkit')
            : m.item === BUY_LIFE
              ? $('life')
              : document.querySelector<HTMLElement>(`.buy[data-item="${m.item}"]`);
        if (m.ok) {
          learn('shop');
          navigator.vibrate?.(40);
          blip(880, 0.1, 0.12);
          btn?.classList.remove('flash');
          void btn?.offsetWidth;
          btn?.classList.add('flash');
        } else {
          navigator.vibrate?.([30, 40, 30]);
          blip(160, 0.15, 0.12);
        }
        break;
      }
    }
  };

  // Свій журнал — екрану: там видно обидва боки одним списком. Після кожного повернення
  // зв'язку й далі раз на 5 с, якщо назбиралося нове.
  const flushLog = () => {
    if (net.state !== 'open') return;
    const lines = diag.drain();
    if (lines.length) net.send({ t: 'log', lines });
  };
  window.setInterval(flushLog, 5000);

  const pong = new DataView(new ArrayBuffer(PING_PACKET_SIZE));
  net.onPacket = (v) => {
    // Екран міряє затримку: віддзеркалюємо пінг одразу.
    if (v.getUint8(0) === PKT_PING) {
      encodePing(pong, PKT_PONG, v.getUint32(1));
      net.sendPacket(pong.buffer.slice(0) as ArrayBuffer);
    }
  };

  net.start(hello);

  // Ввід — повний стан пульта з фіксованою частотою, ненадійним каналом.
  const inp: PlayerInput = { move: { x: 0, y: 0 }, ability: false, dash: false, buy: 0 };
  const packet = new DataView(new ArrayBuffer(INPUT_PACKET_SIZE));
  let seq = 0;
  const throttle = new InputThrottle();
  window.setInterval(() => {
    if (net.state !== 'open' || phase !== 'match') return;
    inp.move.x = stick.x;
    inp.move.y = stick.y;
    // Гравець уже рухався — підказка зони руху тьмяніє до ледь помітного орієнтира.
    if (!ghostUsed && (stick.x !== 0 || stick.y !== 0)) {
      ghostUsed = true;
      learn('move');
      window.setTimeout(() => $('ghost').classList.add('used'), 1500);
    }
    inp.ability = abilityPressed;
    inp.dash = performance.now() < stick.dashUntil;
    inp.buy = performance.now() < buyUntil ? buyItem : 0;
    // Трафік (п. 74): незмінний ввід рідше, зміна — одразу й ще двічі (inputThrottle.ts).
    if (!throttle.shouldSend(inputSignature(inp))) return;
    encodeInput(packet, seq++, inp);
    net.sendPacket(packet.buffer.slice(0) as ArrayBuffer);
  }, 1000 / SEND_HZ);
}
