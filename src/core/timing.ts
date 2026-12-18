import { cmp, toNum, type Frac } from './frac';
import type { Chart, Dur } from './model';

interface BpmSeg {
  pos: number; // measures
  time: number; // seconds (chart time, without &first)
  bpm: number;
}

/** Converts positions (measures) to chart seconds and back. */
export class TimingMap {
  readonly segs: BpmSeg[];
  readonly hs: { time: number; value: number }[];
  readonly sv: { time: number; value: number }[];

  constructor(chart: Chart, fallbackBpm = 120) {
    const bpms = chart.events.filter((e) => e.kind === 'bpm').sort((a, b) => cmp(a.pos, b.pos));
    const segs: BpmSeg[] = [];
    let time = 0;
    let last: BpmSeg = { pos: 0, time: 0, bpm: bpms.length ? bpms[0].value : fallbackBpm };
    segs.push(last);
    for (const e of bpms) {
      const p = toNum(e.pos);
      time = last.time + ((p - last.pos) * 240) / last.bpm;
      if (p === last.pos) {
        last.bpm = e.value;
        continue;
      }
      last = { pos: p, time, bpm: e.value };
      segs.push(last);
    }
    this.segs = segs;
    const ev = (kind: 'hs' | 'sv') =>
      chart.events
        .filter((e) => e.kind === kind)
        .map((e) => ({ time: this.timeAt(e.pos), value: e.value }))
        .sort((a, b) => a.time - b.time);
    this.hs = ev('hs');
    this.sv = ev('sv');
  }

  private segAtPos(p: number): BpmSeg {
    const s = this.segs;
    let lo = 0;
    let hi = s.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (s[mid].pos <= p) lo = mid;
      else hi = mid - 1;
    }
    return s[lo];
  }
  private segAtTime(t: number): BpmSeg {
    const s = this.segs;
    let lo = 0;
    let hi = s.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (s[mid].time <= t) lo = mid;
      else hi = mid - 1;
    }
    return s[lo];
  }

  timeAt(pos: Frac | number): number {
    const p = typeof pos === 'number' ? pos : toNum(pos);
    const s = this.segAtPos(p);
    return s.time + ((p - s.pos) * 240) / s.bpm;
  }
  posAt(time: number): number {
    const s = this.segAtTime(time);
    return s.pos + ((time - s.time) * s.bpm) / 240;
  }
  bpmAt(pos: Frac | number): number {
    return this.segAtPos(typeof pos === 'number' ? pos : toNum(pos)).bpm;
  }
  bpmAtTime(t: number): number {
    return this.segAtTime(t).bpm;
  }
  hsAt(t: number): number {
    let v = 1;
    for (const e of this.hs) {
      if (e.time > t + 1e-9) break;
      v = e.value;
    }
    return v;
  }
}

/** Length in seconds of a hold/slide duration written at a point with BPM `bpm`. */
export function durSeconds(d: Dur | undefined, bpm: number): number {
  if (!d) return 0;
  if (d.sec !== undefined) return d.sec;
  if (d.div === undefined || !d.div) return 0;
  return ((240 / (d.bpm ?? bpm)) * (d.num ?? 0)) / d.div;
}
