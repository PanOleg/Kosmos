import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { metaBlock } from '../src/ui/results';

// TC-129: на екрані нічого ні на що не налазить (лобі, підсумки, субтитри, підказка звуку).
const src = (f: string) => readFileSync(new URL(`../src/ui/${f}`, import.meta.url), 'utf8');

const outcome = {
  newAchievements: ['first', 'foreman'],
  newRecords: [],
  contractDone: false,
  crewXp: 406,
  levelUps: [2, 3, 4, 5],
  rewards: ['Емблема «Шестерня»', 'Титул «Перша зміна»'],
  newStars: ['assault/station/1', 'assault/station/2'],
};

describe('підсумки влазять в екран', () => {
  test('кілька нових рівнів екіпажу — один рядок з останнім', () => {
    const html = metaBlock(outcome as never, 'station');
    expect(html.match(/Новий рівень екіпажу/g)).toHaveLength(1);
    expect(html).toContain('Новий рівень екіпажу: 5');
  });
  test('однорідне здобуте — одним рядком, із кількох зірок лишається найвища', () => {
    const html = metaBlock(outcome as never, 'station');
    expect(html.match(/досягнення/gi)).toHaveLength(1);
    expect(html).toContain('Нові досягнення: <b>');
    expect(html).toContain('Нагороди: <b>Емблема «Шестерня» · Титул «Перша зміна»</b>');
    expect(html.match(/зірк/g)).toHaveLength(2); // «Нова зірка майстерності» і «зірка 2»
    expect(html).toContain('зірка 2');
    expect(html).not.toContain('зірка 1');
  });
  test('рядки здобутого лягають у ряд із переносом, а заголовок не виходить за верх', () => {
    const css = src('results.ts');
    expect(css).toMatch(/\.res \.meta \{[^}]*flex-direction: row;[^}]*flex-wrap: wrap/);
    expect(css).toMatch(/\.res \{[^}]*justify-content: safe center/);
    expect(css).toMatch(/\.res \{[^}]*overflow-y: auto/);
    // Не влізло — щільний варіант.
    expect(css).toContain("if (el.scrollHeight > el.clientHeight) el.classList.add('tight')");
    expect(css).toMatch(/\.res\.tight \{/);
  });
});

describe('лобі', () => {
  test('у лобі три клавіші одним рядком, повний список — у довідці «Як грати»', () => {
    expect(src('lobby.ts')).not.toMatch(/lobbyKeysHint|gamepadKeysHint|\.lobby \.hint/);
    expect(src('lobby.ts')).toContain('t.lobbyKeys;');
    expect(src('lobby.ts')).toMatch(/\.lobby \.keys \{[^}]*white-space: nowrap/);
    expect(src('help.ts')).toContain('t.helpKeysTitle, t.helpKeys');
  });
  test('колонка «Екіпаж» над кутовими кнопками; стискається лише список досягнень', () => {
    const css = src('lobby.ts');
    expect(css).toMatch(/\.lobby \.crew \{[^}]*max-height: calc\(100vh - 140 \* var\(--u\)\)/);
    expect(css).toMatch(/\.lobby \.crew > \* \{[^}]*flex-shrink: 0/);
    expect(css).toMatch(/\.lobby \.crew \.ach \{[^}]*flex-shrink: 1;[^}]*overflow-y: auto/);
  });
});

describe('підказки поверх гри', () => {
  test('субтитри — шрифтом інтерфейсу, а не типовим із засічками', () => {
    expect(src('subtitles.ts')).toMatch(/\.subs \{[^}]*font-family: 'Inter'/);
  });
  test('підказка звуку — внизу посередині й у масштабі екрана, не на QR і не на магазині', () => {
    const s = src('audioHint.ts');
    expect(s).toMatch(/bottom: 'calc\(14 \* var\(--u, 1px\)\)'/);
    expect(s).toMatch(/left: '50%'/);
    expect(s).not.toMatch(/top: '50%'/);
  });
  test('пауза затуляє магазин під собою, «×9» на табло не відривається від назви', () => {
    const hud = src('hud.ts');
    expect(hud).toMatch(/\.pause \{[^}]*background: rgba\(6, 9, 18, \.84\)/);
    expect(hud).toContain('${nm}\\u00a0×${r.count}');
  });
});
