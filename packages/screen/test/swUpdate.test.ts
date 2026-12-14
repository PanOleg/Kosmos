import { describe, expect, test } from 'vitest';
import { updateSafe } from '../src/sw/register';

// Пункт 1.1-17 (технічний дизайн, розділ 7.2): нова версія не перехоплює екран посеред гри.
describe('коли екран може взяти нову версію', () => {
  const base = { inLobby: true, countdown: false, phonesOnline: 0, mirrors: 0 };
  test('лише в лобі без відліку, без пультів і других екранів на зв’язку', () => {
    expect(updateSafe(base)).toBe(true);
    expect(updateSafe({ ...base, inLobby: false })).toBe(false);
    expect(updateSafe({ ...base, countdown: true })).toBe(false);
    expect(updateSafe({ ...base, phonesOnline: 1 })).toBe(false);
    expect(updateSafe({ ...base, mirrors: 1 })).toBe(false);
  });
});
