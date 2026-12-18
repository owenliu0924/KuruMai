import type { CompiledChart, PHold, PNote, PSlide, PTap, PTouch, PTouchHold } from '../core/compile';
import { FRAME, keyPos, keyRot, outwardRot, RING, sensorKey, sensorPos } from '../render/geom';
import type { Fx, HitKind, TouchGrade } from '../render/scene';

export type PlayMode = 'auto' | 'play';
export type JudgeGrade = 'cPerfect' | 'perfect' | 'great' | 'good' | 'miss';
export type FastLate = 'fast' | 'late' | 'none';
export type SlideOkGrade = 'just' | 'fast' | 'late' | 'toofast' | 'miss';

export interface JudgeResult {
  noteId: string;
  noteType: 'tap' | 'hold' | 'slide' | 'touch' | 'touchHold';
  isBreak: boolean;
  grade: JudgeGrade;
  fastLate: FastLate;
  /** seconds: negative = fast, positive = late */
  diff: number;
  breakScore?: number;
  time: number;
}

export interface GradeCounts {
  cPerfect: number;
  perfect: number;
  great: number;
  good: number;
  miss: number;
}

export interface PlayStats {
  achievement: number;
  achievementDown: number;
  maxAchievement: number;
  dxScore: number;
  maxDxScore: number;
  combo: number;
  maxCombo: number;
  fast: number;
  late: number;
  total: number;
  judged: number;
  counts: GradeCounts;
  byType: Record<'tap' | 'hold' | 'slide' | 'touch' | 'break', GradeCounts>;
  rank: string;
  clearBadge: 'AP+' | 'AP' | 'FC+' | 'FC' | null;
  finished: boolean;
}

export interface LiveSlideOk {
  note: PSlide;
  t: number;
  grade: SlideOkGrade;
}

/** Snapshot passed to renderFrame() when playing manually. */
export interface LiveState {
  judgedNotes: ReadonlySet<string>;
  heldNotes: ReadonlySet<string>;
  missedHolds: ReadonlySet<string>;
  slideProgress: ReadonlyMap<string, number>;
  fx: readonly Fx[];
  slideOks: readonly LiveSlideOk[];
  combo: number;
  achievement: number;
  achievementDown: number;
  pressedKeys: ReadonlySet<number>;
  pressedSensors: ReadonlySet<string>;
}

const TEXT_LIFE = 21 * FRAME;
const PERFECT_GLOW: [number, number, number] = [1, 227 / 255, 0];
const GREAT_GLOW: [number, number, number] = [1, 0.7, 0.94];
const GOOD_GLOW: [number, number, number] = [0.56, 1, 0.59];

// Judgement windows in seconds (MajdataPlay 60fps frame windows)
const TAP_CP = 1 * FRAME;
const TAP_P2 = 2 * FRAME;
const TAP_P3 = 3 * FRAME;
const TAP_GR1 = 4 * FRAME;
const TAP_GR2 = 5 * FRAME;
const TAP_GR3 = 6 * FRAME;
const TAP_GOOD = 9 * FRAME;

const TOUCH_P1 = 9 * FRAME;
const TOUCH_P2 = 10.5 * FRAME;
const TOUCH_P3 = 12 * FRAME;
const TOUCH_GR1 = 13 * FRAME;
const TOUCH_GR2 = 14 * FRAME;
const TOUCH_GR3 = 15 * FRAME;
const TOUCH_GOOD = 18 * FRAME;

const SLIDE_GOOD = 36 * FRAME;

const emptyCounts = (): GradeCounts => ({ cPerfect: 0, perfect: 0, great: 0, good: 0, miss: 0 });

export function rankFor(achievement: number): string {
  if (achievement >= 100.5) return 'SSS+';
  if (achievement >= 100) return 'SSS';
  if (achievement >= 99.5) return 'SS+';
  if (achievement >= 99) return 'SS';
  if (achievement >= 98) return 'S+';
  if (achievement >= 97) return 'S';
  if (achievement >= 94) return 'AAA';
  if (achievement >= 90) return 'AA';
  if (achievement >= 80) return 'A';
  if (achievement >= 75) return 'BBB';
  if (achievement >= 70) return 'BB';
  if (achievement >= 60) return 'B';
  if (achievement >= 50) return 'C';
  return 'D';
}

interface InternalGrade {
  grade: JudgeGrade;
  fastLate: FastLate;
  /** 0..1 multiplier of base score */
  baseMult: number;
  /** 0..100 break bonus (out of 100) */
  breakBonus: number;
  /** break display score: 2600, 2550, 2500, 2000, 1500, 1250, 1000, 0 */
  breakScore: number;
  dxPoints: number;
}

