import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { resolve } from 'node:path';
import { assetHashes, buildId, SW_ENTRY, swPlugin } from '../../scripts/sw-plugin.mjs';

// HTTPS із самопідписаним сертифікатом: Wake Lock (екран не гасне) працює лише в захищеному
// контексті. Телефон один раз попросить підтвердити сертифікат.
// CONTROLLER_HTTP=1 — без TLS (автотести в браузері, тунелі, що самі дають HTTPS).
const http = process.env.CONTROLLER_HTTP === '1';

// base /controller/: так пульт однаково живе й окремо (:5174/controller/), і за проксі екрана,
// і в продакшн-збірці поруч з екраном.
export default defineConfig({
  base: '/controller/',
  plugins: [
    ...(http ? [] : [basicSsl()]),
    // Service worker пульта (пункт 1.1-17): у попередній кеш — увесь пульт із портретами.
    swPlugin({ publicDir: resolve(__dirname, 'public'), include: () => true }),
  ],
  define: {
    __BUILD_ID__: JSON.stringify(buildId()),
    // Хеші портретів (пункт 1.1-18): адреса змінюється лише разом із файлом.
    __ASSET_HASHES__: JSON.stringify(assetHashes(resolve(__dirname, 'public'), ['classes'])),
  },
  build: {
    rollupOptions: {
      input: { main: resolve(__dirname, 'index.html'), sw: SW_ENTRY },
      output: {
        entryFileNames: (c) => (c.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js'),
        // peerjs — окремим файлом: змінюється рідко, тож після оновлення гри лишається в кеші.
        manualChunks: (id: string) =>
          /\/node_modules\/(\.pnpm\/[^/]+\/node_modules\/)?(peerjs|peerjs-js-binarypack|webrtc-adapter|sdp|eventemitter3)\//.test(
            id,
          )
            ? 'peerjs'
            : undefined,
      },
    },
  },
  server: { host: true, port: 5174 },
});
