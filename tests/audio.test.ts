import { describe, expect, it } from 'vitest';
import { firstAtOrAfter, groupOf, planSfx } from '../src/audio/plan';
import { compileChart } from '../src/core/compile';
import { parseChart } from '../src/core/simai/parse';
import { buildScene } from '../src/render/scene';

describe('sfx plan', () => {
  it('maps groups by MajdataPlay prefix rule', () => {
    expect(groupOf('tap_ex')).toBe('ex');
    expect(groupOf('tap_perfect')).toBe('tap');
    expect(groupOf('touch_hanabi')).toBe('hanabi');
    expect(groupOf('touch_Hold_riser')).toBe('touch');
    expect(groupOf('answer_clock')).toBe('answer');
    expect(groupOf('break_tap')).toBe('break');
    expect(groupOf('slide_break_start')).toBe('slide');
  });

  it('plays a sample at most once per frame', () => {
    const p = planSfx([
      { t: 1, name: 'tap_perfect' },
      { t: 1, name: 'tap_perfect' },
      { t: 1.01, name: 'tap_perfect' },
      { t: 1.02, name: 'tap_perfect' },
      { t: 1, name: 'tap_ex' },
    ]);
    expect(p.map((e) => `${e.name}@${e.t}`)).toEqual(['tap_perfect@1', 'tap_ex@1', 'tap_perfect@1.02']);
  });

  it('merges overlapping touch-hold risers into one instance', () => {
    const p = planSfx([
      { t: 1, name: 'touch_Hold_riser', stop: 3 },
      { t: 2, name: 'touch_Hold_riser', stop: 4 },
      { t: 6, name: 'touch_Hold_riser', stop: 7 },
    ]);
    expect(p).toEqual([
      { t: 1, name: 'touch_Hold_riser', stop: 4 },
      { t: 6, name: 'touch_Hold_riser', stop: 7 },
    ]);
  });

  it('can mute answers or notes', () => {
    const ev = [{ t: 0, name: 'answer' }, { t: 0, name: 'tap_perfect' }];
    expect(planSfx(ev, { answer: false, notes: true }).map((e) => e.name)).toEqual(['tap_perfect']);
    expect(planSfx(ev, { answer: true, notes: false }).map((e) => e.name)).toEqual(['answer']);
  });

  it('binary searches', () => {
    const l = [{ t: 0 }, { t: 1 }, { t: 1 }, { t: 2 }];
    expect(firstAtOrAfter(l, 1)).toBe(1);
    expect(firstAtOrAfter(l, 1.5)).toBe(3);
    expect(firstAtOrAfter(l, 9)).toBe(4);
  });

  it('plays 4 count-in beats in the measure immediately before measure 1 regardless of first note time', () => {
    // 120 BPM => 0.5 s per beat; first note is in measure 3 (t = 4.0 s), count-in must still be at -2, -1.5, -1, -0.5 s
    const chart = compileChart(parseChart('(120){4}\n,,,,\n,,,,\n1,2,3,4,\nE').chart);
    const scene = buildScene(chart);
    const clocks = scene.sfx.filter((e) => e.name === 'answer_clock').map((e) => e.t);
    expect(clocks).toEqual([-2, -1.5, -1, -0.5]);
    expect(scene.firstClock).toBe(-2);
  });
});
