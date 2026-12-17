import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  createGame,
  matchSummary,
  stormPhase,
  buildConfig,
  step,
  hashState,
  restoreSnapshot,
  spawnEnemy,
  botInput,
  DT,
  type ClassId,
  type EnemyType,
  type Game,
  type PlayerInput,
  type SessionSettings,
} from '@horizon/sim';
import { emptyInput, parsePeerServer, peerQuery } from '@horizon/sim/protocol';
import { buildArena, type ArenaView } from './render/arena';
import { createAmbience, type Ambience } from './render/ambience';
import { roomCode } from './net/roomCode';
import { SwUpdater, updateSafe } from './sw/register';
import { HostSteps } from './ui/hostSteps';
import { LinkCard } from './ui/linkCard';
import { StationOverlay, type StationLook } from './ui/stationView';
import { HelpOverlay } from './ui/help';
import { DiagView } from './ui/diagView';
import { diag, logErr, logNet, startUpload, watchPage } from './diag';
import { diagPrefs } from './diagPrefs';
import { nextHint } from './meta/hint';
import { buildDesertArena } from './render/desertArena';
import { Music, type MusicLevel } from './audio/music';
import { Voice } from './audio/voice';
import { loadAudioPrefs, saveAudioPrefs, type AudioChannel } from './audio/prefs';
import { loadA11y, saveA11y } from './a11y';
import { Subtitles } from './ui/subtitles';
import { GameCamera } from './render/camera';
import { PlayerView } from './render/players';
import { PALETTE } from './render/palette';
import { toX, toZ } from './render/coords';
import {
  KeyboardInput,
  LAYOUT_ARROWS,
  LAYOUT_WASD,
  type InputSource,
  type KeyLayout,
} from './input/keyboard';
import { GamepadInput, PAD, PadWatcher, padConnected } from './input/gamepad';
import { DebugOverlay } from './debug/overlay';
import { EnemyRenderer } from './render/enemies';
import { ProjectileRenderer } from './render/projectiles';
import { PickupRenderer } from './render/pickups';
import { FxDirector } from './render/fx';
import { Sfx } from './audio/sfx';
import { PostFx } from './render/post';
import { AbilityRenderer } from './render/abilities';
import { PropRenderer, RocketRenderer } from './render/hazards';
import { HiddenEnemyMarkers, tallEdges } from './render/xray';
import { BossRenderer } from './render/boss';
import { discard, logGpuMemory } from './render/dispose';
import { models } from './render/models';
import { Hud, waveTitle } from './ui/hud';
import { showResults, type ResultsView } from './ui/results';
import {
  ProgressStore,
  dayNumber,
  loadProgress,
  parseProfileFile,
  profileFile,
  recordMatch,
  type Progress,
} from './meta/progress';
import { LobbyView } from './ui/lobby';
import { lang, saveLang, setLang, t, type Lang } from './ui/i18n';
import { CLASS_IDS, LobbyHost, PAUSE_BY_SCREEN, type Slot } from './net/lobby';
import { AutoQuality, estimateRefresh, qualitySettings } from './quality';
import { BotSource, PhoneSource, type SourceContext } from './input/sources';
import { setShadows } from './render/shadows';
import { nullRenderer } from './render/nullRenderer';
import { MAP_VOICE, dispatchMatchEvents, type MatchEventDeps } from './match/events';
import { stepMirrorTicks } from './match/mirrorStep';
import { FindRun } from './meta/finds';
import {
  mapStageOpen,
  mapStars,
  mapVariantsOpen,
  pickStage,
  pickVariant,
  stationCalm,
  stationStageOpen,
} from './meta/stages';
import { MapEventRenderer } from './render/mapEvents';
import { FindRenderer } from './render/finds';
import { ErrorGate } from './frameGuard';
import { keepScreenAwake } from './wake';
import { AudioHint, needsAudioHint } from './ui/audioHint';
import { PeerJsHost } from './net/peerjsHost';
import { LocalHost } from './net/localHost';
import { RoomTakenError } from './net/transport';
import { MirrorHost } from './net/mirrorHost';
import { MirrorClient, type MirrorStart } from './net/mirrorClient';
import { MirrorView } from './ui/mirror';

/**
 * Параметри розробника в URL:
 *   ?quick    — без лобі: клавіатура (WASD) + ?bots=N, одразу матч
 *   ?bots=N   — разом з ?quick: N ботів
 *   ?class=X  — разом з ?quick: клас гравця з клавіатури (assault|engineer|medic|tech|kid)
 *   ?seed=N   — сід першого матчу
 *   ?debug    — fps/draw calls/затримки, window.game, F1/F2 спавнять ворогів
 *   ?render=off — без WebGL і малювання (наскрізні тести, DECISIONS.md, п. 140)
 *   ?watch=КОД — другий екран кімнати КОД (DECISIONS.md, п. 98)
 */
const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');

const container = document.getElementById('app')!;
// ?render=off — без WebGL і без малювання: наскрізні тести в CI, де немає відеокарти.
const RENDER = params.get('render') !== 'off';
const renderer = RENDER
  ? new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  : nullRenderer(document.createElement('canvas'));
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(PALETTE.bg);
// Легкий серпанок: далеке темнішає, як у задимленій станції на макеті.
scene.fog = new THREE.FogExp2(0x0a0507, 0.007);
// Слабке оточення для металу: без нього металеві плити й броня виходять майже чорними.
// Генерується раз (PMREM), у кадрі нічого не коштує.
if (RENDER) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.32;
  pmrem.dispose();
}
const cam = new GameCamera(window.innerWidth / window.innerHeight);
const sfx = new Sfx();
const music = new Music(() => sfx.audio());
const voice = new Voice(() => sfx.audio());
voice.onSpeaking = (on) => {
  music.setDucked(on);
  sfx.setDucked(on);
};

// Доступність (пункт 1.1-14): субтитри голосу, менше спалахів, менше тремтіння.
const safeStore = (() => {
  try {
    return localStorage;
  } catch {
    return null;
  }
})();
const a11y = loadA11y(safeStore, matchMedia('(prefers-reduced-motion: reduce)').matches);
const subtitles = new Subtitles();
voice.onLine = (id, seconds) => subtitles.show(id, seconds);
function applyA11y(): void {
  subtitles.enabled = a11y.subtitles;
  if (!a11y.subtitles) subtitles.hide();
  cam.calm = a11y.calmShake;
  if (match) match.fx.calm = a11y.calmFlash;
}

// Музика / звуки / озвучка окремо (DECISIONS.md, п. 53): пульт на паузі, N / J / V, лобі.
const audioPrefs = loadAudioPrefs();
function applyAudio(): void {
  music.setMuted(!audioPrefs.music);
  sfx.setEnabled(audioPrefs.sfx);
  voice.setEnabled(audioPrefs.voice);
  lobby.audio = { ...audioPrefs };
}
function toggleAudio(what: AudioChannel): void {
  audioPrefs[what] = !audioPrefs[what];
  saveAudioPrefs(audioPrefs);
  applyAudio();
  lobbyView.setAudio(audioPrefs);
  match?.hud.announce(t.audioName[what] ?? what, audioPrefs[what] ? t.audioOn : t.audioOff, 1.2);
}
if (DEBUG)
  Object.assign(window as unknown as Record<string, unknown>, {
    sfx,
    music,
    voice,
    // Симуляція без рендеру — для наскрізного тесту детермінізму між рушіями (пункт 1.1-05).
    sim: { createGame, step, botInput, emptyInput, hashState, buildConfig },
  });
