import { toNum } from './frac';
import type { Chart, Note, NoteGroup, SlidePath } from './model';
import { buildSlide, type SlideMeta } from './slide/geometry';
import { durSeconds, TimingMap } from './timing';

/**
 * Runtime notes: what the renderer, audio and judge consume.
 * Times are chart seconds (audio time = chart time + &first).
 */
interface PBase {
  /** stable id: `${groupId}:${index}` (+ `:p${path}` for slides) */
  id: string;
  groupId: number;
  /** index of the note inside its group */
  index: number;
  time: number;
  each: boolean;
  break: boolean;
  ex: boolean;
  mine: boolean;
  /** HS multiplier in effect at the note time */
  hs: number;
}
export interface PTap extends PBase {
  type: 'tap';
  key: number;
  /** drawn as a star (slide head or `$`) */
  star: boolean;
  /** star with two or more slides from the same head */
  double: boolean;
  /** star rotates even without a slide (`$$`) or because a slide follows */
  rotate: boolean;
  /** rotation speed in degrees/second, negative = clockwise (MajdataPlay convention) */
  rotateSpeed: number;
  /** star head of a slide, hit sound = tap */
  slideHead: boolean;
}
export interface PHold extends PBase {
  type: 'hold';
  key: number;
  dur: number;
}
export interface PTouch extends PBase {
  type: 'touch';
  sensor: string;
  firework: boolean;
  /** count of touch notes on the same sensor at this time (multi-touch border) */
  stack: number;
}
export interface PTouchHold extends PBase {
  type: 'touchHold';
  sensor: string;
  firework: boolean;
  dur: number;
}
export interface PSlide extends PBase {
  type: 'slide';
  key: number;
  /** time the star starts moving */
  start: number;
  /** move duration in seconds */
  dur: number;
  head: 'star' | 'tap' | 'none' | 'sudden';
  /** simai segments, e.g. ["1-4","4q7"] */
  segments: string[];
  wifi: boolean;
  /** end key */
  end: number;
  geom: SlideMeta | null;
}
export type PNote = PTap | PHold | PTouch | PTouchHold | PSlide;

export interface CompiledChart {
  notes: PNote[];
  timing: TimingMap;
  /** chart seconds of the last judged moment */
  endTime: number;
  totals: { tap: number; hold: number; slide: number; touch: number; break: number; all: number };
  problems: { groupId: number; message: string }[];
}

export function segmentStrings(key: number, path: SlidePath): string[] {
  const out: string[] = [];
  let from = key;
  for (const seg of path.segments) {
    if (seg.shape === 'code') {
      out.push(`${from}${seg.code ?? ''}`);
      const last = (seg.code ?? '').match(/(\d)\s*$/);
      if (last) from = +last[1];
      continue;
    }
    out.push(`${from}${seg.shape}${seg.keys.join('')}`);
    from = seg.keys[seg.keys.length - 1];
  }
  return out;
}

const geomCache = new Map<string, SlideMeta | Error>();
export function slideGeom(segments: string[]): SlideMeta {
  const k = segments.join('|');
  let g = geomCache.get(k);
  if (!g) {
    try {
      g = buildSlide(segments, 'Classic');
    } catch (e) {
      g = e instanceof Error ? e : new Error(String(e));
    }
    geomCache.set(k, g);
  }
  if (g instanceof Error) throw g;
  return g;
}

/** Arrow count used for the star rotation speed (MajdataPlay NoteLoader.UpdateStarRotateSpeed). */
function rotateSpeedFor(s: PSlide | undefined): number {
  if (!s) return -440;
  const arrows = s.wifi ? 20 : (s.geom?.shownArrows.length ?? 10) + 1;
  const speed = (arrows * 0.47) / (Math.max(s.dur, 0.001) * 1000);
  return Math.max((-68.54838709677419 * speed) / 0.0034803742562305, -1080);
}

export function compileChart(chart: Chart): CompiledChart {
  const timing = new TimingMap(chart);
  const notes: PNote[] = [];
  const problems: CompiledChart['problems'] = [];
  for (const g of chart.groups) compileGroup(g, timing, notes, problems);
  notes.sort((a, b) => a.time - b.time || a.groupId - b.groupId || a.index - b.index);

  // multi-touch stacks
  const touchKey = new Map<string, PTouch[]>();
  for (const n of notes) {
    if (n.type !== 'touch') continue;
    const k = `${n.sensor}@${n.time.toFixed(4)}`;
    const arr = touchKey.get(k) ?? [];
    arr.push(n);
    touchKey.set(k, arr);
  }
  for (const arr of touchKey.values()) for (const n of arr) n.stack = arr.length;

  let endTime = 0;
  const totals = { tap: 0, hold: 0, slide: 0, touch: 0, break: 0, all: 0 };
  for (const n of notes) {
    const e =
      n.type === 'hold' || n.type === 'touchHold' ? n.time + n.dur : n.type === 'slide' ? n.start + n.dur : n.time;
    endTime = Math.max(endTime, e);
    if (n.mine) continue;
    totals.all++;
    if (n.break) totals.break++;
    if (n.type === 'tap') totals.tap++;
    else if (n.type === 'hold') totals.hold++;
    else if (n.type === 'slide') totals.slide++;
    else totals.touch++;
  }
  if (chart.end) endTime = Math.max(endTime, timing.timeAt(chart.end));
  return { notes, timing, endTime, totals, problems };
}

