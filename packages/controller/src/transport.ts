import type { ControllerMessage, ScreenMessage } from '@horizon/sim/protocol';

export type NetState = 'idle' | 'connecting' | 'open' | 'lost';

/** Межа пульта з мережею: PeerJS або локальний BroadcastChannel реалізують одне й те саме. */
export interface ClientTransport {
  state: NetState;
  onMessage: (m: ScreenMessage) => void;
  onPacket: (v: DataView) => void;
  onState: (s: NetState) => void;
  start(hello: () => ControllerMessage): void;
  send(m: ControllerMessage): void;
  sendPacket(buf: ArrayBuffer): void;
  /** Сервер кімнат відкрився (для підказки за ознакою, пункт 1.1-16). */
  readonly signalingOpen: boolean;
  /** Сервер кімнат відповів, що екрана з таким кодом немає. */
  readonly unavailable: boolean;
  /** Нова спроба негайно. */
  retryNow(): void;
}
