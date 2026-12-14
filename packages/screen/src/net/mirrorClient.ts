import Peer, { type DataConnection } from 'peerjs';
import {
  MIRROR_INPUT_SIZE,
  PROTOCOL_VERSION,
  decodeMirrorInput,
  emptyInput,
  type ControllerMessage,
  type DroppedInfo,
  type LobbySlotInfo,
  type MirrorMessage,
  type PauseInfo,
  type PlayerInput,
  type ScreenMessage,
} from '@horizon/sim/protocol';
import { fromBase64, unpackValue, type ClassId, type SessionSettings } from '@horizon/sim';
import { PEER_PREFIX, PEER_SERVER } from './peerjsHost';
import { HOST_ID } from './localHost';
import { iceServers } from './ice';
import { logErr, logNet, watchPeer } from '../diag';

export type MirrorState = 'connecting' | 'open' | 'lost' | 'version' | 'full';

export interface MirrorStart {
  settings: SessionSettings;
  seed: number;
  classes: ClassId[];
  skins: string[];
  live?: boolean;
}

/** Запас тиків перед стартом відтворення: згладжує нерівний прихід кадрів хоста (~67 мс). */
const PREBUFFER = 4;
/** Більше стількох тиків у черзі — наздоганяємо (зайвий крок за кадр). */
const CATCH_UP = 10;

/**
 * Другий екран (DECISIONS.md, п. 98): під'єднання до кімнати хоста й черга його вводу.
 * main.ts щокадру бере звідси ввід для кроків (`next`) і звіряє хеш (`check`).
 */
export class MirrorClient {
  state: MirrorState = 'connecting';
  onState: (s: MirrorState) => void = () => {};
  onLobby: (room: string, slots: LobbySlotInfo[], map: string) => void = () => {};
  onStart: (s: MirrorStart) => void = () => {};
  /** Повний знімок зібрано: (тик, json). */
  onSnapshot: (json: string) => void = () => {};
  onEnd: () => void = () => {};
  onPing: (slot: number) => void = () => {};

  pause: PauseInfo | null = null;
  resumeIn = 0;
  dropped: DroppedInfo[] = [];

  /** Ввід по тиках: inputs[k] — для тику base + k. */
  private base = 0;
  private queue: number[][] = [];
  private players = 0;
  private readonly hashes = new Map<number, number>();
  private started = false;
  /** Чекаємо знімка: відтворення стоїть, звірка не діє. */
  private waitingSnap = false;
  private snapParts: string[] = [];
  private snapId = -1;
  private send: (m: ControllerMessage) => void = () => {};

  constructor(
    private readonly room: string,
    local: boolean,
  ) {
    if (local) this.local();
    else void iceServers().then((ice) => this.peer(ice));
  }

  // ---------- Черга ----------

  /** Новий матч: гра на дзеркалі вже створена з того самого конфігу й сіду. */
  reset(players: number, live = false): void {
    this.base = 0;
    this.queue = [];
    this.players = players;
    this.hashes.clear();
    this.started = false;
    this.waitingSnap = live;
  }

  /** Скільки тиків можна прорахувати, починаючи з tick. */
  available(tick: number): number {
    if (this.waitingSnap) return 0;
    const n = this.base + this.queue.length - tick;
    if (!this.started) {
      if (n < PREBUFFER) return 0;
      this.started = true;
    }
    return Math.max(0, n);
  }

  /** Відставання більше за норму — main.ts робить зайвий крок за кадр. */
  behind(tick: number): boolean {
    return this.available(tick) > CATCH_UP;
  }

  /** Ввід тику tick у out (по гравцю); false — ще не прийшов. */
  next(tick: number, out: PlayerInput[]): boolean {
    const k = tick - this.base;
    const row = this.queue[k];
    if (!row) return false;
    for (let i = 0; i < out.length; i++) decodeMirrorInput(row, i * MIRROR_INPUT_SIZE, out[i]!);
    // Прораховане вже не знадобиться: черга не росте весь матч.
    if (k > 120) {
      this.queue.splice(0, k);
      this.base += k;
    }
    return true;
  }

  /** Після кроку: стан розійшовся з хостом — просимо знімок. */
  /** Скільки разів стан розійшовся з хостом (для наскрізних тестів і журналу). */
  mismatches = 0;

  check(tick: number, hash: () => number): void {
    const want = this.hashes.get(tick);
    if (want === undefined) return;
    this.hashes.delete(tick);
    if (this.waitingSnap || hash() === want) return;
    this.mismatches++;
    logNet(`другий екран розійшовся з хостом на тику ${tick} — прошу знімок`);
    this.requestSnapshot();
  }

  requestSnapshot(): void {
    this.waitingSnap = true;
    this.send({ t: 'resync' });
  }

  /** Знімок застосовано: відтворення далі з його тику. */
  resumeAt(tick: number): void {
    this.waitingSnap = false;
    this.started = false;
    const drop = tick - this.base;
    if (drop > 0) {
      this.queue.splice(0, drop);
      this.base = tick;
    } else if (drop < 0) {
      // Знімок новіший за все, що вже прийшло: решта прийде після нього.
      this.queue = [];
      this.base = tick;
    }
    for (const t of this.hashes.keys()) if (t <= tick) this.hashes.delete(t);
  }

