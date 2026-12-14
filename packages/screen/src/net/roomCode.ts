/**
 * Код кімнати (приватність і безпека, розділ 8; пункт 1.1-19): 4 знаки з абетки без схожих
 * літер і цифр — 31⁴ = 923 521 варіант. Беремо криптографічний генератор, а не Math.random:
 * передбачити наступний код за попередніми не вийде.
 */
export const ROOM_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

type Rng = Pick<Crypto, 'getRandomValues'>;

export function roomCode(rng: Rng = globalThis.crypto): string {
  const buf = new Uint32Array(4);
  rng.getRandomValues(buf);
  let s = '';
  // Зсув за модулем мізерний: 2³² / 31 дає похибку менше за одну мільярдну.
  for (let i = 0; i < 4; i++) s += ROOM_ALPHABET[buf[i]! % ROOM_ALPHABET.length];
  return s;
}