const debug = new DebugOverlay();
// ?lowfx — без постобробки, для слабких ноутбуків.
const LOWFX = params.has('lowfx') || !RENDER;
// let: автоякість може повернути постобробку, а PostFx.disable() звільняє її назавжди.
let post = new PostFx(renderer, scene, cam.camera, !LOWFX);
renderer.info.autoReset = false;
if (DEBUG) {
  // Замір вартості кадру: N рендерів підряд, readPixels змушує GPU доробити все до кінця.
  (window as unknown as { bench: (n?: number) => number }).bench = (n = 30) => {
    const px = new Uint8Array(4);
    const gl = renderer.getContext();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const t0 = performance.now();
    for (let i = 0; i < n; i++) post.render();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return (performance.now() - t0) / n;
  };
  /**
   * Знімок арени строго згори (ортографічно, північ угорі, ±radius по краях) — схема для
   * мальованої підлоги: пікселі знімка лягають точно на UV підлоги. floorOnly — лише підлога,
   * lit — рівне біле світло замість аварійного (схема для художника). topShot(2048, true) → data URL.
   */
  (
    window as unknown as { topShot: (s?: number, f?: boolean, r?: number, l?: boolean) => string }
  ).topShot = (size = 2048, floorOnly = false, radius = 30, lit = false) => {
    const ortho = new THREE.OrthographicCamera(-radius, radius, radius, -radius, 0.1, 500);
    ortho.position.set(0, 200, 0);
    ortho.up.set(0, 0, -1);
    ortho.lookAt(0, 0, 0);
    const hidden: THREE.Object3D[] = [];
    // Порошинки й іскри в повітрі — завжди геть; у floorOnly — ще й усе, що не підлога.
    scene.traverse((o) => {
      const air = (o as THREE.Points).isPoints || (o as THREE.Sprite).isSprite;
      const solid = (o as THREE.Mesh).isMesh || (o as THREE.Line).isLine;
      if (o.visible && (air || (floorOnly && solid && !o.userData.floor))) {
        o.visible = false;
        hidden.push(o);
      }
    });
    const fog = scene.fog;
    scene.fog = null;
    const flat = new THREE.AmbientLight(0xffffff, 2.2);
    const env = scene.environment;
    // Рівне світло без відбиттів: інакше калюжі (карта шорсткості) дають білі плями.
    if (lit) {
      scene.add(flat);
      scene.environment = null;
    }
    const prev = renderer.getSize(new THREE.Vector2());
    const ratio = renderer.getPixelRatio();
    renderer.setPixelRatio(1);
    renderer.setSize(size, size, false);
    renderer.render(scene, ortho);
    const url = renderer.domElement.toDataURL('image/png');
    renderer.setPixelRatio(ratio);
    renderer.setSize(prev.x, prev.y, false);
    scene.fog = fog;
    scene.remove(flat);
    scene.environment = env;
    for (const o of hidden) o.visible = true;
    return url;
  };
}

// ---------- Лобі й мережа ----------

const lobby = new LobbyHost(
  () => performance.now(),
  // randomUUID — лише в захищеному контексті; екран за http://<LAN-IP> його не має.
  () => Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(36)).join(''),
  __BUILD_ID__,
);
// Service worker (пункт 1.1-17): лише в зібраній грі.
const swUpdater = new SwUpdater((text) => logNet(text));
if (import.meta.env.PROD) swUpdater.start('/sw.js', '/');
const lobbyView = new LobbyView(lobby);
const help = new HelpOverlay();
const station = new StationOverlay();
function toggleStation(): void {
  station.setProgress(progress);
  station.setLook(stationLook());
  station.toggle();
}
// Картка «Зв'язок із телефонами» (пункт 1.1-16): клавіша C або плашка в лобі.
const linkCard = new LinkCard();
// Три кроки господаря (пункт 1.1-10): при першому відкритті; не на другому екрані й не в ?quick.
const toggleFullscreen = (): void => {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen?.().catch(() => {});
};
const hostSteps = new HostSteps(
  params.has('watch') || params.has('quick')
    ? { getItem: () => '1', setItem: () => {} }
    : safeStore,
  toggleFullscreen,
);
help.onSteps = () => hostSteps.restart();
// Мова (пункт 2-13): вибір на екрані — у лобі й на трьох кроках; пульти перемикаються слідом.
const pickLang = (l: Lang): void => {
  setLang(l);
  saveLang(safeStore, l);
  lobby.setLang(l);
  diag.add('сторінка', `мова інтерфейсу: ${l}`);
};
lobby.setLang(lang());
lobbyView.onLangPick = pickLang;
hostSteps.onLangPick = pickLang;
lobbyView.onLinkCard = () => linkCard.show(true);
watchPage('екран');
let currentRoom = '';
startUpload(
  'screen',
  () => currentRoom,
  () => diagPrefs.upload,
);
const diagView = new DiagView();
// Вимикач надсилання журналу (пункт 1.1-02): той самий стан у лобі й у вікні журналу.
lobbyView.setLogUpload(diagPrefs.upload);
lobby.setLogUpload(diagPrefs.upload);
diagPrefs.onChange((on) => {
  lobbyView.setLogUpload(on);
  lobby.setLogUpload(on);
  diag.add('сторінка', on ? 'надсилання журналу ввімкнено' : 'надсилання журналу вимкнено');
});
lobbyView.onLogToggle = () => diagPrefs.setUpload(!diagPrefs.upload);
lobbyView.onLogAbout = () => diagView.showAbout();
// Екран не гасне посеред матчу, хоч до нього ніхто не торкається (керують з телефонів).
const keepAwake = keepScreenAwake();
// Звук чекає на жест саме на екрані — кажемо про це, поки він мовчить.
const audioHint = new AudioHint();
lobby.log = (text) => diag.add('лобі', text);
lobby.onLog = (slot, lines) => diag.addForeign(`П${slot + 1}`, lines);

/** Арена вибраної в лобі карти: своє небо, серпанок і світло (DECISIONS.md, п. 49). */
let envBase = 0.32;
let fogBase = 0.007;
/** 0..1 — сила бурі на екрані (серпанок густішає плавно). */
let stormK = 0;
let ambience: Ambience | null = null;
/** Налаштування, з якими збудовано поточну арену. */
let arenaSettings: SessionSettings;
/** Стадія й час доби карти (3-01, 3-02); до завантаження профілю — чинний вигляд. */
let lookStage: (mapId: string) => number = () => 0;
let lookVariant: (mapId: string) => number = () => 0;
/** ?debug: window.stage(n) — показати стадію n без рівня екіпажу (для огляду вигляду). */
let forcedStage: number | null = null;
function makeArena(settings: SessionSettings): ArenaView {
  arenaSettings = settings;
  const map = buildConfig(settings).map;
  const stage = lookStage(map.id);
  const variant = map.id === 'station' ? 0 : lookVariant(map.id);
  const a = map.id === 'station' ? buildArena(map, stage) : buildDesertArena(map, stage, variant);
  // Світла кромка високих перешкод (пункт 1.1-15).
  // Без центру карти: там стає головний бос, і лінія йшла б крізь нього.
  a.group.add(tallEdges(map.obstacles.filter((o) => o.tag !== 'core')));
  fogBase = a.sky.fogDensity;
  (scene.background as THREE.Color).setHex(a.sky.background);
  (scene.fog as THREE.FogExp2).color.setHex(a.sky.fog);
  (scene.fog as THREE.FogExp2).density = a.sky.fogDensity;
  renderer.toneMappingExposure = a.sky.exposure;
  post.setBloom(...a.sky.bloom);
  post.setGrade(a.sky.grade);
  envBase = a.sky.env;
  // Звук за картою (п. 50–51): своя музика й фон; у пустелі ще ріг і піщані пориви.
  // Крига — надворі, як пустеля (вітер, ріг, рація), але з холодною електронікою станції.
  sfx.theme = map.id === 'station' ? 'station' : 'desert';
  music.setTheme(map.id);
  voice.setTheme(map.id === 'station' ? 'station' : 'desert');
  scene.environmentIntensity = envBase;
  ambience = createAmbience(map.id, {
    // Ліс: «Тихий дощ» — краплі; «Серце лісу» — блакитний пилок, не як світіння Світляка.
    rain: map.id === 'forest' && variant === 3,
    pollen: map.id === 'forest' && stage >= 3 ? 0x9ad8ff : undefined,
  });
  a.group.add(ambience.group);
  scene.add(a.group);
  return a;
}
let currentMapId = buildConfig(lobbyView.settings).map.id;
let arena = makeArena(lobbyView.settings);
/** Арена іншої карти: у лобі хоста — з налаштувань, на другому екрані — з карти хоста. */
/**
 * Моделі карти (пункт 1.1-18): герої й набір обраної карти вантажаться, поки триває лобі;
 * старт матчу чекає на них. Решта карт докачується в кеш після першого старту.
 */
