/** Exact non-negative rational numbers used for chart positions (in measures). */
export interface Frac {
  readonly n: number;
  readonly d: number;
}

export function gcd(a: number, b: number): number {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a || 1;
}
export const lcm = (a: number, b: number) => (a / gcd(a, b)) * b;

export function frac(n: number, d = 1): Frac {
  if (d === 0) throw new Error('zero denominator');
  if (d < 0) {
    n = -n;
    d = -d;
  }
  if (!Number.isInteger(n) || !Number.isInteger(d)) return fromNumber(n / d);
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}
export const ZERO: Frac = { n: 0, d: 1 };
export const add = (a: Frac, b: Frac) => frac(a.n * b.d + b.n * a.d, a.d * b.d);
export const sub = (a: Frac, b: Frac) => frac(a.n * b.d - b.n * a.d, a.d * b.d);
export const mul = (a: Frac, b: Frac) => frac(a.n * b.n, a.d * b.d);
export const div = (a: Frac, b: Frac) => frac(a.n * b.d, a.d * b.n);
export const cmp = (a: Frac, b: Frac) => a.n * b.d - b.n * a.d;
export const eq = (a: Frac, b: Frac) => a.n === b.n && a.d === b.d;
export const toNum = (a: Frac) => a.n / a.d;
export const floor = (a: Frac) => Math.floor(a.n / a.d);
export const fstr = (a: Frac) => (a.d === 1 ? `${a.n}` : `${a.n}/${a.d}`);

/**
 * Closest fraction with denominator ≤ maxDen (continued fractions).
 * Decimal strings such as "4.5" or "0.375" come out exact.
 */
export function fromNumber(x: number, maxDen = 1 << 20): Frac {
  if (Number.isInteger(x)) return { n: x, d: 1 };
  const sign = x < 0 ? -1 : 1;
  x = Math.abs(x);
  let [h0, h1, k0, k1] = [0, 1, 1, 0];
  let v = x;
  for (let i = 0; i < 64; i++) {
    const a = Math.floor(v);
    const h2 = a * h1 + h0;
    const k2 = a * k1 + k0;
    if (k2 > maxDen) break;
    [h0, h1, k0, k1] = [h1, h2, k1, k2];
    const rem = v - a;
    if (Math.abs(h1 / k1 - x) < 1e-12 || rem < 1e-12) break;
    v = 1 / rem;
  }
  return frac(sign * h1, k1);
}

/** Parse a decimal literal ("150", "4.5", "1e2") exactly when possible. */
export function parseDecimal(s: string): Frac | null {
  const t = s.trim();
  const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(t);
  if (m && (m[2] || m[3])) {
    const int = m[2] || '0';
    const dec = m[3] || '';
    const den = 10 ** dec.length;
    const num = Number(int) * den + (dec ? Number(dec) : 0);
    if (Number.isSafeInteger(num)) return frac(m[1] === '-' ? -num : num, den);
  }
  const v = Number(t);
  return Number.isFinite(v) && t !== '' ? fromNumber(v) : null;
}
