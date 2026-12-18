/**
 * Stage geometry in Unity world units (u), y up, as in MajdataPlay.
 * Ring radius 4.8 u; the playfield square is ±5.4 u.
 */
export const RING = 4.8;
export const INNER = 1.225;
export const HALF = 5.4;
export const APPEAR_RATE = 0.265;
export const FRAME = 1 / 60;

/** Note speed in u/s for a user tap speed (MajdataPlay GamePlayManager). */
export function noteSpeedFor(tapSpeed: number): number {
  const s = Math.abs(tapSpeed);
  return (Math.sign(tapSpeed || 1) * 107.25) / (71.4184491 * Math.pow(s + 0.9975, -0.985558604));
}

/** Touch timing (MajdataPlay TouchDrop): whole / move / display durations in seconds. */
export function touchTimes(speed: number) {
  const whole = 3.209385682 * Math.pow(Math.max(Math.abs(speed), 0.01), -0.9549621752);
  return { whole, move: 0.8 * whole, display: 0.2 * whole };
}

/** Position of button `key` (1..8, fractional allowed) at distance d. */
export function keyPos(key: number, d = RING): [number, number] {
  const a = ((5 - 2 * key) * Math.PI) / 8;
  return [d * Math.cos(a), d * Math.sin(a)];
}

/** Unity Z rotation (deg) of a note on button `key`: local +y points outward. */
export const keyRot = (key: number) => -22.5 - 45 * (key - 1);

const SENSOR_DIST: Record<string, number> = { A: 4.0, B: 2.2, C: 0, D: 4.1, E: 3.1 };

/** Sensor centre in u. Accepts "A1".."E8", "C", "C1", "C2". */
export function sensorPos(sensor: string): [number, number] {
  const g = sensor[0].toUpperCase();
  if (g === 'C') return [0, 0];
  const i = +sensor.slice(1) || 1;
  const base = g === 'A' || g === 'B' ? (5 * Math.PI) / 8 : (6 * Math.PI) / 8;
  const a = base - (i * Math.PI) / 4;
  const d = SENSOR_DIST[g] ?? 0;
  return [Math.cos(a) * d, Math.sin(a) * d];
}

/** Unity Z rotation (deg) so that local +y points outward from the centre. */
export function outwardRot(sensor: string): number {
  if (sensor[0].toUpperCase() === 'C') return 0;
  const [x, y] = sensorPos(sensor);
  return (Math.atan2(y, x) * 180) / Math.PI - 90;
}

/** Key used for per-sensor queues ("C1"/"C2" share "C"). */
export const sensorKey = (s: string) => (s[0].toUpperCase() === 'C' ? 'C' : s.toUpperCase());

export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => t * t * (3 - 2 * t);
