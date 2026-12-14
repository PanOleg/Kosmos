import { describe, expect, test } from 'vitest';
import { parsePeerServer, peerOptions, peerQuery } from '../src/protocol';

// Пункт 1.1-04: адреса сервера кімнат (сигналінгу PeerJS) — параметр адреси ?peer=.
describe('?peer= — сервер кімнат', () => {
  test('без параметра — типовий сервер бібліотеки', () => {
    expect(parsePeerServer(null)).toBeNull();
    expect(parsePeerServer('')).toBeNull();
    expect(peerOptions(null)).toEqual({});
    expect(peerQuery(null)).toBe('');
  });

  test('хост, порт і шлях', () => {
    expect(parsePeerServer('peer.example.org')).toEqual({
      host: 'peer.example.org',
      port: 443,
      path: '/',
      secure: true,
    });
    expect(parsePeerServer('peer.example.org:9000/myapp')).toEqual({
      host: 'peer.example.org',
      port: 9000,
      path: '/myapp',
      secure: true,
    });
  });

  test('localhost і 127.0.0.1 — без TLS, як місцевий peerjs-server', () => {
    expect(parsePeerServer('localhost:9000')).toEqual({
      host: 'localhost',
      port: 9000,
      path: '/',
      secure: false,
    });
    expect(parsePeerServer('127.0.0.1:9000/p')?.secure).toBe(false);
  });

  test('сміття відкидається', () => {
    for (const bad of [
      'https://x.org',
      'x.org:0',
      'x.org:70000',
      'x.org:12ab',
      'x.org/../a',
      'x.org/a?b=1',
      'x.org/<script>',
      'a b.org',
      '-x.org',
      'x'.repeat(300),
      'x.org@evil.org',
    ])
      expect(parsePeerServer(bad), bad).toBeNull();
  });

  test('опції PeerJS і параметр для пульта й другого екрана', () => {
    const s = parsePeerServer('localhost:9000/p')!;
    expect(peerOptions(s)).toEqual({ host: 'localhost', port: 9000, path: '/p', secure: false });
    expect(peerQuery(s)).toBe('&peer=localhost%3A9000%2Fp');
    expect(parsePeerServer(decodeURIComponent(peerQuery(s).slice(6)))).toEqual(s);
  });
});
