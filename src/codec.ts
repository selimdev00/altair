// Compact serialization for a multiset of ints in 1..300 (size 5..1000).
//
// Idea: every value fits in 9 bits, but the naive CSV spends up to 4 chars
// (3 digits + comma) per number. So we bit-pack the values at the *narrowest*
// width the actual data allows, then re-encode the byte buffer as base64.
//
// Two packing schemes, and serialize() keeps whichever comes out shorter:
//   F  fixed adaptive-width  - every value as `width` bits
//   D  sorted-delta          - sort, store gaps; great for clustered/dup-heavy
//
// Frame on the wire (before base64):
//   [tag:1][n:2 big-endian][width:1][ payload: n*width bits, MSB-first ]
// n lives in the header so we never guess how many values the padding hides.

export type Mode = "auto" | "fixed" | "delta";
export type Scheme = "F" | "D";

const TAG_FIXED = 0x46; // 'F'
const TAG_DELTA = 0x44; // 'D'

// bits needed to hold values 0..maxVal (min 1, so all-zero deltas still work)
export function bitWidth(maxVal: number): number {
  let w = 1;
  while (1 << w <= maxVal) w++;
  return w;
}

// --- bit IO -----------------------------------------------------------------

class BitWriter {
  private bytes: number[] = [];
  private cur = 0;
  private filled = 0; // bits in cur, 0..7

  put(value: number, width: number): void {
    for (let i = width - 1; i >= 0; i--) {
      this.cur = (this.cur << 1) | ((value >> i) & 1);
      if (++this.filled === 8) {
        this.bytes.push(this.cur);
        this.cur = 0;
        this.filled = 0;
      }
    }
  }

  done(): Uint8Array {
    if (this.filled > 0) {
      // pad the tail with zero bits up to a full byte
      this.bytes.push(this.cur << (8 - this.filled));
      this.cur = 0;
      this.filled = 0;
    }
    return Uint8Array.from(this.bytes);
  }
}

class BitReader {
  private pos = 0; // absolute bit offset
  constructor(private bytes: Uint8Array) {}

  get(width: number): number {
    let v = 0;
    for (let i = 0; i < width; i++) {
      const byte = this.bytes[this.pos >> 3] ?? 0;
      const bit = (byte >> (7 - (this.pos & 7))) & 1;
      v = (v << 1) | bit;
      this.pos++;
    }
    return v;
  }
}

// --- base64 over our own bytes (no padding; n is in the header) -------------
// This is just an ASCII transport for the packed buffer, not a compressor.

const ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const INV = (() => {
  const m = new Int16Array(128).fill(-1);
  for (let i = 0; i < ALPHABET.length; i++) m[ALPHABET.charCodeAt(i)] = i;
  return m;
})();

export function b64encode(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out += ALPHABET[(n >> 18) & 63] + ALPHABET[(n >> 12) & 63];
    if (i + 1 < bytes.length) out += ALPHABET[(n >> 6) & 63];
    if (i + 2 < bytes.length) out += ALPHABET[n & 63];
  }
  return out;
}

