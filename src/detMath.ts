/**
 * Our own sine, cosine, logarithm and the like: the same bits in every JavaScript engine (ADR 0001).
 *
 * The language leaves the result of `Math.sin`, `Math.exp`, `Math.hypot`... to the engine, and they do differ in the last bit from one browser
 * (or one version of it) to another, enough to split two peers of a Match within seconds. These use only what the standard pins exactly:
 * `+ - * /`, `Math.sqrt`, `Math.floor`, `Math.fround` and the like. So all code that feeds the Simulation or the AI, on any peer, uses them
 * (`import * as DMath from '.../detMath'`) in place of the `Math` ones; `detMath.test.ts` fails on any that does not. What only draws or plays
 * sound may go on using `Math`. A leaf module: it imports nothing.
 *
 * Never change a result here, not even to a more exact one, without a new `PROTOCOL_VERSION`.
 *
 * The methods and coefficients are fdlibm's:
 *
 * ====================================================
 * Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
 *
 * Developed at SunSoft, a Sun Microsystems, Inc. business.
 * Permission to use, copy, modify, and distribute this
 * software is freely granted, provided that this notice
 * is preserved.
 * ====================================================
 */

const PIO2_HI = 1.57079632679489655800;
const PIO2_LO = 6.12323399573676603587e-17;
const PIO4 = 0.78539816339744830962;
const PI_LO = 1.2246467991473531772e-16;

/** 2/π, and π/2 in three parts of 33 bits, each with what it leaves. */
const INV_PIO2 = 6.36619772367581382433e-1;
const PIO2_1 = 1.57079632673412561417;
const PIO2_1T = 6.07710050650619224932e-11;
const PIO2_2 = 6.07710050630396597660e-11;
const PIO2_2T = 2.02226624879595063154e-21;
const PIO2_3 = 2.02226624871116645580e-21;
const PIO2_3T = 8.47842766036889956997e-32;
/** Up to this, a number of quarter turns times PIO2_1 is exact. */
const MEDIUM = 1048576;

const S1 = -1.66666666666666324348e-1;
const S2 = 8.33333333332248946124e-3;
const S3 = -1.98412698298579493134e-4;
const S4 = 2.75573137070700676789e-6;
const S5 = -2.50507602534068634195e-8;
const S6 = 1.58969099521155010221e-10;

const C1 = 4.16666666666666019037e-2;
const C2 = -1.38888888888741095749e-3;
const C3 = 2.48015872894767294178e-5;
const C4 = -2.75573143513906633035e-7;
const C5 = 2.08757232129817482790e-9;
const C6 = -1.13596475577881948265e-11;

/** The sine of x + y, for |x| up to about π/4 and y the small rest of it. */
function kernelSin(x: number, y: number): number {
  const z = x * x;
  const v = z * x;
  const r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
  return x - (z * (0.5 * y - v * r) - y - v * S1);
}

/** The cosine of x + y, likewise. */
function kernelCos(x: number, y: number): number {
  const z = x * x;
  const w = z * z;
  const r = z * (C1 + z * (C2 + z * C3)) + w * w * (C4 + z * (C5 + z * C6));
  const hz = 0.5 * z;
  const u = 1 - hz;
  return u + (1 - u - hz + (z * r - x * y));
}

/** What `reduceFar` leaves: the angle past the nearest quarter turn, and the small rest of it. */
const rest = new Float64Array(2);

/** The nearest whole quarter turn to `x` (only its last two bits matter), its remainder in `rest`: for an `x` beyond `MEDIUM` or so near a quarter turn that the quick way loses bits. */
function reduceFar(x: number): number {
  if (!(Math.abs(x) < MEDIUM)) return reduceHuge(x);
  const n = Math.floor(x * INV_PIO2 + 0.5);
  let t = x - n * PIO2_1;
  let w = n * PIO2_2;
  let r = t - w;
  w = n * PIO2_2T - (t - r - w);
  let y = r - w;
  if (Math.abs(y) < Math.abs(x) * 1.7763568394002505e-15) {
    t = r;
    w = n * PIO2_3;
    r = t - w;
    w = n * PIO2_3T - (t - r - w);
    y = r - w;
  }
  rest[0] = y;
  rest[1] = r - y - w;
  return n;
}

/** The first 1280 bits of 2/π, and π/2 to 256. */
const TWO_OVER_PI = 0xa2f9836e4e441529fc2757d1f534ddc0db6295993c439041fe5163abdebbc561b7246e3a424dd2e006492eea09d1921cfe1deb1cb129a73ee88235f52ebb4484e99c7026b45f7e413991d639835339f49c845f8bbdf9283b1ff897ffde05980fef2f118b5a0a6d1f6d367ecf27cb09b74f463f669e5fea2d7527bac7ebe5f17b3d0739f78a5292ea6bfb5fb11f8d5d0856033046fc7b6babf0cfbc209af4361dn;
const PIO2_BITS = (1n << 1536n) / TWO_OVER_PI;

