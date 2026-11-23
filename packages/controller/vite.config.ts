import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// HTTPS із самопідписаним сертифікатом: Wake Lock (екран не гасне) працює лише в захищеному
// контексті. Телефон один раз попросить підтвердити сертифікат.
// CONTROLLER_HTTP=1 — без TLS (автотести в браузері, тунелі, що самі дають HTTPS).
const http = process.env.CONTROLLER_HTTP === '1';

// base /controller/: так пульт однаково живе й окремо (:5174/controller/), і за проксі екрана,
// і в продакшн-збірці поруч з екраном.
export default defineConfig({
  base: '/controller/',
  plugins: http ? [] : [basicSsl()],
  build: {
    rollupOptions: {
      output: {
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