function modelsFor(mapId: string): Promise<void> {
  return models.loadMap(mapId).then((ids) => {
    if (ids.length) console.info('[models] підставлено:', ids.join(', '));
    // Арену збудовано до завантаження: згенеровані предмети (п. 103) з'являються після
    // перебудови. Матч, що вже йде, не чіпаємо — там лишаються примітиви.
    if (!match && mapId === currentMapId && ids.some((id) => id.startsWith(`prop-${mapId}/`))) {
      discard([arena.group]);
      arena = makeArena(arenaSettings);
    }
  });
}
let modelsReady: Promise<void> = Promise.resolve();
let prefetched = false;

function switchArena(s: SessionSettings): void {
  if (buildConfig(s).map.id === currentMapId) return;
  // Стара арена: геометрії, матеріали, текстури й карти тіней цієї побудови. Спільне між
  // аренами (матеріали й кеші рівня модуля) позначене shared() і лишається.
  discard([arena.group]);
  arena = makeArena(s);
  currentMapId = buildConfig(s).map.id;
  modelsReady = modelsFor(currentMapId);
  // Нова арена компілює шейдери — це не привід знижувати якість.
  quality?.settleNow();
}
lobbyView.onSettingsChange = (s) => {
  if (!match) switchArena(s);
};

// Мета-прогрес екіпажу (DECISIONS.md, п. 48): рекорди, досягнення, щоденний контракт.
const store = (() => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
})();
// Збереження з міграціями й резервними копіями (пункт 1.1-03).
const progressStore = new ProgressStore(store, String(__ASSET_V__));
const progress = progressStore.load();
/**
 * Вигляд карт (3-01, 3-02): стадія — найвища відкрита або вибрана в «Станції» (клавіша V),
 * час доби — клавіша B. Вибір — не прогрес, а налаштування вигляду цього екрана: окремі ключі,
 * як підказки карт.
 */
const LOOK_KEY = 'horizon-look';
const TOD_KEY = 'horizon-tod';
function readLook(key: string): Record<string, number> {
  try {
    const raw = store?.getItem(key);
    if (!raw) return {};
    const v: unknown = JSON.parse(raw);
    // Перший формат (3-01): лише число — стадія станції.
    if (typeof v === 'number') return { station: v };
    if (!v || typeof v !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [k, n] of Object.entries(v)) if (Number.isInteger(n)) out[k] = n as number;
    return out;
  } catch {
    return {};
  }
}
function writeLook(key: string, map: string, n: number): void {
  try {
    store?.setItem(key, JSON.stringify({ ...readLook(key), [map]: n }));
  } catch {
    // Не збереглось — діє до перебудови арени.
  }
}
function stageOpen(mapId: string): number {
  return mapId === 'station' ? stationStageOpen(progress) : mapStageOpen(progress, mapId);
}
lookStage = (mapId: string): number => {
  if (forcedStage !== null) return forcedStage;
  // Другий екран показує чинний вигляд: прогрес екіпажу живе на головному.
  if (params.has('watch')) return 0;
  return pickStage(stageOpen(mapId), readLook(LOOK_KEY)[mapId]);
};
/** Варіант часу доби: типово — випадково з відкритих, щоразу при побудові арени. */
lookVariant = (mapId: string): number => {
  if (params.has('watch')) return 0;
  const open = mapVariantsOpen(mapId, lookStage(mapId));
  return pickVariant(open, readLook(TOD_KEY)[mapId] ?? -1, Math.random());
};
// Арену лобі збудовано до завантаження профілю — з чинним виглядом.
if (
  lookStage(currentMapId) !== 0 ||
  mapVariantsOpen(currentMapId, lookStage(currentMapId)).length > 1
) {
  discard([arena.group]);
  arena = makeArena(lobbyView.settings);
}
function rebuildLobbyArena(force = false): void {
  if (match && !force) return;
  discard([arena.group]);
  arena = makeArena(arenaSettings);
}
if (DEBUG)
  Object.assign(window as unknown as Record<string, unknown>, {
    /** Показати стадію n без прогресу (для огляду вигляду). */
    stage: (n: number) => {
      forcedStage = n;
      rebuildLobbyArena(true);
    },
    /** Вибрати час доби карти з лобі (-1 — випадково). */
    tod: (n: number) => {
      writeLook(TOD_KEY, currentMapId, n);
      rebuildLobbyArena(true);
    },
  });
/** V у «Станції»: наступна відкрита стадія карти з лобі. */
function cycleStage(): void {
  const open = stageOpen(currentMapId);
  writeLook(LOOK_KEY, currentMapId, (lookStage(currentMapId) + 1) % (open + 1));
  rebuildLobbyArena();
}
/** B у «Станції»: час доби — «випадково», далі кожен відкритий. */
function cycleVariant(): void {
  const open = mapVariantsOpen(currentMapId, lookStage(currentMapId));
  if (open.length < 2) return;
  const cur = readLook(TOD_KEY)[currentMapId] ?? -1;
  const order = [-1, ...open];
  const next = order[(order.indexOf(cur) + 1) % order.length] ?? -1;
  writeLook(TOD_KEY, currentMapId, next);
  rebuildLobbyArena();
}
function stationLook(): StationLook {
  const mapId = currentMapId;
  const now = lookStage(mapId);
  return {
    mapId,
    now,
    open: stageOpen(mapId),
    stars: mapId === 'station' ? null : mapStars(progress, mapId),
    variant: readLook(TOD_KEY)[mapId] ?? -1,
    variants: mapVariantsOpen(mapId, now),
  };
}
if (progressStore.migratedFrom !== null)
  diag.add('сторінка', `профіль переведено з версії ${progressStore.migratedFrom}`);
if (progressStore.source === 'new' || progressStore.source === 'backup') {
  diag.add(
    'сторінка',
    `основний запис профілю не прочитався — відновлено (${progressStore.source})`,
  );
  lobbyView.setNotice(t.saveRestored);
}
if (progressStore.newer) {
  diag.add('сторінка', 'профіль записано новішою версією гри — не перезаписую');
  lobbyView.setNotice(t.saveNewer);
}
// Safari й інші браузери можуть стерти сховище сайту, яким давно не користувались.
void navigator.storage
  ?.persist?.()
  .then((ok) => diag.add('сторінка', ok ? 'сховище стійке' : 'сховище може стерти браузер'))
  .catch(() => {});
