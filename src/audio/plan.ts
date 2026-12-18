import type { SfxEvent } from '../render/scene';
import { FRAME } from '../render/geom';

/** Volume group of a sample, by MajdataPlay's filename prefix rule (touch_stage_audio.md §6.1). */
export type SfxGroup = 'answer' | 'tap' | 'ex' | 'break' | 'slide' | 'touch' | 'hanabi';

export function groupOf(name: string): SfxGroup {
  if (name.startsWith('tap_ex')) return 'ex';
  if (name.startsWith('touch_hanabi')) return 'hanabi';
  if (name.startsWith('answer')) return 'answer';
  if (name.startsWith('break')) return 'break';
  if (name.startsWith('slide')) return 'slide';
  if (name.startsWith('tap')) return 'tap';
  return 'touch';
}

/**
 * Mix levels for the original maimai sounds, matched to web-mai-chart-x
 * (music 0.8, judgement sounds 0.4, guide 1.0, fireworks 0.6).
 */
export const DEFAULT_GROUP_VOLUME: Record<SfxGroup, number> = {
  answer: 1.25,
  tap: 0.5,
  ex: 0.5,
  break: 0.5,
  slide: 0.5,
  touch: 0.5,
  hanabi: 0.75,
};
export const GLOBAL_VOLUME = 0.8;
export const MUSIC_VOLUME = 1;

export interface PlannedSfx {
  t: number;
  name: string;
  stop?: number;
}

export interface PlanOptions {
  /** play the answer (guide) and count-in clicks */
  answer: boolean;
  /** play note judgement SFX */
  notes: boolean;
}

/**
 * Turns the scene's SFX list into what is actually played:
 *  - each sample at most once per 1/60 s window (MajdataPlay fires a sample once per frame),
 *  - one shared touch-hold riser: overlapping hold intervals are merged into one instance.
 */
export function planSfx(events: readonly SfxEvent[], o: PlanOptions = { answer: true, notes: true }): PlannedSfx[] {
  const out: PlannedSfx[] = [];
  const last = new Map<string, number>();
  const risers: [number, number][] = [];
  for (const e of events) {
    const isAnswer = groupOf(e.name) === 'answer';
    if (isAnswer ? !o.answer : !o.notes) continue;
    if (e.stop !== undefined) {
      risers.push([e.t, e.stop]);
      continue;
    }
    const prev = last.get(e.name);
    if (prev !== undefined && e.t - prev < FRAME - 1e-9) continue;
    last.set(e.name, e.t);
    out.push({ t: e.t, name: e.name });
  }
  risers.sort((a, b) => a[0] - b[0]);
  let cur: [number, number] | null = null;
  for (const r of risers) {
    if (cur && r[0] <= cur[1] + FRAME) cur[1] = Math.max(cur[1], r[1]);
    else {
      if (cur) out.push({ t: cur[0], name: 'touch_Hold_riser', stop: cur[1] });
      cur = [r[0], r[1]];
    }
  }
  if (cur) out.push({ t: cur[0], name: 'touch_Hold_riser', stop: cur[1] });
  out.sort((a, b) => a.t - b.t);
  return out;
}

/** Index of the first event with t >= time (binary search). */
export function firstAtOrAfter(list: readonly { t: number }[], time: number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (list[m].t < time) lo = m + 1;
    else hi = m;
  }
  return lo;
}

export const SFX_NAMES = [
  'answer', 'answer_clock', 'answer_mine', 'break', 'break_slide', 'break_tap', 'slide',
  'slide_break_slide', 'slide_break_start', 'tap_ex', 'tap_good', 'tap_great', 'tap_miss',
  'tap_perfect', 'touch', 'touch_Hold_riser', 'touch_hanabi',
] as const;
