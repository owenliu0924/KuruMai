import type { CompiledChart, PNote, PSlide, PTap, PHold, PTouch, PTouchHold } from '../core/compile';
import { FRAME, keyPos, keyRot, noteSpeedFor, outwardRot, RING, sensorKey, sensorPos, touchTimes } from './geom';

export interface SceneOptions {
  /** user tap speed, MajdataPlay default 7.5 */
  tapSpeed: number;
  /** user touch speed, default 7.5 */
  touchSpeed: number;
  /** count-in clicks (&clock_count), default 4 */
  clockCount: number;
}

export const defaultSceneOptions: SceneOptions = { tapSpeed: 7.5, touchSpeed: 7.5, clockCount: 4 };

export type HitKind = 'perfect' | 'break' | 'great' | 'good';
export type TouchGrade = 'perfect' | 'great' | 'good';

export interface HitFx {
  type: 'hit';
  t: number;
  end: number;
  slot: string;
  x: number;
  y: number;
  /** Unity deg of the effect root */
  rot: number;
  kind: HitKind;
}
export interface TouchFx {
  type: 'touch';
  t: number;
  end: number;
  slot: string;
  x: number;
  y: number;
  rot: number;
  grade: TouchGrade;
}
export interface TextFx {
  type: 'text';
  t: number;
  end: number;
  slot: string;
  x: number;
  y: number;
  rot: number;
  sprite: string;
  shine: boolean;
}
export interface GlowFx {
  type: 'glow';
  t: number;
  end: number;
  slot: string;
  x: number;
  y: number;
  /** tint 0..1 */
  color: [number, number, number];
}
export interface FireworkFx {
  type: 'firework';
  t: number;
  end: number;
  slot: string;
  x: number;
  y: number;
}
export type Fx = HitFx | TouchFx | TextFx | GlowFx | FireworkFx;

export interface EachLine {
  time: number;
  /** HS-scaled speed of the bound note */
  speed: number;
  start: number;
  diff: number;
  /** bound note is a hold (distance clamped to the ring) */
  hold: boolean;
}

export interface SfxEvent {
  t: number;
  name: string;
  /** stop time for looping/long sounds (touch hold riser) */
  stop?: number;
}

/** One entry per touch / touch-hold: when it is registered on its sensor's border queue. */
interface BorderEntry {
  from: number;
  to: number;
  note: PTouch | PTouchHold;
}

export interface Scene {
  chart: CompiledChart;
  opts: SceneOptions;
  noteSpeed: number;
  touch: ReturnType<typeof touchTimes>;
  /** notes in chart order with their visible window */
  items: { note: PNote; from: number; to: number; order: number }[];
  eachLines: EachLine[];
  fx: Fx[];
  /** times when combo increases (sorted) */
  comboTimes: number[];
  /** DX achievement (0–101) reached at each of comboTimes, autoplay (all critical perfect) */
  achievement: number[];
  borders: Map<string, BorderEntry[]>;
  sfx: SfxEvent[];
  /** earliest count-in click (chart time, may be negative) */
  firstClock: number;
  /** chart time where playback should start (lead-in) */
  startTime: number;
}

const PERFECT_GLOW: [number, number, number] = [1, 227 / 255, 0];
const TEXT_LIFE = 21 * FRAME;

/** Visible lead of a tap/hold head before its time. */
export const tapLead = (speed: number) => 7.348585 / speed;
/** Slide arrow fade-in lead. */
export const slideLead = (speed: number) => 3.926913 / speed;

export function slideTimes(s: PSlide, noteSpeed: number) {
  const speed = Math.abs(noteSpeed * (s.hs || 1));
  const fadeIn = s.time - slideLead(speed);
  return { fadeIn, arrive: s.start + s.dur };
}