function gradeTap(diff: number, ex: boolean): InternalGrade | null {
  const a = Math.abs(diff);
  if (a > TAP_GOOD) return null;
  const fl: FastLate = a <= TAP_CP ? 'none' : diff < 0 ? 'fast' : 'late';
  if (ex) return { grade: 'cPerfect', fastLate: 'none', baseMult: 1, breakBonus: 100, breakScore: 2600, dxPoints: 3 };
  if (a <= TAP_CP) return { grade: 'cPerfect', fastLate: 'none', baseMult: 1, breakBonus: 100, breakScore: 2600, dxPoints: 3 };
  if (a <= TAP_P2) return { grade: 'perfect', fastLate: fl, baseMult: 1, breakBonus: 75, breakScore: 2550, dxPoints: 2 };
  if (a <= TAP_P3) return { grade: 'perfect', fastLate: fl, baseMult: 1, breakBonus: 50, breakScore: 2500, dxPoints: 2 };
  if (a <= TAP_GR1) return { grade: 'great', fastLate: fl, baseMult: 0.8, breakBonus: 40, breakScore: 2000, dxPoints: 1 };
  if (a <= TAP_GR2) return { grade: 'great', fastLate: fl, baseMult: 0.8, breakBonus: 40, breakScore: 1500, dxPoints: 1 };
  if (a <= TAP_GR3) return { grade: 'great', fastLate: fl, baseMult: 0.8, breakBonus: 40, breakScore: 1250, dxPoints: 1 };
  return { grade: 'good', fastLate: fl, baseMult: 0.5, breakBonus: 30, breakScore: 1000, dxPoints: 0 };
}

function gradeTouch(diff: number): InternalGrade | null {
  if (diff < -TOUCH_P1 || diff > TOUCH_GOOD) return null;
  if (diff <= TOUCH_P1) return { grade: 'cPerfect', fastLate: 'none', baseMult: 1, breakBonus: 100, breakScore: 2600, dxPoints: 3 };
  if (diff <= TOUCH_P2) return { grade: 'perfect', fastLate: 'late', baseMult: 1, breakBonus: 75, breakScore: 2550, dxPoints: 2 };
  if (diff <= TOUCH_P3) return { grade: 'perfect', fastLate: 'late', baseMult: 1, breakBonus: 50, breakScore: 2500, dxPoints: 2 };
  if (diff <= TOUCH_GR1) return { grade: 'great', fastLate: 'late', baseMult: 0.8, breakBonus: 40, breakScore: 2000, dxPoints: 1 };
  if (diff <= TOUCH_GR2) return { grade: 'great', fastLate: 'late', baseMult: 0.8, breakBonus: 40, breakScore: 1500, dxPoints: 1 };
  if (diff <= TOUCH_GR3) return { grade: 'great', fastLate: 'late', baseMult: 0.8, breakBonus: 40, breakScore: 1250, dxPoints: 1 };
  return { grade: 'good', fastLate: 'late', baseMult: 0.5, breakBonus: 30, breakScore: 1000, dxPoints: 0 };
}

function gradeSlide(diff: number, lastWait: number): { g: InternalGrade; ok: SlideOkGrade } {
  const ext = Math.min((lastWait * 1000) / 4 / 1000, 22 * FRAME);
  const pWin = 14 * FRAME + ext;
  const a = Math.abs(diff);
  const fl: FastLate = diff < 0 ? 'fast' : diff > 0 ? 'late' : 'none';
  if (a <= pWin / 3) return { g: { grade: 'cPerfect', fastLate: 'none', baseMult: 1, breakBonus: 100, breakScore: 2600, dxPoints: 3 }, ok: 'just' };
  if (a <= (pWin * 2) / 3) return { g: { grade: 'perfect', fastLate: fl, baseMult: 1, breakBonus: 75, breakScore: 2550, dxPoints: 2 }, ok: 'just' };
  if (a <= pWin) return { g: { grade: 'perfect', fastLate: fl, baseMult: 1, breakBonus: 50, breakScore: 2500, dxPoints: 2 }, ok: 'just' };
  const ok: SlideOkGrade = diff < 0 ? 'fast' : 'late';
  if (a <= 21 * FRAME) return { g: { grade: 'great', fastLate: fl, baseMult: 0.8, breakBonus: 40, breakScore: 2000, dxPoints: 1 }, ok };
  if (a <= 25 * FRAME) return { g: { grade: 'great', fastLate: fl, baseMult: 0.8, breakBonus: 40, breakScore: 1500, dxPoints: 1 }, ok };
  if (a <= 29 * FRAME) return { g: { grade: 'great', fastLate: fl, baseMult: 0.8, breakBonus: 40, breakScore: 1250, dxPoints: 1 }, ok };
  return { g: { grade: 'good', fastLate: fl, baseMult: 0.5, breakBonus: 30, breakScore: 1000, dxPoints: 0 }, ok: diff < 0 ? 'toofast' : 'late' };
}

const MISS_GRADE: InternalGrade = { grade: 'miss', fastLate: 'none', baseMult: 0, breakBonus: 0, breakScore: 0, dxPoints: 0 };