let saveWarned = false;
function saveProgressNow(): void {
  if (progressStore.save(progress) || saveWarned) return;
  saveWarned = true;
  diag.add('помилка', 'прогрес не записався у сховище');
  lobbyView.setNotice(t.saveFailed);
}
/** Замінити профіль на місці: решта коду тримає посилання на той самий об'єкт. */
function replaceProgress(next: Progress): void {
  for (const k of Object.keys(progress)) delete (progress as unknown as Record<string, unknown>)[k];
  Object.assign(progress, next);
  lobbyView.setProgress(progress, dayNumber(new Date()));
}
lobbyView.onProfileExport = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(
    new Blob([profileFile(progress, String(__ASSET_V__))], { type: 'application/json' }),
  );
  a.download = `horizon-profile-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
};
const profileLine = (p: Progress) =>
  t.profileSummary(p.records.matches, p.records.wins, Object.keys(p.achievements).length);
lobbyView.onProfileImport = (text) => {
  const next = parseProfileFile(text);
  if (typeof next === 'string') {
    window.alert(t.profileImportError[next] ?? next);
    return;
  }
  if (!window.confirm(t.profileImportConfirm(profileLine(progress), profileLine(next)))) return;
  progressStore.backupCurrent();
  replaceProgress(next);
  saveProgressNow();
  diag.add('сторінка', 'профіль відновлено з файлу');
  lobbyView.setNotice(t.profileImported);
};
lobbyView.onStation = toggleStation;
lobbyView.onProfileErase = () => {
  if (!window.confirm(t.profileEraseConfirm)) return;
  progressStore.erase();
  replaceProgress(progressStore.load());
  diag.add('сторінка', 'профіль стерто');
  lobbyView.setNotice('');
};
lobbyView.setProgress(progress, dayNumber(new Date()));
const keyboardLayout = new Map<Slot, KeyLayout>();
/** Слот геймпада → номер геймпада в navigator.getGamepads() (пункт 1.1-23). */
const gamepadOf = new Map<Slot, number>();

// ?net=local — без інтернету: пульти в інших вкладках цього ж origin (/controller/).
const LOCAL_NET = params.get('net') === 'local';
const transport = LOCAL_NET ? new LocalHost() : new PeerJsHost();
// Відносна адреса (продакшн: пульт поруч з екраном) — повна, бо QR сканує інший пристрій.
const controllerUrl = LOCAL_NET
  ? `${location.origin}/controller/`
  : new URL(__CONTROLLER_URL__, location.href).href;
// ?peer= передається пульту й другому екрану: усі мають зустрітися на одному сервері кімнат.
const PEER_QUERY = peerQuery(parsePeerServer(params.get('peer')));
const roomQuery = (code: string) => `?room=${code}${LOCAL_NET ? '&net=local' : ''}${PEER_QUERY}`;
// ?watch=КОД — другий екран (DECISIONS.md, п. 98): дивиться бій кімнати КОД, своєї не відкриває.
const WATCH = (params.get('watch') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const mirrorHost = new MirrorHost();
mirrorHost.log = (text) => diag.add('другий екран', text);
transport.onLink = (link) => {
  // Хто прийшов, видно з першого повідомлення: пульт (hello) чи другий екран (watch).
  link.onReliable = (m) => {
    if (m.t === 'watch') mirrorHost.add(link, m.v);
    else {
      lobby.attach(link);
      link.onReliable(m);
    }
  };
};

async function openRoom(): Promise<void> {
  lobbyView.setRoom('', null, controllerUrl);
  for (;;) {
    const code = roomCode();
    try {
      logNet(`відкриваю кімнату ${code}${LOCAL_NET ? ' (локальна мережа вкладок)' : ''}`);
      await transport.start(code);
      currentRoom = code;
      lobbyView.setRoom(roomQuery(code), code, controllerUrl);
      hostSteps.setRoom(`${controllerUrl}${roomQuery(code)}`, code);
      lobbyView.setWatch(
        `${location.origin}${location.pathname}?watch=${code}${LOCAL_NET ? '&net=local' : ''}${PEER_QUERY}`,
      );
      return;
    } catch (err) {
      // Код зайнятий — інший; сервер недоступний — повтор за кілька секунд.
      if (err instanceof RoomTakenError) logNet(`код ${code} зайнятий — беру інший`);
      else logErr('кімната не відкрилась, повтор за 3 с', err);
      if (!(err instanceof RoomTakenError)) {
        lobbyView.setRoom('', null, controllerUrl, t.roomError);
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  }
}
if (!WATCH) void openRoom();

// ---------- Матч ----------

/** Останній заклик «Сюди!»: хто й до якого моменту (performance.now). */
let rally: { slot: number; until: number } | null = null;

/** Що джерела вводу бачать з екрана (input/sources.ts). */
const sourceCtx: SourceContext = {
  game: () => match?.game ?? null,
  rally: () => rally,
  botControlled: (s) => lobby.botControlled(s),
  now: () => performance.now(),
  forceAbility: () => DEBUG && !!(window as unknown as { forceAbility?: boolean }).forceAbility,
};

interface Match {
  game: Game;
  slots: Slot[];
  sources: InputSource[];
  inputs: PlayerInput[];
  playerViews: PlayerView[];
  enemyR: EnemyRenderer;
  bulletR: ProjectileRenderer;
  pickupR: PickupRenderer;
  /** Знахідки й схованки (2-12): план від сіду матчу й їхній показ. */
  finds: FindRun;
  findR: FindRenderer;
  eventR: MapEventRenderer;
  fx: FxDirector;
  abilityR: AbilityRenderer;
  rocketR: RocketRenderer;
  hiddenR: HiddenEnemyMarkers;
  propR: PropRenderer;
  bossR: BossRenderer;
  hud: Hud;
  camPoints: { x: number; z: number }[];
  results: ResultsView | null;
  /** Коли показали результати, мс: через RESULTS_AUTO_MS — назад у лобі. */
  resultsAt: number;
  botAnnounced: boolean[];
  /** Вбивства гравців за поточну хвилю — для «найкращого у хвилі». */
  waveKills: number[];
  classes: ClassId[];
  settings: SessionSettings;
}

let match: Match | null = null;
const RESULTS_AUTO_MS = 60000;
lobby.onAgain = () => endMatch();
lobby.onAudio = (what) => toggleAudio(what);
lobby.onPing = (slot) => {
  if (!match || match.results) return;
  match.hud.ping(slot);
  sfx.ping();
  mirrorHost.ping(slot);
  rally = { slot, until: performance.now() + 5000 };
};
applyAudio();
lobbyView.setAudio(audioPrefs);
lobbyView.onAudioToggle = (what) => toggleAudio(what);
applyA11y();
lobbyView.setA11y(a11y);
lobbyView.onA11yToggle = (what) => {
  a11y[what] = !a11y[what];
  saveA11y(safeStore, a11y);
  applyA11y();
  lobbyView.setA11y(a11y);
};
let countdown: number | null = null;
let seed = Number(params.get('seed') ?? Date.now() % 100000);

function startMatch(): void {
  // Телефон без зв'язку в лобі в матч не бере: інакше старт чекав би на нього.
  const order = lobby.slots.filter(
    (s): s is Slot => s !== null && s.classId !== null && (s.kind !== 'phone' || s.link !== null),
  );
  if (order.length === 0) return;
  if (!prefetched) {
    prefetched = true;
    void models.prefetchOthers();
  }
  const matchSeed = seed++;
  const settings = lobbyView.settings;
  const game = createGame(
    buildConfig(settings),
    matchSeed,
    order.map((s) => ({ classId: s.classId! })),
  );
  lobby.beginMatch(game, order);
  const sources = order.map((s): InputSource => {
    if (s.kind === 'keyboard') return new KeyboardInput(keyboardLayout.get(s) ?? LAYOUT_WASD);
    if (s.kind === 'gamepad')
      return new GamepadInput(gamepadOf.get(s) ?? 0, new BotSource(s.index, sourceCtx));
    if (s.kind === 'bot') return new BotSource(s.index, sourceCtx);
    return new PhoneSource(s, sourceCtx);
  });
  const skins = order.map((s) => s.skin);
  mirrorHost.beginMatch(
    settings,
    matchSeed,
    order.map((s) => s.classId!),
    skins,
  );
  launch(game, order, sources, skins, settings);
}

/** Сцена матчу — спільна для хоста й другого екрана (у нього немає слотів і джерел вводу). */
function launch(
  game: Game,
  order: Slot[],
  sources: InputSource[],
  skins: string[],
  settings: SessionSettings,
): void {
  keepAwake();
  // Перші кадри матчу — компіляція шейдерів і нові меші; автоякість їх не рахує.
  quality?.settleNow();
  const playerViews = game.state.players.map((p) => {
    const v = new PlayerView(p.slot, p.classId, skins[p.slot]);
    scene.add(v.root);
    return v;
  });
  const enemyR = new EnemyRenderer(
    scene,
    game.state.enemies.length,
    arena.sky.enemyTint,
    game.config.map.id,
  );
  const fx = new FxDirector(scene, cam, sfx, playerViews, enemyR);
  fx.calm = a11y.calmFlash;
  match = {
    game,
    slots: order,
    sources,
    inputs: game.state.players.map(() => emptyInput()),
    playerViews,
    enemyR,
    bulletR: new ProjectileRenderer(scene, game.state.projectiles.length),
    pickupR: new PickupRenderer(scene, game.state.pickups.length, game.config.map.id),
    // Сід плану — стан генератора до першого кроку: той самий на хості й на другому екрані.
    finds: new FindRun(
      game.config.map.id,
      game.state.rng.s,
      game.config.waves,
      progress.album[game.config.map.id] ?? { finds: 0, caches: 0 },
    ),
    findR: new FindRenderer(scene, game.config.map.id),
    eventR: new MapEventRenderer(scene),
    fx,
    rocketR: new RocketRenderer(scene, game.state.rockets.length),
    hiddenR: new HiddenEnemyMarkers(scene, game.state.enemies.length, game.config.map.obstacles),
    propR: new PropRenderer(scene, game.state.props.length),
    bossR: new BossRenderer(scene, game.config.map),
    abilityR: new AbilityRenderer(scene, fx.sparks, sfx, cam, game.state.players.length),
    hud: new Hud(game),
    camPoints: game.state.players.map(() => ({ x: 0, z: 0 })),
    results: null,
    resultsAt: 0,
    botAnnounced: game.state.players.map(() => false),
    waveKills: game.state.players.map(() => 0),
    classes: game.state.players.map((p) => p.classId),
    settings,
  };
  lobbyView.show(false);
  mirrorView?.show(false);
  help.setButtonVisible(false);
  station.show(false);
  diagView.setButtonVisible(false);
  if (DEBUG) {
    (window as unknown as { game: Game }).game = game;
    (window as unknown as { hiddenR: HiddenEnemyMarkers }).hiddenR = match.hiddenR;
    (window as unknown as { finds: FindRun }).finds = match.finds;
    (window as unknown as { eventR: MapEventRenderer }).eventR = match.eventR;
    // window.spawn('kamikaze', 3) — будь-який ворог біля випадкового люка/шлюзу.
    (window as unknown as { spawn: (t: EnemyType, n?: number) => void }).spawn = (t, n = 1) => {
      const pts = ['wasp', 'kamikaze', 'sniper', 'swarm'].includes(t)
        ? game.config.map.vents
        : game.config.map.airlocks;
      const a = pts[game.state.tick % pts.length]!;
      for (let k = 0; k < n; k++)
        spawnEnemy(
          game,
          t,
          a.x * 0.9 + (k % 3),
          a.y * 0.9 + Math.floor(k / 3),
          t === 'swarm' ? 15 : -1,
        );
    };
  }
  const first = game.config.waves[0];
  if (first) {
    match.hud.announce(waveTitle(first, game.config.map.id), t.stationSignal, 2.5);
    // Спершу сигнал, потім голос: привітання й одразу за ним номер хвилі — по черзі, не разом.
    const startLine = MAP_VOICE[game.config.map.id]?.start ?? 'start';
    window.setTimeout(() => {
      if (!match) return;
      voice.say(startLine, 2);
      voice.say('wave1', 2);
    }, 1100);
    const active = settings.modifiers ?? [];
    if (active.length || settings.endless)
      window.setTimeout(
        () =>
          match?.hud.announce(
            t.modsActive(
              [
                ...active.map((m) => t.modName2[m]),
                ...(settings.endless ? [`∞ ${t.endless}`] : []),
              ].join(' · '),
            ),
            '',
            3,
          ),
        2700,
      );
    sfx.stationSignal();
    // Особливості карти — у перших трьох матчах на ній (лічильник на цьому екрані).
    const tips = t.mapTip[game.config.map.id];
    if (tips) {
      const key = `horizon-maptips-${game.config.map.id}`;
      let seen = 0;
      try {
        seen = Number(store?.getItem(key) ?? 0) || 0;
        store?.setItem(key, String(seen + 1));
      } catch {
        // Сховище недоступне — просто показуємо щоразу.
      }
      if (seen < 3) match.hud.showTips(tips);
    }
  }
}

function endMatch(): void {
  if (!match) return;
  // Кожен рендерер звільняє своє: геометрії, матеріали, текстури, буфери InstancedMesh
  // (у three це не робиться само — без цього пам'ять відеокарти росла б з кожним матчем).
  // Спільне між матчами (кеш моделей, заготовки) позначене shared() і лишається.
  for (const v of match.playerViews) v.dispose();
  match.enemyR.dispose();
  match.bulletR.dispose();
  match.pickupR.dispose();
  match.findR.dispose();
  match.eventR.dispose();
  match.rocketR.dispose();
  match.propR.dispose();
  match.bossR.dispose();
  // Решта сцени матчу (здібності та все, що не має власного dispose) — тим самим обходом.
  for (const o of [...scene.children]) if (o !== arena.group) discard([o]);
  arena.setDarkness(0);
  arena.setCalm?.(true);
  arena.setReactorVisible(true);
  scene.environmentIntensity = envBase;
  stormK = 0;
  (scene.fog as THREE.FogExp2).density = fogBase;
  match.fx.destroy();
  match.hud.destroy();
  match.results?.remove();
  match = null;
  if (DEBUG) logGpuMemory(renderer);
  if (mirrorView) {
    mirrorView.show(true);
    mirrorView.setStatus(t.mirrorWaiting);
    return;
  }
  mirrorHost.endMatch();
  lobby.backToLobby();
  lobbyView.show(true);
  help.setButtonVisible(true);
  diagView.setButtonVisible(true);
}

// ---------- Другий екран (DECISIONS.md, п. 98) ----------

const mirror = WATCH ? new MirrorClient(WATCH, LOCAL_NET) : null;
const mirrorView = mirror ? new MirrorView(WATCH, controllerUrl) : null;
if (DEBUG) Object.assign(window as unknown as Record<string, unknown>, { mirror, mirrorHost });
/** Знімок прийшов раніше, ніж сцена матчу встигла зібратися (чекала моделей). */
let pendingSnap: string | null = null;

function applySnapshot(data: string): void {
  if (!match || !mirror) {
    pendingSnap = data;
    return;
  }
  pendingSnap = null;
  restoreSnapshot(match.game, data);
  mirror.resumeAt(match.game.state.tick);
  diag.add('другий екран', `знімок застосовано, тик ${match.game.state.tick}`);
}

function startMirrorMatch(s: MirrorStart): void {
  if (match) endMatch();
  switchArena(s.settings);
  const game = createGame(
    buildConfig(s.settings),
    s.seed,
    s.classes.map((classId) => ({ classId })),
  );
  launch(game, [], [], s.skins, s.settings);
  if (pendingSnap) applySnapshot(pendingSnap);
}

if (mirror && mirrorView) {
  currentRoom = WATCH;
  lobbyView.show(false);
  help.setButtonVisible(false);
  station.show(false);
  mirrorView.setQuery(roomQuery(WATCH));
  mirror.onState = (st) =>
    mirrorView.setStatus(
      st === 'open'
        ? t.mirrorWaiting
        : st === 'lost'
          ? t.mirrorLost
          : st === 'version'
            ? t.mirrorVersion
            : st === 'full'
              ? t.mirrorFull
              : t.mirrorConnecting(WATCH),
    );
  mirror.onLobby = (_room, slots, map) => {
    mirrorView.setSlots(slots);
    if (!match) switchArena({ ...lobbyView.settings, map: map as SessionSettings['map'] });
  };
  mirror.onStart = (st) => {
    // Черга вводу — одразу: тики, що прийдуть, поки вантажаться моделі, не мають загубитися.
    mirror.reset(st.classes.length, !!st.live);
    pendingSnap = null;
    if (st.live) mirrorView.setStatus(t.mirrorSync);
    void modelsFor(buildConfig(st.settings).map.id).then(() => startMirrorMatch(st));
  };
  mirror.onSnapshot = applySnapshot;
  mirror.onEnd = () => endMatch();
  mirror.onPing = (slot) => {
    if (!match || match.results) return;
    match.hud.ping(slot);
    sfx.ping();
  };
}

// ---------- Клавіатура лобі ----------

function firstLocal(kind: Slot['kind']): Slot | undefined {
  return lobby.slots.find((s): s is Slot => s !== null && s.kind === kind);
}

window.addEventListener('keydown', (e) => {
  // Звук перемикається будь-коли — і в лобі, і в матчі.
  const ch: AudioChannel | null =
    e.code === 'KeyN' ? 'music' : e.code === 'KeyJ' ? 'sfx' : e.code === 'KeyV' ? 'voice' : null;
  if (ch) {
    toggleAudio(ch);
    return;
  }
  // Журнал зв'язку — будь-коли: збій найчастіше видно саме в матчі.
  if ((e.code === 'KeyL' && !e.repeat) || (diagView.open && e.code === 'Escape')) {
    diagView.toggle();
    return;
  }
  if (diagView.open) return;
  // Другий екран лише дивиться: решта клавіш — для головного.
  if (mirror) {
    if (e.code === 'KeyF' && !e.repeat) {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void document.documentElement.requestFullscreen?.().catch(() => {});
    }
    return;
  }
  // Три кроки господаря: Enter — далі, Esc — усе лобі; решта клавіш (Пробіл, F) діє як завжди.
  if (!match && hostSteps.open && (e.code === 'Enter' || e.code === 'Escape')) {
    if (e.code === 'Enter') hostSteps.next();
    else hostSteps.finish();
    return;
  }
  // Картка зв'язку — лише в лобі; поки відкрита, інші клавіші лобі не діють.
  if (!match && ((e.code === 'KeyC' && !e.repeat) || (linkCard.open && e.code === 'Escape'))) {
    if (!linkCard.open) linkCard.update(lobbyView.linkReport());
    linkCard.toggle();
    linkCard.update(lobbyView.linkReport());
    return;
  }
  if (linkCard.open) return;
  // Довідка «Як грати» — лише в лобі; поки відкрита, інші клавіші лобі не діють.
  if (!match && (e.code === 'KeyH' || (help.open && e.code === 'Escape'))) {
    help.toggle();
    return;
  }
  if (help.open) return;
  // Меню «Станція» (пункт 2-07) — лише в лобі.
  if (!match && ((e.code === 'KeyT' && !e.repeat) || (station.open && e.code === 'Escape'))) {
    toggleStation();
    return;
  }
  if (station.open) {
    if ((e.code === 'KeyV' || e.code === 'KeyB') && !e.repeat) {
      if (e.code === 'KeyV') cycleStage();
      else cycleVariant();
      station.setLook(stationLook());
    }
    return;
  }
  // Повний екран — будь-коли: на телевізорі й проекторі рамка браузера лише заважає.
  if (e.code === 'KeyF' && !e.repeat) {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => {});
    return;
  }
  if (match) {
    if (e.code === 'Enter' && match.results) endMatch();
    if ((e.code === 'Escape' || e.code === 'KeyP') && !match.results)
      lobby.togglePause(PAUSE_BY_SCREEN);
    if (DEBUG && (e.code === 'F1' || e.code === 'F2')) {
      e.preventDefault();
      const g = match.game;
      const a = g.config.map.airlocks[g.state.tick % 4]!;
      if (e.code === 'F1')
        for (let k = 0; k < 4; k++)
          spawnEnemy(g, 'scout', a.x * 0.9 + (k % 2), a.y * 0.9 + (k >> 1));
      else for (let k = 0; k < 2; k++) spawnEnemy(g, 'gunner', a.x * 0.9 + k * 1.2, a.y * 0.9);
    }
    return;
  }
  const kb = firstLocal('keyboard');
  switch (e.code) {
    case 'Space': {
      // Перший клавіатурний гравець — WASD, другий — стрілки.
      const layouts = [...keyboardLayout.values()];
      const layout = !layouts.includes(LAYOUT_WASD)
        ? LAYOUT_WASD
        : !layouts.includes(LAYOUT_ARROWS)
          ? LAYOUT_ARROWS
          : null;
      if (!layout) break;
      const s = lobby.addLocal('keyboard');
      if (s) keyboardLayout.set(s, layout);
      break;
    }
    case 'KeyB':
      lobby.addLocal('bot');
      break;
    case 'KeyM':
      lobbyView.cycleMap();
      break;
    case 'KeyQ':
    case 'KeyE':
      if (kb) lobby.cycleClass(kb, e.code === 'KeyE' ? 1 : -1);
      break;
    case 'Backspace': {
      const last = [...lobby.slots].reverse().find((s) => s && s.kind !== 'phone');
      if (last) {
        keyboardLayout.delete(last);
        gamepadOf.delete(last);
        lobby.remove(last.index);
      }
      break;
    }
    case 'Enter':
      if (lobby.canStart() && countdown === null) countdown = 3;
      break;
    case 'KeyD':
      lobbyView.cyclePreset();
      break;
    case 'Minus':
    case 'Equal':
      lobbyView.stepWaves(e.code === 'Equal' ? 1 : -1);
      break;
  }
});

/**
 * Геймпади (пункт 1.1-23): у лобі будь-яка кнопка приєднує, далі кнопки — як клавіші лобі;
 * у матчі Start — пауза, на результатах A чи Start — «ще раз». Рух і здібності читає
 * GamepadInput на кожному кроці симуляції.
 */
const padWatcher = new PadWatcher();

function padSlot(index: number): Slot | undefined {
  for (const [s, i] of gamepadOf) if (i === index && lobby.slots[s.index] === s) return s;
  return undefined;
}

function pollPads(): void {
  if (mirror) return;
  // Від'єднаний у лобі геймпад звільняє місце; у матчі його героя веде бот.
  if (!match)
    for (const [s, i] of gamepadOf)
      if (lobby.slots[s.index] !== s || !padConnected(i)) {
        gamepadOf.delete(s);
        if (lobby.slots[s.index] === s) {
          lobby.remove(s.index);
          diag.add('лобі', `P${s.index + 1}: геймпад від'єднано — місце звільнено`);
        }
      }
  for (const { index, button } of padWatcher.poll()) {
    const slot = padSlot(index);
    if (help.open) {
      if (button === PAD.b || button === PAD.back || button === PAD.start) help.show(false);
      continue;
    }
    if (match) {
      if (match.results && (button === PAD.a || button === PAD.start)) endMatch();
      else if (!match.results && button === PAD.start)
        lobby.togglePause(slot ? slot.index : PAUSE_BY_SCREEN);
      continue;
    }
    if (!slot) {
      const s = lobby.addLocal('gamepad');
      if (s) {
        gamepadOf.set(s, index);
        diag.add('лобі', `P${s.index + 1}: геймпад ${index} приєднався`);
      }
      continue;
    }
    switch (button) {
      case PAD.left:
      case PAD.lb:
        lobby.cycleClass(slot, -1);
        break;
      case PAD.right:
      case PAD.rb:
        lobby.cycleClass(slot, 1);
        break;
      case PAD.a:
      case PAD.start:
        if (lobby.canStart() && countdown === null) countdown = 3;
        break;
      case PAD.b:
        gamepadOf.delete(slot);
        lobby.remove(slot.index);
        break;
      case PAD.y:
        lobbyView.cycleMap();
        break;
      case PAD.x:
        lobbyView.cyclePreset();
        break;
      case PAD.back:
        help.toggle();
        break;
    }
  }
}

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  cam.resize(window.innerWidth / window.innerHeight);
  post.setSize(window.innerWidth, window.innerHeight);
});