export function buildScene(chart: CompiledChart, options: Partial<SceneOptions> = {}): Scene {
  const opts = { ...defaultSceneOptions, ...options };
  const noteSpeed = noteSpeedFor(opts.tapSpeed);
  const touch = touchTimes(opts.touchSpeed);
  const items: Scene['items'] = [];
  const fx: Fx[] = [];
  const comboTimes: number[] = [];
  // DX score weights: tap/touch 1, hold 2, slide 3, break 5, plus a 1% bonus shared by the breaks
  const judged: { t: number; w: number; brk: boolean }[] = [];
  const judge = (t: number, w: number, brk: boolean) => {
    comboTimes.push(t);
    judged.push({ t, w: brk ? 5 : w, brk });
  };
  const borders = new Map<string, BorderEntry[]>();
  const sfx: SfxEvent[] = [];
  const J = (t: number) => t - FRAME; // autoplay judges one frame early

  chart.notes.forEach((n, order) => {
    const speed = Math.abs(noteSpeed * (n.hs || 1));
    switch (n.type) {
      case 'tap': {
        items.push({ note: n, from: n.time - tapLead(speed), to: J(n.time), order });
        if (n.mine) break;
        tapFx(fx, n, J(n.time), n.break);
        judge(J(n.time), 1, n.break);
        tapSfx(sfx, J(n.time), n);
        break;
      }
      case 'hold': {
        const end = n.time + n.dur;
        items.push({ note: n, from: n.time - tapLead(speed), to: Math.max(end, J(n.time)), order });
        if (n.mine) break;
        const [x, y] = keyPos(n.key, RING);
        if (end > J(n.time)) fx.push({ type: 'glow', t: J(n.time), end, slot: `g${n.key}`, x, y, color: PERFECT_GLOW });
        tapFx(fx, n, Math.max(end, J(n.time)), n.break);
        judge(Math.max(end, J(n.time)), 2, n.break);
        tapSfx(sfx, J(n.time), n);
        break;
      }
      case 'slide': {
        if (n.wifi || n.geom) {
          const { fadeIn, arrive } = slideTimes(n, noteSpeed);
          items.push({ note: n, from: Math.min(fadeIn, n.time), to: arrive + 0.5, order });
        }
        if (n.mine) break;
        judge(n.start + n.dur, 3, n.break);
        if (n.break) {
          sfx.push({ t: n.start, name: 'slide_break_start' });
          sfx.push({ t: n.start + n.dur, name: 'slide_break_slide' }, { t: n.start + n.dur, name: 'break_slide' });
        } else sfx.push({ t: n.start, name: 'slide' });
        break;
      }
      case 'touch': {
        const sp = Math.abs(opts.touchSpeed * (n.hs || 1));
        const tt = touchTimes(sp);
        const from = n.time - tt.whole;
        items.push({ note: n, from, to: J(n.time), order });
        addBorder(borders, n, from, J(n.time));
        if (n.mine) break;
        const [x, y] = sensorPos(n.sensor);
        const rot = outwardRot(n.sensor);
        const slot = `s${sensorKey(n.sensor)}`;
        fx.push({ type: 'touch', t: J(n.time), end: J(n.time) + 20 * FRAME, slot, x, y, rot, grade: 'perfect' });
        fx.push(touchText(n, J(n.time), 0.66, 'perfect'));
        if (n.firework) fx.push({ type: 'firework', t: J(n.time), end: J(n.time) + 1.5, slot: 'fw', x, y });
        judge(J(n.time), 1, n.break);
        if (n.break) sfx.push({ t: J(n.time), name: 'break_tap' }, { t: J(n.time), name: 'break' });
        else sfx.push({ t: J(n.time), name: 'touch' });
        if (n.firework) sfx.push({ t: J(n.time), name: 'touch_hanabi' });
        break;
      }
      case 'touchHold': {
        const sp = Math.abs(opts.touchSpeed * (n.hs || 1));
        const tt = touchTimes(sp);
        const from = n.time - tt.whole;
        const end = Math.max(n.time + n.dur, J(n.time));
        items.push({ note: n, from, to: end, order });
        addBorder(borders, n, from, end);
        if (n.mine) break;
        const [x, y] = sensorPos(n.sensor);
        const rot = outwardRot(n.sensor);
        const slot = `s${sensorKey(n.sensor)}`;
        if (end > J(n.time)) fx.push({ type: 'glow', t: J(n.time), end, slot: `g${slot}`, x, y, color: PERFECT_GLOW });
        fx.push({ type: 'hit', t: end, end: end + 48 * FRAME, slot, x, y, rot, kind: n.break ? 'break' : 'perfect' });
        fx.push(touchText(n, end, 1.0, 'perfect'));
        if (n.firework) fx.push({ type: 'firework', t: end, end: end + 1.5, slot: 'fw', x, y });
        judge(end, 2, n.break);
        if (n.break) sfx.push({ t: J(n.time), name: 'break_tap' }, { t: J(n.time), name: 'break' });
        else sfx.push({ t: J(n.time), name: 'tap_perfect' });
        if (end > J(n.time) + FRAME) sfx.push({ t: J(n.time), name: 'touch_Hold_riser', stop: end });
        sfx.push({ t: end, name: 'tap_perfect' });
        if (n.firework) sfx.push({ t: end, name: 'touch_hanabi' });
        break;
      }
    }
  });

  // each lines: consecutive non-mine taps/holds/star heads of one timing point
  const eachLines: EachLine[] = [];
  let i = 0;
  const notes = chart.notes;
  while (i < notes.length) {
    let j = i;
    while (j < notes.length && notes[j].groupId === notes[i].groupId) j++;
    const heads = notes
      .slice(i, j)
      .filter((n): n is PTap | PHold => (n.type === 'tap' || n.type === 'hold') && !n.mine && n.each)
      .sort((a, b) => a.index - b.index);
    for (let k = 0; k + 1 < heads.length; k++) {
      let a = heads[k].key;
      let b = heads[k + 1].key;
      if (a === b) continue;
      let diff = (((b - a) % 8) + 8) % 8;
      if (diff > 4) {
        [a, b] = [b, a];
        diff = (((b - a) % 8) + 8) % 8;
      }
      const bound = heads[k].type === 'tap' ? heads[k] : heads[k + 1].type === 'tap' ? heads[k + 1] : heads[k];
      eachLines.push({
        time: bound.time,
        speed: Math.abs(noteSpeed * (bound.hs || 1)),
        start: a,
        diff,
        hold: bound.type === 'hold',
      });
    }
    i = j;
  }

  // an effect restarts when the same slot fires again
  fx.sort((a, b) => a.t - b.t);
  const lastBySlot = new Map<string, Fx>();
  for (const e of fx) {
    const key = `${e.type === 'text' ? 'x' : e.type}:${e.slot}`;
    const prev = lastBySlot.get(key);
    if (prev && prev.end > e.t && prev.type !== 'glow') prev.end = e.t;
    lastBySlot.set(key, e);
  }
  comboTimes.sort((a, b) => a - b);
  judged.sort((a, b) => a.t - b.t);
  const totalW = judged.reduce((a, j) => a + j.w, 0) || 1;
  const breaks = judged.filter((j) => j.brk).length;
  const achievement: number[] = [];
  let w = 0;
  let b = 0;
  for (const j of judged) {
    w += j.w;
    if (j.brk) b++;
    achievement.push((w / totalW) * 100 + (breaks ? b / breaks : 0));
  }

  // answer clicks and count-in (MajdataPlay NoteAudioManager)
  const first = chart.timing.segs[0];
  const interval = 60 / (first?.bpm || 120);
  const answerRaw = new Map<number, boolean>();
  for (const n of chart.notes) {
    if (n.type === 'slide') continue;
    const k = Math.round(n.time * 1e6) / 1e6;
    if (!n.mine) answerRaw.set(k, true);
    if ((n.type === 'hold' || n.type === 'touchHold') && n.dur >= FRAME && !n.mine)
      answerRaw.set(Math.round((n.time + n.dur) * 1e6) / 1e6, true);
  }
  const answers = [...answerRaw.keys()].sort((a, b) => a - b);
  const merged: number[] = [];
  for (const t of answers) if (!merged.length || t - merged[merged.length - 1] >= FRAME) merged.push(t);
  // Count-in: play clockCount beats (1 measure at opening BPM) right before measure 1 (t = 0).
  let firstClock = 0;
  for (let c = 0; c < opts.clockCount; c++) {
    const t = -(c + 1) * interval;
    firstClock = Math.min(firstClock, t);
    sfx.push({ t, name: 'answer_clock' });
  }
  for (const t of merged) sfx.push({ t: t - FRAME, name: 'answer' });
  sfx.sort((a, b) => a.t - b.t);

  const firstAppear = items.reduce((m, it) => Math.min(m, it.from), Infinity);
  let startTime = Math.min(firstClock, -0.25) - 1;
  if (isFinite(firstAppear)) startTime = Math.min(startTime, firstAppear - 1);
  startTime = Math.max(startTime, Math.min(-6, firstClock - 0.5));

  return {
    chart, opts, noteSpeed, touch, items, eachLines, fx, comboTimes, achievement, borders, sfx, firstClock, startTime,
  };
}