export function b64decode(s: string): Uint8Array {
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < s.length; i++) {
    const v = INV[s.charCodeAt(i)] ?? -1;
    if (v < 0) continue;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

// --- framing + schemes ------------------------------------------------------

function frame(tag: number, n: number, width: number, payload: Uint8Array): Uint8Array {
  const buf = new Uint8Array(4 + payload.length);
  buf[0] = tag;
  buf[1] = (n >> 8) & 0xff;
  buf[2] = n & 0xff;
  buf[3] = width;
  buf.set(payload, 4);
  return buf;
}

function packFixed(values: number[]): Uint8Array {
  let max = 0;
  for (const v of values) if (v > max) max = v;
  const width = bitWidth(max);
  const bw = new BitWriter();
  for (const v of values) bw.put(v, width);
  return frame(TAG_FIXED, values.length, width, bw.done());
}

function packDelta(values: number[]): Uint8Array {
  const sorted = [...values].sort((a, b) => a - b);
  const deltas: number[] = [];
  let prev = 0;
  let max = 0;
  for (const v of sorted) {
    const d = v - prev;
    deltas.push(d);
    if (d > max) max = d;
    prev = v;
  }
  const width = bitWidth(max);
  const bw = new BitWriter();
  for (const d of deltas) bw.put(d, width);
  return frame(TAG_DELTA, values.length, width, bw.done());
}

// --- public API -------------------------------------------------------------

/** naive baseline we measure against */
export function naive(values: number[]): string {
  return values.join(",");
}

/** compact ASCII string. mode "auto" returns the shorter of F / D. */
export function serialize(values: number[], mode: Mode = "auto"): string {
  if (mode === "fixed") return b64encode(packFixed(values));
  if (mode === "delta") return b64encode(packDelta(values));
  const f = b64encode(packFixed(values));
  const d = b64encode(packDelta(values));
  return f.length <= d.length ? f : d;
}

/** inverse of serialize() for any compact (F or D) string */
export function deserialize(s: string): number[] {
  const buf = b64decode(s);
  const tag = buf[0];
  const n = (buf[1] << 8) | buf[2];
  const width = buf[3];
  const reader = new BitReader(buf.subarray(4));
  const out: number[] = [];
  if (tag === TAG_FIXED) {
    for (let i = 0; i < n; i++) out.push(reader.get(width));
    return out;
  }
  if (tag === TAG_DELTA) {
    let acc = 0;
    for (let i = 0; i < n; i++) {
      acc += reader.get(width);
      out.push(acc);
    }
    return out;
  }
  throw new Error(`unknown scheme tag 0x${tag.toString(16)}`);
}

// --- analysis (for the UI / harness) ----------------------------------------

export interface Analysis {
  mode: Mode;
  scheme: Scheme;
  naive: string;
  compact: string;
  naiveLen: number;
  compactLen: number;
  ratio: number;
  n: number;
  width: number;
  bytes: Uint8Array; // framed buffer
  headerBytes: number;
  payloadBytes: number;
  payloadBits: number; // n * width
  paddingBits: number;
  floorBits: number; // info-theoretic minimum
  roundTrip: boolean;
}

function lgamma(x: number): number {
  // Lanczos approximation, g = 7
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (x < 0.5) {
    return (
      Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x)
    );
  }
  x -= 1;
  let a = c[0];
  const t = x + 7.5;
  for (let i = 1; i < c.length; i++) a += c[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

/** log2 of the number of distinct multisets of size n over `alphabet` symbols */
export function entropyFloorBits(n: number, alphabet = 300): number {
  const top = n + alphabet - 1;
  const k = alphabet - 1;
  const lnC = lgamma(top + 1) - lgamma(k + 1) - lgamma(top - k + 1);
  return lnC / Math.LN2;
}

export function analyze(values: number[], mode: Mode = "auto"): Analysis {
  const compact = mode === "auto" ? serialize(values, "auto") : serialize(values, mode);
  const bytes = b64decode(compact);
  const scheme: Scheme = bytes[0] === TAG_DELTA ? "D" : "F";
  const n = (bytes[1] << 8) | bytes[2];
  const width = bytes[3];
  const naiveStr = naive(values);
  const payloadBits = n * width;
  const payloadBytes = bytes.length - 4;

  let roundTrip = false;
  try {
    roundTrip = sameMultiset(deserialize(compact), values);
  } catch {
    roundTrip = false;
  }

  return {
    mode,
    scheme,
    naive: naiveStr,
    compact,
    naiveLen: naiveStr.length,
    compactLen: compact.length,
    ratio: compact.length === 0 ? 0 : naiveStr.length / compact.length,
    n,
    width,
    bytes,
    headerBytes: 4,
    payloadBytes,
    payloadBits,
    paddingBits: payloadBytes * 8 - payloadBits,
    floorBits: entropyFloorBits(values.length),
    roundTrip,
  };
}

export function sameMultiset(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  const count = new Map<number, number>();
  for (const x of a) count.set(x, (count.get(x) ?? 0) + 1);
  for (const x of b) {
    const c = count.get(x);
    if (!c) return false;
    count.set(x, c - 1);
  }
  return true;
}
