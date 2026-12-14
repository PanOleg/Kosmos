/* global process */
// Плагін збірки service worker (пункт 1.1-17): `src/sw/sw.ts` екрана збирається в `sw.js`
// у корінь області, а замість `__PRECACHE__` стає список файлів збірки й дрібних публічних.
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

/** Ідентифікатор збірки, однаковий для екрана й пульта в одній збірці (технічний дизайн, 1.4). */
export function buildId() {
  if (process.env.HORIZON_BUILD) return process.env.HORIZON_BUILD;
  if (process.env.VERCEL_GIT_COMMIT_SHA) return process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 10);
  try {
    return execSync('git rev-parse --short=10 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return 'dev';
  }
}

export const SW_ENTRY = resolve(import.meta.dirname, '../packages/screen/src/sw/sw.ts');

function walk(dir, base = dir) {
  let out = [];
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) out = out.concat(walk(p, base));
    else out.push(relative(base, p).split('\\').join('/'));
  }
  return out;
}

/**
 * Хеш вмісту кожного файла в теках public (пункт 1.1-18): `шлях → 10 знаків sha256`.
 * Додається до адрес як `?v=`, тож незмінний файл не качається заново після нового заливу.
 * @param {string} publicDir
 * @param {string[]} dirs
 * @returns {Record<string, string>}
 */
export function assetHashes(publicDir, dirs) {
  const out = {};
  for (const d of dirs) {
    const abs = join(publicDir, d);
    if (!existsSync(abs)) continue;
    for (const f of walk(abs)) {
      const rel = `${d}/${f}`;
      out[rel] = createHash('sha256')
        .update(readFileSync(join(abs, f)))
        .digest('hex')
        .slice(0, 10);
    }
  }
  return out;
}

/**
 * @param {{ publicDir: string, include: (path: string) => boolean }} opts — які файли теки
 *   public класти в попередній кеш (дрібні: шрифти, значки, портрети; не моделі).
 */
export function swPlugin(opts) {
  return {
    name: 'horizon-sw',
    apply: 'build',
    generateBundle(_o, bundle) {
      const sw = bundle['sw.js'];
      if (!sw || sw.type !== 'chunk') throw new Error('sw.js не зібрано');
      const files = Object.keys(bundle).filter(
        (f) =>
          f !== 'sw.js' && (f.startsWith('assets/') || f === 'index.html') && !f.endsWith('.map'),
      );
      const pub = walk(opts.publicDir).filter(opts.include);
      const list = ['./', ...files.filter((f) => f !== 'index.html'), ...pub];
      if (!sw.code.includes('__PRECACHE__')) throw new Error('у sw.js немає __PRECACHE__');
      sw.code = sw.code.replaceAll('__PRECACHE__', JSON.stringify(list));
    },
  };
}