  private onMessage(m: ScreenMessage): void {
    if (m.t === 'full' && m.reason === 'version') {
      this.setState('version');
      return;
    }
    // Других екранів у кімнаті вже досить (пункт 1.1-19): оновлення сторінки спробує знову.
    if (m.t === 'full') {
      this.setState('full');
      return;
    }
    if (!m.t.startsWith('m')) return;
    const msg = m as MirrorMessage;
    switch (msg.t) {
      case 'mLobby':
        this.onLobby(msg.room, msg.slots, msg.map);
        break;
      case 'mStart':
        this.onStart(msg);
        break;
      case 'mSnap':
        if (msg.id !== this.snapId) {
          this.snapId = msg.id;
          this.snapParts = [];
        }
        this.snapParts[msg.i] = msg.data;
        if (this.snapParts.filter((x) => x !== undefined).length === msg.n) {
          const data = this.snapParts.join('');
          this.snapParts = [];
          this.waitingSnap = true;
          this.onSnapshot(data);
        }
        break;
      case 'mTicks': {
        this.pause = msg.pause;
        this.resumeIn = msg.resumeIn;
        this.dropped = msg.dropped;
        for (const s of msg.pings) this.onPing(s);
        for (const [tick, h] of msg.hash) this.hashes.set(tick, h);
        if (msg.from < 0 || !this.players) break;
        const per = this.players * MIRROR_INPUT_SIZE;
        const inp = decodeInputs(msg.inp);
        if (!inp) break;
        const rows = inp.length / per;
        for (let r = 0; r < rows; r++) {
          const tick = msg.from + r;
          const k = tick - this.base;
          if (k < 0) continue;
          // Проґавлене (дзеркало щойно прийшло посеред матчу) — дірки заповнить знімок.
          this.queue[k] = inp.slice(r * per, (r + 1) * per);
        }
        break;
      }
      case 'mEnd':
        this.onEnd();
        break;
    }
  }

  private setState(s: MirrorState): void {
    if (this.state === s) return;
    this.state = s;
    this.onState(s);
  }

  // ---------- З'єднання ----------

  private hello(): void {
    this.send({ t: 'watch', v: PROTOCOL_VERSION });
  }

  /** ?net=local: кімната в сусідній вкладці (screen/src/net/localHost.ts). */
  private local(): void {
    const id = Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(36)).join(
      '',
    );
    const ch = new BroadcastChannel(`horizon-local-${this.room}`);
    window.addEventListener('pagehide', () => ch.postMessage({ k: 'bye', from: id }));
    ch.onmessage = (e: MessageEvent<{ k: string; from: string; to?: string; data: unknown }>) => {
      const f = e.data;
      if (f.from !== HOST_ID || (f.to && f.to !== id)) return;
      if (f.k === 'rel') this.onMessage(f.data as ScreenMessage);
    };
    this.send = (m) => ch.postMessage({ k: 'rel', from: id, to: HOST_ID, data: m });
    ch.postMessage({ k: 'hello', from: id });
    this.setState('open');
    this.hello();
  }

  private peer(ice: RTCIceServer[]): void {
    let conn: DataConnection | null = null;
    let timer = 0;
    const peer = new Peer({ ...PEER_SERVER, config: { iceServers: ice } });
    const retry = (why: string) => {
      if (this.state === 'version') return;
      logNet(`другий екран: ${why} — повтор за 3 с`);
      conn?.close();
      conn = null;
      this.setState(this.state === 'open' ? 'lost' : this.state);
      window.clearTimeout(timer);
      timer = window.setTimeout(call, 3000);
    };
    const call = () => {
      window.clearTimeout(timer);
      if (peer.destroyed) return;
      if (peer.disconnected) {
        peer.reconnect();
        return;
      }
      if (!peer.open) return;
      const c = peer.connect(PEER_PREFIX + this.room, { serialization: 'json', reliable: true });
      conn = c;
      logNet(`другий екран: дзвоню в кімнату ${this.room}`);
      if (c.peerConnection) watchPeer(c.peerConnection, 'головний екран');
      // Дзвінок у нікуди помилки не дає: строк на відкриття.
      timer = window.setTimeout(() => c === conn && retry('немає відповіді'), 8000);
      c.on('open', () => {
        if (c !== conn) return;
        window.clearTimeout(timer);
        this.send = (m) => c.open && void c.send(m);
        this.setState('open');
        this.hello();
        const pc = c.peerConnection;
        pc.addEventListener('iceconnectionstatechange', () => {
          const s = pc.iceConnectionState;
          if (s === 'failed' || s === 'closed') retry(`ICE ${s}`);
        });
      });
      c.on('data', (d) => c === conn && this.onMessage(d as ScreenMessage));
      c.on('close', () => c === conn && retry('канал закрився'));
      c.on('error', (err) => {
        logErr('другий екран', err);
        if (c === conn) retry('помилка каналу');
      });
    };
    peer.on('open', call);
    peer.on('error', (err) => {
      logErr('другий екран: сигналінг', err);
      if (this.state !== 'open') retry('сигналінг');
    });
    peer.on('disconnected', () => {
      if (this.state !== 'open') window.setTimeout(() => !peer.destroyed && peer.reconnect(), 1000);
    });
  }
}

export function blankInputs(n: number): PlayerInput[] {
  return Array.from({ length: n }, emptyInput);
}

/** Ввід порції mTicks (пункт 2-15): base64 → packValue-масив чисел; зіпсоване — null. */
export function decodeInputs(data: unknown): number[] | null {
  if (typeof data !== 'string') return null;
  try {
    const v = unpackValue(fromBase64(data));
    return Array.isArray(v) && v.every((x) => typeof x === 'number') ? (v as number[]) : null;
  } catch {
    return null;
  }
}
