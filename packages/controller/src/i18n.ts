import type { ClassId, UiLang } from '@horizon/sim/protocol';

/**
 * Рядки пульта (пункт 2-13, P-17): українська й англійська з тими самими ключами.
 * Мову обирають на екрані; пульт дістає її в повідомленні лобі й пам'ятає на телефоні.
 * Чисті дані й функції без DOM: модуль читають і тести в Node.
 */

export interface ClassText {
  name: string;
  role: string;
  ability: string;
  about: string;
  /**
   * «Свої» вороги (K-032; GDD, R136; пункт 1.1-10): описом, а не іменем — на кожній карті
   * вороги звуться по-своєму. Штурмовикові не задано: його ворога канон не називає,
   * це питання до автора (R136).
   */
  foe?: string;
}

const uk = {
  // Розмітка index.html (атрибути data-i18n).
  rotate: 'Поверніть телефон горизонтально',
  title: 'Горизонт',
  joinCode: 'Код кімнати з великого екрана',
  joinBtn: 'Приєднатися',
  connecting: "Під'єднання…",
  retry: 'Спробувати ще',
  chooseClass: 'Оберіть клас',
  ready: 'Готовий',
  readyOn: 'Готовий ✓',
  pingAria: 'Покликати напарників',
  pauseAria: 'Пауза',
  moveTitle: 'РУХ',
  moveHint1: 'Покладіть палець будь-де в цій половині й ведіть.',
  moveHint2: 'Різкий рух пальцем — ривок.',
  shopUpgrades: 'Покращення',
  moduleTitle: 'Модуль',
  moduleReroll: 'Перекинути',
  unitSec: 'с',
  medkit: 'Лікування',
  weapon: 'Зброя',
  armor: 'Броня',
  abilityUpg: 'Здібність',
  down: 'Ви впали',
  matchOver: 'Матч завершено',
  resultsSub: 'Підсумки — на великому екрані',
  again: 'Ще раз',
  failed: 'Не вдалося',
  pause: 'Пауза',
  resume: 'Продовжити',
  resumeBot: 'Продовжити з ботом',
  music: 'Музика',
  sfx: 'Звуки',
  voice: 'Озвучка',
  lefty: 'Рух праворуч (для лівші)',
  calm: 'Менше спалахів',
  lost: "Зв'язок утрачено",
  reconnecting: 'Перепідключення…',
  diagOpen: '≡ журнал',
  diagTitle: "Журнал зв'язку",
  diagCopy: 'Скопіювати',
  diagClose: 'Закрити',
  diagNote: "Журнал лише про зв'язок і помилки; на сайті гри він сам надсилається розробнику.",
  // Рядки з коду.
  copied: 'Скопійовано ✓',
  copyManual: 'Виділіть текст вручну',
  codeLen: 'Код має 4 символи',
  room: (code: string) => `Кімната ${code}`,
  pausedWaiting: (who: string) => `Чекаємо ${who} — немає зв'язку`,
  pausedByMe: 'Ви поставили паузу',
  pausedBy: (n: number) => `Паузу поставив P${n}`,
  dropBotIn: (n: number, s: number) => `P${n} без зв'язку · бот через ${s} с`,
  dropBot: (n: number) => `P${n} без зв'язку · керує бот`,
  dropWait: 'Чекати',
  priceMax: 'макс.',
  medkitUsed: 'вже використано в цій паузі',
  hpFull: 'здоров’я повне',
  medkitPoor: (gain: number) => `+${gain} ❤ · бракує деталей`,
  medkitGain: (gain: number, hp: number, max: number) => `+${gain} ❤ · зараз ${hp} із ${max}`,
  nextTry: (s: number) => `Наступна спроба через ${s} с`,
  tryingAgain: 'Пробую ще раз…',
  noScreenLink: 'Немає зв’язку з екраном — під’єднуюсь…',
  fullInMatch: 'Матч уже йде — дочекайтеся наступного',
  fullVersion: 'Оновіть сторінку: версії екрана й пульта різні',
  fullFull: 'Усі чотири місця зайняті',
  reload: 'Оновити сторінку',
  lobbyTitleClass: (n: number, cls: string) =>
    `Гравець ${n} · ${cls} — торкніться ще раз, щоб зняти роль`,
  lobbyTitlePick: (n: number) => `Гравець ${n} · оберіть клас`,
  out: 'Вибули',
  outSub: 'Повернетесь на початку наступної хвилі',
  downFor: (s: number) => `Ви впали · ${s} с`,
  downSub: 'Напарник може підняти вас, стоячи поруч',
  reviveBtn: (cost: number) => `ПІДНЯТИ\u00a0·\u00a0⚙${cost}`,
  reviveNeed: (cost: number) => `ПОТРІБНО\u00a0⚙${cost}`,
  pinged: (n: number) => `📣 Гравець ${n} кличе: сюди!`,
  resSub: (wave: number, waves: number, time: string) => `Хвиля ${wave} / ${waves} · ${time}`,
  statKills: 'Вбивства',
  statParts: 'Деталі',
  statRevives: 'Воскресіння',
  statDowns: 'Падіння',
  award: {
    kills: 'Винищувач',
    revives: 'Рятівник',
    parts: 'Збирач',
    tank: 'Щит команди',
    untouched: 'Без падінь',
  } as Record<string, string>,
  /** Заголовки перемоги — ті самі слова, що в голосі (`vo.victory…`; Q-048). */
  victory: {
    station: 'Станцію утримано',
    desert: 'Аванпост утримано',
    ice: 'Базу утримано',
    forest: 'Ліс заспокоївся',
  } as Record<string, string>,
  defeat: 'Екіпаж упав',
  endlessWave: (n: number) => `Хвиля ${n}`,
  foe: 'Сильний проти:',
  /** Тексти підказки під'єднання (пункт 1.1-16; UX, розділ 7). */
  connHint: {
    local:
      "Довго? Перевірте, що телефон і комп'ютер в одній Wi-Fi (не гостьовій), а екран гри відкритий. Мобільний інтернет на телефоні вимкніть.",
    noRoom:
      'Не можу знайти кімнату. Перевірте інтернет на телефоні й чи відкрита гра на великому екрані.',
    noScreen: 'Екрана з таким кодом немає. Перевірте код на великому екрані й чи відкрита там гра.',
    blocked:
      'Мережа не пускає телефон до екрана. Спробуйте: 1) оновити сторінку; 2) іншу мережу — наприклад, мобільний інтернет на телефоні.',
  } as Record<'local' | 'noRoom' | 'noScreen' | 'blocked', string>,
  /**
   * Текстові підказки першого матчу (пункт 1.1-10; UX, розділ 6.2): не довше восьми слів,
   * без «праворуч» і «праву кнопку» — у режимі для лівші кнопка ліворуч.
   */
  tips: {
    revive: 'Напарник упав: тримайте кнопку здібності',
    shop: 'Пауза: зелена кнопка лікує, решта — покращення',
    aim: 'Зброя стріляє сама — ви лише рухаєтесь',
    dash: 'Різко смикніть пальцем — ривок крізь небезпеку',
    ability: (name: string): string => `Кільце повне — тисніть велику кнопку: ${name}`,
  },
  classes: {
    assault: {
      name: 'Штурмовик',
      role: 'Шкода',
      ability: 'Перевантаження',
      about: 'Гвинтівка. Здібність: удвічі швидша стрільба на 5 с',
    },
    engineer: {
      name: 'Інженер',
      role: 'Захист',
      ability: 'Щит',
      about: 'Дробовик впритул, багато здоров’я. Здібність: щит-сфера всім поруч',
      foe: 'натовп упритул і великі цілі',
    },
    medic: {
      name: 'Медик',
      role: 'Підтримка',
      ability: 'Лікувальне поле',
      about: 'Пістолет. Здібність: лікує всіх поруч; піднімає дешевше',
      foe: 'далекі стрілки-дрони',
    },
    tech: {
      name: 'Технік',
      role: 'Контроль',
      ability: 'ЕМІ',
      about: 'Дуга б’є по трьох. Здібність: глушить ворогів, дрони падають',
      foe: 'рої й ті, хто вибухає',
    },
    kid: {
      name: 'Малюк',
      role: 'Для найменших',
      ability: '',
      about: 'Броню не пробити: не падає. Просто бігай — стріляє сам',
    },
  } as Record<ClassId, ClassText>,
};

