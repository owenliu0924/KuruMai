import { slideGeom } from '../core/compile';
import type { SlideShape } from '../core/model';
import { keyPos, RING, sensorPos } from '../render/geom';

export const SENSORS = [
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => 'A' + i),
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => 'B' + i),
  'C',
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => 'D' + i),
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => 'E' + i),
];

/** Nearest button by angle (1..8). */
export function keyAt(x: number, y: number): number {
  // keyPos: angle = (5 - 2k)π/8 → k = (5 - 8a/π)/2
  const a = Math.atan2(y, x);
  const k = Math.round((5 - (8 * a) / Math.PI) / 2);
  return ((((k - 1) % 8) + 8) % 8) + 1;
}

/** Nearest touch sensor to a point (u, y-up). */
export function sensorAt(x: number, y: number): string {
  if (Math.hypot(x, y) < 0.9) return 'C';
  let best = 'C';
  let bd = Infinity;
  for (const s of SENSORS) {
    const [sx, sy] = sensorPos(s);
    const d = Math.hypot(sx - x, sy - y) * (s === 'C' ? 1.4 : 1);
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return best;
}

export interface SlideCandidate {
  shape: SlideShape;
  keys: number[];
  /** e.g. "1-5", "1V35" */
  code: string;
  /** polyline in u (y-up) */
  path: [number, number][];
  score: number;
}

const ARROWS: SlideShape[] = ['-', '^', '>', '<', 'v', 'p', 'q', 'pp', 'qq', 's', 'z', 'w'];

/** Every valid single-segment slide from `a` to `b`, with its path. */
export function slideCandidates(a: number, b: number): SlideCandidate[] {
  const out: SlideCandidate[] = [];
  const tryAdd = (shape: SlideShape, keys: number[]) => {
    const code = `${a}${shape}${keys.join('')}`;
    if (shape === 'w') {
      if ((b - a + 8) % 8 !== 4) return;
      const s = keyPos(a);
      const e = keyPos(b);
      out.push({ shape, keys, code, path: [s, e], score: 0 });
      return;
    }
    try {
      const g = slideGeom([code]);
      out.push({ shape, keys, code, path: g.arrowPoses.map((p) => [p.x, p.y] as [number, number]), score: 0 });
    } catch {
      /* invalid for this pair */
    }
  };
  for (const s of ARROWS) tryAdd(s, [b]);
  for (const turn of [((a + 1) % 8) + 1, ((a + 5) % 8) + 1]) if (turn !== b) tryAdd('V', [turn, b]);
  return out;
}

/** Resample a polyline to n points by arc length. */
export function resample(pts: [number, number][], n: number): [number, number][] {
  if (pts.length < 2) return pts.slice();
  const acc = [0];
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = acc[acc.length - 1] || 1;
  const out: [number, number][] = [];
  let j = 1;
  for (let i = 0; i < n; i++) {
    const d = (total * i) / (n - 1);
    while (j < acc.length - 1 && acc[j] < d) j++;
    const f = (d - acc[j - 1]) / (acc[j] - acc[j - 1] || 1);
    out.push([pts[j - 1][0] + (pts[j][0] - pts[j - 1][0]) * f, pts[j - 1][1] + (pts[j][1] - pts[j - 1][1]) * f]);
  }
  return out;
}

/** Ranks candidates by how closely their path follows the drawn stroke. */
export function rankCandidates(stroke: [number, number][], cands: SlideCandidate[]): SlideCandidate[] {
  const s = resample(stroke, 32);
  for (const c of cands) {
    const p = resample(c.path, 32);
    let sum = 0;
    for (let i = 0; i < 32; i++) sum += Math.hypot(s[i][0] - p[i][0], s[i][1] - p[i][1]);
    // a straight drag between opposite keys is a straight line, not wifi, unless drawn wide
    c.score = sum / 32 + (c.shape === 'w' ? 0.35 : 0);
  }
  return cands.sort((x, y) => x.score - y.score);
}

/** Convenience: start/end points on the ring for drawing hints. */
export const ringPoint = (k: number) => keyPos(k, RING);