modelsReady = modelsFor(currentMapId);

if (params.has('quick')) {
  void modelsReady.then(() => {
    const s = lobby.addLocal('keyboard');
    if (s) keyboardLayout.set(s, LAYOUT_WASD);
    const cls = CLASS_IDS.find((c) => c === params.get('class'));
    if (s && cls) lobby.pickClass(s, cls);
    for (let i = 0; i < Number(params.get('bots') ?? 0); i++) lobby.addLocal('bot');
    startMatch();
  });
}

// ---------- Кадр ----------

const eventDeps: MatchEventDeps = { lobby, sfx, voice };
function handleMatchEvents(m: Match): void {
  dispatchMatchEvents(m, eventDeps);
}

let last = performance.now();
let acc = 0;
// Автоякість (DECISIONS.md, п. 44): логіка й пояснення — у quality.ts. Тут лише застосування
// рівня. ?hifx — завжди повна якість (запис відео); ?lowfx — починаємо без постобробки й вище
// не піднімаємось.
const HIFX = params.has('hifx');
/** null — поки міряємо ритм дисплея або з ?hifx. */
let quality: AutoQuality | null = null;
/** Джерела світла, яким автоякість вимкнула тіні, — щоб повернути саме їм. */
const shadowsOff = new Set<THREE.Light>();
function applyQuality(level: number): void {
  const want = qualitySettings(level, window.devicePixelRatio);
  if (!want.post && post.enabled) post.disable();
  if (want.pixelRatio !== renderer.getPixelRatio()) {
    renderer.setPixelRatio(want.pixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    post.setSize(window.innerWidth, window.innerHeight);
  }
  setShadows(renderer, scene, want.shadows, shadowsOff);
  if (want.post && !post.enabled && !LOWFX) {
    // Після роздільності: буфери постобробки беруть розмір з рендерера.
    post = new PostFx(renderer, scene, cam.camera, true);
    post.setBloom(...arena.sky.bloom);
    post.setGrade(arena.sky.grade);
  }
}
(window as unknown as { quality: () => number }).quality = () => quality?.level ?? 0;
let lobbyRenderAt = 0;

function frameLobby(now: number, dt: number): void {
  if (mirror) {
    cam.update([], 0, dt, now / 1000);
    return;
  }
  if (mirrorHost.count && currentRoom)
    mirrorHost.lobby(currentRoom, lobby.lobbyInfo(), buildConfig(lobbyView.settings).map.id);
  // Старт: усі готові → 3-2-1. Хтось зняв готовність — відлік скасовується.
  if (countdown !== null) {
    if (!lobby.canStart()) countdown = null;
    else {
      countdown -= dt;
      if (countdown <= 0) {
        countdown = null;
        void modelsReady.then(startMatch);
        return;
      }
    }
  } else if (lobby.canStart() && lobby.slots.some((s) => s?.kind === 'phone')) {
    // Коли в лобі є телефони, їхня «готовність» і є стартом — екрану тиснути не треба.
    countdown = 3;
  }
  if (now - lobbyRenderAt > 200) {
    lobbyRenderAt = now;
    lobbyView.setMirrors(mirrorHost.count);
    swUpdater.tick(
      updateSafe({
        inLobby: lobby.phase === 'lobby',
        countdown: countdown !== null,
        phonesOnline: lobby.slots.filter((s) => s?.kind === 'phone' && s.link).length,
        mirrors: mirrorHost.count,
      }),
    );
    lobbyView.render(countdown);
    linkCard.update(lobbyView.linkReport());
    const people = lobby.slots.filter((s) => s !== null && s.kind !== 'bot');
    hostSteps.update(
      {
        sound: sfx.running,
        joined: people.length,
        ready: people.filter((s) => s!.ready).length,
      },
      lobby.slots
        .map((s, i) =>
          s
            ? `P${i + 1} ${s.classId ? t.className[s.classId] : '—'} ${s.ready ? t.slotReady : t.slotChoosing}`
            : `P${i + 1} ${t.hostSlotFree}`,
        )
        .join(' · '),
    );
  }
  cam.update([], 0, dt, now / 1000);
}

function frameMatch(m: Match, now: number, dt: number): void {
  const g = m.game;
  if (mirror) stepMirror(m, mirror, dt);
  else {
    // Пауза й відлік після неї: симуляція стоїть, рендер живе (DECISIONS.md, п. 42).
    const running = lobby.running();
    if (!running) acc = 0;
    // Хіт-стоп (лише великі моменти, render/feel.ts): симуляція стоїть, рендер і частинки — ні.
    else acc += m.fx.stop.consume(dt);
    let steps = 0;
    while (acc >= DT && steps < 6 && m.fx.stop.left <= 0) {
      for (let i = 0; i < m.inputs.length; i++) m.sources[i]?.read(m.inputs[i]!);
      mirrorHost.beforeStep(g, m.inputs);
      step(g, m.inputs);
      mirrorHost.afterStep(g);
      handleMatchEvents(m);
      acc -= DT;
      steps++;
    }
    if (steps === 6) acc = 0;
    if (mirrorHost.count) mirrorHost.flush(lobby.pause, lobby.resumeIn(), lobby.dropped());
  }
  const alpha = Math.min(1, acc / DT);
  const time = now / 1000;

  if (g.state.phase !== 'playing' && !m.results) {
    const won = g.state.phase === 'won';
    sfx.fanfare(won);
    const summary = matchSummary(g);
    const day = dayNumber(new Date());
    // Рекорди й досягнення пише лише головний екран: другий бачить той самий підсумок.
    const threat = g.config.threat ?? 0;
    const outcome = recordMatch(mirror ? loadProgress(null) : progress, summary, {
      preset: m.settings.preset,
      foremanWave: g.config.waves.findIndex((w) => w.boss === 'foreman') + 1,
      day,
      threat,
      custom: !threat && !!m.settings.custom,
      // Клас бота зірок не дає (R201): хто керував слотом наприкінці матчу.
      humans: m.slots.map((s) => s.kind !== 'bot' && !lobby.botControlled(s)),
      found: m.finds.found,
    });
    if (!mirror) {
      saveProgressNow();
      lobbyView.setProgress(progress, day);
    }
    const hint = nextHint(summary, m.settings.preset);
    m.results = showResults(
      summary,
      threat ? t.threatName(threat) : (t.preset[m.settings.preset] ?? ''),
      outcome,
      hint ? (t.nextHint[hint] ?? '') : '',
    );
    voice.say(summary.won ? (MAP_VOICE[g.config.map.id]?.victory ?? 'victory') : 'defeat', 3);
    if (outcome.newAchievements.length) voice.say('achievement', 1);
    else if (outcome.newRecords.length) voice.say('record', 1);
    if (outcome.contractDone) voice.say('contract', 1);
    m.resultsAt = now;
    if (!mirror) lobby.endMatch(summary);
  }
  // Без клавіатури (лише телефони) повернення в лобі — «Ще раз» на пульті або сам за хвилину.
  if (m.results) {
    const left = Math.ceil((m.resultsAt + RESULTS_AUTO_MS - now) / 1000);
    if (left <= 0 && !mirror) {
      endMatch();
      return;
    }
    m.results.setCountdown(left);
  }

  for (let i = 0; i < m.slots.length && !mirror; i++) {
    const bot = lobby.botControlled(m.slots[i]!);
    if (bot && !m.botAnnounced[i] && m.slots[i]!.kind === 'phone') {
      m.hud.announce(t.botTookOver(i + 1), '', 2.5);
      voice.say('bot', 2);
    }
    m.botAnnounced[i] = bot;
  }

  const ps = g.state.players;
  const allDown = ps.every((q) => q.down);
  let live = 0;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i]!;
    m.playerViews[i]!.update(p, alpha, dt, time);
    // Камера тримає в кадрі живих; якщо впали всі — усіх.
    if (!p.down || allDown) {
      m.camPoints[live]!.x = toX(p.x);
      m.camPoints[live]!.z = toZ(p.y);
      live++;
    }
  }
  m.enemyR.update(g.state.enemies, ps, alpha, dt, time);
  m.bulletR.update(g.state.projectiles, alpha, m.classes);
  m.pickupR.update(g.state.pickups, alpha, time);
  m.pickupR.updateCapsule(g.state.capsule, time);
  updateFinds(m, dt, time);
  m.fx.update(g, dt);
  m.abilityR.update(g, dt, time);
  m.rocketR.update(g.state.rockets, time);
  m.eventR.update(g.state.mapEvent, g.config.map.airlocks, time);
  m.hiddenR.update(g.state.enemies, alpha, cam.camera, time);
  m.propR.update(g.state.props, dt);
  m.bossR.update(g.state.boss, g.state.enemies, ps, dt, time);
  // Фаза 1 Ядра: станція гасить світло, лишаються ліхтарі гравців і світні смуги.
  arena.setDarkness(m.bossR.darkness);
  arena.setCalm?.(stationCalm(g.state.phase === 'playing' ? g.state.wave : null, m.bossR.darkness));
  arena.setReactorVisible(!m.bossR.present);
  scene.environmentIntensity = envBase * (1 - 0.85 * m.bossR.darkness);
  // Буря: серпанок густішає в кілька разів і так само плавно спадає.
  stormK += ((stormPhase(g) === 2 ? 1 : 0) - stormK) * Math.min(1, dt * 1.5);
  (scene.fog as THREE.FogExp2).density = fogBase * (1 + 5 * stormK);
  cam.update(m.camPoints, live, dt, time);
  m.enemyR.updateBars(g.state.enemies, alpha, cam.camera, window.innerWidth, window.innerHeight);
  m.hud.update(g, cam.camera, dt, alpha);
  if (mirror) m.hud.setPause(mirror.pause, mirror.resumeIn, m.results ? [] : mirror.dropped, g);
  else m.hud.setPause(lobby.pause, lobby.resumeIn(), m.results ? [] : lobby.dropped(), g);
}