/** `reduceFar` for any finite angle, in whole numbers. No Match has such angles; it is here so that a stray one still agrees on every peer. */
function reduceHuge(x: number): number {
  let m = Math.abs(x);
  let e = 0;
  // (Every number this large is whole, once halved to below 2 ** 53 and doubled back.)
  while (m >= 9007199254740992) {
    m *= 0.5;
    e++;
  }
  let bits = 1280n - BigInt(e);
  let whole = m;
  while (whole !== Math.floor(whole)) {
    whole *= 2;
    bits++;
  }
  const turns = BigInt(whole) * TWO_OVER_PI;
  const n = (turns + (1n << (bits - 1n))) >> bits;
  const angle = ((turns - (n << bits)) * PIO2_BITS) >> bits;
  const head = Number(angle);
  const tail = Number(angle - BigInt(head));
  const sign = x < 0 ? -1 : 1;
  rest[0] = sign * head * 8.636168555094445e-78;
  rest[1] = sign * tail * 8.636168555094445e-78;
  return sign * Number(n & 3n);
}

export function sin(x: number): number {
  const size = Math.abs(x);
  if (size <= PIO4) return size < 1.4901161193847656e-8 ? x : kernelSin(x, 0);
  if (!(size < Infinity)) return NaN;
  let n = Math.floor(x * INV_PIO2 + 0.5);
  const r = x - n * PIO2_1;
  const w = n * PIO2_1T;
  let y = r - w;
  let t = r - y - w;
  if (size >= MEDIUM || Math.abs(y) < size * 0.0000152587890625) {
    n = reduceFar(x);
    y = rest[0]!;
    t = rest[1]!;
  }
  const q = n & 3;
  const v = (q & 1) === 0 ? kernelSin(y, t) : kernelCos(y, t);
  return q > 1 ? -v : v;
}

export function cos(x: number): number {
  const size = Math.abs(x);
  if (size <= PIO4) return kernelCos(x, 0);
  if (!(size < Infinity)) return NaN;
  let n = Math.floor(x * INV_PIO2 + 0.5);
  const r = x - n * PIO2_1;
  const w = n * PIO2_1T;
  let y = r - w;
  let t = r - y - w;
  if (size >= MEDIUM || Math.abs(y) < size * 0.0000152587890625) {
    n = reduceFar(x);
    y = rest[0]!;
    t = rest[1]!;
  }
  const q = n & 3;
  const v = (q & 1) === 0 ? kernelCos(y, t) : kernelSin(y, t);
  return q === 1 || q === 2 ? -v : v;
}

const T0 = 3.33333333333334091986e-1;
const T1 = 1.33333333333201242699e-1;
const T2 = 5.39682539762260521377e-2;
const T3 = 2.18694882948595424599e-2;
const T4 = 8.86323982359930005737e-3;
const T5 = 3.59207910759131235356e-3;
const T6 = 1.45620945432529025516e-3;
const T7 = 5.88041240820264096874e-4;
const T8 = 2.46463134818469906812e-4;
const T9 = 7.81794442939557092300e-5;
const T10 = 7.14072491382608190305e-5;
const T11 = -1.85586374855275456654e-5;
const T12 = 2.590730518636337e-5;

/** The tangent of x + y (|x| up to about π/4), or -1 over it when `over`. */
function kernelTan(x: number, y: number, over: boolean): number {
  const big = Math.abs(x) >= 0.6744;
  const negative = x < 0;
  if (big) {
    x = PIO4 - (negative ? -x : x) + (PI_LO / 4 - (negative ? -y : y));
    y = 0;
  }
  const z = x * x;
  const w = z * z;
  const odd = T1 + w * (T3 + w * (T5 + w * (T7 + w * (T9 + w * T11))));
  const even = z * (T2 + w * (T4 + w * (T6 + w * (T8 + w * (T10 + w * T12)))));
  const s = z * x;
  const r = y + z * (s * (odd + even) + y) + T0 * s;
  const u = x + r;
  if (big) {
    const v = over ? -1 : 1;
    const out = v - 2 * (x - ((u * u) / (u + v) - r));
    return negative ? -out : out;
  }
  if (!over) return u;
  // -1 / (x + r), exactly enough: by a head of `u` with few enough bits that its products are exact.
  const head = Math.fround(u);
  const tail = r - (head - x);
  const a = -1 / u;
  const t = Math.fround(a);
  return t + a * (1 + t * head + t * tail);
}

export function tan(x: number): number {
  const size = Math.abs(x);
  if (size <= PIO4) return size < 7.450580596923828e-9 ? x : kernelTan(x, 0, false);
  if (!(size < Infinity)) return NaN;
  const n = reduceFar(x);
  return kernelTan(rest[0]!, rest[1]!, (n & 1) === 1);
}

