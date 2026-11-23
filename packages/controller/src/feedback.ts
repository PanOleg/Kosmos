/**
 * Зворотний зв'язок пульта й «правила поведінки» мобільного браузера:
 * колір фону, вібрація, екран не гасне, альбомна орієнтація, звук після першого дотику.
 */
let audio: AudioContext | null = null;
let wakeLock: { release(): Promise<void> } | null = null;

export function hexCss(c: number): string {
  return '#' + c.toString(16).padStart(6, '0');
}

/** Фон — притемнений колір класу: видно на периферії зору, не сліпить у темряві. */
export function setPlayerColor(color: number | null): void {
  const root = document.documentElement.style;
  if (color === null) {
    root.setProperty('--bg', '#0b1020');
    root.setProperty('--c', '#ffffff');
    root.setProperty('--accent', '#ffffff');
    return;
  }
  const r = (color >> 16) & 255;
  const g = (color >> 8) & 255;
  const b = color & 255;
  // Як на концепті controller.jpg: насичений, але притемнений фон кольору класу
  // і світлий відтінок того ж кольору для смужки здоров'я, кільця, стіка й іконки.
  const bg = `rgb(${Math.round(r * 0.42)}, ${Math.round(g * 0.42)}, ${Math.round(b * 0.5)})`;
  const accent = `rgb(${Math.round(r * 0.55 + 115)}, ${Math.round(g * 0.55 + 115)}, ${Math.round(b * 0.55 + 115)})`;
  root.setProperty('--c', hexCss(color));
  root.setProperty('--bg', bg);
  root.setProperty('--accent', accent);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg);
}

export function hurt(amount: number): void {
  document.body.classList.remove('hurt');
  void document.body.offsetWidth;
  document.body.classList.add('hurt');
  // iOS Safari vibrate не підтримує — там лишається спалах і звук.
  navigator.vibrate?.(Math.min(200, 40 + amount * 4));
  blip(110, 0.12, 0.25);
}

export function blip(freq: number, dur: number, gain = 0.15): void {
  if (!audio || audio.state !== 'running') return;
  const t = audio.currentTime;
  const o = audio.createOscillator();
  const g = audio.createGain();
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(freq * 0.5, t + dur);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(audio.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

type FsDocument = Document & { webkitFullscreenElement?: Element | null };

/** Сторінка вже на весь екран: у браузері або запущена з домашнього екрана як застосунок. */
export function isFullscreen(): boolean {
  const d = document as FsDocument;
  if (d.fullscreenElement || d.webkitFullscreenElement) return true;
  if ((navigator as Navigator & { standalone?: boolean }).standalone) return true;
  return (
    window.matchMedia?.('(display-mode: fullscreen), (display-mode: standalone)').matches ?? false
  );
}

/** Гравець набирає текст (код кімнати): повний екран зараз закрив би клавіатуру на Android. */
function isTyping(target: EventTarget | null): boolean {
  const field = (el: unknown): boolean =>
    el instanceof HTMLElement &&
    (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
  return field(target) || field(document.activeElement);
}

/** Повний екран і альбомна орієнтація — лише коли ще не на весь екран і не під час набору. */
export async function enterFullscreen(target: EventTarget | null = null): Promise<void> {
  if (isFullscreen() || isTyping(target)) return;
  const el = document.documentElement;
  if (!el.requestFullscreen) return;
  try {
    await el.requestFullscreen({ navigationUI: 'hide' });
    await (
      screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }
    ).lock?.('landscape');
  } catch {
    // iOS не дає ні fullscreen, ні lock — тоді показуємо підказку «поверніть телефон».
  }
}

/** Усе, що браузер дозволяє лише з жесту користувача: звук, повний екран, орієнтація, wake lock. */
export async function onUserGesture(target: EventTarget | null = null): Promise<void> {
  if (!audio) {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    audio = new Ctx();
  }
  if (audio.state === 'suspended') await audio.resume().catch(() => {});
  await requestWakeLock();
  await enterFullscreen(target);
}

async function requestWakeLock(): Promise<void> {
  const wl = (
    navigator as Navigator & {
      wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> };
    }
  ).wakeLock;
  if (!wl || wakeLock) return;
  try {
    wakeLock = await wl.request('screen');
    (wakeLock as unknown as EventTarget).addEventListener('release', () => (wakeLock = null));
  } catch {
    // Немає захищеного контексту або батарея економить — не критично.
  }
}

// Після повернення з фону wake lock знято браузером — просимо знову.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void requestWakeLock();
});

/** Масштабування, прокрутка, виділення, контекстне меню, жести iOS — вимкнено. */
export function lockPage(): void {
  const stop = (e: Event) => e.preventDefault();
  document.addEventListener('touchmove', stop, { passive: false });
  document.addEventListener('gesturestart', stop);
  document.addEventListener('contextmenu', stop);
  document.addEventListener('dblclick', stop);
}