function baseWeight(n: PNote): number {
  if (n.break) return 2500;
  if (n.type === 'tap' || n.type === 'touch') return 500;
  if (n.type === 'hold' || n.type === 'touchHold') return 1000;
  return 1500;
}

interface HoldTrack {
  note: PHold | PTouchHold;
  headGrade: InternalGrade;
  releasedTime: number;
  lastUpdate: number;
  held: boolean;
}

interface SlideTrack {
  note: PSlide;
  /** next area index in judgeAreas (or 0..3 for wifi) */
  areaIdx: number;
  /** arrows hidden so far */
  hiddenArrows: number;
  /** whether the slide has been entered */
  started: boolean;
  /** wifi hit zones */
  wifiStage: number;
}

export interface PlaySessionCallbacks {
  onSfx?: (name: string) => void;
  onJudge?: (result: JudgeResult, stats: PlayStats) => void;
  onFinish?: (stats: PlayStats) => void;
}

/**
 * Interactive gameplay judgement session for a CompiledChart.
 * Tracks keyboard/pointer inputs, judges Tap/Hold/Slide/Touch/TouchHold notes,
 * produces live visual effects and computes exact DX achievement, DX score, combo and rank.
 */
export class PlaySession {
  readonly chart: CompiledChart;
  private cb: PlaySessionCallbacks;
  private judged = new Set<string>();
  private holds = new Map<string, HoldTrack>();
  private missedHolds = new Set<string>();
  private slides = new Map<string, SlideTrack>();
  private slideProgress = new Map<string, number>();
  private fx: Fx[] = [];
  private slideOks: LiveSlideOk[] = [];

  private pressedKeys = new Set<number>();
  private pressedSensors = new Set<string>();

  // Scoring accumulators
  private totalBase = 0;
  private totalBreaks = 0;
  private totalNotes = 0;
  private earnedBase = 0;
  private earnedBreakBonus = 0;
  private lostBase = 0;
  private lostBreakBonus = 0;
  private dxScore = 0;
  private combo = 0;
  private maxCombo = 0;
  private fast = 0;
  private late = 0;
  private counts = emptyCounts();
  private byType: Record<'tap' | 'hold' | 'slide' | 'touch' | 'break', GradeCounts> = {
    tap: emptyCounts(),
    hold: emptyCounts(),
    slide: emptyCounts(),
    touch: emptyCounts(),
    break: emptyCounts(),
  };
  private finished = false;
  private lastTime = -Infinity;

  constructor(chart: CompiledChart, cb: PlaySessionCallbacks = {}) {
    this.chart = chart;
    this.cb = cb;
    for (const n of chart.notes) {
      if (n.mine) continue;
      this.totalNotes++;
      this.totalBase += baseWeight(n);
      if (n.break) this.totalBreaks++;
      if (n.type === 'slide') {
        this.slides.set(n.id, { note: n, areaIdx: 0, hiddenArrows: 0, started: false, wifiStage: 0 });
      }
    }
  }

  /** Reset session state (for retry or seeking back to start). */
  reset() {
    this.judged.clear();
    this.holds.clear();
    this.missedHolds.clear();
    this.slideProgress.clear();
    this.slides.clear();
    for (const n of this.chart.notes) {
      if (n.type === 'slide' && !n.mine) {
        this.slides.set(n.id, { note: n, areaIdx: 0, hiddenArrows: 0, started: false, wifiStage: 0 });
      }
    }
    this.fx = [];
    this.slideOks = [];
    this.earnedBase = 0;
    this.earnedBreakBonus = 0;
    this.lostBase = 0;
    this.lostBreakBonus = 0;
    this.dxScore = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.fast = 0;
    this.late = 0;
    this.counts = emptyCounts();
    this.byType = { tap: emptyCounts(), hold: emptyCounts(), slide: emptyCounts(), touch: emptyCounts(), break: emptyCounts() };
    this.finished = false;
    this.lastTime = -Infinity;
  }

  /** Skip notes before `startTime` (used when test-playing from the middle of a chart). */
  skipBefore(startTime: number) {
    for (const n of this.chart.notes) {
      if (n.mine) continue;
      const t = n.type === 'slide' ? n.start : n.time;
      if (t < startTime - 0.05) {
        this.judged.add(n.id);
        this.slides.delete(n.id);
        // exclude skipped notes from totals so achievement still reflects the played section
        this.totalNotes = Math.max(0, this.totalNotes - 1);
        this.totalBase = Math.max(0, this.totalBase - baseWeight(n));
        if (n.break) this.totalBreaks = Math.max(0, this.totalBreaks - 1);
      }
    }
  }