const PS0 = 1.66666666666666657415e-1;
const PS1 = -3.25565818622400915405e-1;
const PS2 = 2.01212532134862925881e-1;
const PS3 = -4.00555345006794114027e-2;
const PS4 = 7.91534994289814532176e-4;
const PS5 = 3.47933107596021167570e-5;
const QS1 = -2.40339491173441421878;
const QS2 = 2.02094576023350569471;
const QS3 = -6.88283971605453293030e-1;
const QS4 = 7.70381505559019352791e-2;

/** (asin(√z) - √z) / √z. */
const arcRest = (z: number): number => (z * (PS0 + z * (PS1 + z * (PS2 + z * (PS3 + z * (PS4 + z * PS5)))))) / (1 + z * (QS1 + z * (QS2 + z * (QS3 + z * QS4))));

export function asin(x: number): number {
  const size = Math.abs(x);
  if (!(size <= 1)) return NaN;
  if (size < 0.5) return size < 1.4901161193847656e-8 ? x : x + x * arcRest(x * x);
  const z = (1 - size) * 0.5;
  const s = Math.sqrt(z);
  const r = arcRest(z);
  let out: number;
  if (size >= 0.975) out = PIO2_HI - (2 * (s + s * r) - PIO2_LO);
  else {
    const f = Math.fround(s);
    const c = (z - f * f) / (s + f);
    out = PIO4 - (2 * s * r - (PIO2_LO - 2 * c) - (PIO4 - 2 * f));
  }
  return x < 0 ? -out : out;
}

export function acos(x: number): number {
  const size = Math.abs(x);
  if (!(size <= 1)) return NaN;
  if (size < 0.5) return PIO2_HI - (x - (PIO2_LO - x * arcRest(x * x)));
  if (x === 1) return 0;
  const z = (1 - size) * 0.5;
  const s = Math.sqrt(z);
  const r = arcRest(z);
  if (x < 0) return 2 * (PIO2_HI - (s + (r * s - PIO2_LO)));
  const f = Math.fround(s);
  const c = (z - f * f) / (s + f);
  return 2 * (f + (r * s + c));
}

const AT0 = 3.33333333333329318027e-1;
const AT1 = -1.99999999998764832476e-1;
const AT2 = 1.42857142725034663711e-1;
const AT3 = -1.11111104054623557880e-1;
const AT4 = 9.09088713343650656196e-2;
const AT5 = -7.69187620504482999495e-2;
const AT6 = 6.66107313738753120669e-2;
const AT7 = -5.83357013379057348645e-2;
const AT8 = 4.97687799461593236017e-2;
const AT9 = -3.65315727442169155270e-2;
const AT10 = 1.62858201153657823623e-2;

/** x - atan(x) for |x| below 7/16. */
function arcTanRest(x: number): number {
  const z = x * x;
  const w = z * z;
  return x * (z * (AT0 + w * (AT2 + w * (AT4 + w * (AT6 + w * (AT8 + w * AT10))))) + w * (AT1 + w * (AT3 + w * (AT5 + w * (AT7 + w * AT9)))));
}

/** `atan` of an `x` of 0 or more. */
function arcTan(x: number): number {
  if (x < 0.4375) return x < 7.450580596923828e-9 ? x : x - arcTanRest(x);
  if (x < 1.1875) {
    if (x < 0.6875) {
      const t = (2 * x - 1) / (2 + x);
      return 4.63647609000806093515e-1 - (arcTanRest(t) - 2.26987774529616870924e-17 - t);
    }
    const t = (x - 1) / (x + 1);
    return 7.85398163397448278999e-1 - (arcTanRest(t) - 3.06161699786838301793e-17 - t);
  }
  if (x < 2.4375) {
    const t = (x - 1.5) / (1 + 1.5 * x);
    return 9.82793723247329054082e-1 - (arcTanRest(t) - 1.39033110312309984516e-17 - t);
  }
  const t = -1 / x;
  return PIO2_HI - (arcTanRest(t) - PIO2_LO - t);
}

export const atan = (x: number): number => (x < 0 ? -arcTan(-x) : x === 0 ? x : arcTan(x));

export function atan2(y: number, x: number): number {
  if (x !== x || y !== y) return NaN;
  const below = y < 0 || (y === 0 && 1 / y < 0);
  const behind = x < 0 || (x === 0 && 1 / x < 0);
  let out: number;
  if (y === 0) out = behind ? Math.PI : 0;
  else if (x === 0) out = PIO2_HI;
  else {
    const [a, b] = [Math.abs(y), Math.abs(x)];
    const z = a === Infinity && b === Infinity ? PIO4 : arcTan(a / b);
    out = behind ? Math.PI - (z - PI_LO) : z;
  }
  return below ? -out : out;
}

