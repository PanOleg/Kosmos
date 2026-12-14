import type { Plugin } from 'vite';
export function buildId(): string;
export const SW_ENTRY: string;
export function swPlugin(opts: { publicDir: string; include: (path: string) => boolean }): Plugin;
