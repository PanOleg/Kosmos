import type { ClassId } from './config/balance';
import type { SessionSettings } from './config';

export type { ClassId };

/** Ввід одного гравця за крок. Однаковий для клавіатури, бота й телефона: повний стан, не події. */
export interface PlayerInput {
  move: { x: number; y: number };
  ability: boolean;
  dash: boolean;
  /** Товар, який тримають натиснутим (1 зброя, 2 броня, 3 здібність, 4 аптечка; 0 — нічого). */
  buy: number;
}

/** Номер товару в PlayerInput.buy: 0 — нічого. */
export const BUY_WEAPON = 1;
export const BUY_ARMOR = 2;
export const BUY_ABILITY = 3;
export const BUY_MEDKIT = 4;
/** Соло: додаткове життя (автопідйом). */
export const BUY_LIFE = 5;
/** Перекинути картки модулів (2-05, R169). */
export const BUY_REROLL = 6;

export function emptyInput(): PlayerInput {
  return { move: { x: 0, y: 0 }, ability: false, dash: false, buy: 0 };
}

/*
 * Протокол екран ↔ пульт.
 * Надійний упорядкований канал — JSON-повідомлення нижче (лобі, статус, події).
 * Ненадійний невпорядкований канал — бінарні пакети: ввід (повний стан пульта) і пінг.
 */

export const PROTOCOL_VERSION = 5;

/** Колір гравця = колір класу (DECISIONS.md, п. 22); спільний для екрана й пульта. */
export const CLASS_COLOR: Record<ClassId, number> = {
  assault: 0xe8323a,
  engineer: 0xff8a1f,
  medic: 0x3fd45a,
  tech: 0x2f7bff,
  kid: 0xb45cff,
};

export type ScreenPhase = 'lobby' | 'match' | 'results';
/** Мови інтерфейсу (пункт 2-13, P-17). */
export type UiLang = 'uk' | 'en';

export interface LobbySlotInfo {
  slot: number;
  classId: ClassId | null;
  ready: boolean;
  connected: boolean;
  kind: 'phone' | 'keyboard' | 'gamepad' | 'bot';
  /** Забарвлення броні (мета-прогрес, косметика). */
  skin: string;
}

/** Пульт → екран. */
export type ControllerMessage =
  /** build — ідентифікатор збірки пульта (пункт 1.1-17): інший при тій самій v — лише рядок у журналі. */
  | { t: 'hello'; v: number; token: string; build?: string }
  /** null — зняти роль: клас звільняється для інших. */
  | { t: 'class'; classId: ClassId | null }
  | { t: 'ready'; ready: boolean }
  /** Наступне відкрите забарвлення броні. */
  | { t: 'skin' }
  /** on: true — пауза (пульт утримав кнопку 0.5 с); false — продовжити, відсутніх веде бот. */
  | { t: 'pause'; on: boolean }
  /** Не віддавати відключеного гравця боту, а чекати його на паузі. */
  | { t: 'wait'; slot: number }
  /** З екрана результатів — назад у лобі (будь-який пульт). */
  | { t: 'again' }
  /** Перемкнути музику / звуки / озвучку (пауза на пульті). */
  | { t: 'audio'; what: keyof AudioPrefs }
  /** «Сюди!» — мітка над гравцем на екрані, щоб покликати напарників. */
  | { t: 'ping' }
  /** Рядки журналу діагностики пульта — екран додає їх до свого. */
  | { t: 'log'; lines: string[] }
  /** Другий екран (п. 98) замість пульта: дивиться бій, не грає. */
  | { t: 'watch'; v: number }
  /** Другий екран розійшовся з хостом — просить повний знімок. */
  | { t: 'resync' };

