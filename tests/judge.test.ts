import { describe, expect, it } from 'vitest';
import { compileChart } from '../src/core/compile';
import { parseChart } from '../src/core/simai/parse';
import { PlaySession, rankFor } from '../src/play/judge';

function makeSession(simai: string) {
  const { chart } = parseChart(simai);
  const compiled = compileChart(chart);
  const sfx: string[] = [];
  const session = new PlaySession(compiled, { onSfx: (n) => sfx.push(n) });
  return { compiled, session, sfx };
}

describe('PlaySession judgement & scoring', () => {
  it('grades critical perfect taps and break 101.0000% AP+', () => {
    const { compiled, session, sfx } = makeSession('(120){4}1,2b,3x,4,E');
    for (const n of compiled.notes) {
      if (n.type === 'tap') {
        // hit 3x slightly off (still within Good) to verify EX upgrades to Critical Perfect
        const offset = n.ex ? 0.08 : 0;
        session.pressKey(n.key, n.time + offset);
        session.releaseKey(n.key);
      }
    }
    session.update(10);
    const st = session.stats();
    expect(st.counts.cPerfect).toBe(4);
    expect(st.counts.miss).toBe(0);
    expect(st.achievement).toBeCloseTo(101, 4);
    expect(st.rank).toBe('SSS+');
    expect(st.clearBadge).toBe('AP+');
    expect(st.combo).toBe(4);
    expect(sfx).toContain('tap_perfect');
    expect(sfx).toContain('break_tap');
    expect(sfx).toContain('tap_ex');
  });

  it('tracks Great/Good/Miss, fast/late, and combo breaks', () => {
    const { compiled, session } = makeSession('(120){4}1,2,3,4,E');
    const [n1, n2, n3] = compiled.notes;
    if (n1.type === 'tap') session.pressKey(n1.key, n1.time - 0.06); // ~3.6f fast -> Great
    if (n2.type === 'tap') session.pressKey(n2.key, n2.time + 0.13); // ~7.8f late -> Good
    // n3 missed, n4 hit perfect
    const n4 = compiled.notes[3];
    session.update(n3.time + 0.2);
    if (n4.type === 'tap') session.pressKey(n4.key, n4.time);
    session.update(10);
    const st = session.stats();
    expect(st.counts.great).toBe(1);
    expect(st.counts.good).toBe(1);
    expect(st.counts.miss).toBe(1);
    expect(st.counts.cPerfect).toBe(1);
    expect(st.fast).toBe(1);
    expect(st.late).toBe(1);
    expect(st.combo).toBe(1);
    expect(st.maxCombo).toBe(2);
    expect(st.clearBadge).toBeNull();
  });

  it('judges holds and touch notes', () => {
    const { compiled, session } = makeSession('(120){4}1h[4:2],,C,E');
    const hold = compiled.notes.find((n) => n.type === 'hold')!;
    const touch = compiled.notes.find((n) => n.type === 'touch')!;
    if (hold.type === 'hold') {
      session.pressKey(hold.key, hold.time);
      session.update(hold.time + hold.dur / 2);
      session.update(hold.time + hold.dur + 0.01);
      session.releaseKey(hold.key);
    }
    if (touch.type === 'touch') {
      session.activateSensor('C', touch.time);
    }
    session.update(10);
    const st = session.stats();
    expect(st.counts.cPerfect).toBe(2);
    expect(st.achievement).toBeCloseTo(100, 4);
    expect(st.clearBadge).toBe('AP+');
  });

  it('tracks slide sensor progression and completes slide', () => {
    const { compiled, session } = makeSession('(120){4}1-5[4:2],,,E');
    const head = compiled.notes.find((n) => n.type === 'tap')!;
    const slide = compiled.notes.find((n) => n.type === 'slide')!;
    if (head.type === 'tap') {
      session.pressKey(head.key, head.time);
      session.releaseKey(head.key);
    }
    if (slide.type === 'slide' && slide.geom) {
      const areas = slide.geom.judgeAreas;
      const slideConst = slide.geom.constModern;
      const judgeT = slide.start + slide.dur * (1 - slideConst);
      areas.forEach((a, idx) => {
        const t = slide.start + ((judgeT - slide.start) * (idx + 1)) / areas.length;
        session.setActiveSensors(new Set([a.areas[0]]), t);
      });
    }
    session.update(10);
    const st = session.stats();
    expect(st.counts.miss).toBe(0);
    expect(st.judged).toBe(2);
    expect(st.achievement).toBeCloseTo(100, 4);
  });

  it('supports skipBefore for mid-chart test play and rank thresholds', () => {
    const { compiled, session } = makeSession('(120){4}1,2,3,4,E');
    const n3 = compiled.notes[2];
    const n4 = compiled.notes[3];
    session.skipBefore(n3.time);
    if (n3.type === 'tap') session.pressKey(n3.key, n3.time);
    if (n4.type === 'tap') session.pressKey(n4.key, n4.time);
    session.update(10);
    const st = session.stats();
    expect(st.total).toBe(2);
    expect(st.achievement).toBeCloseTo(100, 4);
    expect(rankFor(100.5)).toBe('SSS+');
    expect(rankFor(97)).toBe('S');
    expect(rankFor(40)).toBe('D');
  });
});
