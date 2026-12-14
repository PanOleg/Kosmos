import {
  DiagLog,
  UPLOAD_BATCH_MS,
  describeError,
  redactForUpload,
  uploadDelay,
  wallClock,
} from '@horizon/sim/diag';

/**
 * Журнал діагностики цієї сторінки (DECISIONS.md, п. 69). Переживає оновлення сторінки
 * (sessionStorage), дублюється в консоль. Копія файла — у screen/src і controller/src.
 */
const KEY = 'horizon-diag';

function restore(): string[] {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? (v as string[]) : [];
  } catch {
    return [];
  }
}

export const diag = new DiagLog(() => wallClock(), 300, restore());

let saveTimer = 0;
const listeners = new Set<() => void>();
diag.onAdd = (line) => {
  console.info('[diag]', line);
  for (const f of listeners) f();
  // Збереження пачкою: рядки йдуть серіями, а запис у сховище не безплатний.
  if (saveTimer) return;
  saveTimer = window.setTimeout(() => {
    saveTimer = 0;
    try {
      sessionStorage.setItem(KEY, JSON.stringify(diag.lines()));
    } catch {
      // Приватний режим або повне сховище — журнал лишиться тільки в пам'яті.
    }
  }, 500);
};

export function onDiag(f: () => void): void {
  listeners.add(f);
}

export function logNet(text: string): void {
  diag.add('мережа', text);
}

export function logErr(where: string, e: unknown): void {
  diag.add('помилка', `${where}: ${describeError(e)}`);
}

/** Збої самої сторінки: винятки, відхилені проміси, сон вкладки, зникнення мережі. */
export function watchPage(who: string): void {
  diag.add('сторінка', `${who} відкрито · ${navigator.userAgent}`);
  window.addEventListener('error', (e) =>
    diag.add('помилка', `${e.message} @ ${e.filename.split('/').pop() ?? ''}:${e.lineno}`),
  );
  window.addEventListener('unhandledrejection', (e) => logErr('проміс', e.reason));
  document.addEventListener('visibilitychange', () =>
    diag.add(
      'сторінка',
      document.visibilityState === 'visible' ? 'вкладка видима' : 'вкладка у фоні',
    ),
  );
  window.addEventListener('online', () => diag.add('сторінка', 'мережа з’явилась'));
  window.addEventListener('offline', () => diag.add('сторінка', 'мережа зникла'));
  window.addEventListener('pagehide', () => {
    diag.add('сторінка', 'сторінку закрито або оновлено');
    try {
      sessionStorage.setItem(KEY, JSON.stringify(diag.lines()));
    } catch {
      // Див. вище.
    }
  });
}

/** Яким шляхом пішло з'єднання: напряму (host/srflx) чи через ретранслятор (relay). */
export async function routeOf(pc: RTCPeerConnection): Promise<string> {
  try {
    const stats = await pc.getStats();
    let pair: { localCandidateId?: string; remoteCandidateId?: string } | null = null;
    stats.forEach((r: { type: string; state?: string; nominated?: boolean }) => {
      if (r.type === 'candidate-pair' && r.state === 'succeeded' && (r.nominated ?? true))
        pair = r as never;
    });
    if (!pair) return 'шлях невідомий';
    const p = pair as { localCandidateId?: string; remoteCandidateId?: string };
    const kind = (id?: string) => {
      const c = id ? (stats.get(id) as { candidateType?: string; protocol?: string }) : undefined;
      return c ? `${c.candidateType ?? '?'}/${c.protocol ?? '?'}` : '?';
    };
    return `свій ${kind(p.localCandidateId)} ↔ чужий ${kind(p.remoteCandidateId)}`;
  } catch (e) {
    return `шлях невідомий (${describeError(e)})`;
  }
}

/** Стани ICE й з'єднання — у журнал; кандидати — лише підсумком за типами. */
export function watchPeer(pc: RTCPeerConnection, who: string): void {
  const kinds: Record<string, number> = {};
  let meter = 0;
  pc.addEventListener('icecandidate', (e) => {
    const m = e.candidate ? / typ (\w+)/.exec(e.candidate.candidate) : null;
    if (!m) return;
    // host буває справжньою адресою або іменем *.local (mDNS) — від цього залежить пряме з'єднання.
    const k = m[1] === 'host' && /\.local /.test(e.candidate!.candidate) ? 'host(mdns)' : m[1]!;
    kinds[k] = (kinds[k] ?? 0) + 1;
  });
  pc.addEventListener('icegatheringstatechange', () => {
    if (pc.iceGatheringState === 'complete')
      logNet(
        `${who}: свої кандидати ${JSON.stringify(kinds)}${kinds.relay ? '' : ' — без relay (TURN не спрацював або не заданий)'}`,
      );
  });
  pc.addEventListener('iceconnectionstatechange', () => {
    const s = pc.iceConnectionState;
    logNet(`${who}: ICE ${s}`);
    if (s === 'connected') {
      void routeOf(pc).then((r) => logNet(`${who}: ${r}`));
      // Чому не напряму: які пари адрес пробувались і чим скінчились (п. 74).
      window.setTimeout(() => void pairSummary(pc).then((r) => logNet(`${who}: пари ${r}`)), 3000);
      window.clearInterval(meter);
      let last = 0;
      meter = window.setInterval(() => {
        void trafficOf(pc).then((b) => {
          if (b === null || pc.iceConnectionState === 'closed') return window.clearInterval(meter);
          logNet(
            `${who}: трафік за хвилину ${Math.round((b - last) / 1024)} КБ, усього ${Math.round(b / 1024)} КБ`,
          );
          last = b;
        });
      }, 60000);
    }
    if (s === 'closed' || s === 'failed') window.clearInterval(meter);
  });
  pc.addEventListener('icecandidateerror', (e) => {
    const ev = e as RTCPeerConnectionIceErrorEvent;
    // 701 від STUN на IPv6/mDNS — буденність; цікаві лише відмови TURN.
    if (/^turns?:/.test(ev.url)) logNet(`${who}: TURN ${ev.url} — ${ev.errorCode} ${ev.errorText}`);
  });
}