const LN2_HI = 6.93147180369123816490e-1;
const LN2_LO = 1.90821492927058770002e-10;
const INV_LN2 = 1.44269504088896338700;

/** 2 ** k for a whole `k`, by multiplying. */
function twoTo(k: number): number {
  let out = 1;
  let by = k < 0 ? 0.5 : 2;
  for (let n = Math.abs(k); n > 0; n = Math.floor(n / 2)) {
    if (n % 2 === 1) out *= by;
    by *= by;
  }
  return out;
}

const P1 = 1.66666666666666019037e-1;
const P2 = -2.77777777770155933842e-3;
const P3 = 6.61375632143793436117e-5;
const P4 = -1.65339022054652515390e-6;
const P5 = 4.13813679705723846039e-8;

export function exp(x: number): number {
  if (x !== x) return NaN;
  if (x > 709.782712893383973096) return Infinity;
  if (x < -745.13321910194110842) return 0;
  const size = Math.abs(x);
  if (size < 3.725290298461914e-9) return 1 + x;
  // (|x| up to half a ln 2 is taken as it is.)
  const k = size > 0.34657359027997264 ? Math.floor(INV_LN2 * x + 0.5) : 0;
  const hi = x - k * LN2_HI;
  const lo = k * LN2_LO;
  const r = hi - lo;
  const t = r * r;
  const c = r - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  const y = 1 - (lo - (r * c) / (2 - c) - hi);
  // (Two steps at the ends, where 2 ** k itself is out of range or too small to be exact.)
  if (k > 1023) return y * 2 * twoTo(k - 1);
  if (k < -1021) return y * twoTo(k + 1000) * twoTo(-1000);
  return y * twoTo(k);
}

const LG1 = 6.666666666666735130e-1;
const LG2 = 3.999999999940941908e-1;
const LG3 = 2.857142874366239149e-1;
const LG4 = 2.222219843214978396e-1;
const LG5 = 1.818357216161805012e-1;
const LG6 = 1.531383769920937332e-1;
const LG7 = 1.479819860511658591e-1;

export function log(x: number): number {
  if (x === 0) return -Infinity;
  if (!(x > 0)) return NaN;
  if (x === Infinity) return Infinity;
  // x = m * 2 ** k with m from √½ to √2: halving and doubling are exact, by big steps first. (One too small for that is made larger first.)
  let k = 0;
  let m = x;
  if (m < 9.332636185032189e-302) {
    m *= 18446744073709552000;
    k = -64;
  }
  for (let step = 512, up = 1.3407807929942597e+154, down = 7.458340731200207e-155; step >= 1; step /= 2, up = Math.sqrt(up), down = 1 / up) {
    if (m >= up) {
      m *= down;
      k += step;
    } else if (m < down) {
      m *= up;
      k -= step;
    }
  }
  if (m > Math.SQRT2) {
    m *= 0.5;
    k++;
  } else if (m < Math.SQRT1_2) {
    m *= 2;
    k--;
  }
  const f = m - 1;
  if (f === 0) return k === 0 ? 0 : k * LN2_HI + k * LN2_LO;
  const s = f / (2 + f);
  const z = s * s;
  const w = z * z;
  const r = w * (LG2 + w * (LG4 + w * LG6)) + z * (LG1 + w * (LG3 + w * (LG5 + w * LG7)));
  const half = 0.5 * f * f;
  if (k === 0) return f - (half - s * (half + r));
  return k * LN2_HI - (half - (s * (half + r) + k * LN2_LO) - f);
}

/** log(1 + x), exact for a small `x` too. */
export function log1p(x: number): number {
  const u = 1 + x;
  if (u === 1) return x;
  if (!(u > 0) || u === Infinity) return log(u);
  return log(u) - (u - 1 - x) / u;
}

/** The length of (x, y). */
export function hypot(x: number, y: number): number {
  const s = x * x + y * y;
  return s > 1e-280 && s < Infinity ? Math.sqrt(s) : scaledHypot(x, y, 0);
}

/** The length of (x, y, z). */
export function hypot3(x: number, y: number, z: number): number {
  const s = x * x + y * y + z * z;
  return s > 1e-280 && s < Infinity ? Math.sqrt(s) : scaledHypot(x, y, z);
}

/** A length whose squares are out of range (or none, or not a number). */
function scaledHypot(x: number, y: number, z: number): number {
  const most = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
  if (x === Infinity || x === -Infinity || y === Infinity || y === -Infinity || z === Infinity || z === -Infinity) return Infinity;
  if (most === 0 || most !== most) return most;
  const [a, b, c] = [x / most, y / most, z / most];
  return most * Math.sqrt(a * a + b * b + c * c);
}
