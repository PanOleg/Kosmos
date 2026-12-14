/**
 * Компактне бінарне пакування стану (пункт 2-15, K-088, відповідь автора на Q-011).
 *
 * Пакує будь-яке значення, яке переживає JSON, і розпаковує рівно те, що дав би
 * `JSON.parse(JSON.stringify(v))`: undefined у полях пропускається, у масивах стає null,
 * NaN і нескінченності стають null, −0 стає 0. Тому знімок можна міняти з JSON на бінарний
 * без жодної зміни у відновленні.
 *
 * Стискають три речі: цілі — змінною довжиною (1–2 байти замість 3–6 символів), рядки й
 * набори ключів об'єктів — таблицями (пул ворогів — сотні об'єктів одного вигляду, ключі
 * пишуться один раз), дробові, що точно вміщаються у float32, — 4 байтами.
 *
 * Без залежностей і без браузера: працює на Node, як решта симуляції.
 */

const T_NULL = 0;
const T_FALSE = 1;
const T_TRUE = 2;
const T_UINT = 3;
const T_NINT = 4;
const T_F64 = 5;
const T_STR = 6;
const T_STR_REF = 7;
const T_ARR = 8;
const T_OBJ_NEW = 9;
const T_OBJ_REF = 10;
const T_F32 = 11;

class Writer {
  buf = new Uint8Array(1 << 16);
  view = new DataView(this.buf.buffer);
  n = 0;
  readonly strings = new Map<string, number>();
  readonly shapes = new Map<string, number>();

  private room(k: number): void {
    if (this.n + k <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.n + k) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.n));
    this.buf = next;
    this.view = new DataView(next.buffer);
  }

  byte(b: number): void {
    this.room(1);
    this.buf[this.n++] = b;
  }

  /** Невід'ємне ціле до 2^53 — по 7 біт на байт; арифметика, бо зсуви обрізають до 32 біт. */
  uint(v: number): void {
    this.room(8);
    while (v >= 0x80) {
      this.buf[this.n++] = (v % 0x80) | 0x80;
      v = Math.floor(v / 0x80);
    }
    this.buf[this.n++] = v;
  }

  f64(v: number): void {
    this.room(8);
    this.view.setFloat64(this.n, v, true);
    this.n += 8;
  }

  f32(v: number): void {
    this.room(4);
    this.view.setFloat32(this.n, v, true);
    this.n += 4;
  }

  str(s: string): void {
    const ref = this.strings.get(s);
    if (ref !== undefined) {
      this.byte(T_STR_REF);
      this.uint(ref);
      return;
    }
    this.strings.set(s, this.strings.size);
    this.byte(T_STR);
    this.uint(s.length);
    for (let i = 0; i < s.length; i++) this.uint(s.charCodeAt(i));
  }

  value(v: unknown, inArray: boolean): boolean {
    if (v === undefined || typeof v === 'function' || typeof v === 'symbol') {
      // JSON: у масиві — null, у полі — поле зникає.
      if (!inArray) return false;
      this.byte(T_NULL);
      return true;
    }
    if (v === null) this.byte(T_NULL);
    else if (v === true) this.byte(T_TRUE);
    else if (v === false) this.byte(T_FALSE);
    else if (typeof v === 'number') this.num(v);
    else if (typeof v === 'string') this.str(v);
    else if (Array.isArray(v)) {
      this.byte(T_ARR);
      this.uint(v.length);
      for (const x of v) this.value(x, true);
    } else this.obj(v as Record<string, unknown>);
    return true;
  }

  private num(v: number): void {
    if (!Number.isFinite(v)) this.byte(T_NULL);
    else if (Number.isInteger(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER) {
      if (v >= 0) {
        this.byte(T_UINT);
        this.uint(v);
      } else {
        this.byte(T_NINT);
        this.uint(-v);
      }
    } else if (Math.fround(v) === v) {
      this.byte(T_F32);
      this.f32(v);
    } else {
      this.byte(T_F64);
      this.f64(v);
    }
  }

  private obj(o: Record<string, unknown>): void {
    const keys: string[] = [];
    for (const k of Object.keys(o)) {
      const x = o[k];
      if (x !== undefined && typeof x !== 'function' && typeof x !== 'symbol') keys.push(k);
    }
    const shape = keys.join('\u0000');
    const ref = this.shapes.get(shape);
    if (ref !== undefined) {
      this.byte(T_OBJ_REF);
      this.uint(ref);
    } else {
      this.shapes.set(shape, this.shapes.size);
      this.byte(T_OBJ_NEW);
      this.uint(keys.length);
      for (const k of keys) this.str(k);
    }
    for (const k of keys) this.value(o[k], false);
  }
}

