import type { Editor } from '../../editor/editor';
import type { Player } from '../../player/player';

/** osu!lazer-style beat snap divisors (measure subdivisions in 4/4 time). */
export const SNAP_DIVISORS = [4, 8, 12, 16, 24, 32, 48, 64] as const;

/** Color for a beat snap subdivision (matching osu!lazer: white, red, purple, blue, yellow, grey). */
export function snapColor(k: number, div: number): string {
  if (k % div === 0) return 'rgba(255,255,255,0.56)';
  if ((k * 4) % div === 0) return 'rgba(255,255,255,0.34)';
  if ((k * 8) % div === 0) return 'rgba(248,113,113,0.48)';
  if ((k * 12) % div === 0 || (k * 24) % div === 0) return 'rgba(192,132,252,0.44)';
  if ((k * 16) % div === 0) return 'rgba(96,165,250,0.44)';
  if ((k * 32) % div === 0) return 'rgba(250,204,21,0.38)';
  return 'rgba(255,255,255,0.15)';
}

/** Step editor beat-snap divisor up/down (dir > 0 = finer, dir < 0 = coarser). */
export function stepDivisor(editor: Editor, dir: number): number {
  const cur = editor.divisor || 16;
  let idx = SNAP_DIVISORS.findIndex((d) => d >= cur);
  if (idx < 0) idx = SNAP_DIVISORS.length - 1;
  const next = SNAP_DIVISORS[Math.max(0, Math.min(SNAP_DIVISORS.length - 1, idx + (dir > 0 ? 1 : -1)))];
  if (next !== editor.divisor) {
    editor.divisor = next;
    editor.dispatchEvent(new Event('select'));
  }
  return next;
}

/**
 * osu!lazer-style EditorClock scroller:
 * - Discrete mouse wheel notches always map 1 notch -> 1 exact grid step.
 * - Updates the player's true clock immediately via `player.seekSmooth(next)`, so audio & SFX stay
 *   100% clean (old SFX flushed immediately), while `player.displayTime` glides smoothly at 60–120fps
 *   inside the player's single synchronized RAF loop (zero double-RAF jitter).
 */
export function createGridScroller(player: Player, getEditor: () => Editor) {
  let acc = 0;
  let lastWheel = 0;
  let streak = 0;
  let lastDir = 0;

  const stop = () => {
    acc = 0;
    streak = 0;
    lastDir = 0;
  };

  const clampTime = (t: number) => Math.max(player.startTime, Math.min(player.duration, t));

  const stepGrid = (baseTime: number, steps: number): number => {
    const ed = getEditor();
    const tm = player.compiled?.timing;
    if (!tm) return clampTime(baseTime + steps * 0.125);
    const div = ed.divisor || 4;
    if (baseTime < 0) {
      const bpm0 = tm.segs[0]?.bpm || 120;
      const stepSec = (240 / bpm0) / div;
      const rawK = baseTime / stepSec;
      const k = (steps < 0 ? Math.ceil(rawK - 1e-4) : Math.floor(rawK + 1e-4)) + steps;
      if (k < 0) return clampTime(k * stepSec);
      return clampTime(tm.timeAt(k / div));
    }
    const rawK = tm.posAt(baseTime) * div;
    // Directional floor/ceil prevents backward scrolling while playing from rounding back forward
    const baseK = !player.paused
      ? steps < 0
        ? Math.ceil(rawK - 0.15)
        : Math.floor(rawK + 0.15)
      : Math.round(rawK);
    const k = baseK + steps;
    if (k < 0) {
      const bpm0 = tm.segs[0]?.bpm || 120;
      const stepSec = (240 / bpm0) / div;
      return clampTime(k * stepSec);
    }
    return clampTime(tm.timeAt(k / div));
  };

  const scroll = (deltaPx: number, shift: boolean) => {
    const now = performance.now();
    const gap = now - lastWheel;
    const dir = Math.sign(deltaPx);
    if (gap > 240 || (acc !== 0 && dir !== Math.sign(acc))) acc = 0;
    if (gap < 115 && dir === lastDir && dir !== 0) streak = Math.min(8, streak + 1);
    else streak = 0;
    lastDir = dir;
    lastWheel = now;

    let steps = 0;
    if (Math.abs(deltaPx) >= 50) {
      steps = dir * Math.max(1, Math.round(Math.abs(deltaPx) / 100));
      acc = 0;
    } else {
      acc += deltaPx;
      const thresh = 24;
      steps = Math.trunc(acc / thresh);
      if (steps === 0) return;
      acc -= steps * thresh;
    }
    // Deliberate single clicks move 1 exact beat-snap step; rapid wheel spins accelerate smoothly (2× → 4×); Shift = 4×
    const accel = streak >= 5 ? 4 : streak >= 3 ? 3 : streak >= 1 ? 2 : 1;
    const mult = shift ? 4 : accel;
    const clamped = Math.sign(steps) * Math.min(Math.abs(steps) * mult, 16);
    const next = stepGrid(player.currentTime, clamped);
    player.seekSmooth(next);
  };

  return { scroll, stop };
}
