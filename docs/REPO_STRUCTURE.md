# Структура репозиторію

Монорепозиторій на pnpm workspaces: чиста симуляція, екран, пульт і дві серверні функції Vercel. Симуляція не імпортує нічого з браузера й запускається на Node без змін. Дерево звірено з репозиторієм 14.12.2026 (пункт 1.1-25); повніший опис і причини — [технічний дизайн](документи/04-технічний-дизайн.md), розділ 11.

## Дерево

```
/
├── api/                      серверні функції Vercel
│   ├── _shared.js            перевірка Origin, обмежувачі частоти
│   ├── log.js                приймач журналів діагностики → Vercel Blob
│   ├── log-cleanup.js        щодобове прибирання старих журналів (cron)
│   └── turn.js               видача облікових даних TURN (Cloudflare, запасний Metered)
├── packages/
│   ├── sim/                  чиста симуляція (@horizon/sim), нуль залежностей
│   │   ├── src/
│   │   │   ├── index.ts          createGame, step — фіксований крок 1/60 с
│   │   │   ├── state.ts          стан гри: звичайні дані, серіалізуються в JSON
│   │   │   ├── rng.ts            генератор із сідом
│   │   │   ├── math.ts           DT, детермінована математика (dsin, dcos, datan2…)
│   │   │   ├── protocol.ts       PlayerInput, повідомлення й пакети, PROTOCOL_VERSION
│   │   │   ├── serialize.ts      знімок і хеш стану
│   │   │   ├── restore.ts        відновлення зі знімка (другий екран, resync)
│   │   │   ├── economy.ts        розрахунок доходу деталей із конфігу (без стану гри)
│   │   │   ├── events.ts         події кроку для рендеру й звуку
│   │   │   ├── diag.ts           кільцевий журнал діагностики
│   │   │   ├── config/           УСІ числа балансу: balance, classes, enemies, waves,
│   │   │   │                     upgrades, revive, difficulty, map, index
│   │   │   ├── ai/               файл на тип ворога + playerBot.ts (бот гравця)
│   │   │   ├── collision/        world, spatial, cover, perches
│   │   │   ├── entities/         player, enemy, boss, projectile, rocket, pickup, prop
│   │   │   └── systems/          movement, autoaim, combat, damage, abilities, waves,
│   │   │                         enemies, navigation, pickups, props, revive, rockets,
│   │   │                         upgrades, summary
│   │   └── test/             Vitest: детермінізм, хеші між рушіями, хвилі, баланс, знімок даних
│   ├── screen/               екран (@horizon/screen): гра на ноутбуці чи телевізорі
│   │   ├── index.html, gallery.html, record.html
│   │   ├── public/           classes (WebP), fonts, models, textures, voice, значки, маніфест
│   │   ├── src/
│   │   │   ├── main.ts           цикл, стани, події матчу
│   │   │   ├── net/              transport, peerjsHost, localHost, lobby, ice, roomCode,
│   │   │   │                     mirrorHost, mirrorClient (другий екран)
│   │   │   ├── input/            keyboard, gamepad — джерела того самого PlayerInput
│   │   │   ├── render/           сцена, арени, вороги, герої, ефекти, постобробка,
│   │   │   │                     models (завантаження за картою), assetUrl (хеш вмісту)
│   │   │   ├── audio/            music, sfx (синтез), voice, voices, prefs
│   │   │   ├── ui/               i18n (усі рядки екрана), lobby, hud, results, help,
│   │   │   │                     credits, hostSteps, linkCard, linkReport, subtitles,
│   │   │   │                     mirror, diagView, audioHint
│   │   │   ├── meta/             progress (профіль «Екіпаж»), migrate, hint
│   │   │   ├── sw/               service worker: policy, sw, register
│   │   │   ├── debug/            overlay (?debug)
│   │   │   └── quality.ts, frameGuard.ts, wake.ts, a11y.ts, diag.ts, gallery.ts, record.ts
│   │   └── test/
│   └── controller/           пульт (@horizon/controller): сторінка для телефона
│       ├── index.html        розмітка, стилі й поки що рядки пульта
│       ├── public/           classes (WebP), значки, маніфест
│       ├── src/              main, joystick, dash, inputThrottle, classSelect, classMeta,
│       │                     feedback, rules, net, localNet, transport, ice, diag
│       └── test/
├── e2e/                      наскрізні тести Playwright: пульт, гравець, другий екран,
│                             геймпад, робота без мережі, детермінізм у трьох рушіях
├── test/api/                 тести серверних функцій і заголовків vercel.json
├── scripts/
│   ├── build-web.mjs         складає один сайт: пульт у /controller/
│   ├── sw-plugin.mjs         ідентифікатор збірки, список для service worker, хеші асетів
│   ├── assets_registry.py    оновлює реєстр асетів
│   ├── art/                  безплатний конвеєр моделей і текстур (Python, Blender)
│   └── voice/                lines.json (тексти фраз), process.sh
├── docs/
│   ├── PROMPT.md             канон, пропозиції команди, рішення команди
│   ├── DECISIONS.md          журнал рішень чинної гри
│   ├── REPO_STRUCTURE.md     цей файл
│   ├── аналіз/               розбір сценарію й аналіз ролей
│   ├── документи/            передвиробничі документи; почати з 00-індекс.md
│   │   └── дані/             гра.json, мета.json, пропозиції.json, фрази.json,
│   │                         канон.json, асети.json, перевірка.py
│   └── models/, concepts/, chatgpt-pack/   матеріали графіки
├── .github/workflows/ci.yml
├── vercel.json, package.json, pnpm-workspace.yaml, pnpm-lock.yaml
└── tsconfig.base.json, eslint.config.js, vitest.config.ts, playwright.config.ts
```

## Залежності

| Пакет | Залежності | Навіщо |
| --- | --- | --- |
| sim | жодних | Чистота, детермінізм, запуск на Node |
| screen | three, peerjs, qrcode | Рендер, зв'язок, QR у лобі |
| controller | peerjs | Зв'язок |
| корінь | `@vercel/blob` (функції `api/`); для розробки — typescript, vite, vitest, eslint, prettier, playwright | Журнали й інструменти |

Версії — `pnpm-lock.yaml`; що й коли оновлювати — технічний дизайн, розділ 2.

## Ключові інваріанти

- `sim` компілюється з `lib: ["ES2022"]` без `DOM`: імпорт браузерного API ламає збірку.
- У `sim` немає `Math.random`, `Date.now`, `performance.now` і недетермінованих `Math.sin`, `cos`, `atan2`, `exp`, `hypot`, оператора `**` — лише `state.rng` і функції з `math.ts`. Це ловить ESLint.
- Один крок симуляції — 1/60 с (`DT` у `math.ts`); екран викликає `step` стільки разів, скільки накопичилося часу, а рендер інтерполює.
- `PlayerInput` однаковий для пульта, клавіатури, геймпада й бота: `{ move: {x, y}, ability, dash, buy }`; `buy` — номер товару від 1 до 5 або 0.
- Усі числа балансу живуть у `sim/src/config`; їхній знімок — `docs/документи/дані/гра.json`.
- Рядки інтерфейсу екрана — лише `screen/src/ui/i18n.ts`.
- Кожен файл у `packages/*/public` має запис у `docs/документи/дані/асети.json`.