/** Екран → пульт. */
export type ScreenMessage =
  | { t: 'welcome'; slot: number; token: string }
  | { t: 'full'; reason: 'full' | 'inMatch' | 'version' }
  | {
      t: 'lobby';
      phase: ScreenPhase;
      slots: LobbySlotInfo[];
      /** Відкриті на цьому екрані забарвлення (перше — стандартне). */
      skins: string[];
      /** Вимикач надсилання журналу зв'язку на екрані (пункт 1.1-02): пульт слухається його. */
      logUpload: boolean;
      /** Мова екрана (пункт 2-13): пульт говорить тією самою. */
      lang: UiLang;
    }
  | {
      t: 'status';
      phase: ScreenPhase;
      classId: ClassId | null;
      hp: number;
      maxHp: number;
      parts: number;
      down: boolean;
      /** 0..1 — готовність здібності; 1 = готова. */
      ability: number;
      wave: number;
      /** Магазин між хвилями; null — закритий. */
      shop: ShopInfo | null;
      /** Картки модулів (2-05); null — вибору немає. */
      modules: ModuleOfferInfo | null;
      /** Поруч упалий напарник: кнопка здібності стає «підняти». */
      revive: ReviveInfo | null;
      /** Секунди до вибування, якщо впав; −1 — вибув до наступної хвилі. */
      bleed: number;
      /** Матч на паузі; null — іде (або йде відлік до продовження). */
      pause: PauseInfo | null;
      /** Секунди відліку до продовження після паузи; 0 — відліку немає. */
      resumeIn: number;
      /** Відключені гравці, яких не чекаємо: їх веде або скоро поведе бот. */
      dropped: DroppedInfo[];
      /** Що зараз грає на екрані — для перемикачів на пульті. */
      audio: AudioPrefs;
    }
  | { t: 'hurt'; amount: number }
  /** Напарник покликав «Сюди!»: slot — хто кличе. */
  | { t: 'pinged'; slot: number }
  /** Підсумок матчу для цього гравця — пульт показує власну картку. */
  | { t: 'results'; summary: MatchSummary; slot: number }
  | { t: 'bought'; item: number; ok: boolean }
  | MirrorMessage;

/**
 * Екран → другий екран (DECISIONS.md, п. 98). Бій прораховують обидва: хост шле лише ввід
 * усіх гравців по тиках (гра детермінована), а для звірки — хеш стану раз на MIRROR_HASH_EVERY
 * тиків. Розійшлися або дзеркало прийшло посеред матчу — повний знімок частинами.
 */
export type MirrorMessage =
  | { t: 'mLobby'; room: string; slots: LobbySlotInfo[]; map: string }
  | {
      t: 'mStart';
      settings: SessionSettings;
      seed: number;
      classes: ClassId[];
      skins: string[];
      /** Матч уже йде: дзеркало чекає на знімок, перш ніж відтворювати. */
      live?: boolean;
    }
  /** Частина i з n знімка id (takeSnapshot: бінарний, base64). */
  | { t: 'mSnap'; id: number; i: number; n: number; data: string }
  | {
      t: 'mTicks';
      /** Номер тику (state.tick до кроку) першого вводу. */
      from: number;
      /**
       * На тик — по MIRROR_INPUT_SIZE чисел на гравця (encodeMirrorInput), упаковані
       * packValue і закодовані base64 (пункт 2-15).
       */
      inp: string;
      /** [тик, hashState] — стан після кроку, коли state.tick став цим числом. */
      hash: [number, number][];
      pause: PauseInfo | null;
      resumeIn: number;
      dropped: DroppedInfo[];
      /** «Сюди!» за цей кадр: слоти. */
      pings: number[];
    }
  | { t: 'mEnd' };

export const MIRROR_HASH_EVERY = 120;
export const MIRROR_INPUT_SIZE = 3;

export function encodeMirrorInput(out: number[], inp: PlayerInput): void {
  out.push(
    inp.move.x,
    inp.move.y,
    (inp.ability ? 1 : 0) | (inp.dash ? 2 : 0) | ((inp.buy & 7) << 2),
  );
}

export function decodeMirrorInput(src: readonly number[], at: number, out: PlayerInput): void {
  out.move.x = src[at]!;
  out.move.y = src[at + 1]!;
  const b = src[at + 2]!;
  out.ability = (b & 1) !== 0;
  out.dash = (b & 2) !== 0;
  out.buy = (b >> 2) & 7;
}