/**
 * Другий екран: кроки з вводу хоста. Невеликий запас у черзі згладжує мережу; відстали —
 * наздоганяємо зайвим кроком за кадр, черга порожня — чекаємо (стоп-кадр, а не ривок уперед).
 */
function stepMirror(m: Match, mc: MirrorClient, dt: number): void {
  acc = stepMirrorTicks(m, mc, dt, acc, () => handleMatchEvents(m));
}

/** Знахідки й схованки (2-12): лише шар екрана, симуляції не чіпають. */
function updateFinds(m: Match, dt: number, time: number): void {
  const g = m.game;
  if (g.state.phase !== 'playing') return;
  const view = { wave: g.state.wave, players: g.state.players };
  for (const f of m.finds.update(view, dt)) {
    sfx.findTaken();
    const map = g.config.map.id;
    const name = f.kind === 'find' ? t.findName[map]?.[f.index] : t.cacheName[map];
    m.hud.announce(f.kind === 'find' ? t.findTaken : t.cacheOpened, name ?? '', 2);
  }
  const near = m.findR.update(m.finds, view, time);
  if (m.findR.chimeDue(near.near, time))
    sfx.findChime(near.near, Math.max(-1, Math.min(1, near.x / 30)));
}

function debugLine(): string {
  const parts: string[] = [];
  for (const s of lobby.slots) {
    if (s?.kind !== 'phone') continue;
    parts.push(
      `P${s.index + 1} ${s.link ? (Number.isNaN(s.rtt) ? '…' : `${Math.round(s.rtt)}ms`) : 'off'}`,
    );
  }
  return parts.join('  ');
}