  /** Trigger a button press (1..8) at chart time `t`. */
  pressKey(key: number, t: number) {
    this.pressedKeys.add(key);
    // Also activate the corresponding A-zone sensor so keyboard players can trace slides
    this.activateSensor(`A${key}`, t);
    // Find earliest unjudged tap or hold head on this button within window
    let best: PTap | PHold | null = null;
    let bestDiff = Infinity;
    for (const n of this.chart.notes) {
      if (n.mine || (n.type !== 'tap' && n.type !== 'hold') || n.key !== key) continue;
      if (this.judged.has(n.id) || this.holds.has(n.id)) continue;
      const diff = t - n.time;
      if (diff < -TAP_GOOD) break; // notes are roughly time-ordered, but let's check safely
      if (Math.abs(diff) <= TAP_GOOD && Math.abs(diff) < Math.abs(bestDiff)) {
        best = n;
        bestDiff = diff;
      }
    }
    if (!best) return;
    const g = gradeTap(bestDiff, best.ex);
    if (!g) return;
    if (best.type === 'tap') {
      this.finishNote(best, g, bestDiff, t);
      this.spawnTapFx(best, g, t);
      this.playTapSfx(best, g);
    } else {
      // Hold head hit
      if (best.dur <= FRAME) {
        this.finishNote(best, g, bestDiff, t);
        this.spawnTapFx(best, g, t);
        this.playTapSfx(best, g);
      } else {
        this.holds.set(best.id, { note: best, headGrade: g, releasedTime: 0, lastUpdate: t, held: true });
        this.playTapSfx(best, g);
        const [x, y] = keyPos(best.key, RING);
        this.pushFx({
          type: 'glow',
          t,
          end: best.time + best.dur,
          slot: `g${best.key}`,
          x,
          y,
          color: g.grade === 'good' ? GOOD_GLOW : g.grade === 'great' ? GREAT_GLOW : PERFECT_GLOW,
        });
      }
    }
  }

  releaseKey(key: number) {
    this.pressedKeys.delete(key);
    this.pressedSensors.delete(`A${key}`);
  }

  /** Activate a touch sensor (e.g. "A1", "B3", "C", "D5", "E2") at chart time `t`. */
  activateSensor(sensor: string, t: number) {
    const sk = sensorKey(sensor);
    const wasDown = this.pressedSensors.has(sk);
    this.pressedSensors.add(sk);
    // Advance slides passing through this sensor
    this.advanceSlides(sk, t);
    if (wasDown) return;
    // Find earliest unjudged touch or touchHold on this sensor
    let best: PTouch | PTouchHold | null = null;
    let bestDiff = Infinity;
    for (const n of this.chart.notes) {
      if (n.mine || (n.type !== 'touch' && n.type !== 'touchHold')) continue;
      if (sensorKey(n.sensor) !== sk) continue;
      if (this.judged.has(n.id) || this.holds.has(n.id)) continue;
      const diff = t - n.time;
      if (diff >= -TOUCH_P1 && diff <= TOUCH_GOOD && Math.abs(diff) < Math.abs(bestDiff)) {
        best = n;
        bestDiff = diff;
      }
    }
    if (!best) return;
    const g = gradeTouch(bestDiff);
    if (!g) return;
    if (best.type === 'touch') {
      this.finishNote(best, g, bestDiff, t);
      this.spawnTouchFx(best, g, t);
      this.playTouchSfx(best, g);
    } else {
      if (best.dur <= FRAME) {
        this.finishNote(best, g, bestDiff, t);
        this.spawnTouchFx(best, g, t);
        this.playTouchSfx(best, g);
      } else {
        this.holds.set(best.id, { note: best, headGrade: g, releasedTime: 0, lastUpdate: t, held: true });
        this.playTouchHoldStartSfx(best, g);
        const [x, y] = sensorPos(best.sensor);
        this.pushFx({
          type: 'glow',
          t,
          end: best.time + best.dur,
          slot: `gs${sk}`,
          x,
          y,
          color: g.grade === 'good' ? GOOD_GLOW : g.grade === 'great' ? GREAT_GLOW : PERFECT_GLOW,
        });
      }
    }
  }

  /** Update the set of currently touched sensors (from multi-touch pointers). */
  setActiveSensors(sensors: ReadonlySet<string>, t: number) {
    // Keep keyboard A-sensors active if keys are pressed
    const merged = new Set<string>(sensors);
    for (const k of this.pressedKeys) merged.add(`A${k}`);
    for (const s of merged) {
      if (!this.pressedSensors.has(s)) this.activateSensor(s, t);
      else this.advanceSlides(s, t);
    }
    for (const s of [...this.pressedSensors]) {
      if (!merged.has(s)) this.pressedSensors.delete(s);
    }
  }

