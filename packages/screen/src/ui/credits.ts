import { t } from './i18n';

/**
 * Екран «Подяки й ліцензії» (пункт 1.1-21; список асетів, розділ 8.3, п. 4): кожен запис
 * реєстру асетів із непорожнім `attribution` потрапляє сюди сам. Рядки збирає vite.config.ts
 * під час збірки (`__CREDITS__`), тож реєстр не йде в код гри цілим.
 */
interface RegistryLike {
  assets: { attribution?: string }[];
}

export function creditsFromRegistry(reg: RegistryLike): string[] {
  const out: string[] = [];
  for (const a of reg.assets)
    if (a.attribution && !out.includes(a.attribution)) out.push(a.attribution);
  return out;
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function creditsHtml(attributions: readonly string[]): string {
  const list = (items: readonly string[]) =>
    `<ul>${items.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>`;
  return `<h2>${t.creditsTitle}</h2>
<div class="grid">
<div><h3>${t.creditsFonts}</h3>${list(attributions)}</div>
<div><h3>${t.creditsCode}</h3>${list(t.creditsLibraries)}</div>
<div><h3>${t.creditsArt}</h3><p>${esc(t.creditsArtText)}</p></div>
<div><h3>${t.creditsSound}</h3><p>${esc(t.creditsSoundText)}</p></div>
</div>`;
}