let wasPaused = false;
let wasCounting = false;

/** Інтенсивність музики: лобі й пауза між хвилями — спокій, бій, бос (Прораб і Ядро). */
function musicLevel(): MusicLevel {
  if (!match) return 'calm';
  const w = match.game.state.wave;
  if (w.phase === 'pause' || w.phase === 'done') return 'calm';
  return match.game.config.waves[w.index]?.boss ? 'boss' : 'fight';
}

/** Чи йде бій: лише такий час показує автоякості, що запас справді є. */
function inFight(): boolean {
  return (
    !!match &&
    !match.results &&
    (mirror ? !mirror.pause : lobby.running()) &&
    musicLevel() !== 'calm'
  );
}

// Помилка в кадрі не має зупиняти гру назавжди: наступний кадр замовляємо першим, помилку
// пишемо в журнал зв'язку — але ту саму не частіше ніж раз на 5 с.
const frameErrors = new ErrorGate();
function frameError(where: string, err: unknown): void {
  const n = frameErrors.pass(
    `${where}: ${err instanceof Error ? err.message : String(err)}`,
    performance.now(),
  );
  if (n === null) return;
  logErr(n > 1 ? `${where} (×${n})` : where, err);
  console.error(err);
}

/** Скільки тривала робота попереднього кадру, с. */
let frameCost = 0;