  /** Advance active slides when a sensor is touched/swept. */
  private advanceSlides(sensor: string, t: number) {
    for (const [id, tr] of this.slides) {
      if (this.judged.has(id)) continue;
      const n = tr.note;
      // Slide can be interacted with starting from the star head time (or slightly before)
      if (t < n.time - TAP_GOOD) continue;
      if (n.wifi) {
        this.advanceWifiSlide(tr, sensor, t);
        continue;
      }
      const areas = n.geom?.judgeAreas;
      if (!areas || !areas.length) continue;
      const cur = areas[tr.areaIdx];
      const next = areas[tr.areaIdx + 1];
      const match = (a: typeof cur | undefined) => a && a.areas.some((s) => sensorKey(s) === sensor);
      let advanced = false;
      if (match(cur)) {
        tr.started = true;
        tr.hiddenArrows = Math.max(tr.hiddenArrows, cur.progressOn);
        // Move to next area once current is touched (simplified responsive web slide tracking)
        if (tr.areaIdx < areas.length - 1) {
          tr.hiddenArrows = Math.max(tr.hiddenArrows, cur.progressFinish);
          tr.areaIdx++;
        } else {
          // Reached final area!
          this.completeSlide(tr, t);
          continue;
        }
        advanced = true;
      } else if (cur.skippable && match(next)) {
        tr.started = true;
        tr.hiddenArrows = Math.max(tr.hiddenArrows, next.progressFinish);
        tr.areaIdx += 2;
        if (tr.areaIdx >= areas.length) {
          this.completeSlide(tr, t);
          continue;
        }
        advanced = true;
      }
      if (advanced) {
        this.slideProgress.set(id, tr.hiddenArrows);
        if (tr.areaIdx === 1) this.cb.onSfx?.(n.break ? 'slide_break_start' : 'slide');
      }
    }
  }

  private advanceWifiSlide(tr: SlideTrack, sensor: string, t: number) {
    const n = tr.note;
    const endMid = n.end;
    const endL = ((endMid - 2 + 8) % 8) + 1;
    const endR = (endMid % 8) + 1;
    const startA = `A${n.key}`;
    const startB = `B${n.key}`;
    const ends = new Set([`A${endL}`, `A${endMid}`, `A${endR}`]);
    if (tr.wifiStage === 0 && (sensor === startA || sensor === startB)) {
      tr.wifiStage = 1;
      tr.started = true;
      this.slideProgress.set(n.id, 2);
      this.cb.onSfx?.(n.break ? 'slide_break_start' : 'slide');
    } else if (tr.wifiStage <= 1 && (sensor === 'C' || sensor.startsWith('B'))) {
      tr.wifiStage = 2;
      tr.started = true;
      this.slideProgress.set(n.id, 5);
    } else if (tr.wifiStage >= 1 && ends.has(sensor)) {
      tr.wifiStage = 3;
      this.slideProgress.set(n.id, 11);
      this.completeSlide(tr, t);
    }
  }

  private completeSlide(tr: SlideTrack, t: number) {
    const n = tr.note;
    const slideConst = n.wifi ? 0.16287 : (n.geom?.constModern ?? 0.15);
    const judgeTiming = n.start + n.dur * (1 - slideConst);
    const lastWait = n.dur * slideConst;
    const diff = t - judgeTiming;
    const { g, ok } = gradeSlide(diff, lastWait);
    this.slides.delete(n.id);
    this.slideProgress.set(n.id, n.wifi ? 11 : (n.geom?.shownArrows.length ?? 999));
    this.finishNote(n, g, diff, t);
    this.slideOks.push({ note: n, t, grade: ok });
    if (n.break) {
      this.cb.onSfx?.('slide_break_slide');
      this.cb.onSfx?.('break_slide');
    }
  }

