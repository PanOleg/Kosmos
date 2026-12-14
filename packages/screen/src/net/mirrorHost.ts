import {
  hashState,
  packValue,
  takeSnapshot,
  toBase64,
  type ClassId,
  type Game,
  type PlayerInput,
  type SessionSettings,
} from '@horizon/sim';
import {
  MIRROR_HASH_EVERY,
  PROTOCOL_VERSION,
  encodeMirrorInput,
  type DroppedInfo,
  type LobbySlotInfo,
  type MirrorMessage,
  type PauseInfo,
} from '@horizon/sim/protocol';
import type { Link } from './transport';
import { logNet } from '../diag';

/**
 * Частина знімка в одному повідомленні. JSON-канал PeerJS не ділить повідомлення сам і
 * рве з'єднання на більших за ~16 КБ (chunkedMTU), тож ділимо самі з запасом на обгортку.
 */
const SNAP_CHUNK = 12_000;

type StartMsg = Extract<MirrorMessage, { t: 'mStart' }>;

/**
 * Запобіжники від стороннього, що вгадав код (пункт 1.1-19; приватність і безпека, розділ 8):
 * не більше двох других екранів і не частіше одного знімка на 5 с від кожного — знімок
 * серіалізує весь стан, і часті прохання гальмували б хост.
 */
export const MIRROR_MAX = 2;
export const RESYNC_MIN_MS = 5000;

/**
 * Хост для других екранів (DECISIONS.md, п. 98). Другий екран — це той самий сайт з
 * ?watch=<код>: він під'єднується до кімнати, як пульт, але не займає слота, а прораховує
 * той самий бій сам — з вводу, який хост шле по тиках. Звідси й звук, ефекти та написи на
 * ньому без жодного окремого коду.
 */
export class MirrorHost {
  private readonly links = new Set<Link>();
  /** Хто чекає на повний знімок: новий посеред матчу або розійшовся з хостом. */
  private readonly want = new Set<Link>();
  private start: StartMsg | null = null;
  private from = -1;
  private inp: number[] = [];
  private hash: [number, number][] = [];
  private pings: number[] = [];
  private snapId = 0;
  private lobbyMsg: MirrorMessage | null = null;
  private lastPause: PauseInfo | null = null;
  private lastResume = 0;
  private lastDropped: DroppedInfo[] = [];
  /** Коли кожне дзеркало востаннє просило знімок. */
  private readonly resyncAt = new WeakMap<Link, number>();
  log: (text: string) => void = (text) => logNet(text);

  constructor(private readonly now: () => number = () => performance.now()) {}

  /** Чи чекає дзеркало на знімок (для тестів). */
  wants(link: Link): boolean {
    return this.want.has(link);
  }

  /** Знімок надіслано — більше не чекає. */
  forget(link: Link): void {
    this.want.delete(link);
  }

  get count(): number {
    return this.links.size;
  }

  /** Лінія, що надіслала {t:'watch'}. */
  add(link: Link, v: number): void {
    if (v !== PROTOCOL_VERSION) {
      link.sendReliable({ t: 'full', reason: 'version' });
      return;
    }
    if (this.links.size >= MIRROR_MAX) {
      this.log(`другий екран ${link.id.slice(0, 6)}: місць немає (${MIRROR_MAX})`);
      link.sendReliable({ t: 'full', reason: 'full' });
      return;
    }
    this.links.add(link);
    this.log(`другий екран ${link.id.slice(0, 6)} під'єднався (усього ${this.links.size})`);
    link.onReliable = (m) => {
      if (m.t === 'resync') {
        const now = this.now();
        const last = this.resyncAt.get(link);
        if (last !== undefined && now - last < RESYNC_MIN_MS) return;
        this.resyncAt.set(link, now);
        this.log(`другий екран ${link.id.slice(0, 6)} просить знімок`);
        this.want.add(link);
      }
    };
    link.onClose = () => {
      this.links.delete(link);
      this.want.delete(link);
      this.log(`другий екран ${link.id.slice(0, 6)} від'єднався`);
    };
    if (this.lobbyMsg) link.sendReliable(this.lobbyMsg);
    if (this.start) {
      link.sendReliable({ ...this.start, live: true });
      this.want.add(link);
    }
  }

  /** Стан лобі для другого екрана: код кімнати (його QR), гравці, карта. */
  lobby(room: string, slots: LobbySlotInfo[], map: string): void {
    const msg: MirrorMessage = { t: 'mLobby', room, slots, map };
    const key = JSON.stringify(msg);
    if (this.lobbyMsg && JSON.stringify(this.lobbyMsg) === key) return;
    this.lobbyMsg = msg;
    for (const l of this.links) l.sendReliable(msg);
  }

  beginMatch(settings: SessionSettings, seed: number, classes: ClassId[], skins: string[]): void {
    this.start = { t: 'mStart', settings, seed, classes, skins };
    this.from = -1;
    this.inp = [];
    this.hash = [];
    this.pings = [];
    // Матч почався з нуля: знімок не потрібен — дзеркало створює ту саму гру само.
    this.want.clear();
    for (const l of this.links) l.sendReliable(this.start);
  }

  endMatch(): void {
    if (!this.start) return;
    this.start = null;
    this.want.clear();
    for (const l of this.links) l.sendReliable({ t: 'mEnd' });
  }

  ping(slot: number): void {
    if (this.links.size) this.pings.push(slot);
  }

  /** Перед кроком: ввід цього тику (і знімок, якщо хтось чекає — саме стан до кроку). */
  beforeStep(game: Game, inputs: readonly PlayerInput[]): void {
    if (!this.links.size || !this.start) return;
    const tick = game.state.tick;
    if (this.want.size) {
      // Спершу — те, що вже в буфері: у лінії все йде по порядку, дзеркало відкине старше.
      if (this.inp.length) this.send(this.lastPause, this.lastResume, this.lastDropped);
      const data = takeSnapshot(game);
      const id = ++this.snapId;
      const n = Math.ceil(data.length / SNAP_CHUNK);
      for (const l of this.want)
        for (let i = 0; i < n; i++)
          l.sendReliable({
            t: 'mSnap',
            id,
            i,
            n,
            data: data.slice(i * SNAP_CHUNK, (i + 1) * SNAP_CHUNK),
          });
      this.log(`знімок тику ${tick} (${Math.round(data.length / 1024)} КБ) → ${this.want.size}`);
      this.want.clear();
    }
    if (this.from < 0) this.from = tick;
    for (const p of inputs) encodeMirrorInput(this.inp, p);
  }

  afterStep(game: Game): void {
    if (!this.links.size || !this.start) return;
    const tick = game.state.tick;
    if (tick % MIRROR_HASH_EVERY === 0) this.hash.push([tick, hashState(game.state)]);
  }

  /** Раз на кадр: накопичене за кадр одним повідомленням (і на паузі — її стан). */
  flush(pause: PauseInfo | null, resumeIn: number, dropped: DroppedInfo[]): void {
    this.lastPause = pause;
    this.lastResume = resumeIn;
    this.lastDropped = dropped;
    if (!this.links.size || !this.start) return;
    this.send(pause, resumeIn, dropped);
  }

  private send(pause: PauseInfo | null, resumeIn: number, dropped: DroppedInfo[]): void {
    const msg: MirrorMessage = {
      t: 'mTicks',
      from: this.from,
      inp: toBase64(packValue(this.inp)),
      hash: this.hash,
      pause,
      resumeIn,
      dropped,
      pings: this.pings,
    };
    for (const l of this.links) l.sendReliable(msg);
    this.from = -1;
    this.inp = [];
    this.hash = [];
    this.pings = [];
  }
}