/** Підсумок матчу: спільне для екрана й пульта (п. 46). */
export interface MatchSummary {
  won: boolean;
  /** Номер хвилі, до якої дійшли (1-based), і всього хвиль. */
  wave: number;
  waves: number;
  seconds: number;
  players: PlayerSummary[];
  /** Ядро здолано: перемога, а в нескінченному режимі — пройдено першу хвилю Ядра. */
  beatCore: boolean;
  endless: boolean;
  map: string;
  modifiers: string[];
  /** Облік ворогів за типом (лише ненульові): бестіарій і контракти тижня (2-08, 2-10). */
  enemies: Record<string, { seen: number; kills: number; weakKills: number }>;
}

export interface PlayerSummary {
  classId: ClassId;
  kills: number;
  parts: number;
  revives: number;
  downs: number;
  damageDealt: number;
  damageTaken: number;
  /** Ключі відзнак (awards.ts): 'kills', 'revives', 'parts', 'tank', 'untouched'. */
  awards: string[];
  /** Невитрачені деталі наприкінці матчу (досвід екіпажу, R191). */
  partsLeft?: number;
}

export interface AudioPrefs {
  music: boolean;
  sfx: boolean;
  voice: boolean;
}

export interface PauseInfo {
  /** Хто поставив: слот пульта, −1 — екран (клавіатура), −2 — автоматично (чекаємо гравця). */
  by: number;
  /** Слоти відключених, на яких чекаємо. */
  waiting: number[];
}

export interface DroppedInfo {
  slot: number;
  /** Секунд до того, як поведе бот; 0 — бот уже веде. */
  botIn: number;
}

export interface ReviveInfo {
  cost: number;
  /** Деталей вистачає. */
  affordable: boolean;
  /** 0..1 — прогрес утримання. */
  progress: number;
}

/** Стан магазину для пульта: рівні й ціни наступного рівня (null — максимум). */
/** Картка модуля для пульта: тексти вже мовою екрана (пункт 2-13). */
export interface ModuleCardInfo {
  icon: string;
  name: string;
  text: string;
  rare: boolean;
}

export interface ModuleOfferInfo {
  secondsLeft: number;
  cards: ModuleCardInfo[];
  /** Ціна перекидання; null — більше не можна. */
  reroll: number | null;
}

export interface ShopInfo {
  /** Секунди до кінця паузи. */
  secondsLeft: number;
  levels: [number, number, number];
  prices: [number | null, number | null, number | null];
  /** Ціна аптечки; null — уже куплена в цій паузі. */
  medkit: number | null;
  /** Скільки здоров'я повертає аптечка. */
  medkitHeal: number;
  /** Соло: ціна додаткового життя; null — не соло або вже куплено. */
  life: number | null;
}

// Бінарні пакети ненадійного каналу.
export const PKT_INPUT = 1;
export const PKT_PING = 2;
export const PKT_PONG = 3;
export const INPUT_PACKET_SIZE = 6;
export const PING_PACKET_SIZE = 5;

const BTN_ABILITY = 1;
const BTN_DASH = 2;
/** Біти 2–4 байта кнопок — номер товару 0..7. */
const BUY_SHIFT = 2;
const BUY_MASK = 7;

/** [тип u8][seq u16][x i8][y i8][кнопки u8] — 6 байт; стан, а не подія, тож втрата пакета не страшна. */
export function encodeInput(view: DataView, seq: number, inp: PlayerInput): void {
  view.setUint8(0, PKT_INPUT);
  view.setUint16(1, seq & 0xffff);
  view.setInt8(3, Math.round(Math.max(-1, Math.min(1, inp.move.x)) * 127));
  view.setInt8(4, Math.round(Math.max(-1, Math.min(1, inp.move.y)) * 127));
  view.setUint8(
    5,
    (inp.ability ? BTN_ABILITY : 0) |
      (inp.dash ? BTN_DASH : 0) |
      ((inp.buy & BUY_MASK) << BUY_SHIFT),
  );
}

/** Повертає seq пакета; ввід пишеться в out. */
export function decodeInput(view: DataView, out: PlayerInput): number {
  out.move.x = view.getInt8(3) / 127;
  out.move.y = view.getInt8(4) / 127;
  const b = view.getUint8(5);
  out.ability = (b & BTN_ABILITY) !== 0;
  out.dash = (b & BTN_DASH) !== 0;
  out.buy = (b >> BUY_SHIFT) & BUY_MASK;
  return view.getUint16(1);
}