  /** Advance clock to chart time `t`: process misses, active holds, and song completion. */
  update(t: number) {
    if (t < this.lastTime - 0.2) {
      // Seeked backwards — reset cleanly
      this.reset();
    }
    const dt = this.lastTime > -Infinity ? Math.max(0, t - this.lastTime) : 0;
    this.lastTime = t;

    // 1. Update active holds
    for (const [id, tr] of this.holds) {
      const n = tr.note;
      const isDown = n.type === 'hold' ? this.pressedKeys.has(n.key) || this.pressedSensors.has(`A${n.key}`) : this.pressedSensors.has(sensorKey(n.sensor));
      tr.held = isDown;
      const end = n.time + n.dur;
      // Head ignore 6f, tail ignore 12f
      if (!isDown && t > n.time + 6 * FRAME && t < end - 12 * FRAME) {
        tr.releasedTime += dt;
      }
      tr.lastUpdate = t;
      if (t >= end) {
        this.holds.delete(id);
        const realityHT = Math.max(0, Math.min(n.dur - 27 * FRAME, n.dur - 0.3));
        const pct = realityHT <= 0 ? 1 : Math.max(0, Math.min(1, (realityHT - tr.releasedTime) / realityHT));
        const finalG = this.finalizeHoldGrade(tr.headGrade, pct);
        this.finishNote(n, finalG, 0, end);
        if (n.type === 'hold') {
          this.spawnTapFx(n, finalG, end);
          this.playTapSfx(n, finalG);
        } else {
          this.spawnTouchHoldEndFx(n, finalG, end);
          this.playTouchHoldEndSfx(n, finalG);
        }
      }
    }

    // 2. Check misses on unjudged notes
    for (const n of this.chart.notes) {
      if (n.mine || this.judged.has(n.id) || this.holds.has(n.id)) continue;
      if (n.type === 'tap' || n.type === 'hold') {
        if (t > n.time + TAP_GOOD) {
          this.finishNote(n, MISS_GRADE, TAP_GOOD, t);
          if (n.type === 'hold') this.missedHolds.add(n.id);
          this.spawnMissText(n, t);
          this.cb.onSfx?.('tap_miss');
        }
      } else if (n.type === 'touch' || n.type === 'touchHold') {
        if (t > n.time + TOUCH_GOOD) {
          this.finishNote(n, MISS_GRADE, TOUCH_GOOD, t);
          if (n.type === 'touchHold') this.missedHolds.add(n.id);
          this.spawnMissText(n, t);
          this.cb.onSfx?.('tap_miss');
        }
      } else if (n.type === 'slide') {
        const arrive = n.start + n.dur;
        if (t > arrive + SLIDE_GOOD) {
          const tr = this.slides.get(n.id);
          this.slides.delete(n.id);
          // If player nearly finished the slide (only last area left), grant Good instead of Miss
          const areas = n.geom?.judgeAreas;
          const almost = tr && ((n.wifi && tr.wifiStage >= 2) || (areas && tr.areaIdx >= areas.length - 1));
          const g: InternalGrade = almost
            ? { grade: 'good', fastLate: 'late', baseMult: 0.5, breakBonus: 30, breakScore: 1000, dxPoints: 0 }
            : MISS_GRADE;
          this.finishNote(n, g, SLIDE_GOOD, t);
          this.slideOks.push({ note: n, t, grade: almost ? 'late' : 'miss' });
        }
      }
    }

    // 3. Prune expired FX (keep last 2s)
    if (this.fx.length > 64) this.fx = this.fx.filter((e) => e.end > t - 0.1);
    if (this.slideOks.length > 16) this.slideOks = this.slideOks.filter((e) => t - e.t < 0.6);

    // 4. Check completion
    if (!this.finished && this.totalNotes > 0 && this.judgedCount() >= this.totalNotes) {
      this.finished = true;
      this.cb.onFinish?.(this.stats());
    }
  }

  private finalizeHoldGrade(head: InternalGrade, pct: number): InternalGrade {
    if (pct >= 0.99) return head;
    if (pct >= 0.67) {
      if (head.grade === 'cPerfect' || head.grade === 'perfect') return { grade: 'great', fastLate: 'none', baseMult: 0.8, breakBonus: 40, breakScore: 2000, dxPoints: 1 };
      return head;
    }
    if (pct >= 0.33) return { grade: 'good', fastLate: 'none', baseMult: 0.5, breakBonus: 30, breakScore: 1000, dxPoints: 0 };
    return MISS_GRADE;
  }

  private finishNote(n: PNote, g: InternalGrade, diff: number, t: number) {
    this.judged.add(n.id);
    const bw = baseWeight(n);
    this.earnedBase += bw * g.baseMult;
    this.lostBase += bw * (1 - g.baseMult);
    if (n.break) {
      this.earnedBreakBonus += g.breakBonus;
      this.lostBreakBonus += 100 - g.breakBonus;
    }
    this.dxScore += g.dxPoints;
    this.counts[g.grade]++;
    const bucket = n.break ? 'break' : n.type === 'touchHold' ? 'hold' : n.type;
    this.byType[bucket][g.grade]++;
    if (g.grade === 'miss') {
      this.combo = 0;
    } else {
      this.combo++;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
      if (g.fastLate === 'fast') this.fast++;
      else if (g.fastLate === 'late') this.late++;
    }
    const res: JudgeResult = {
      noteId: n.id,
      noteType: n.type,
      isBreak: n.break,
      grade: g.grade,
      fastLate: g.fastLate,
      diff,
      breakScore: n.break ? g.breakScore : undefined,
      time: t,
    };
    this.cb.onJudge?.(res, this.stats());
  }

  private judgedCount() {
    const c = this.counts;
    return c.cPerfect + c.perfect + c.great + c.good + c.miss;
  }

