import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { ACHIEVEMENTS, CONTRACTS, SKINS } from '../src/meta/progress';
import { t } from '../src/ui/i18n';
import { MASTERY, THREAT_NO_UNLOCK_MOD, THREAT_UNLOCK_PRESETS } from '../src/meta/ladder';
import { BESTIARY, CREW, CREW_REWARDS, DAY_MARKS, WEEKLY } from '../src/meta/station';
import { FINDS } from '../src/meta/finds';
import { MAP_STAGES, STAGES } from '../src/meta/stages';

/**
 * Знімок мета-прогресу для документів (docs/документи/дані/мета.json): перелік досягнень,
 * контрактів дня й забарвлень, а також назви класів, ворогів, карт і режимів зі словника
 * інтерфейсу. Умови досягнень — функції, у знімок ідуть лише ідентифікатори й числа. Оновити: `UPDATE_DATA=1 pnpm vitest run packages/screen/test/dataSnapshot.test.ts`.
 */
const FILE = fileURLToPath(new URL('../../../docs/документи/дані/мета.json', import.meta.url));

function snapshot() {
  return {
    _about:
      'Знімок packages/screen/src/meta/progress.ts і назв із ui/i18n.ts. Не редагувати руками: UPDATE_DATA=1 pnpm vitest run packages/screen/test/dataSnapshot.test.ts',
    achievements: {
      _source: 'packages/screen/src/meta/progress.ts',
      count: ACHIEVEMENTS.length,
      list: ACHIEVEMENTS.map((a) => ({ id: a.id, skin: a.skin ?? null })),
    },
    contracts: {
      _source: 'packages/screen/src/meta/progress.ts',
      count: CONTRACTS.length,
      list: CONTRACTS.map((c) => ({ id: c.id, goal: c.goal })),
    },
    skins: {
      _source: 'packages/screen/src/meta/progress.ts',
      count: SKINS.length,
      list: [...SKINS],
    },
    mastery: { _source: 'packages/screen/src/meta/ladder.ts', ...MASTERY },
    crew: { _source: 'packages/screen/src/meta/station.ts', ...CREW, rewards: CREW_REWARDS },
    bestiary: { _source: 'packages/screen/src/meta/station.ts', ...BESTIARY },
    finds: {
      _source: 'packages/screen/src/meta/finds.ts',
      revealRadius: FINDS.revealRadius,
      pickupRadius: FINDS.pickupRadius,
      cacheStand: FINDS.cacheStand,
      perMatch: FINDS.perMatch,
      xpNew: FINDS.xpNew,
      cacheTrace: [...FINDS.cacheTrace],
      perMap: Object.fromEntries(
        Object.entries(FINDS.points).map(([k, v]) => [
          k,
          { finds: v.finds.length, caches: v.caches.length },
        ]),
      ),
    },
    stages: { _source: 'packages/screen/src/meta/stages.ts', ...STAGES, map: MAP_STAGES },
    weekly: {
      _source: 'packages/screen/src/meta/station.ts',
      dayMarks: DAY_MARKS,
      list: WEEKLY.map((w) => ({ id: w.id, category: w.category, target: w.target, solo: w.solo })),
    },
    threatUnlock: {
      _source: 'packages/screen/src/meta/ladder.ts',
      presets: THREAT_UNLOCK_PRESETS,
      noUnlockModifier: THREAT_NO_UNLOCK_MOD,
    },
    names: {
      _source: 'packages/screen/src/ui/i18n.ts',
      classes: t.className,
      enemies: t.enemyName,
      enemiesByMap: t.enemyNameByMap,
      maps: t.mapName,
      modifiers: t.modName2,
      presets: t.preset,
    },
  };
}

test('знімок мета-прогресу в docs/документи/дані/мета.json відповідає коду', () => {
  const text = JSON.stringify(snapshot(), null, 2) + '\n';
  if (process.env.UPDATE_DATA || !existsSync(FILE)) {
    mkdirSync(dirname(FILE), { recursive: true });
    writeFileSync(FILE, text);
  }
  expect(JSON.parse(readFileSync(FILE, 'utf8'))).toEqual(JSON.parse(text));
});