function addBorder(m: Map<string, BorderEntry[]>, note: PTouch | PTouchHold, from: number, to: number) {
  const k = sensorKey(note.sensor);
  let arr = m.get(k);
  if (!arr) m.set(k, (arr = []));
  arr.push({ from, to, note });
}

function tapFx(fx: Fx[], n: PTap | PHold, t: number, isBreak: boolean) {
  const [x, y] = keyPos(n.key, RING);
  const rot = keyRot(n.key);
  const slot = `k${n.key}`;
  fx.push({ type: 'hit', t, end: t + 48 * FRAME, slot, x, y, rot, kind: isBreak ? 'break' : 'perfect' });
  const [tx, ty] = keyPos(n.key, 3.8);
  fx.push({
    type: 'text', t, end: t + TEXT_LIFE, slot, x: tx, y: ty, rot,
    sprite: isBreak ? 'judge_text_cPerfect_break' : 'judge_text_cPerfect', shine: isBreak,
  });
}

function touchText(n: PTouch | PTouchHold, t: number, inward: number, _grade: TouchGrade): TextFx {
  const [sx, sy] = sensorPos(n.sensor);
  const rot = outwardRot(n.sensor);
  const len = Math.hypot(sx, sy);
  let x: number, y: number;
  if (len < 1e-6) {
    x = 0;
    y = -inward;
  } else {
    x = (sx / len) * (len - inward);
    y = (sy / len) * (len - inward);
  }
  return {
    type: 'text', t, end: t + TEXT_LIFE, slot: `s${sensorKey(n.sensor)}`, x, y, rot,
    sprite: n.break ? 'judge_text_cPerfect_break' : 'judge_text_cPerfect', shine: n.break,
  };
}

function tapSfx(sfx: SfxEvent[], t: number, n: PTap | PHold) {
  if (n.break) sfx.push({ t, name: 'break_tap' }, { t, name: 'break' });
  else if (n.ex) sfx.push({ t, name: 'tap_ex' });
  else sfx.push({ t, name: 'tap_perfect' });
}

/** Combo at time t (number of judged notes). */
export function comboAt(scene: Scene, t: number): number {
  const a = scene.comboTimes;
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (a[m] <= t) lo = m + 1;
    else hi = m;
  }
  return lo;
}

/** DX achievement (0–101) reached by time t in autoplay. */
export function achievementAt(scene: Scene, t: number): number {
  const i = comboAt(scene, t);
  return i > 0 ? scene.achievement[i - 1] : 0;
}

/** Highest DX achievement of the chart (101 unless it has no breaks). */
export function maxAchievement(scene: Scene): number {
  return scene.achievement.length ? scene.achievement[scene.achievement.length - 1] : 0;
}
