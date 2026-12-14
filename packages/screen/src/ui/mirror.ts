import { assetUrl } from '../render/assetUrl';
import QRCode from 'qrcode';
import type { LobbySlotInfo } from '@horizon/sim/protocol';
import { classColor, hexCss } from '../render/palette';
import { t } from './i18n';

/**
 * Лобі другого екрана (DECISIONS.md, п. 98): той самий QR кімнати, що й на головному (телефони
 * тут під'єднуються до головного екрана), гравці з його лобі й стан зв'язку. Стилі — від LobbyView.
 */
export class MirrorView {
  private readonly root = document.createElement('div');
  private readonly qr = document.createElement('canvas');
  private readonly codeEl = document.createElement('div');
  private readonly statusEl = document.createElement('div');
  private readonly slotsEl = document.createElement('div');
  private qrUrl = '';

  constructor(
    room: string,
    private readonly controllerUrl: string,
  ) {
    this.root.className = 'lobby';
    const join = document.createElement('div');
    join.className = 'join';
    join.innerHTML = `<div class="title">${t.title}</div><div class="sub">${t.mirrorTitle} · ${t.scanToJoin}</div>`;
    this.codeEl.className = 'code';
    this.codeEl.textContent = room;
    join.append(this.qr, this.codeEl);
    const right = document.createElement('div');
    this.slotsEl.className = 'slots';
    this.statusEl.className = 'start';
    right.append(this.slotsEl, this.statusEl);
    const hint = document.createElement('div');
    hint.className = 'hint';
    hint.textContent = t.mirrorKeysHint;
    this.root.append(join, right, hint);
    document.body.appendChild(this.root);
    this.setStatus(t.mirrorConnecting(room));
  }

  setQuery(query: string): void {
    const url = `${this.controllerUrl}${query}`;
    if (url === this.qrUrl) return;
    this.qrUrl = url;
    void QRCode.toCanvas(this.qr, url, {
      width: 220,
      margin: 0,
      color: { dark: '#0b1020', light: '#ffffff' },
    });
  }

  setStatus(text: string): void {
    this.statusEl.textContent = text;
  }

  setSlots(slots: LobbySlotInfo[]): void {
    const parts: string[] = [];
    for (let i = 0; i < 4; i++) {
      const s = slots.find((x) => x.slot === i);
      if (!s) {
        parts.push(
          `<div class="slot"><div class="n">P${i + 1}</div><div class="s">${t.slotFree}</div></div>`,
        );
        continue;
      }
      const color = s.classId ? hexCss(classColor(s.classId)) : '#888';
      const kind =
        s.kind === 'phone'
          ? '📱'
          : s.kind === 'keyboard'
            ? '⌨'
            : s.kind === 'gamepad'
              ? '🎮'
              : '🤖';
      const conn = !s.connected ? t.slotLost : s.ready ? t.slotReady : t.slotChoosing;
      parts.push(
        `<div class="slot on" style="border-color:${color}">${s.classId ? `<img class="pt" src="${assetUrl(`classes/${s.classId}.webp`)}" alt="">` : ''}<div class="tx"><div class="n">P${i + 1} ${kind}</div><div class="c" style="color:${color}">${s.classId ? t.className[s.classId] : '—'}</div><div class="s">${conn}</div></div></div>`,
      );
    }
    this.slotsEl.innerHTML = parts.join('');
  }

  show(on: boolean): void {
    this.root.style.display = on ? 'flex' : 'none';
  }
}