  private pushFx(e: Fx) {
    // Restart same slot
    const key = `${e.type === 'text' ? 'x' : e.type}:${e.slot}`;
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const prev = this.fx[i];
      if (`${prev.type === 'text' ? 'x' : prev.type}:${prev.slot}` === key && prev.end > e.t && prev.type !== 'glow') {
        prev.end = e.t;
        break;
      }
    }
    this.fx.push(e);
  }

  private judgeTextSprite(isBreak: boolean, g: InternalGrade): string {
    if (isBreak) return `judge_text_break_${g.breakScore}`;
    if (g.grade === 'cPerfect') return 'judge_text_cPerfect';
    if (g.grade === 'perfect') return 'judge_text_perfect';
    if (g.grade === 'great') return 'judge_text_great';
    if (g.grade === 'good') return 'judge_text_good';
    return 'judge_text_miss';
  }

  private spawnTapFx(n: PTap | PHold, g: InternalGrade, t: number) {
    const [x, y] = keyPos(n.key, RING);
    const rot = keyRot(n.key);
    const slot = `k${n.key}`;
    if (g.grade !== 'miss') {
      const kind: HitKind = n.break ? 'break' : g.grade === 'great' ? 'great' : g.grade === 'good' ? 'good' : 'perfect';
      const dur = kind === 'great' ? 26 * FRAME : kind === 'good' ? 32 * FRAME : 48 * FRAME;
      this.pushFx({ type: 'hit', t, end: t + dur, slot, x, y, rot, kind });
    }
    const [tx, ty] = keyPos(n.key, 3.8);
    this.pushFx({
      type: 'text',
      t,
      end: t + TEXT_LIFE,
      slot,
      x: tx,
      y: ty,
      rot,
      sprite: this.judgeTextSprite(n.break, g),
      shine: n.break && g.grade === 'cPerfect',
    });
    if (g.fastLate !== 'none' && g.grade !== 'miss') {
      const [fx, fy] = keyPos(n.key, 3.25);
      this.pushFx({
        type: 'text',
        t,
        end: t + TEXT_LIFE,
        slot: `fl${n.key}`,
        x: fx,
        y: fy,
        rot,
        sprite: g.fastLate,
        shine: false,
      });
    }
  }

  private spawnTouchFx(n: PTouch | PTouchHold, g: InternalGrade, t: number) {
    const [x, y] = sensorPos(n.sensor);
    const rot = outwardRot(n.sensor);
    const slot = `s${sensorKey(n.sensor)}`;
    if (g.grade !== 'miss') {
      const grade: TouchGrade = g.grade === 'great' ? 'great' : g.grade === 'good' ? 'good' : 'perfect';
      this.pushFx({ type: 'touch', t, end: t + 20 * FRAME, slot, x, y, rot, grade });
      if (n.firework) this.pushFx({ type: 'firework', t, end: t + 1.5, slot: 'fw', x, y });
    }
    this.spawnSensorText(n.sensor, n.break, g, t, 0.66);
  }

  private spawnTouchHoldEndFx(n: PTouchHold, g: InternalGrade, t: number) {
    const [x, y] = sensorPos(n.sensor);
    const rot = outwardRot(n.sensor);
    const slot = `s${sensorKey(n.sensor)}`;
    if (g.grade !== 'miss') {
      const kind: HitKind = n.break ? 'break' : g.grade === 'great' ? 'great' : g.grade === 'good' ? 'good' : 'perfect';
      this.pushFx({ type: 'hit', t, end: t + 48 * FRAME, slot, x, y, rot, kind });
      if (n.firework) this.pushFx({ type: 'firework', t, end: t + 1.5, slot: 'fw', x, y });
    }
    this.spawnSensorText(n.sensor, n.break, g, t, 1.0);
  }

  private spawnSensorText(sensor: string, isBreak: boolean, g: InternalGrade, t: number, inward: number) {
    const [sx, sy] = sensorPos(sensor);
    const rot = outwardRot(sensor);
    const len = Math.hypot(sx, sy);
    const x = len < 1e-6 ? 0 : (sx / len) * (len - inward);
    const y = len < 1e-6 ? -inward : (sy / len) * (len - inward);
    this.pushFx({
      type: 'text',
      t,
      end: t + TEXT_LIFE,
      slot: `s${sensorKey(sensor)}`,
      x,
      y,
      rot,
      sprite: this.judgeTextSprite(isBreak, g),
      shine: isBreak && g.grade === 'cPerfect',
    });
  }

  private spawnMissText(n: PTap | PHold | PTouch | PTouchHold, t: number) {
    if (n.type === 'tap' || n.type === 'hold') {
      const [tx, ty] = keyPos(n.key, 3.8);
      this.pushFx({
        type: 'text',
        t,
        end: t + TEXT_LIFE,
        slot: `k${n.key}`,
        x: tx,
        y: ty,
        rot: keyRot(n.key),
        sprite: n.break ? 'judge_text_break_0' : 'judge_text_miss',
        shine: false,
      });
    } else {
      this.spawnSensorText(n.sensor, n.break, MISS_GRADE, t, 0.66);
    }
  }

  private playTapSfx(n: PTap | PHold, g: InternalGrade) {
    if (g.grade === 'miss') {
      this.cb.onSfx?.('tap_miss');
      return;
    }
    if (n.break) {
      this.cb.onSfx?.('break_tap');
      if (g.grade === 'cPerfect' || g.grade === 'perfect') this.cb.onSfx?.('break');
      return;
    }
    if (n.ex) {
      this.cb.onSfx?.('tap_ex');
      return;
    }
    this.cb.onSfx?.(g.grade === 'good' ? 'tap_good' : g.grade === 'great' ? 'tap_great' : 'tap_perfect');
  }

  private playTouchSfx(n: PTouch | PTouchHold, g: InternalGrade) {
    if (g.grade === 'miss') return this.cb.onSfx?.('tap_miss');
    if (n.break) {
      this.cb.onSfx?.('break_tap');
      if (g.grade === 'cPerfect' || g.grade === 'perfect') this.cb.onSfx?.('break');
    } else this.cb.onSfx?.('touch');
    if (n.firework) this.cb.onSfx?.('touch_hanabi');
  }

  private playTouchHoldStartSfx(n: PTouchHold, g: InternalGrade) {
    if (n.break) {
      this.cb.onSfx?.('break_tap');
      if (g.grade === 'cPerfect' || g.grade === 'perfect') this.cb.onSfx?.('break');
    } else this.cb.onSfx?.(g.grade === 'good' ? 'tap_good' : g.grade === 'great' ? 'tap_great' : 'tap_perfect');
  }

  private playTouchHoldEndSfx(n: PTouchHold, g: InternalGrade) {
    if (g.grade === 'miss') return this.cb.onSfx?.('tap_miss');
    this.cb.onSfx?.(g.grade === 'good' ? 'tap_good' : g.grade === 'great' ? 'tap_great' : 'tap_perfect');
    if (n.firework) this.cb.onSfx?.('touch_hanabi');
  }

  stats(): PlayStats {
    const maxAch = this.totalBreaks > 0 ? 101 : 100;
    const basePct = this.totalBase > 0 ? (this.earnedBase / this.totalBase) * 100 : 0;
    const breakPct = this.totalBreaks > 0 ? this.earnedBreakBonus / (this.totalBreaks * 100) : 0;
    const achievement = Math.max(0, Math.min(maxAch, basePct + breakPct));

    const lostBasePct = this.totalBase > 0 ? (this.lostBase / this.totalBase) * 100 : 0;
    const lostBreakPct = this.totalBreaks > 0 ? this.lostBreakBonus / (this.totalBreaks * 100) : 0;
    const achievementDown = Math.max(0, maxAch - lostBasePct - lostBreakPct);

    const judged = this.judgedCount();
    const c = this.counts;
    let clearBadge: PlayStats['clearBadge'] = null;
    if (judged > 0 && c.miss === 0) {
      if (c.good === 0 && c.great === 0) clearBadge = c.perfect === 0 ? 'AP+' : 'AP';
      else if (c.good === 0) clearBadge = 'FC+';
      else clearBadge = 'FC';
    }
    return {
      achievement,
      achievementDown,
      maxAchievement: maxAch,
      dxScore: this.dxScore,
      maxDxScore: this.totalNotes * 3,
      combo: this.combo,
      maxCombo: this.maxCombo,
      fast: this.fast,
      late: this.late,
      total: this.totalNotes,
      judged,
      counts: { ...c },
      byType: {
        tap: { ...this.byType.tap },
        hold: { ...this.byType.hold },
        slide: { ...this.byType.slide },
        touch: { ...this.byType.touch },
        break: { ...this.byType.break },
      },
      rank: rankFor(achievement),
      clearBadge,
      finished: this.finished,
    };
  }

  liveState(): LiveState {
    const st = this.stats();
    const heldNotes = new Set<string>();
    for (const [id, tr] of this.holds) if (tr.held) heldNotes.add(id);
    return {
      judgedNotes: this.judged,
      heldNotes,
      missedHolds: this.missedHolds,
      slideProgress: this.slideProgress,
      fx: this.fx,
      slideOks: this.slideOks,
      combo: st.combo,
      achievement: st.achievement,
      achievementDown: st.achievementDown,
      pressedKeys: this.pressedKeys,
      pressedSensors: this.pressedSensors,
    };
  }
}

/**
 * Default desktop keyboard mapping around the maimai ring:
 *   8(W) 1(E)
 * 7(Q)     2(D)
 * 6(A)     3(C)
 *   5(Z) 4(X)
 * Plus S / Space for center C sensor.
 */
export const KEY_TO_BUTTON: Readonly<Record<string, number>> = {
  KeyE: 1,
  KeyD: 2,
  KeyC: 3,
  KeyX: 4,
  KeyZ: 5,
  KeyA: 6,
  KeyQ: 7,
  KeyW: 8,
  Numpad9: 1,
  Numpad6: 2,
  Numpad3: 3,
  Numpad2: 4,
  Numpad1: 5,
  Numpad4: 6,
  Numpad7: 7,
  Numpad8: 8,
};

export const BUTTON_KEY_LABELS: readonly string[] = ['E', 'D', 'C', 'X', 'Z', 'A', 'Q', 'W'];
