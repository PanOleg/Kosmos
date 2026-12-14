import { describe, expect, test } from 'vitest';
import { MASTERY, difficultyCycle, starKey } from '../src/meta/ladder';
import { emptyProgress, recordMatch, type MatchContext } from '../src/meta/progress';

// Пункти 2-06 (P-02, R178–R187) і 2-09 (P-05, R200–R203).
const pl = (classId: 'assault' | 'medic' | 'kid' | 'tech', downs = 0) => ({
  classId,
  kills: 5,
  parts: 10,
  revives: 0,
  downs,
  damageDealt: 0,
  damageTaken: 0,
  awards: [],
});
const win = (players = [pl('assault'), pl('medic', 2)], map = 'ice', modifiers: string[] = []) => ({
  won: true,
  wave: 9,
  waves: 9,
  seconds: 600,
  players,
  beatCore: true,
  endless: false,
  map,
  modifiers,
});
const ctx = (o: Partial<MatchContext> = {}): MatchContext => ({
  preset: 'normal',
  foremanWave: 3,
  day: 20500,
  ...o,
});

describe('рівні загрози: відкриття (R180, R185)', () => {
  test('перемога на «Нормально» відкриває рівень 1 на цій карті', () => {
    const p = emptyProgress();
    const o = recordMatch(p, win(), ctx());
    expect(p.threat).toEqual({ ice: 1 });
    expect(o.threatOpened).toBe(1);
  });

  test('«Легко», ручні повзунки й програш нічого не відкривають', () => {
    const p = emptyProgress();
    recordMatch(p, win(), ctx({ preset: 'easy' }));
    recordMatch(p, win(), ctx({ custom: true }));
    recordMatch(p, { ...win(), won: false, beatCore: false }, ctx());
    expect(p.threat).toEqual({});
  });

  test('перемога на рівні L відкриває L + 1; на нижчому — нічого нового', () => {
    const p = emptyProgress();
    p.threat.ice = 3;
    expect(recordMatch(p, win(), ctx({ threat: 3 })).threatOpened).toBe(4);
    expect(recordMatch(p, win(), ctx({ threat: 2 })).threatOpened).toBe(0);
    expect(p.threat.ice).toBe(4);
  });

  test('«Улов ×2» наступного рівня не відкриває', () => {
    const p = emptyProgress();
    p.threat.ice = 2;
    recordMatch(p, win(undefined, 'ice', ['rich']), ctx({ threat: 2 }));
    expect(p.threat.ice).toBe(2);
  });
});

describe('перемикач складності: пресети, далі відкриті рівні', () => {
  test('коло: Легко → Нормально → Важко → 1 … відкритий → Легко', () => {
    let s = { preset: 'easy' as const, threat: 0 };
    const seen: string[] = [];
    for (let i = 0; i < 6; i++) {
      s = difficultyCycle(s, 2) as typeof s;
      seen.push(s.threat ? `L${s.threat}` : s.preset);
    }
    expect(seen).toEqual(['normal', 'hard', 'L1', 'L2', 'easy', 'normal']);
    expect(difficultyCycle({ preset: 'hard', threat: 0 }, 0)).toEqual({
      preset: 'easy',
      threat: 0,
    });
  });
});

describe('майстерність (R200–R203)', () => {
  test('перемога дає першу зірку кожному класу людей і другу — тим, хто не падав', () => {
    const p = emptyProgress();
    const o = recordMatch(p, win(), ctx());
    expect(p.mastery['assault/ice']).toBe(0b011);
    expect(p.mastery['medic/ice']).toBe(0b001);
    expect(o.newStars.sort()).toEqual(
      [
        starKey('assault', 'ice', 1),
        starKey('assault', 'ice', 2),
        starKey('medic', 'ice', 1),
      ].sort(),
    );
    // Ті самі зірки вдруге не сповіщаються.
    expect(recordMatch(p, win(), ctx()).newStars).toEqual([]);
  });

  test('третя зірка — перемога на рівні загрози не нижче thirdStarThreat', () => {
    const p = emptyProgress();
    p.threat.ice = MASTERY.thirdStarThreat;
    recordMatch(p, win([pl('tech')]), ctx({ threat: MASTERY.thirdStarThreat }));
    expect(p.mastery['tech/ice']).toBe(0b111);
  });

  test('класи ботів зірок не дають; Малюк — наліпка карти замість зірок', () => {
    const p = emptyProgress();
    const o = recordMatch(
      p,
      { ...win([pl('assault'), pl('kid')]), won: false, beatCore: false },
      ctx({ humans: [false, true] }),
    );
    expect(p.mastery).toEqual({});
    expect(p.kidStickers).toEqual({ ice: 20500 });
    expect(o.newSticker).toBe('ice');
  });

  test('усього зірок — 48', () => {
    expect(MASTERY.classes.length * MASTERY.maps.length * 3).toBe(MASTERY.total);
  });
});