export type PadStrings = typeof uk;

const en: PadStrings = {
  rotate: 'Turn your phone sideways',
  title: 'Horizon',
  joinCode: 'Room code from the big screen',
  joinBtn: 'Join',
  connecting: 'Connecting…',
  retry: 'Try again',
  chooseClass: 'Pick a class',
  ready: 'Ready',
  readyOn: 'Ready ✓',
  pingAria: 'Call teammates',
  pauseAria: 'Pause',
  moveTitle: 'MOVE',
  moveHint1: 'Put a finger anywhere on this half and drag.',
  moveHint2: 'A quick flick — dash.',
  shopUpgrades: 'Upgrades',
  moduleTitle: 'Module',
  moduleReroll: 'Reroll',
  unitSec: 's',
  medkit: 'Healing',
  weapon: 'Weapon',
  armor: 'Armor',
  abilityUpg: 'Ability',
  down: 'You are down',
  matchOver: 'Match over',
  resultsSub: 'Results — on the big screen',
  again: 'Again',
  failed: 'Could not join',
  pause: 'Pause',
  resume: 'Resume',
  resumeBot: 'Resume with a bot',
  music: 'Music',
  sfx: 'Sounds',
  voice: 'Voice',
  lefty: 'Move on the right (left-handed)',
  calm: 'Fewer flashes',
  lost: 'Connection lost',
  reconnecting: 'Reconnecting…',
  diagOpen: '≡ log',
  diagTitle: 'Connection log',
  diagCopy: 'Copy',
  diagClose: 'Close',
  diagNote:
    'The log is only about the connection and errors; on the game’s site it is sent to the developer.',
  copied: 'Copied ✓',
  copyManual: 'Select the text by hand',
  codeLen: 'The code has 4 characters',
  room: (code: string) => `Room ${code}`,
  pausedWaiting: (who: string) => `Waiting for ${who} — no connection`,
  pausedByMe: 'You paused the game',
  pausedBy: (n: number) => `Paused by P${n}`,
  dropBotIn: (n: number, s: number) => `P${n} disconnected · bot in ${s} s`,
  dropBot: (n: number) => `P${n} disconnected · a bot is playing`,
  dropWait: 'Wait',
  priceMax: 'max',
  medkitUsed: 'already used this pause',
  hpFull: 'health is full',
  medkitPoor: (gain: number) => `+${gain} ❤ · not enough parts`,
  medkitGain: (gain: number, hp: number, max: number) => `+${gain} ❤ · now ${hp} of ${max}`,
  nextTry: (s: number) => `Next try in ${s} s`,
  tryingAgain: 'Trying again…',
  noScreenLink: 'No connection to the screen — connecting…',
  fullInMatch: 'A match is on — wait for the next one',
  fullVersion: 'Reload the page: the screen and controller versions differ',
  fullFull: 'All four places are taken',
  reload: 'Reload the page',
  lobbyTitleClass: (n: number, cls: string) => `Player ${n} · ${cls} — tap again to drop the role`,
  lobbyTitlePick: (n: number) => `Player ${n} · pick a class`,
  out: 'Out',
  outSub: 'You come back at the start of the next wave',
  downFor: (s: number) => `You are down · ${s} s`,
  downSub: 'A teammate can revive you by standing nearby',
  reviveBtn: (cost: number) => `REVIVE\u00a0·\u00a0⚙${cost}`,
  reviveNeed: (cost: number) => `NEED\u00a0⚙${cost}`,
  pinged: (n: number) => `📣 Player ${n} calls: here!`,
  resSub: (wave: number, waves: number, time: string) => `Wave ${wave} / ${waves} · ${time}`,
  statKills: 'Kills',
  statParts: 'Parts',
  statRevives: 'Revives',
  statDowns: 'Downs',
  award: {
    kills: 'Exterminator',
    revives: 'Rescuer',
    parts: 'Collector',
    tank: 'Team shield',
    untouched: 'Never down',
  },
  victory: {
    station: 'Station held',
    desert: 'Outpost held',
    ice: 'Base held',
    forest: 'The forest is calm',
  },
  defeat: 'The crew is down',
  endlessWave: (n: number) => `Wave ${n}`,
  foe: 'Strong against:',
  connHint: {
    local:
      'Taking long? Check that the phone and the computer are on the same Wi-Fi (not a guest one) and the game screen is open. Turn off mobile data on the phone.',
    noRoom:
      'Can’t find the room. Check the phone’s internet and that the game is open on the big screen.',
    noScreen:
      'No screen with this code. Check the code on the big screen and that the game is open there.',
    blocked:
      'The network won’t let the phone reach the screen. Try: 1) reloading the page; 2) another network — for example, mobile data on the phone.',
  },
  tips: {
    revive: 'Teammate down: hold the ability button',
    shop: 'Pause: green button heals, others upgrade',
    aim: 'Your weapon fires itself — you just move',
    dash: 'Flick your finger — dash through danger',
    ability: (name: string): string => `Ring full — press the big button: ${name}`,
  },
  classes: {
    assault: {
      name: 'Assault',
      role: 'Damage',
      ability: 'Overload',
      about: 'Rifle. Ability: firing twice as fast for 5 s',
    },
    engineer: {
      name: 'Engineer',
      role: 'Defense',
      ability: 'Shield',
      about: 'Close-range shotgun, lots of health. Ability: a shield sphere for everyone nearby',
      foe: 'crowds up close and big targets',
    },
    medic: {
      name: 'Medic',
      role: 'Support',
      ability: 'Healing field',
      about: 'Pistol. Ability: heals everyone nearby; revives for less',
      foe: 'distant drone shooters',
    },
    tech: {
      name: 'Tech',
      role: 'Control',
      ability: 'EMP',
      about: 'The arc hits three. Ability: stuns enemies, drones fall',
      foe: 'swarms and anything that explodes',
    },
    kid: {
      name: 'Kid',
      role: 'For the youngest',
      ability: '',
      about: 'Armor can’t be pierced: never goes down. Just run — it fires by itself',
    },
  },
};

export const PAD_DICTS: Record<UiLang, PadStrings> = { uk, en };

/** Чинний словник пульта: зміна мови переписує його поля. */
export const t: PadStrings = { ...uk };
let current: UiLang = 'uk';

export function padLang(): UiLang {
  return current;
}

export function setPadLang(l: UiLang): boolean {
  if (l === current || !PAD_DICTS[l]) return false;
  current = l;
  Object.assign(t, PAD_DICTS[l]);
  return true;
}

export function isUiLang(v: unknown): v is UiLang {
  return v === 'uk' || v === 'en';
}

/** Ключ мови на телефоні: той самий, що в екрана (на одному сайті — спільне сховище). */
export const PAD_LANG_KEY = 'horizon-lang';
