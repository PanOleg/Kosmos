import { networkInterfaces } from 'node:os';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { assetHashes, buildId, SW_ENTRY, swPlugin } from '../../scripts/sw-plugin.mjs';

const BUILD_ID = buildId();

/**
 * Запис озвучки власним голосом (DECISIONS.md, п. 55): сторінка /record.html шле кожну фразу
 * сюди, dev-сервер кладе її в scripts/voice/raw/<id>.webm. Лише в dev, у збірку не потрапляє.
 */
function voiceRecorder(): Plugin {
  const root = resolve(__dirname, '../..');
  const raw = resolve(root, 'scripts/voice/raw');
  return {
    name: 'voice-recorder',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__voice', (req, res) => {
        const url = new URL(req.url ?? '/', 'http://x');
        if (req.method === 'GET' && url.pathname === '/lines') {
          res.setHeader('content-type', 'application/json');
          res.end(readFileSync(resolve(root, 'scripts/voice/lines.json')));
          return;
        }
        if (req.method === 'GET' && url.pathname === '/list') {
          mkdirSync(raw, { recursive: true });
          const ids = readdirSync(raw)
            .filter((f) => f.endsWith('.webm'))
            .map((f) => f.slice(0, -5));
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(ids));
          return;
        }
        const rawId = /^\/raw\/([a-zA-Z0-9]+)$/.exec(url.pathname)?.[1];
        if (req.method === 'GET' && rawId) {
          try {
            res.setHeader('content-type', 'audio/webm');
            res.end(readFileSync(resolve(raw, `${rawId}.webm`)));
          } catch {
            res.statusCode = 404;
            res.end();
          }
          return;
        }
        const id = /^\/save\/([a-zA-Z0-9]+)$/.exec(url.pathname)?.[1];
        if (req.method === 'POST' && id) {
          const chunks: Buffer[] = [];
          req.on('data', (c: Buffer) => chunks.push(c));
          req.on('end', () => {
            mkdirSync(raw, { recursive: true });
            writeFileSync(resolve(raw, `${id}.webm`), Buffer.concat(chunks));
            res.end('ok');
          });
          return;
        }
        res.statusCode = 404;
        res.end();
      });
    },
  };
}

/**
 * Телефон відкриває пульт за QR-кодом, тож у QR потрібна LAN-адреса цього комп'ютера,
 * а не localhost. VITE_CONTROLLER_URL перекриває автовизначення (прод, тунель, інший порт).
 */
function lanAddress(): string {
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) return a.address;
    }
  }
  return 'localhost';
}

const controllerHttp = process.env.CONTROLLER_HTTP === '1';

/**
 * Бібліотеки — окремими файлами: вони змінюються рідко, тож після оновлення гри браузер бере
 * з кешу three і peerjs, а заново тягне лише код гри.
 */
function vendorChunk(id: string): string | undefined {
  if (!id.includes('/node_modules/')) return undefined;
  if (/\/node_modules\/(\.pnpm\/[^/]+\/node_modules\/)?three\//.test(id)) return 'three';
  if (
    /\/node_modules\/(\.pnpm\/[^/]+\/node_modules\/)?(peerjs|peerjs-js-binarypack|webrtc-adapter|sdp|eventemitter3)\//.test(
      id,
    )
  )
    return 'peerjs';
  return undefined;
}

export default defineConfig(({ mode }) => ({
  plugins: [
    voiceRecorder(),
    // Service worker (пункт 1.1-17): у попередній кеш — код і шрифти; моделі, текстури й
    // голос кешуються під час гри.
    swPlugin({
      publicDir: resolve(__dirname, 'public'),
      include: (p) =>
        (p.startsWith('fonts/') && p.endsWith('.woff2')) ||
        p === 'manifest.webmanifest' ||
        /^icon[-\w]*\.(png|svg)$/.test(p),
    }),
  ],
  // three не ділиться на частини й важить ~720 кБ — це очікувано.
  build: {
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      input: { main: resolve(__dirname, 'index.html'), sw: SW_ENTRY },
      output: {
        manualChunks: vendorChunk,
        entryFileNames: (c) => (c.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js'),
      },
    },
  },
  server: {
    host: true,
    port: 5173,
    // Пульт на тому ж origin, що й екран: потрібно для локального транспорту (?net=local).
    proxy: {
      '/controller': {
        target: `${controllerHttp ? 'http' : 'https'}://localhost:5174`,
        secure: false,
        ws: true,
      },
    },
  },
  // `vite preview` роздає зібраний сайт разом із пультом у dist/controller (наскрізні тести,
  // пункт 1.1-04): проксі на dev-сервер пульта тут зайвий і дав би 502.
  preview: { proxy: {} },
  define: {
    // Мітка збірки: додається до адрес моделей і текстур, які браузер кешує на добу (vercel.json),
    // тож після кожного заливу підтягуються нові файли, а не вчорашні з кешу.
    __ASSET_V__: JSON.stringify(String(Date.now())),
    // Ідентифікатор збірки, спільний з пультом: пульт шле його в hello (пункт 1.1-17).
    __BUILD_ID__: JSON.stringify(BUILD_ID),
    // Хеші вмісту великих файлів (пункт 1.1-18): адреса змінюється лише разом із файлом.
    // Рядки екрана «Подяки й ліцензії» з реєстру асетів (пункт 1.1-21).
    __CREDITS__: JSON.stringify(
      (
        JSON.parse(
          readFileSync(resolve(__dirname, '../../docs/документи/дані/асети.json'), 'utf8'),
        ) as { assets: { attribution?: string }[] }
      ).assets
        .map((a) => a.attribution)
        .filter((s, i, all): s is string => !!s && all.indexOf(s) === i),
    ),
    __ASSET_HASHES__: JSON.stringify(
      assetHashes(resolve(__dirname, 'public'), ['models', 'textures', 'voice', 'classes']),
    ),
    __LAN_IP__: JSON.stringify(mode === 'production' ? '' : lanAddress()),
    __CONTROLLER_URL__: JSON.stringify(
      process.env.VITE_CONTROLLER_URL ??
        (mode === 'production'
          ? '/controller/'
          : `${controllerHttp ? 'http' : 'https'}://${lanAddress()}:5174/controller/`),
    ),
  },
}));