/**
 * Автоматичне надсилання журналу розробнику (DECISIONS.md, п. 71; пункт 1.1-02): нові рядки — на
 * /api/log того самого сайту. Лише в зібраній версії на хостингу; у розробці й за LAN-адресою
 * вимкнено. Помилка чи втрата зв'язку — за 2 с, решта — порцією раз на 5 хв; закриття сторінки —
 * sendBeacon. Рядки йдуть без адрес і назв класів (redactForUpload).
 * `enabled` — вимикач гравця: вимкнено — жодного запиту, а накопичене за цей час не надсилається
 * й після ввімкнення.
 */
export function startUpload(
  role: 'screen' | 'controller',
  room: () => string,
  enabled: () => boolean,
): void {
  const host = location.hostname;
  if (!import.meta.env.PROD || host === 'localhost' || /^[\d.]+$/.test(host) || host.includes(':'))
    return;
  const sid = Array.from(crypto.getRandomValues(new Uint32Array(2)), (n) => n.toString(36)).join(
    '',
  );
  let sent = diag.seq;
  let timer = 0;
  let due = 0;
  const payload = (): string | null => {
    const lines = diag.since(sent);
    sent = diag.seq;
    if (!enabled() || lines.length === 0) return null;
    return JSON.stringify({ role, room: room(), sid, lines: lines.map(redactForUpload) });
  };
  const flush = () => {
    window.clearTimeout(timer);
    timer = 0;
    due = 0;
    const body = payload();
    if (!body) return;
    // Збій надсилання в журнал не пишемо: інакше він сам себе й породжував би.
    void fetch('/api/log', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {});
  };
  const schedule = (ms: number) => {
    const at = performance.now() + ms;
    // Уже заплановано раніше — не відкладаємо.
    if (timer && due <= at) return;
    window.clearTimeout(timer);
    due = at;
    timer = window.setTimeout(flush, ms);
  };
  onDiag(() => {
    if (!enabled()) {
      // Вимкнено: рядки лишаються лише в локальному журналі.
      sent = diag.seq;
      return;
    }
    schedule(uploadDelay(diag.lines()[diag.lines().length - 1] ?? ''));
  });
  window.addEventListener('pagehide', () => {
    const body = payload();
    if (body) navigator.sendBeacon('/api/log', body);
  });
  // Початок сесії — одразу: видно, хто й звідки зайшов, навіть якщо далі все зависне.
  sent = 0;
  schedule(enabled() ? 4000 : UPLOAD_BATCH_MS);
}

type PairStat = {
  type: string;
  state?: string;
  localCandidateId?: string;
  remoteCandidateId?: string;
  bytesSent?: number;
  bytesReceived?: number;
};

/** Підсумок пар ICE: «host↔host failed×2, srflx↔relay succeeded×1». */
export async function pairSummary(pc: RTCPeerConnection): Promise<string> {
  try {
    const stats = await pc.getStats();
    const count: Record<string, number> = {};
    const kind = (id?: string) =>
      (id ? (stats.get(id) as { candidateType?: string } | undefined)?.candidateType : '') ?? '?';
    stats.forEach((r: PairStat) => {
      if (r.type !== 'candidate-pair') return;
      const k = `${kind(r.localCandidateId)}↔${kind(r.remoteCandidateId)} ${r.state ?? '?'}`;
      count[k] = (count[k] ?? 0) + 1;
    });
    const out = Object.entries(count).map(([k, n]) => `${k}×${n}`);
    return out.length ? out.join(', ') : 'немає даних';
  } catch (e) {
    return `невідомо (${describeError(e)})`;
  }
}

/** Байтів передано й прийнято цим з'єднанням (усі пари); null — статистика недоступна. */
export async function trafficOf(pc: RTCPeerConnection): Promise<number | null> {
  try {
    const stats = await pc.getStats();
    let sum = 0;
    stats.forEach((r: PairStat) => {
      if (r.type === 'candidate-pair') sum += (r.bytesSent ?? 0) + (r.bytesReceived ?? 0);
    });
    return sum;
  } catch {
    return null;
  }
}

/** Чи йде з'єднання через ретранслятор: true/false, null — ще невідомо. */
export async function viaRelay(pc: RTCPeerConnection): Promise<boolean | null> {
  const r = await routeOf(pc);
  return r.includes('невідомий') ? null : r.includes('relay');
}