class Reader {
  private n = 0;
  private readonly view: DataView;
  private readonly strings: string[] = [];
  private readonly shapes: string[][] = [];

  constructor(private readonly buf: Uint8Array) {
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  private byte(): number {
    if (this.n >= this.buf.length) throw new Error('binary: обрізані дані');
    return this.buf[this.n++]!;
  }

  private uint(): number {
    let v = 0;
    let mul = 1;
    for (;;) {
      const b = this.byte();
      v += (b & 0x7f) * mul;
      if (b < 0x80) return v;
      mul *= 0x80;
      if (mul > 0x100000000000000) throw new Error('binary: задовге число');
    }
  }

  private strBody(): string {
    const len = this.uint();
    let s = '';
    for (let i = 0; i < len; i++) s += String.fromCharCode(this.uint());
    this.strings.push(s);
    return s;
  }

  private str(): string {
    const t = this.byte();
    if (t === T_STR) return this.strBody();
    if (t === T_STR_REF) return this.strRef();
    throw new Error('binary: чекали рядок');
  }

  private strRef(): string {
    const s = this.strings[this.uint()];
    if (s === undefined) throw new Error('binary: немає рядка');
    return s;
  }

  value(): unknown {
    const t = this.byte();
    switch (t) {
      case T_NULL:
        return null;
      case T_FALSE:
        return false;
      case T_TRUE:
        return true;
      case T_UINT:
        return this.uint();
      case T_NINT:
        return -this.uint();
      case T_F32: {
        const v = this.view.getFloat32(this.n, true);
        this.n += 4;
        return v;
      }
      case T_F64: {
        const v = this.view.getFloat64(this.n, true);
        this.n += 8;
        return v;
      }
      case T_STR:
        return this.strBody();
      case T_STR_REF:
        return this.strRef();
      case T_ARR: {
        const len = this.uint();
        const a: unknown[] = new Array<unknown>(len);
        for (let i = 0; i < len; i++) a[i] = this.value();
        return a;
      }
      case T_OBJ_NEW: {
        const k = this.uint();
        const keys: string[] = [];
        for (let i = 0; i < k; i++) keys.push(this.str());
        this.shapes.push(keys);
        return this.fields(keys);
      }
      case T_OBJ_REF: {
        const keys = this.shapes[this.uint()];
        if (!keys) throw new Error('binary: немає вигляду об’єкта');
        return this.fields(keys);
      }
      default:
        throw new Error(`binary: невідома мітка ${t}`);
    }
  }

  private fields(keys: string[]): Record<string, unknown> {
    const o: Record<string, unknown> = {};
    for (const k of keys) o[k] = this.value();
    return o;
  }

  get done(): boolean {
    return this.n === this.buf.length;
  }
}

export function packValue(v: unknown): Uint8Array {
  const w = new Writer();
  w.value(v, true);
  return w.buf.slice(0, w.n);
}

export function unpackValue(bytes: Uint8Array): unknown {
  const r = new Reader(bytes);
  const v = r.value();
  if (!r.done) throw new Error('binary: зайві байти в кінці');
  return v;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_INDEX = new Int16Array(128).fill(-1);
for (let i = 0; i < B64.length; i++) B64_INDEX[B64.charCodeAt(i)] = i;

/** Base64: канал другого екрана в PeerJS — JSON, сирих байтів він не несе. */
export function toBase64(b: Uint8Array): string {
  const out: string[] = [];
  let i = 0;
  for (; i + 2 < b.length; i += 3) {
    const v = (b[i]! << 16) | (b[i + 1]! << 8) | b[i + 2]!;
    out.push(B64[v >> 18]!, B64[(v >> 12) & 63]!, B64[(v >> 6) & 63]!, B64[v & 63]!);
  }
  const rest = b.length - i;
  if (rest === 1) {
    const v = b[i]! << 16;
    out.push(B64[v >> 18]!, B64[(v >> 12) & 63]!, '==');
  } else if (rest === 2) {
    const v = (b[i]! << 16) | (b[i + 1]! << 8);
    out.push(B64[v >> 18]!, B64[(v >> 12) & 63]!, B64[(v >> 6) & 63]!, '=');
  }
  return out.join('');
}

export function fromBase64(s: string): Uint8Array {
  let len = s.length;
  while (len > 0 && s[len - 1] === '=') len--;
  const out = new Uint8Array(Math.floor((len * 3) / 4));
  let acc = 0;
  let bits = 0;
  let n = 0;
  for (let i = 0; i < len; i++) {
    const c = s.charCodeAt(i);
    const v = c < 128 ? B64_INDEX[c]! : -1;
    if (v < 0) throw new Error('binary: не base64');
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[n++] = (acc >> bits) & 255;
    }
  }
  return out.subarray(0, n);
}
