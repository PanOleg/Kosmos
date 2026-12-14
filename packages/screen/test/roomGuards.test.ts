import { describe, expect, test } from 'vitest';
import {
  PROTOCOL_VERSION,
  type ControllerMessage,
  type ScreenMessage,
} from '@horizon/sim/protocol';
import { MIRROR_MAX, MirrorHost, RESYNC_MIN_MS } from '../src/net/mirrorHost';
import { ROOM_ALPHABET, roomCode } from '../src/net/roomCode';
import type { Link } from '../src/net/transport';

// Пункт 1.1-19 (приватність і безпека, розділ 8): дешеві запобіжники кімнати.
class FakeLink implements Link {
  open = true;
  sent: ScreenMessage[] = [];
  onReliable: (m: ControllerMessage) => void = () => {};
  onUnreliable: (v: DataView) => void = () => {};
  onClose: () => void = () => {};
  constructor(readonly id: string) {}
  sendReliable(m: ScreenMessage) {
    this.sent.push(m);
  }
  sendUnreliable() {}
  close() {
    this.open = false;
    this.onClose();
  }
}

describe('другі екрани', () => {
  test(`не більше ${MIRROR_MAX}; зайвий дістає відмову «місць немає»`, () => {
    const h = new MirrorHost();
    h.log = () => {};
    const links = Array.from({ length: MIRROR_MAX + 1 }, (_, i) => new FakeLink(`m${i}`));
    for (const l of links) h.add(l, PROTOCOL_VERSION);
    expect(h.count).toBe(MIRROR_MAX);
    expect(links[MIRROR_MAX]!.sent).toContainEqual({ t: 'full', reason: 'full' });
    // Місце звільнилось — наступний проходить.
    links[0]!.close();
    const late = new FakeLink('late');
    h.add(late, PROTOCOL_VERSION);
    expect(h.count).toBe(MIRROR_MAX);
  });

  test(`resync — не частіше ніж раз на ${RESYNC_MIN_MS / 1000} с від одного дзеркала`, () => {
    let now = 0;
    const h = new MirrorHost(() => now);
    h.log = () => {};
    const l = new FakeLink('m');
    h.add(l, PROTOCOL_VERSION);
    l.onReliable({ t: 'resync' });
    expect(h.wants(l)).toBe(true);
    h.forget(l);
    now += 1000;
    l.onReliable({ t: 'resync' });
    expect(h.wants(l)).toBe(false);
    now += RESYNC_MIN_MS;
    l.onReliable({ t: 'resync' });
    expect(h.wants(l)).toBe(true);
  });
});

describe('код кімнати', () => {
  test('4 знаки з абетки, з криптографічного генератора', () => {
    let calls = 0;
    const fake = {
      getRandomValues<T extends ArrayBufferView | null>(a: T): T {
        calls++;
        const u = a as unknown as Uint32Array;
        for (let i = 0; i < u.length; i++) u[i] = i * 7;
        return a;
      },
    };
    const code = roomCode(fake);
    expect(code).toHaveLength(4);
    for (const ch of code) expect(ROOM_ALPHABET).toContain(ch);
    expect(calls).toBe(1);
    expect(roomCode()).toMatch(/^[A-Z2-9]{4}$/);
  });
});