function compileGroup(g: NoteGroup, timing: TimingMap, out: PNote[], problems: CompiledChart['problems']) {
  const time = timing.timeAt(g.pos);
  const bpm = timing.bpmAt(toNum(g.pos));
  const hs = timing.hsAt(time);
  const slideCount = g.notes.reduce((s, n) => s + (n.kind === 'slide' ? n.paths.length : 0), 0);
  const otherCount = g.notes.reduce(
    (s, n) => s + (n.kind === 'slide' ? (n.head === 'none' || n.head === 'sudden' || n.headMine ? 0 : 1) : n.mine ? 0 : 1),
    0,
  );
  const each = otherCount > 1;
  g.notes.forEach((n: Note, index) => {
    const base = { groupId: g.id, index, time, hs, each, ex: false, break: false, mine: false };
    const id = `${g.id}:${index}`;
    switch (n.kind) {
      case 'tap':
        out.push({
          ...base, id, type: 'tap', key: n.key, break: n.break, ex: n.ex, mine: n.mine,
          star: n.star > 0, double: false, rotate: n.star > 1, rotateSpeed: -440, slideHead: false,
        });
        break;
      case 'hold':
        out.push({ ...base, id, type: 'hold', key: n.key, break: n.break, ex: n.ex, mine: n.mine, dur: durSeconds(n.dur, bpm) });
        break;
      case 'touch':
        out.push({ ...base, id, type: 'touch', sensor: n.sensor, firework: n.firework, break: n.break, ex: n.ex, mine: n.mine, stack: 1 });
        break;
      case 'touchHold':
        out.push({
          ...base, id, type: 'touchHold', sensor: n.sensor, firework: n.firework, break: n.break, ex: n.ex, mine: n.mine,
          dur: durSeconds(n.dur, bpm),
        });
        break;
      case 'slide': {
        const slides: PSlide[] = [];
        n.paths.forEach((p, pi) => {
          const segs = segmentStrings(n.key, p);
          const wifi = p.segments.some((s) => s.shape === 'w');
          let geom: SlideMeta | null = null;
          if (!wifi) {
            try {
              geom = slideGeom(segs);
            } catch (e) {
              problems.push({ groupId: g.id, message: `Slide ${segs.join('')}: ${(e as Error).message}` });
              return;
            }
          } else if (p.segments.length > 1) {
            problems.push({ groupId: g.id, message: 'Wifi slides cannot be chained' });
            return;
          }
          // wait: first custom BPM or explicit wait, else one beat
          let wait = 60 / bpm;
          for (const s of p.segments) {
            if (s.dur?.wait !== undefined) {
              wait = s.dur.wait;
              break;
            }
            if (s.dur?.bpm !== undefined) {
              wait = 60 / s.dur.bpm;
              break;
            }
          }
          let dur = 0;
          for (const s of p.segments) dur += durSeconds(s.dur, bpm);
          const lastSeg = p.segments[p.segments.length - 1];
          const end = lastSeg.shape === 'code' ? +(lastSeg.code ?? '').slice(-1) : lastSeg.keys[lastSeg.keys.length - 1];
          slides.push({
            ...base, id: `${id}:p${pi}`, type: 'slide', key: n.key, each: slideCount > 1, break: p.break, ex: false, mine: p.mine,
            start: time + wait, dur, head: n.head, segments: segs, wifi, end, geom,
          });
        });
        if (n.head === 'star' || n.head === 'tap') {
          const realSlides = slides.filter((s) => !s.mine);
          out.push({
            ...base, id, type: 'tap', key: n.key, break: n.headBreak, ex: n.headEx, mine: n.headMine,
            star: n.head === 'star' || n.headStar > 0, double: n.head === 'star' && realSlides.length > 1,
            rotate: n.head === 'star', rotateSpeed: rotateSpeedFor(slides[0]), slideHead: true,
          });
        }
        out.push(...slides);
        break;
      }
    }
  });
}