/** Чи новіший seq a за b з урахуванням переповнення u16 (пакети невпорядковані). */
export function seqNewer(a: number, b: number): boolean {
  const d = (a - b) & 0xffff;
  return d !== 0 && d < 0x8000;
}

export function encodePing(view: DataView, type: number, id: number): void {
  view.setUint8(0, type);
  view.setUint32(1, id >>> 0);
}

/**
 * Сервер кімнат (сигналінг PeerJS) з параметра адреси `?peer=хост[:порт][/шлях]` (пункт 1.1-04).
 * Без параметра — типовий публічний сервер бібліотеки. Потрібен для наскрізних тестів із
 * місцевим `peerjs-server` і як запасна адреса, коли публічний лежить. Адреса недовірена:
 * лише ім'я хоста з латиниці, цифр, крапок і дефісів, порт 1–65535, шлях без `..`.
 */
export interface PeerServer {
  host: string;
  port: number;
  path: string;
  secure: boolean;
}

const PEER_HOST =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i;
const PEER_PATH = /^\/[A-Za-z0-9._~/-]*$/;

export function parsePeerServer(raw: string | null): PeerServer | null {
  if (!raw || raw.length > 300) return null;
  const slash = raw.indexOf('/');
  const hostPort = slash < 0 ? raw : raw.slice(0, slash);
  const path = slash < 0 ? '/' : raw.slice(slash);
  if (!PEER_PATH.test(path) || path.split('/').includes('..')) return null;
  const colon = hostPort.lastIndexOf(':');
  const host = colon < 0 ? hostPort : hostPort.slice(0, colon);
  if (host.length > 253 || !PEER_HOST.test(host)) return null;
  const local = host === 'localhost' || host === '127.0.0.1';
  let port = local ? 9000 : 443;
  if (colon >= 0) {
    const p = hostPort.slice(colon + 1);
    if (!/^\d{1,5}$/.test(p)) return null;
    port = Number(p);
    if (port < 1 || port > 65535) return null;
  }
  return { host, port, path, secure: !local };
}

/** Поля для `new Peer(id, {...})`: порожньо — типовий сервер. */
export function peerOptions(s: PeerServer | null): Partial<PeerServer> {
  return s ? { host: s.host, port: s.port, path: s.path, secure: s.secure } : {};
}

/** Хвіст адреси пульта чи другого екрана, щоб вони пішли на той самий сервер кімнат. */
export function peerQuery(s: PeerServer | null): string {
  if (!s) return '';
  const port = s.port === (s.secure ? 443 : 9000) && s.host !== 'localhost' ? '' : `:${s.port}`;
  return `&peer=${encodeURIComponent(`${s.host}${port}${s.path === '/' ? '' : s.path}`)}`;
}

/**
 * Знаки-форми класів (пункт 1.1-12, D-013): колір класу не єдина ознака — пари кольорів
 * для дальтоніків майже не розрізняються. Шеврон — Штурмовик, шестикутник — Інженер,
 * хрест — Медик, блискавка — Технік, коло — Малюк. Сітка 24×24, заливка одним кольором.
 */
export const CLASS_SIGN: Record<ClassId, string> = {
  assault: 'M12 3 L22 14 L17 19 L12 13.5 L7 19 L2 14 Z',
  engineer: 'M12 2 L21 7 L21 17 L12 22 L3 17 L3 7 Z',
  medic: 'M9 2 H15 V9 H22 V15 H15 V22 H9 V15 H2 V9 H9 Z',
  tech: 'M14.5 1 L4 14 H11 L9.5 23 L20 9.5 H13 Z',
  kid: 'M12 3 A9 9 0 1 1 11.99 3 Z',
};

/** Знак як вбудований SVG: розмір і колір — від тексту довкола (`1em`, `currentColor`). */
export function classSignSvg(c: ClassId): string {
  return `<svg class="sign" viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true"><path fill="currentColor" d="${CLASS_SIGN[c]}"/></svg>`;
}
