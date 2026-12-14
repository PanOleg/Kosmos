import { describe, expect, test } from 'vitest';
import { createGame } from '@horizon/sim';
import {
  INPUT_PACKET_SIZE,
  PROTOCOL_VERSION,
  encodeInput,
  type ControllerMessage,
  type ScreenMessage,
} from '@horizon/sim/protocol';
import { INPUT_STALE_MS, LobbyHost } from '../src/net/lobby';
import type { Link } from '../src/net/transport';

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
  last<T extends ScreenMessage['t']>(t: T) {
    return [...this.sent].reverse().find((m) => m.t === t) as
      Extract<ScreenMessage, { t: T }> | undefined;
  }
}

function setup() {
  let clock = 0;
  let tok = 0;
  const host = new LobbyHost(
    () => clock,
    () => `tok${++tok}`,
  );
  const join = (id: string, token = '') => {
    const l = new FakeLink(id);
    host.attach(l);
    l.onReliable({ t: 'hello', v: PROTOCOL_VERSION, token });
    return l;
  };
  return { host, join, advance: (ms: number) => (clock += ms) };
}

describe('lobby', () => {
  test('a controller from another build is accepted and logged once (1.1-17)', () => {
    const host = new LobbyHost(
      () => 0,
      () => 'tok',
      'b2',
    );
    const lines: string[] = [];
    host.log = (t) => lines.push(t);
    for (const id of ['a', 'b']) {
      const l = new FakeLink(id);
      host.attach(l);
      l.onReliable({ t: 'hello', v: PROTOCOL_VERSION, token: '', build: 'b1' });
      expect(l.last('welcome')).toBeDefined();
    }
    const same = new FakeLink('c');
    host.attach(same);
    same.onReliable({ t: 'hello', v: PROTOCOL_VERSION, token: '', build: 'b2' });
    expect(lines.filter((t) => t.includes('іншої збірки'))).toEqual([
      'пульт з іншої збірки: b1, екран — b2 (версія протоколу та сама)',
    ]);
  });

  test('phones get slots and distinct classes', () => {
    const { host, join } = setup();
    const a = join('a');
    const b = join('b');
    expect(a.last('welcome')?.slot).toBe(0);
    expect(b.last('welcome')?.slot).toBe(1);
    expect(host.slots[0]!.classId).toBe('assault');
    expect(host.slots[1]!.classId).toBe('engineer');
  });

  test('a taken class cannot be picked', () => {
    const { host, join } = setup();
    join('a');
    const b = join('b');
    b.onReliable({ t: 'class', classId: 'assault' });
    expect(host.slots[1]!.classId).toBe('engineer');
    b.onReliable({ t: 'class', classId: 'medic' });
    expect(host.slots[1]!.classId).toBe('medic');
  });

  test('a role can be dropped: the class is free again and «ready» is cleared', () => {
    const { host, join } = setup();
    const a = join('a');
    const b = join('b');
    a.onReliable({ t: 'ready', ready: true });
    a.onReliable({ t: 'class', classId: null });
    expect(host.slots[0]).toMatchObject({ classId: null, ready: false });
    expect(host.canStart()).toBe(false);
    b.onReliable({ t: 'class', classId: 'assault' });
    expect(host.slots[1]!.classId).toBe('assault');
    // Сміття з мережі клас не змінює.
    b.onReliable({ t: 'class', classId: 'wizard' as never });
    expect(host.slots[1]!.classId).toBe('assault');
  });

  test('a phone takes a class from a bot or an offline phone, never from a live player', () => {
    const { host, join } = setup();
    const a = join('a');
    const bot = host.addLocal('bot')!;
    expect(bot.classId).toBe('engineer');
    a.onReliable({ t: 'class', classId: 'engineer' });
    expect(host.slots[0]!.classId).toBe('engineer');
    expect(bot.classId).toBe('assault');
    const c = join('c');
    expect(host.slots[2]!.classId).toBe('medic');
    c.onReliable({ t: 'class', classId: 'engineer' });
    expect(host.slots[2]!.classId).toBe('medic');
    c.close();
    a.onReliable({ t: 'class', classId: 'medic' });
    expect(host.slots[0]!.classId).toBe('medic');
    expect(host.slots[2]!.classId).toBe('engineer');
  });

  test('a reloaded controller starts input numbering from zero and still steers', () => {
    const { host, join } = setup();
    const a = join('a');
    const token = a.last('welcome')!.token;
    const v = new DataView(new ArrayBuffer(INPUT_PACKET_SIZE));
    encodeInput(v, 5000, { move: { x: 1, y: 0 }, ability: false, dash: false, buy: 0 });
    a.onUnreliable(v);
    const again = join('a2', token);
    expect(again.last('welcome')?.slot).toBe(0);
    expect(host.slots[0]!.input.move.x).toBe(0);
    encodeInput(v, 0, { move: { x: -1, y: 0 }, ability: false, dash: false, buy: 0 });
    again.onUnreliable(v);
    expect(host.slots[0]!.input.move.x).toBe(-1);
  });

  test('host reports refusals and losses; controller log lines are passed on', () => {
    const { host, join } = setup();
    const log: string[] = [];
    host.log = (t) => log.push(t);
    const got: unknown[] = [];
    host.onLog = (slot, lines) => got.push([slot, lines]);
    const a = join('a');
    a.onReliable({ t: 'log', lines: ['x'] });
    expect(got).toEqual([[0, ['x']]]);
    for (const id of ['b', 'c', 'd', 'e']) join(id);
    a.close();
    expect(log.some((l) => l.includes('місця зайняті'))).toBe(true);
    expect(log.some((l) => l.startsWith('P1:') && l.includes('утрачено'))).toBe(true);
  });

  test('a retrying refused controller is logged once until the lobby changes', () => {
    const { host, join } = setup();
    const log: string[] = [];
    host.log = (t) => log.push(t);
    const a = join('a');
    for (const id of ['b', 'c', 'd']) join(id);
    const refusals = () => log.filter((l) => l.startsWith('відмова пульту')).length;
    // Пульт без місця повторює спробу кожні кілька секунд — щоразу новою лінією.
    for (let i = 0; i < 5; i++) expect(join(`e${i}`).last('full')?.reason).toBe('full');
    expect(refusals()).toBe(1);
    // Інша причина — окремий рядок, теж один.
    for (let i = 0; i < 3; i++) {
      const l = new FakeLink(`old${i}`);
      host.attach(l);
      l.onReliable({ t: 'hello', v: PROTOCOL_VERSION - 1, token: '' });
    }
    expect(refusals()).toBe(2);
    // У лобі щось змінилось (гравець натиснув «Готовий»): наступна відмова знову новина.
    a.onReliable({ t: 'ready', ready: true });
    join('e9');
    join('e10');
    expect(refusals()).toBe(3);
  });

  test('a full lobby frees an offline phone (oldest first) or a bot for a newcomer', () => {
    const { host, join, advance } = setup();
    const a = join('a');
    const b = join('b');
    join('c');
    host.addLocal('bot');
    b.close();
    advance(1000);
    a.close();
    const e = join('e');
    expect(e.last('welcome')?.slot).toBe(1);
    const f = join('f');
    expect(f.last('welcome')?.slot).toBe(0);
    const g = join('g');
    expect(g.last('welcome')?.slot).toBe(3);
    expect(join('h').last('full')?.reason).toBe('full');
  });

  test('unchanged status is not resent ten times a second, only once a second', () => {
    const { host, join, advance } = setup();
    const a = join('a');
    const count = () => a.sent.filter((m) => m.t === 'status').length;
    advance(200);
    host.update();
    const first = count();
    for (let i = 0; i < 8; i++) {
      advance(100);
      host.update();
    }
    expect(count()).toBe(first);
    advance(300);
    host.update();
    expect(count()).toBe(first + 1);
    // Зміна йде одразу.
    a.onReliable({ t: 'class', classId: 'tech' });
    advance(100);
    host.update();
    expect(count()).toBe(first + 2);
  });

  test('fifth player is rejected', () => {
    const { join } = setup();
    for (const id of ['a', 'b', 'c', 'd']) join(id);
    expect(join('e').last('full')?.reason).toBe('full');
  });

  test('match starts only when everyone is ready', () => {
    const { host, join } = setup();
    const a = join('a');
    host.addLocal('keyboard');
    expect(host.canStart()).toBe(false);
    a.onReliable({ t: 'ready', ready: true });
    expect(host.canStart()).toBe(true);
  });

  test('reconnect with token returns to the same slot mid-match', () => {
    const { host, join, advance } = setup();
    join('x');
    const a = join('a');
    const token = a.last('welcome')!.token;
    for (const s of host.slots) if (s) s.ready = true;
    const order = host.slots.filter((s) => s !== null);
    host.beginMatch(
      createGame(
        undefined,
        1,
        order.map((s) => ({ classId: s.classId! })),
      ),
      order,
    );
    // Поки всі пульти на зв'язку, новий незнайомий пульт під час матчу не впускаємо.
    expect(join('stranger').last('full')?.reason).toBe('inMatch');
    a.close();
    advance(6000);
    expect(host.botControlled(host.slots[1]!)).toBe(true);
    const back = join('a2', token);
    expect(back.last('welcome')?.slot).toBe(1);
    expect(host.slots[1]!.classId).toBe('engineer');
    expect(host.botControlled(host.slots[1]!)).toBe(false);
  });

  test('mid-match a controller without a token takes the seat that lost its phone', () => {
    const { host, join } = setup();
    join('x');
    const a = join('a');
    const token = a.last('welcome')!.token;
    for (const s of host.slots) if (s) s.ready = true;
    const order = host.slots.filter((s) => s !== null);
    host.beginMatch(
      createGame(
        undefined,
        1,
        order.map((s) => ({ classId: s.classId! })),
      ),
      order,
    );
    a.close();
    // Та сама людина відкрила пульт у новій вкладці: токена немає, але місце вільне.
    const fresh = join('a-new-tab');
    expect(fresh.last('welcome')?.slot).toBe(1);
    expect(host.botControlled(host.slots[1]!)).toBe(false);
    // Гість дістає власний токен і з ним повертається на те саме місце.
    const guestToken = fresh.last('welcome')!.token;
    expect(guestToken).not.toBe(token);
    fresh.close();
    expect(join('a-new-tab-2', guestToken).last('welcome')).toMatchObject({
      slot: 1,
      token: guestToken,
    });
  });

  /** Матч на трьох: x (0), a (1), b (2). */
  function trio() {
    const env = setup();
    const x = env.join('x');
    const a = env.join('a');
    const b = env.join('b');
    for (const s of env.host.slots) if (s) s.ready = true;
    const order = env.host.slots.filter((s) => s !== null);
    env.host.beginMatch(
      createGame(
        undefined,
        1,
        order.map((s) => ({ classId: s.classId! })),
      ),
      order,
    );
    return { ...env, x, a, b, tokenA: a.last('welcome')!.token, tokenB: b.last('welcome')!.token };
  }

  test('newcomer first, owner second: the owner reclaims the seat, the guest is refused', () => {
    const { host, join, a, tokenA } = trio();
    a.close();
    const guest = join('newcomer');
    expect(guest.last('welcome')?.slot).toBe(1);
    const guestToken = guest.last('welcome')!.token;
    // Зв'язок власника зник лише на кілька секунд: він повертається зі своїм токеном.
    const back = join('a2', tokenA);
    expect(back.last('welcome')).toMatchObject({ slot: 1, token: tokenA });
    expect(host.slots[1]!.link).toBe(back);
    expect(guest.last('full')?.reason).toBe('inMatch');
    // Токен гостя згас: по колу за місце ніхто не б'ється.
    expect(join('newcomer2', guestToken).last('full')?.reason).toBe('inMatch');
    expect(host.slots[1]!.link).toBe(back);
    // Ввід від гостя, що лишився без місця, героєм не керує.
    const v = new DataView(new ArrayBuffer(INPUT_PACKET_SIZE));
    encodeInput(v, 1, { move: { x: 1, y: 0 }, ability: false, dash: false });
    guest.onUnreliable(v);
    expect(host.slots[1]!.input.move.x).toBe(0);
  });

  test('owner first, newcomer second: the newcomer is refused while everyone is online', () => {
    const { host, join, a, tokenA } = trio();
    a.close();
    const back = join('a2', tokenA);
    expect(back.last('welcome')?.slot).toBe(1);
    expect(join('newcomer').last('full')?.reason).toBe('inMatch');
    expect(host.slots[1]!.link).toBe(back);
  });

  test('a displaced guest moves to another seat without a phone, if there is one', () => {
    const { host, join, a, b, tokenA, tokenB } = trio();
    a.close();
    b.close();
    const guest = join('newcomer');
    expect(guest.last('welcome')?.slot).toBe(1);
    const back = join('a2', tokenA);
    expect(host.slots[1]!.link).toBe(back);
    // Гостя пересаджено на місце b — з новим токеном; токен b теж лишається чинним.
    expect(guest.last('welcome')?.slot).toBe(2);
    expect(guest.last('full')).toBeUndefined();
    expect(host.slots[2]!.link).toBe(guest);
    const backB = join('b2', tokenB);
    expect(backB.last('welcome')).toMatchObject({ slot: 2, token: tokenB });
    expect(guest.last('full')?.reason).toBe('inMatch');
  });

  test('after the match the seat stays with whoever sits on it', () => {
    const { host, join, a, tokenA } = trio();
    a.close();
    const guest = join('newcomer');
    const guestToken = guest.last('welcome')!.token;
    host.endMatch();
    host.backToLobby();
    // Гість став власником: з його токеном повертаються на те саме місце.
    guest.close();
    expect(join('newcomer2', guestToken).last('welcome')?.slot).toBe(1);
    // Колишній власник у лобі — просто новий гравець на вільному місці.
    expect(join('a2', tokenA).last('welcome')?.slot).toBe(3);
    expect(host.slots[1]!.token).toBe(guestToken);
  });

  test('a repeated hello on the same link keeps the seat and the link', () => {
    const { host, a, tokenA } = trio();
    a.onReliable({ t: 'hello', v: PROTOCOL_VERSION, token: tokenA });
    expect(a.open).toBe(true);
    expect(host.slots[1]!.link).toBe(a);
    a.onReliable({ t: 'hello', v: PROTOCOL_VERSION, token: '' });
    expect(a.sent.filter((m) => m.t === 'welcome').every((m) => m.slot === 1)).toBe(true);
    expect(host.slots.filter((s) => s?.link === a)).toHaveLength(1);
  });

  test('input goes neutral when packets stop on an open link, and returns with the next one', () => {
    const { host, a, advance } = trio();
    const v = new DataView(new ArrayBuffer(INPUT_PACKET_SIZE));
    const logs: string[] = [];
    host.log = (t) => logs.push(t);
    encodeInput(v, 1, { move: { x: 1, y: 0 }, ability: true, dash: true, buy: 2 });
    a.onUnreliable(v);
    // Пульт шле ввід щонайменше 10 разів на секунду: 300 мс тиші — ще не привід.
    advance(300);
    host.update();
    expect(host.slots[1]!.input).toMatchObject({ move: { x: 1, y: 0 }, ability: true });
    advance(INPUT_STALE_MS - 300 + 1);
    host.update();
    expect(host.slots[1]!.input).toEqual({
      move: { x: 0, y: 0 },
      ability: false,
      dash: false,
      buy: 0,
    });
    // Місце лишається за гравцем: лінія відкрита, бот не втручається.
    advance(10000);
    host.update();
    expect(host.slots[1]!.link).toBe(a);
    expect(host.botControlled(host.slots[1]!)).toBe(false);
    expect(logs.filter((t) => t.includes('мовчить'))).toHaveLength(1);
    // Наступний пакет повертає керування.
    encodeInput(v, 2, { move: { x: 0, y: -1 }, ability: false, dash: false });
    a.onUnreliable(v);
    host.update();
    expect(host.slots[1]!.input.move.y).toBeCloseTo(-1);
  });

  test('fresh input is never neutralised; the keyboard has no staleness', () => {
    const { host, a, advance } = trio();
    const v = new DataView(new ArrayBuffer(INPUT_PACKET_SIZE));
    for (let i = 1; i <= 20; i++) {
      encodeInput(v, i, { move: { x: 1, y: 0 }, ability: false, dash: false });
      a.onUnreliable(v);
      advance(100);
      host.update();
      expect(host.slots[1]!.input.move.x).toBe(1);
    }
    const env = setup();
    const kb = env.host.addLocal('keyboard')!;
    kb.input.move.x = 1;
    env.advance(5000);
    env.host.update();
    expect(kb.input.move.x).toBe(1);
  });

  test('stale unordered input packets are dropped', () => {
    const { host, join } = setup();
    const a = join('a');
    const v = new DataView(new ArrayBuffer(INPUT_PACKET_SIZE));
    encodeInput(v, 10, { move: { x: 1, y: 0 }, ability: false, dash: false });
    a.onUnreliable(v);
    encodeInput(v, 9, { move: { x: -1, y: 0 }, ability: false, dash: false });
    a.onUnreliable(v);
    expect(host.slots[0]!.input.move.x).toBe(1);
  });

  /** Два пульти в матчі; повертає їхні лінки й токени. */
  function inMatch() {
    const env = setup();
    const a = env.join('a');
    const b = env.join('b');
    const order = env.host.slots.filter((s) => s !== null);
    env.host.beginMatch(
      createGame(
        undefined,
        1,
        order.map((s) => ({ classId: s.classId! })),
      ),
      order,
    );
    return { ...env, a, b, tokenB: b.last('welcome')!.token };
  }

  test('any controller pauses; resume counts down before the match runs', () => {
    const { host, a, b, advance } = inMatch();
    expect(host.running()).toBe(true);
    b.onReliable({ t: 'pause', on: true });
    expect(host.running()).toBe(false);
    expect(host.pause?.by).toBe(1);
    host.update();
    expect(a.last('status')?.pause?.by).toBe(1);
    a.onReliable({ t: 'pause', on: false });
    expect(host.pause).toBeNull();
    expect(host.running()).toBe(false);
    expect(host.resumeIn()).toBe(3);
    advance(3000);
    expect(host.running()).toBe(true);
  });

  test('disconnect: bot after 5 s by default, or wait on pause if someone asks', () => {
    const { host, join, a, b, tokenB, advance } = inMatch();
    b.close();
    advance(1000);
    expect(host.dropped()).toEqual([{ slot: 1, botIn: 4 }]);
    expect(host.running()).toBe(true);
    a.onReliable({ t: 'wait', slot: 1 });
    expect(host.running()).toBe(false);
    expect(host.pause?.waiting).toEqual([1]);
    expect(host.dropped()).toEqual([]);
    // Повернувся — пауза була лише через очікування, тож продовжуємо з відліком.
    join('b2', tokenB);
    expect(host.pause).toBeNull();
    expect(host.resumeIn()).toBe(3);
  });

  test('continuing without the awaited player hands them to the bot at once', () => {
    const { host, a, b, advance } = inMatch();
    b.close();
    a.onReliable({ t: 'wait', slot: 1 });
    advance(500);
    a.onReliable({ t: 'pause', on: false });
    expect(host.botControlled(host.slots[1]!)).toBe(true);
    expect(host.dropped()).toEqual([{ slot: 1, botIn: 0 }]);
  });

  test('manual pause stays on when the awaited player returns', () => {
    const { host, join, a, b, tokenB } = inMatch();
    b.close();
    a.onReliable({ t: 'pause', on: true });
    a.onReliable({ t: 'wait', slot: 1 });
    join('b2', tokenB);
    expect(host.pause).toEqual({ by: 0, waiting: [] });
  });

  test('when every human is gone the match waits instead of playing itself', () => {
    const { host, a, b } = inMatch();
    a.close();
    b.close();
    host.update();
    expect(host.running()).toBe(false);
    expect(host.pause?.waiting.sort()).toEqual([0, 1]);
  });

  test('gamepad slot (1.1-23): ready at once, shown as gamepad, counts as a human at the screen', () => {
    const env = setup();
    const a = env.join('a');
    const pad = env.host.addLocal('gamepad')!;
    expect(pad.ready).toBe(true);
    expect(env.host.lobbyInfo()[pad.index]?.kind).toBe('gamepad');
    a.onReliable({ t: 'ready', ready: true });
    const order = env.host.slots.filter((s) => s !== null);
    env.host.beginMatch(
      createGame(
        undefined,
        1,
        order.map((s) => ({ classId: s.classId! })),
      ),
      order,
    );
    a.close();
    env.host.update();
    // Пульт зник, але біля екрана є гравець із геймпадом: матч іде, пульт веде бот.
    expect(env.host.running()).toBe(true);
  });

  test('results reach every controller and «again» works only on the results screen', () => {
    const { host, a, b, join, tokenB } = inMatch();
    let again = 0;
    host.onAgain = () => again++;
    a.onReliable({ t: 'again' });
    expect(again).toBe(0);
    const summary = {
      won: true,
      wave: 11,
      waves: 11,
      seconds: 600,
      players: [],
      beatCore: true,
      endless: false,
      map: 'station',
      modifiers: [],
    };
    host.endMatch(summary);
    expect(a.last('results')?.slot).toBe(0);
    expect(b.last('results')?.slot).toBe(1);
    // Перепідключився на екрані результатів — теж бачить підсумок.
    expect(join('b2', tokenB).last('results')?.summary.wave).toBe(11);
    a.onReliable({ t: 'again' });
    expect(again).toBe(1);
  });

  test('ping reaches the screen with the player index, at most once per 2 s, only in a match', () => {
    const lob = setup();
    const pings: number[] = [];
    lob.host.onPing = (i) => pings.push(i);
    lob.join('x').onReliable({ t: 'ping' });
    expect(pings).toEqual([]);
    const { host, a, b, advance } = inMatch();
    host.onPing = (i) => pings.push(i);
    b.onReliable({ t: 'ping' });
    b.onReliable({ t: 'ping' });
    a.onReliable({ t: 'ping' });
    expect(pings).toEqual([1, 0]);
    // Інший пульт отримує сповіщення, сам автор — ні.
    expect(a.last('pinged')?.slot).toBe(1);
    expect(b.last('pinged')?.slot).toBe(0);
    advance(2000);
    b.onReliable({ t: 'ping' });
    expect(pings).toEqual([1, 0, 1]);
  });

  test('skins cycle through unlocked ones only and fall back when locked', () => {
    const { host, join } = setup();
    const a = join('a');
    expect(host.slots[0]!.skin).toBe('standard');
    a.onReliable({ t: 'skin' });
    expect(host.slots[0]!.skin).toBe('standard');
    host.setSkins(['standard', 'desert', 'gold']);
    a.onReliable({ t: 'skin' });
    a.onReliable({ t: 'skin' });
    expect(host.slots[0]!.skin).toBe('gold');
    host.update();
    expect(a.last('lobby')?.skins).toEqual(['standard', 'desert', 'gold']);
    host.setSkins(['standard']);
    expect(host.slots[0]!.skin).toBe('standard');
  });

  test('вимикач надсилання журналу доходить до пультів у повідомленні лобі (пункт 1.1-02)', () => {
    const { host, join } = setup();
    const a = join('a');
    host.update();
    expect(a.last('lobby')?.logUpload).toBe(true);
    host.setLogUpload(false);
    host.update();
    expect(a.last('lobby')?.logUpload).toBe(false);
  });

  test('мова екрана доходить до пультів у повідомленні лобі (2-13, TC-106)', () => {
    const { host, join } = setup();
    const a = join('a');
    host.update();
    expect(a.last('lobby')?.lang).toBe('uk');
    host.setLang('en');
    host.update();
    expect(a.last('lobby')?.lang).toBe('en');
  });

  test('audio toggles from any controller reach the screen; status carries the state', () => {
    const { host, a, advance } = inMatch();
    const got: string[] = [];
    host.onAudio = (w) => got.push(w);
    a.onReliable({ t: 'audio', what: 'music' });
    a.onReliable({ t: 'audio', what: 'voice' });
    a.onReliable({ t: 'audio', what: 'bogus' as 'music' });
    expect(got).toEqual(['music', 'voice']);
    host.audio = { music: false, sfx: true, voice: false };
    advance(200);
    host.update();
    expect(a.last('status')?.audio).toEqual({ music: false, sfx: true, voice: false });
  });
});
