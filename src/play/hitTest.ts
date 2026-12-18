import { keyPos, RING, sensorKey } from '../render/geom';
import { TOUCH_ZONES } from '../render/touchZones';

/** Point-in-polygon test (ray casting) on flat [x0, y0, x1, y1, ...] coordinates. */
function pointInPoly(px: number, py: number, poly: readonly number[]): boolean {
  let inside = false;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i * 2], yi = poly[i * 2 + 1];
    const xj = poly[j * 2], yj = poly[j * 2 + 1];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Convert a client pointer position to Unity stage units (origin at ring centre, y up, RING = 4.8).
 */
export function clientToStage(
  canvas: HTMLCanvasElement,
  view: { x: number; y: number; size: number; unit: number },
  clientX: number,
  clientY: number,
): [number, number] {
  const r = canvas.getBoundingClientRect();
  if (!r.width || !r.height || !view.unit) return [0, 0];
  const px = ((clientX - r.left) / r.width) * canvas.width;
  const py = ((clientY - r.top) / r.height) * canvas.height;
  const cx = view.x + view.size / 2;
  const cy = view.y + view.size / 2;
  return [(px - cx) / view.unit, (cy - py) / view.unit];
}

/** Hit-test touch sensor zone at stage coordinates (ux, uy). Returns e.g. "A1", "B3", "C", "D5", "E2" or null. */
export function sensorAtStage(ux: number, uy: number): string | null {
  for (const z of TOUCH_ZONES) {
    if (pointInPoly(ux, uy, z.poly)) return sensorKey(z.label);
  }
  // Fallback for points slightly outside A/D zones (still near the rim)
  const r = Math.hypot(ux, uy);
  if (r < 1.15) return 'C';
  if (r <= 5.8) {
    const k = nearestKey(ux, uy);
    return r >= 2.8 ? `A${k}` : `B${k}`;
  }
  return null;
}

/** Nearest outer button (1..8) at stage coordinates (ux, uy), or null if near the centre. */
export function buttonAtStage(ux: number, uy: number): number | null {
  const r = Math.hypot(ux, uy);
  if (r < 2.2 || r > 6.4) return null;
  return nearestKey(ux, uy);
}

function nearestKey(ux: number, uy: number): number {
  let best = 1;
  let bd = Infinity;
  for (let k = 1; k <= 8; k++) {
    const [kx, ky] = keyPos(k, RING);
    const d = (ux - kx) ** 2 + (uy - ky) ** 2;
    if (d < bd) {
      bd = d;
      best = k;
    }
  }
  return best;
}