function frame(now: number): void {
  requestAnimationFrame(frame);
  const t0 = performance.now();
  const rawDt = Math.max(0, (now - last) / 1000);
  // Обмеження кадру: після вкладки у фоні не наздоганяємо сотні кроків.
  const dt = Math.min(0.1, rawDt);
  last = now;
  try {
    if (quality && document.visibilityState === 'visible') {
      const level = quality.frame(rawDt, frameCost, inFight());
      if (level !== null) {
        applyQuality(level);
        diag.add(
          'якість',
          `кадр ${(quality.lastAvg * 1000).toFixed(1)} мс при бюджеті ${(quality.budget * 1000).toFixed(1)} мс — рівень ${level}`,
        );
      }
    }
    audioHint.set(needsAudioHint(sfx.running, audioPrefs));
    pollPads();
    lobby.update();
    music.tick();
    music.setLevel(musicLevel());
    // Пауза й відлік — голосом.
    const pauseNow = mirror ? mirror.pause : lobby.pause;
    const resumeNow = mirror ? mirror.resumeIn : lobby.resumeIn();
    const paused = !!match && pauseNow !== null;
    const counting = !!match && !paused && resumeNow > 0;
    if (paused && !wasPaused) voice.say('pause', 2);
    if (counting && !wasCounting) voice.say('countdown', 3);
    wasPaused = paused;
    wasCounting = counting;
    music.setMuffled(!!match && (pauseNow !== null || resumeNow > 0 || !!match.results));
    if (match) frameMatch(match, now, dt);
    else frameLobby(now, dt);
  } catch (err) {
    frameError('кадр', err);
  }
  // Окремо: збій логіки не має лишати екран чорним, і навпаки.
  try {
    arena.update(now / 1000, cam.focusPoint);
    ambience?.update(now / 1000, dt, stormK);
    renderer.info.reset();
    post.render();
    debug.frame(dt, renderer, debugLine());
  } catch (err) {
    frameError('рендер', err);
  }
  frameCost = (performance.now() - t0) / 1000;
}

// Спершу — ритм дисплея: кілька порожніх кадрів без рендера приходять рівно з його частотою
// (30 / 50 / 60 / 120 Гц), і далі автоякість порівнює кадри саме з нею. Менше ніж пів секунди.
const CALIBRATION_FRAMES = 24;
const calibration: number[] = [];
let calibrationLast = 0;
function calibrate(now: number): void {
  if (calibrationLast) calibration.push((now - calibrationLast) / 1000);
  calibrationLast = now;
  if (calibration.length < CALIBRATION_FRAMES) {
    requestAnimationFrame(calibrate);
    return;
  }
  const refresh = estimateRefresh(calibration);
  quality = new AutoQuality(refresh, LOWFX ? 1 : 0);
  diag.add('якість', `дисплей ~${Math.round(1 / refresh)} Гц`);
  last = now;
  requestAnimationFrame(frame);
}
requestAnimationFrame(HIFX ? frame : calibrate);
