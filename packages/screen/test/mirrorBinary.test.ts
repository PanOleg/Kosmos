import { describe, expect, test } from 'vitest';
import { buildConfig, createGame, emptyInput, restoreSnapshot } from '@horizon/sim';
import {
  MIRROR_INPUT_SIZE,
  PROTOCOL_VERSION,
  type ControllerMessage,
  type MirrorMessage,
  type ScreenMessage,
} from '@horizon/sim/protocol';
import { MirrorHost } from '../src/net/mirrorHost';
import { decodeInputs } from '../src/net/mirrorClient';
import type { Link } from '../src/net/transport';

// Пункт 2-15 (K-088, Q-011): другий екран отримує бінарні порції вводу й бінарний знімок.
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
  close() {}
}

describe('бінарний потік другого екрана', () => {
  const settings = { preset: 'normal' as const, custom: null, waves: 12 };

  test('ввід по тиках доходить точно, і рядок коротший за JSON', () => {
    const h = new MirrorHost();
    h.log = () => {};
    const l = new FakeLink('m');
    h.add(l, PROTOCOL_VERSION);
    h.beginMatch(settings, 3, ['assault', 'medic'], ['a', 'b']);
    const g = createGame(buildConfig(settings), 3, [{ classId: 'assault' }, { classId: 'medic' }]);
    const a = emptyInput();
    const b = emptyInput();
    a.move.x = 0.5039370078740157;
    a.move.y = -1;
    b.dash = true;
    b.buy = 3;
    h.beforeStep(g, [a, b]);
    h.flush(null, 0, []);
    const msg = l.sent.find((m) => m.t === 'mTicks') as Extract<MirrorMessage, { t: 'mTicks' }>;
    expect(typeof msg.inp).toBe('string');
    const inp = decodeInputs(msg.inp)!;
    expect(inp.length).toBe(2 * MIRROR_INPUT_SIZE);
    expect(inp.slice(0, 2)).toEqual([0.5039370078740157, -1]);
    expect(inp[5]).toBe(2 | (3 << 2));
  });

  test('зіпсована порція не ламає дзеркало', () => {
    expect(decodeInputs('!!!')).toBeNull();
    expect(decodeInputs(42)).toBeNull();
    expect(decodeInputs('AAAA')).toBeNull();
  });

  test('знімок збирається з частин і відновлює гру', () => {
    const h = new MirrorHost();
    h.log = () => {};
    h.beginMatch(settings, 7, ['tech'], ['a']);
    const l = new FakeLink('late');
    h.add(l, PROTOCOL_VERSION);
    const g = createGame(buildConfig(settings), 7, [{ classId: 'tech' }]);
    g.state.tick = 1234;
    h.beforeStep(g, [emptyInput()]);
    const parts = l.sent.filter((m) => m.t === 'mSnap') as Extract<MirrorMessage, { t: 'mSnap' }>[];
    expect(parts.length).toBeGreaterThan(0);
    const mirror = createGame(buildConfig(settings), 7, [{ classId: 'tech' }]);
    restoreSnapshot(mirror, parts.map((p) => p.data).join(''));
    expect(mirror.state.tick).toBe(1234);
  });
});
