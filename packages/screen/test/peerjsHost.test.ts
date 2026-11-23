import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

/** Підробка Peer: події викликаємо вручну. */
const { FakePeer } = vi.hoisted(() => {
  class FakePeer {
    static all: FakePeer[] = [];
    destroyed = false;
    disconnected = false;
    reconnects = 0;
    private readonly handlers = new Map<string, ((arg?: unknown) => void)[]>();
    constructor(readonly id: string) {
      FakePeer.all.push(this);
    }
    on(evt: string, fn: (arg?: unknown) => void) {
      this.handlers.set(evt, [...(this.handlers.get(evt) ?? []), fn]);
    }
    emit(evt: string, arg?: unknown) {
      for (const fn of this.handlers.get(evt) ?? []) fn(arg);
    }
    disconnect() {
      this.disconnected = true;
      this.emit('disconnected');
    }
    reconnect() {
      this.disconnected = false;
      this.reconnects++;
    }
    destroy() {
      this.destroyed = true;
    }
  }
  return { FakePeer };
});

vi.mock('peerjs', () => ({ default: FakePeer }));
vi.mock('../src/net/ice', () => ({ iceServers: () => Promise.resolve([]) }));
vi.mock('../src/diag', () => ({
  logErr: () => {},
  logNet: () => {},
  viaRelay: () => Promise.resolve(null),
  watchPeer: () => {},
}));

import { PeerJsHost } from '../src/net/peerjsHost';
import { RoomTakenError } from '../src/net/transport';

/** Мінімальне вікно: слухачі за правилами браузера (той самий обробник двічі не додається). */
function fakeWindow() {
  const listeners = new Map<string, Set<() => void>>();
  return {
    listeners,
    addEventListener(evt: string, fn: () => void) {
      if (!listeners.has(evt)) listeners.set(evt, new Set());
      listeners.get(evt)!.add(fn);
    },
    removeEventListener(evt: string, fn: () => void) {
      listeners.get(evt)?.delete(fn);
    },
    fire(evt: string) {
      for (const fn of [...(listeners.get(evt) ?? [])]) fn();
    },
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms) as unknown as number,
    clearTimeout: (id: number) => clearTimeout(id),
  };
}

describe('PeerJsHost', () => {
  let win: ReturnType<typeof fakeWindow>;
  beforeEach(() => {
    vi.useFakeTimers();
    FakePeer.all = [];
    win = fakeWindow();
    vi.stubGlobal('window', win);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** Спроба відкрити кімнату; чим вона скінчиться, вирішує тест через останній FakePeer. */
  async function attempt(host: PeerJsHost, code: string) {
    const p = host.start(code);
    p.catch(() => {});
    // start чекає на ICE-сервери — даємо промісу дійти до створення Peer.
    await vi.advanceTimersByTimeAsync(0);
    return { p, peer: FakePeer.all.at(-1)! };
  }

  test('room-open retries keep a single «online» listener; stop removes it', async () => {
    const host = new PeerJsHost();
    for (let i = 0; i < 3; i++) {
      const { p, peer } = await attempt(host, `AAA${i}`);
      peer.emit('error', { type: 'network' });
      await expect(p).rejects.toBeDefined();
      expect(peer.destroyed).toBe(true);
    }
    const { p, peer } = await attempt(host, 'BBBB');
    peer.emit('open');
    await p;
    expect(FakePeer.all).toHaveLength(4);
    expect(win.listeners.get('online')?.size).toBe(1);

    // Мережа повернулась: сигналінг перевідкривається рівно один раз і лише в живого peer.
    win.fire('online');
    expect(peer.disconnected).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(peer.reconnects).toBe(1);
    for (const old of FakePeer.all.slice(0, 3)) {
      expect(old.disconnected).toBe(false);
      expect(old.reconnects).toBe(0);
    }

    host.stop();
    expect(win.listeners.get('online')?.size).toBe(0);
    expect(peer.destroyed).toBe(true);
  });

  test('several «disconnected» in a row schedule one reconnect; none after stop', async () => {
    const host = new PeerJsHost();
    const { p, peer } = await attempt(host, 'CCCC');
    peer.emit('open');
    await p;
    peer.disconnected = true;
    peer.emit('disconnected');
    peer.emit('disconnected');
    await vi.advanceTimersByTimeAsync(1000);
    expect(peer.reconnects).toBe(1);

    peer.disconnected = true;
    peer.emit('disconnected');
    host.stop();
    peer.destroyed = false; // навіть якби peer вижив, таймер уже знято
    await vi.advanceTimersByTimeAsync(5000);
    expect(peer.reconnects).toBe(1);
  });

  test('a taken room code is reported as RoomTakenError', async () => {
    const { p, peer } = await attempt(new PeerJsHost(), 'DDDD');
    peer.emit('error', { type: 'unavailable-id' });
    await expect(p).rejects.toBeInstanceOf(RoomTakenError);
  });
});
