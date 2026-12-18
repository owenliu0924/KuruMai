/**
 * slide_geometry.ts — faithful TypeScript port of MajdataPlay's parametric slide pipeline
 * (simai -> slide code -> path -> arrows / star poses / judge areas / SlideOK / const).
 *
 * Source of truth (MajdataPlay, Assets/Scripts/Scenes/Game/...):
 *   Misc/Parsing/SlideGeo.cs, SlideCodeParser.cs, SlideCodeShape.cs, SimaiSlideTranslator.cs,
 *   SlideDataBuilder.cs, Slide/SlidePathConstructor.cs, Slide/ParametricSlidePath.cs, Slide/Segments/*.cs,
 *   Utils/ExtendSlideHelper.cs, Utils/SlideTables.cs, NoteLoader.cs (CreateExtendSlideFromCode / CreateSlideMetadata)
 *
 * Units: Unity world units, judgement ring radius R = 4.8 (1 unit = 100 px of a 1080-px-wide playfield
 * whose ring radius is 480 px). x right, y UP. Angles in radians, counter-clockwise positive, 0 = +x.
 * Button k (1..8) sits at angle  π(5/8 − k/4)  = 112.5° − 45°·k  (k=1 → 67.5°, k=2 → 22.5°, clockwise numbering).
 * To normalise to ring radius 1 divide every length by R (see toNormalized()).
 *
 * Run:  bun run slide_gen.ts   (or tsc → node). Uses TS enums, so plain `node --experimental-strip-types` will NOT work.
 * Predefined judge tables: push the contents of slide_tables.json into PREDEFINED before calling buildSlide().
 */

// ───────────────────────────── complex helpers ─────────────────────────────
export type C = { re: number; im: number };
const c = (re: number, im: number): C => ({ re, im });
const add = (a: C, b: C): C => c(a.re + b.re, a.im + b.im);
const sub = (a: C, b: C): C => c(a.re - b.re, a.im - b.im);
const mul = (a: C, b: C): C => c(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const scale = (a: C, k: number): C => c(a.re * k, a.im * k);
const mag = (a: C): number => Math.hypot(a.re, a.im);
const phase = (a: C): number => Math.atan2(a.im, a.re);
const polar = (r: number, th: number): C => c(r * Math.cos(th), r * Math.sin(th));
const I: C = c(0, 1);
const ZERO: C = c(0, 0);

/** C# Math.Round default = banker's rounding (MidpointRounding.ToEven). */
export function roundEven(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}
/** C# Math.IEEERemainder(x, y) = x − y·roundEven(x / y). Result in [−y/2, y/2]. */
export function ieeeRem(x: number, y: number): number {
  return x - y * roundEven(x / y);
}

// ───────────────────────────── SlideGeo.cs ─────────────────────────────
export const R = 4.8;                                    // SlideGeo.cs:15 MainRadius
export const EPS = 1e-4;                                  // :16
export const EPS_RAD = 0.002;                             // :17
export const CENTER_RADIUS = R * Math.cos(Math.PI * 3 / 8);          // :19  ≈ 1.83688
export const GROUP_B_RADIUS = CENTER_RADIUS / Math.cos(Math.PI / 8); // :20  ≈ 1.98823
const _b = Math.cos(Math.PI / 8) / 2;
const _a = 1 - _b;
const _theta = Math.PI / 4;
const _s = (_a * _a + _b * _b - 2 * _a * _b * Math.cos(_theta)) / (2 * _a - 2 * _b * Math.cos(_theta));
export const PPQQ_RADIUS = R * _b;                        // :28  ≈ 2.21731
export const TRANSFER_RADIUS = R * (_b + _s);              // :29
export const EDGE_TRANSFER_RAD = _theta;                   // :30
export const PPQQ_TRANSFER_RAD = Math.acos((_s * _s + _b * _b - (_a - _s) * (_a - _s)) / (2 * _b * _s)); // :31
export const DEFAULT_DISTANCE = R * Math.PI / 32;          // :34  ≈ 0.471239 (1/64 of ring circumference)

export const pointA = (k: number): C => polar(R, Math.PI * (5 / 8 - k / 4));            // :40
export const pointB = (k: number): C => polar(GROUP_B_RADIUS, Math.PI * (5 / 8 - k / 4)); // :50
export type Circle = { c: C; r: number };
/** 0 = centre circle (p/q), 1..8 = ppqq side circles (circle k passes the D_k panel), 9 = judgement ring. SlideGeo.cs:88 */
export function getCircle(idx: number): Circle {
  if (idx === 0) return { c: ZERO, r: CENTER_RADIUS };
  if (idx === 9) return { c: ZERO, r: R };
  return { c: polar(PPQQ_RADIUS, Math.PI * (3 / 4 - idx / 4)), r: PPQQ_RADIUS };
}
/** SlideGeo.cs:108 */
export function calcTangentAngle(p: C, circle: Circle, isCcw: boolean): number {
  const h = sub(p, circle.c);
  const d = Math.acos(circle.r / mag(h));
  return ieeeRem(phase(h) + (isCcw ? d : -d), Math.PI * 2);
}
/** SlideGeo.cs:121 */
export function transferOutData(idx: number, isCcw: boolean): [Circle, number, number] {
  const ppqqRad = Math.PI * (3 / 4 - idx / 4);
  const startRad = isCcw ? ppqqRad - PPQQ_TRANSFER_RAD : ppqqRad + PPQQ_TRANSFER_RAD;
  const endRad = isCcw ? ppqqRad + EDGE_TRANSFER_RAD : ppqqRad - EDGE_TRANSFER_RAD;
  const center = polar(R - TRANSFER_RADIUS, endRad);
  return [{ c: center, r: TRANSFER_RADIUS }, ieeeRem(startRad, Math.PI * 2), ieeeRem(endRad, Math.PI * 2)];
}

// ───────────────────────────── Segments/*.cs ─────────────────────────────
export enum Marker { None = 0, SmoothAlign = 1, ForceAlign = 2 }   // SlideParseMarker.cs
export abstract class Segment {
  marker: Marker = Marker.None;
  arrowDistance = DEFAULT_DISTANCE;                 // PathSegment.cs ArrowDistance
  abstract readonly isCurve: boolean;
  abstract pointAt(t: number): C;
  abstract tangentAt(t: number): C;
  abstract length(): number;
}
export class LineSeg extends Segment {               // LineSegment.cs
  readonly isCurve = false;
  constructor(public a: C, public b: C) { super(); }
  pointAt(t: number) { return add(this.a, scale(sub(this.b, this.a), t)); }
  tangentAt(_t: number) { const v = sub(this.b, this.a); return scale(v, 1 / mag(v)); }
  length() { return mag(sub(this.b, this.a)); }
}
export class ArcSeg extends Segment {                // ArcSegment.cs — linear in angle, NO wrap
  readonly isCurve = true;
  constructor(public circle: Circle, public start: number, public end: number) { super(); }
  pointAt(t: number) { return add(this.circle.c, polar(this.circle.r, this.start + t * (this.end - this.start))); }
  tangentAt(t: number) {
    const ang = this.start + t * (this.end - this.start);
    return this.start < this.end ? mul(polar(1, ang), I) : mul(polar(-1, ang), I);
  }
  length() { return Math.abs(this.end - this.start) * this.circle.r; }
}
export class CircleSeg extends Segment {             // CircleSegment.cs — one full turn
  readonly isCurve = true;
  constructor(public circle: Circle, public start: number, public isCcw: boolean) { super(); }
  private ang(t: number) { return this.isCcw ? this.start + t * Math.PI * 2 : this.start - t * Math.PI * 2; }
  pointAt(t: number) { return add(this.circle.c, polar(this.circle.r, this.ang(t))); }
  tangentAt(t: number) { return this.isCcw ? mul(polar(1, this.ang(t)), I) : mul(polar(-1, this.ang(t)), I); }
  length() { return Math.PI * this.circle.r * 2; }
}

// ───────────────────────────── ParametricSlidePath.cs ─────────────────────────────
export class Path {
  readonly acc: number[];        // AccumulatedLengths
  readonly frac: number[];       // Fractions
  constructor(public segs: Segment[]) {
    if (!segs.length) throw new Error('At least one path segment is required.');
    let sum = 0;
    this.acc = segs.map(s => (sum += s.length()));
    this.frac = this.acc.map(x => x / sum);
  }
  /** ParametricSlidePath.cs:51 — Array.BinarySearch semantics (first Fractions[idx] >= t). */
  segmentAt(t: number): [Segment, number] {
    const S = this.segs;
    if (t <= 0) return [S[0], 0];
    if (t >= 1) return [S[S.length - 1], 1];
    let idx = this.frac.findIndex(f => f >= t);
    if (idx < 0 || idx >= S.length) return [S[S.length - 1], 1];
    if (idx === 0) return [S[0], t / this.frac[0]];
    return [S[idx], (t - this.frac[idx - 1]) / (this.frac[idx] - this.frac[idx - 1])];
  }
  length() { return this.acc[this.acc.length - 1]; }
  pointAt(t: number) { const [s, u] = this.segmentAt(t); return s.pointAt(u); }
  tangentAt(t: number) { const [s, u] = this.segmentAt(t); return s.tangentAt(u); }
  /** :159 (Reflected is always false in the shipped pipeline) */
  endShape(): 'Straight' | 'CircleCCW' | 'CircleCW' {
    const l = this.segs[this.segs.length - 1];
    if (l instanceof CircleSeg) return l.isCcw ? 'CircleCCW' : 'CircleCW';
    if (l instanceof ArcSeg) return l.end > l.start ? 'CircleCCW' : 'CircleCW';
    return 'Straight';
  }
}

// ───────────────────────────── SlidePathConstructor.cs ─────────────────────────────
class Builder {
  segs: Segment[] = [];
  cur: C;
  constructor(p: C) { this.cur = p; }
  setLastMarker(m: Marker) { if (this.segs.length) this.segs[this.segs.length - 1].marker = m; return this; } // :44
  lineTo(p: C) { this.segs.push(new LineSeg(this.cur, p)); this.cur = p; return this; }                    // :55
  tangentToCircle(circle: Circle, isCcw: boolean) {                                                            // :75
    const a = calcTangentAngle(this.cur, circle, isCcw);
    return this.lineTo(add(polar(circle.r, a), circle.c));
  }
  arcToAngle(center: C, endRad: number, isCcw: boolean, skipIfZero: boolean) {                                 // :100
    const diff = sub(this.cur, center);
    const circle = { c: center, r: mag(diff) };
    let startRad = phase(diff);
    const same = Math.abs(ieeeRem(endRad - startRad, 2 * Math.PI)) < EPS_RAD;
    if (same) {
      if (skipIfZero) return this;
      endRad = isCcw ? startRad + 2 * Math.PI : startRad - 2 * Math.PI;
    } else if (isCcw) { if (startRad > endRad) startRad -= 2 * Math.PI; }
    else { if (startRad < endRad) startRad += 2 * Math.PI; }
    const seg = new ArcSeg(circle, startRad, endRad);
    this.segs.push(seg);
    this.cur = seg.pointAt(1);
    return this;
  }
  arcToTangentTowards(target: C, center: C, isCcw: boolean) {                                                 // :158
    const r = mag(sub(this.cur, center));
    const endRad = calcTangentAngle(target, { c: center, r }, !isCcw);
    return this.arcToAngle(center, endRad, isCcw, false);
  }
  fullCircle(center: C, isCcw: boolean) {                                                                      // :182
    const diff = sub(this.cur, center);
    this.segs.push(new CircleSeg({ c: center, r: mag(diff) }, phase(diff), isCcw));
    return this; // current point unchanged
  }
  externTangentTransfer(curCenter: C, target: Circle, isCcw: boolean) {                                        // :208
    const d = mag(sub(this.cur, curCenter));
    let endRad: number;
    if (Math.abs(d - target.r) < EPS) endRad = phase(mul(sub(target.c, curCenter), isCcw ? c(0, -1) : I));
    else if (target.r > d) endRad = calcTangentAngle(curCenter, { c: target.c, r: target.r - d }, isCcw);
    else endRad = calcTangentAngle(target.c, { c: curCenter, r: d - target.r }, !isCcw);
    this.arcToAngle(curCenter, endRad, isCcw, false);
    return this.lineTo(add(polar(target.r, endRad), target.c));
  }
}

// ───────────────────────────── SlideCodeParser.cs ─────────────────────────────
export enum Cmd { NodeA = 0, NodeB = 1, NodeC = 2, OrbitCcw = 3, OrbitCw = 4, NodeEnd = 5 }
const CMD_CHARS = ['A', 'B', 'C', 'P', 'Q', 'K'];
export type Command = { type: Cmd; value: number };
export function parseCommands(code: string): Command[] {                    // :50
  if (!CMD_CHARS.includes(code[1])) throw new Error('the 2nd char should be a command');
  if (code[code.length - 2] !== 'K') throw new Error("should end with 'K' command");
  const out: Command[] = [{ type: Cmd.NodeA, value: +code[0] }];
  let cur = Cmd.NodeA;
  for (let i = 1; i < code.length; i++) {
    const ch = code[i];
    const ci = CMD_CHARS.indexOf(ch);
    if (ci >= 0) { cur = ci; if (cur === Cmd.NodeC) out.push({ type: Cmd.NodeC, value: 0 }); }
    else {
      if (!/[0-9]/.test(ch)) throw new Error(`invalid char '${ch}'`);
      if (cur === Cmd.NodeC) throw new Error("digit should not follow 'C'");
      out.push({ type: cur, value: +ch });  // NB: a letter followed by several digits repeats the command ("P33" = P3 P3)
    }
  }
  return out;
}
function nodePos(cmd: Command): C {                                         // :94
  switch (cmd.type) {
    case Cmd.NodeA: case Cmd.NodeEnd: return pointA(cmd.value);
    case Cmd.NodeB: return pointB(cmd.value);
    case Cmd.NodeC: return ZERO;
  }
  throw new Error('invalid node');
}
function nodeToNode(b: Builder, last: Command, cur: Command) {             // :110
  if (last.type === cur.type && last.value === cur.value) return;
  const target = nodePos(cur);
  if (mag(sub(target, nodePos(last))) < 1e-6) return;
  b.lineTo(target);
}
function nodeToOrbit(b: Builder, last: Command, cur: Command) {            // :122
  const isCcw = cur.type === Cmd.OrbitCcw;
  const node = nodePos(last);
  const orbit = getCircle(cur.value);
  const d = mag(sub(node, orbit.c));
  if (Math.abs(d - orbit.r) < 0.1) {
    if (last.type === Cmd.NodeA && cur.value === 9) b.setLastMarker(Marker.ForceAlign);
    return;
  }
  if (d < orbit.r) throw new Error('impossible node->orbit');
  b.tangentToCircle(orbit, isCcw);
}
function orbitToNode(b: Builder, last: Command, cur: Command) {            // :143
  const isCcw = last.type === Cmd.OrbitCcw;
  const node = nodePos(cur);
  const orbit = getCircle(last.value);
  const diff = sub(node, orbit.c);
  if (Math.abs(mag(diff) - orbit.r) < 0.1) { b.arcToAngle(orbit.c, phase(diff), isCcw, false); return; }
  if (mag(diff) < orbit.r) throw new Error('impossible orbit->node');
  b.arcToTangentTowards(node, orbit.c, isCcw).lineTo(node);
}
function orbitToOrbit(b: Builder, last: Command, cur: Command) {           // :161
  if (cur.type !== last.type) throw new Error('orbit type mismatch');
  const isCcw = last.type === Cmd.OrbitCcw;
  const lo = getCircle(last.value), co = getCircle(cur.value);
  if (cur.value === last.value) { b.fullCircle(lo.c, isCcw); return; }
  if ((last.value === 0 && cur.value === 9) || (last.value === 9 && cur.value === 0)) throw new Error('impossible orbit->orbit');
  if (cur.value === 9) {
    const [tc, s, e] = transferOutData(last.value, isCcw);
    b.arcToAngle(lo.c, s, isCcw, false).arcToAngle(tc.c, e, isCcw, false).setLastMarker(Marker.SmoothAlign);
    return;
  }
  if (last.value === 9) {
    const [tc, s, e] = transferOutData(cur.value, !isCcw);
    b.arcToAngle(lo.c, e, isCcw, true).arcToAngle(tc.c, s, isCcw, false);
    return;
  }
  b.externTangentTransfer(lo.c, co, isCcw);
}
/** SlideCodeParser.Parse (:204) */
export function parseSlideCode(code: string): Path {
  const cmds = parseCommands(code);
  let last = cmds[0];
  const b = new Builder(pointA(last.value));
  for (let i = 1; i < cmds.length; i++) {
    const cmd = cmds[i];
    const lastIsOrbit = last.type === Cmd.OrbitCcw || last.type === Cmd.OrbitCw;
    if (last.type === Cmd.NodeEnd) throw new Error("'K' should be the last command");
    if (cmd.type === Cmd.OrbitCcw || cmd.type === Cmd.OrbitCw) {
      if (lastIsOrbit) orbitToOrbit(b, last, cmd); else nodeToOrbit(b, last, cmd);
    } else {
      if (lastIsOrbit) orbitToNode(b, last, cmd); else nodeToNode(b, last, cmd);
    }
    last = cmd;
  }
  return new Path(b.segs);
}

// ───────────────────────────── SlideCodeShape.cs ─────────────────────────────
const rotKey = (k: number, d: number) => ((((k - 1 + d) % 8) + 8) % 8) + 1;
const mirKey = (k: number) => ((((8 - (k - 1)) % 8) + 8) % 8) + 1;
const mirCircle = (ci: number) => (ci >= 1 && ci <= 8 ? ((((2 - ci) % 8) + 8) % 8) + 1 : ci);
export function formatCode(cmds: Command[]): string {
  return String(cmds[0].value) + cmds.slice(1).map(x => CMD_CHARS[x.type] + (x.type === Cmd.NodeC ? '' : x.value)).join('');
}
export function rotateCode(code: string, diff: number): string {        // :96 clockwise by `diff` keys
  return formatCode(parseCommands(code).map(x => {
    if (x.type === Cmd.NodeA || x.type === Cmd.NodeB || x.type === Cmd.NodeEnd) return { ...x, value: rotKey(x.value, diff) };
    if ((x.type === Cmd.OrbitCcw || x.type === Cmd.OrbitCw) && x.value >= 1 && x.value <= 8) return { ...x, value: rotKey(x.value, diff) };
    return x;
  }));
}
export function mirrorCode(code: string): string {                      // :110 mirror about A1–C–A5 axis
  return formatCode(parseCommands(code).map(x => {
    if (x.type === Cmd.NodeA || x.type === Cmd.NodeB || x.type === Cmd.NodeEnd) return { ...x, value: mirKey(x.value) };
    if (x.type === Cmd.OrbitCcw) return { type: Cmd.OrbitCw, value: mirCircle(x.value) };
    if (x.type === Cmd.OrbitCw) return { type: Cmd.OrbitCcw, value: mirCircle(x.value) };
    return x;
  }));
}
export function normalizeCode(code: string): [string, number] {         // :127
  const rot = parseCommands(code)[0].value - 1;
  return [rotateCode(code, -rot), rot];
}

// ───────────────────────────── SimaiSlideTranslator.cs ─────────────────────────────
const relKey = (from: number, to: number) => (((to - from) % 8) + 8) % 8;
const wrapKey = (k: number) => ((((k - 1) % 8) + 8) % 8) + 1;
const isUpperHalf = (k: number) => k === 7 || k === 8 || k === 1 || k === 2;
/** Translate ONE simai segment such as "1-4", "3pp7", "1V35", "2>6" (no durations). SimaiSlideTranslator.cs:12 */
export function translate(seg: string): string {
  if (seg.length > 1 && CMD_CHARS.includes(seg[1])) return formatCode(parseCommands(seg)); // already slide code
  const start = +seg[0];
  let n = 0; while (1 + n < seg.length && !/[0-9]/.test(seg[1 + n])) n++;
  const shape = seg.substr(1, n);
  const k = 1 + n;
  if (shape === 'V') {
    const turn = +seg[k], end = +seg[k + 1];
    const rt = relKey(start, turn), re = relKey(start, end);
    if (rt !== 2 && rt !== 6) throw new Error('V turn must be 2 keys away');
    const ok = rt === 6 ? re >= 1 && re <= 4 : re >= 4;
    if (!ok) throw new Error('V end illegal');
    return `${start}A${turn}K${end}`;
  }
  const end = +seg[k];
  switch (shape) {
    case '-': { const r = relKey(start, end); if (r < 2 || r > 6) throw new Error('- needs ≥1 key gap'); return `${start}K${end}`; }
    case '>': return `${start}${isUpperHalf(start) ? 'Q' : 'P'}9K${end}`;
    case '<': return `${start}${!isUpperHalf(start) ? 'Q' : 'P'}9K${end}`;
    case '^': { const r = relKey(start, end); if (r === 0 || r === 4) throw new Error('^ illegal'); return `${start}${r < 4 ? 'Q' : 'P'}9K${end}`; }
    case 'v': if (relKey(start, end) === 4) throw new Error('v illegal'); return `${start}CK${end}`;
    case 'p': return `${start}P0K${end}`;
    case 'q': return `${start}Q0K${end}`;
    case 'pp': case 'qq': {
      const ccw = shape === 'pp';
      const circle = wrapKey(ccw ? start + 2 : start - 1);
      const cmd = ccw ? 'P' : 'Q';
      const travel = ccw ? relKey(start, end) : relKey(end, start);
      return travel === 3 || travel === 4 ? `${start}${cmd}${circle}${cmd}${circle}K${end}` : `${start}${cmd}${circle}K${end}`;
    }
    case 's': case 'z': {
      if (relKey(start, end) !== 4) throw new Error(`${shape} end must be opposite`);
      let f = wrapKey(start - 2), s2 = wrapKey(start + 2);
      if (shape === 'z') [f, s2] = [s2, f];
      return `${start}B${f}B${s2}K${end}`;
    }
    case 'w': throw new Error('wifi is not slide code (WifiDrop prefab)');
  }
  throw new Error(`unknown shape ${shape}`);
}
/** SimaiSlideTranslator.TranslateChain (:50): middle K -> A. */
export function translateChain(segs: string[]): string {
  let out = ''; let lastEnd = '';
  segs.forEach((s, i) => {
    const code = translate(s);
    if (i === 0) out += code[0]; else if (code[0] !== lastEnd) throw new Error('chain discontinuity');
    lastEnd = code[code.length - 1];
    out += code.substring(1, code.length - 2) + (i === segs.length - 1 ? 'K' : 'A') + lastEnd;
  });
  return out;
}

// ───────────────────────────── SlideDataBuilder.cs ─────────────────────────────
export type Raw = { p: C; dir: C; len: number };
/** BuildArrowData (:25). Result = [pathStart, arrow..., pathEnd]. NB mutates segment.arrowDistance (SmoothAlign). */
export function buildArrowData(path: Path): Raw[] {
  const res: Raw[] = [];
  const total = path.length();
  const nSeg = path.segs.length;
  let cur = 0, si = 0;
  while (cur < total) {
    const t = cur / total;
    const pt = path.pointAt(t);
    let tg = path.tangentAt(t);
    if (path.segmentAt(t)[0].isCurve && cur > 0) {           // arcs: direction = chord from the previous arrow
      tg = sub(pt, res[res.length - 1].p);
      tg = scale(tg, 1 / mag(tg));
    }
    res.push({ p: pt, dir: tg, len: cur });
    let next = cur + path.segs[si].arrowDistance;
    if (si < nSeg - 1 && next >= path.acc[si]) {
      if (path.segs[si + 1].marker === Marker.SmoothAlign) {
        const delta = path.acc[si + 1] - cur;
        const n = roundEven(delta / DEFAULT_DISTANCE);
        path.segs[si + 1].arrowDistance = delta / n;
        next = cur + delta / n;
      }
      if (path.segs[si].marker === Marker.ForceAlign) next = path.acc[si] + path.segs[si + 1].arrowDistance;
      si++;
    }
    cur = next;
  }
  res.push({ p: path.pointAt(1), dir: path.tangentAt(1), len: total });
  return res;
}
export const isLastArrowConditional = (last: Raw, end: Raw) => end.len - last.len <= DEFAULT_DISTANCE / 2; // :101

const isRingArc = (s: Segment) =>
  (s instanceof ArcSeg || s instanceof CircleSeg) && mag((s as ArcSeg).circle.c) < EPS && Math.abs((s as ArcSeg).circle.r - R) < EPS;

/** BuildSegmentedArrowData (:129). Classic: isArcJointFilled=false, Medium: true. */
export function buildSegmentedArrowData(paths: Path[], isArcJointFilled: boolean): { arrows: Raw[]; stars: Raw[] } {
  const arrows: Raw[] = [], stars: Raw[] = [];
  let startLen = 0;
  for (let i = 0; i < paths.length; i++) {
    const sa = buildArrowData(paths[i]);
    const endIdx = sa.length - 1;
    let lastIdx = endIdx - 1;
    if (lastIdx > 0 && sa[endIdx].len - sa[lastIdx].len < EPS) lastIdx--;   // rounding arrow on the end itself
    const isFinal = i === paths.length - 1;
    const cond = isFinal && lastIdx > 0 && isLastArrowConditional(sa[lastIdx], sa[endIdx]);
    const mv = (r: Raw): Raw => ({ ...r, len: r.len + startLen });
    if (i === 0) { arrows.push(sa[0]); stars.push(sa[0]); }
    for (let j = 1; j <= lastIdx; j++) { const a = mv(sa[j]); arrows.push(a); if (!cond || j !== lastIdx) stars.push(a); }
    const segEnd = mv(sa[endIdx]);
    if (isFinal) { arrows.push(segEnd); stars.push(segEnd); }
    else if (isArcJointFilled && isRingArc(paths[i].segs[paths[i].segs.length - 1]) && isRingArc(paths[i + 1].segs[0])) {
      let d = sub(segEnd.p, arrows[arrows.length - 1].p); d = scale(d, 1 / mag(d));
      const j: Raw = { p: segEnd.p, dir: d, len: segEnd.len };
      arrows.push(j); stars.push(j);
    } else stars.push(segEnd);
    startLen += paths[i].length();
  }
  return { arrows, stars };
}

// Judge-area lookup table: SlideDataBuilder.cs:259-424 ("magic numbers measured on the real cabinet").
type AreaRaw = { push: number; finish: number; a: number; b: number };
const LOOKUP = new Map<number, AreaRaw[]>();
const ar = (push: number, finish: number, a: number, b = -1): AreaRaw => ({ push, finish, a, b });
(function init() {
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
    const diff = (j - i) & 7; let t: number, t2: number;
    let key = (i << 5) | j;                                     // Ai -> Aj
    if (diff === 1 || diff === 7) LOOKUP.set(key, [ar(0.32, 0.68, i), ar(1, 1, j)]);
    if (diff === 2 || diff === 6) { t = diff === 2 ? (i + 1) & 7 : (i - 1) & 7; LOOKUP.set(key, [ar(0.2, 0.38, i), ar(0.62, 0.8, t, t | 8), ar(1, 1, j)]); }
    key = ((i | 8) << 5) | (j | 8);                             // Bi -> Bj
    if (diff === 1 || diff === 7) LOOKUP.set(key, [ar(0.35, 0.65, i | 8), ar(1, 1, j | 8)]);
    if (diff === 2 || diff === 6) { t = diff === 2 ? (i + 1) & 7 : (i - 1) & 7; LOOKUP.set(key, [ar(0.22, 0.4, i | 8), ar(0.6, 0.78, t | 8, 16), ar(1, 1, j | 8)]); }
    if (diff === 3 || diff === 5) {
      t = diff === 3 ? (i + 1) & 7 : (i - 1) & 7; t2 = diff === 3 ? (i + 2) & 7 : (i - 2) & 7;
      LOOKUP.set(key, [ar(0.15, 0.28, i | 8), ar(0.43, 0.57, t | 8, 16), ar(0.72, 0.85, t2 | 8, 16), ar(1, 1, j | 8)]);
    }
    key = (i << 5) | (j | 8); const key2 = ((j | 8) << 5) | i;  // Ai <-> Bj
    if (diff === 0) { LOOKUP.set(key, [ar(0.5, 0.8, i), ar(1, 1, j | 8)]); LOOKUP.set(key2, [ar(0.2, 0.5, j | 8), ar(1, 1, i)]); }
    if (diff === 1 || diff === 7) { LOOKUP.set(key, [ar(0.45, 0.77, i), ar(1, 1, j | 8)]); LOOKUP.set(key2, [ar(0.23, 0.55, j | 8), ar(1, 1, i)]); }
    if (diff === 3 || diff === 5) {
      t = diff === 3 ? (i + 1) & 7 : (i - 1) & 7; t2 = diff === 3 ? (i + 2) & 7 : (i - 2) & 7;
      LOOKUP.set(key, [ar(0.2, 0.34, i), ar(0.54, 0.67, i | 8, t | 8), ar(0.8, 0.9, t2 | 8, 16), ar(1, 1, j | 8)]);
      LOOKUP.set(key2, [ar(0.1, 0.2, j | 8), ar(0.33, 0.46, t2 | 8, 16), ar(0.66, 0.8, i | 8, t | 8), ar(1, 1, i)]);
    }
    LOOKUP.set((16 << 5) | (j | 8), [ar(0.4, 0.7, 16), ar(1, 1, j | 8)]);   // C <-> Bj
    LOOKUP.set(((j | 8) << 5) | 16, [ar(0.3, 0.6, j | 8), ar(1, 1, 16)]);
  }
})();
const HIT_STEP = R / 48, HIT_A_R = R * 80 / 480, HIT_A_D = R * 440 / 480, HIT_B_R = R * 45 / 480, HIT_B_D = R * 210 / 480, HIT_C_R = R * 55 / 480;
const LAST_CIRCLE = R * 175 / 480, LAST_SHORT = R * 130 / 480, LAST_LONG = R * 159 / 480;
/** BuildSlideAreas (:442) */
export function buildSlideAreas(path: Path): AreaRaw[] {
  const nodes: [number, number][] = [];
  const total = path.length();
  const count = roundEven(total / HIT_STEP);
  let lastNode: number | null = null, enter = 0;
  for (let i = 0; i < count; i++) {
    const t = i / count;
    const pt = path.pointAt(t);
    let node: number | null = null;
    if (mag(pt) < HIT_C_R) node = 16;
    else for (let j = 0; j < 8; j++) {
      const phi = Math.PI * (3 / 8 - j / 4);
      if (mag(sub(pt, polar(HIT_A_D, phi))) < HIT_A_R) { node = j; break; }
      if (mag(sub(pt, polar(HIT_B_D, phi))) < HIT_B_R) { node = j | 8; break; }
    }
    if (lastNode !== node) {
      const len = t * total;
      if (lastNode === null) enter = len;
      else { nodes.push([lastNode, (len + enter) / 2]); if (node !== null) enter = len; }
    }
    lastNode = node;
  }
  nodes.push([lastNode!, total]);
  nodes[0] = [nodes[0][0], 0];
  const res: AreaRaw[] = [ar(0, 0, nodes[0][0])];
  for (let i = 1; i < nodes.length; i++) {
    const key = (nodes[i - 1][0] << 5) | nodes[i][0];
    const lastLen = nodes[i - 1][1], segLen = nodes[i][1] - lastLen;
    const data = LOOKUP.get(key);
    if (!data) throw new Error(`no area lookup for ${nodes[i - 1][0]}->${nodes[i][0]}`);
    const prev = res[res.length - 1];
    res[res.length - 1] = ar(lastLen + segLen * data[0].push, lastLen + segLen * data[0].finish, prev.a, prev.b);
    for (let j = 1; j < data.length; j++) res.push(ar(lastLen + segLen * data[j].push, lastLen + segLen * data[j].finish, data[j].a, data[j].b));
  }
  const lastDist = path.segs[path.segs.length - 1] instanceof LineSeg ? (nodes[nodes.length - 2][0] <= 7 ? LAST_SHORT : LAST_LONG) : LAST_CIRCLE;
  const l2 = res[res.length - 2], l1 = res[res.length - 1];
  res[res.length - 2] = ar(l2.push, total - lastDist, l2.a, l2.b);
  res[res.length - 1] = ar(total, total, l1.a, l1.b);
  return res;
}

// ───────────────────────────── ExtendSlideHelper.cs ─────────────────────────────
export const CIRCLE_OK_RADIUS = R * 462 / 480;     // :17 = 4.62
export const STRAIGHT_OK_DISTANCE = R * 205 / 480; // :19 = 2.05
export type Pose = { x: number; y: number; rotZ: number; len: number };
/** rotZ in degrees, CCW positive, 0 = sprite pointing LEFT (Unity sprite slide.png points left). :22 */
export const arrowPose = (r: Raw): Pose => ({ x: r.p.re, y: r.p.im, rotZ: 180 + phase(r.dir) * 180 / Math.PI, len: r.len });
export function circleOkPose(end: number, isCcw: boolean): Pose {               // :40
  if (isCcw) { const p = polar(CIRCLE_OK_RADIUS, Math.PI * (2 - end) / 4); return { x: p.re, y: p.im, rotZ: 360 - 45 * end, len: 0 }; }
  const p = polar(CIRCLE_OK_RADIUS, Math.PI * (3 - end) / 4); return { x: p.re, y: p.im, rotZ: 405 - 45 * end, len: 0 };
}
export function straightOkPose(fin: Raw, isLeft: boolean): Pose {                // :61
  const p = sub(fin.p, scale(fin.dir, STRAIGHT_OK_DISTANCE));
  return { x: p.re, y: p.im, rotZ: phase(fin.dir) * 180 / Math.PI + (isLeft ? 180 : 0), len: 0 };
}
export const isStarPose = (i: number, n: number, cond: boolean) => !cond || i === 0 || i !== n - 2; // :264
function calcSlideConst(stars: Raw[], judgeLen: number): number {               // :278
  let next = 1;
  while (next < stars.length - 1 && stars[next].len < judgeLen) next++;
  const s0 = stars[next - 1].len, sl = stars[next].len - s0;
  const prog = sl > 0 ? Math.min(1, Math.max(0, (judgeLen - s0) / sl)) : 1;
  return 1 - (next - 1 + prog) / (stars.length - 1);
}
export const SENSOR_NAMES = [...'12345678'].map(k => 'A' + k).concat([...'12345678'].map(k => 'B' + k), ['C'], [...'12345678'].map(k => 'D' + k), [...'12345678'].map(k => 'E' + k));
export type JudgeArea = { areas: string[]; progressOn: number; progressFinish: number; skippable: boolean; isLast: boolean };
export type SlideMeta = {
  slideCode: string;
  length: number;                // path length (units)
  conditionalLastArrow: boolean;
  arrowPoses: Pose[];            // INCLUDING path start [0] and path end [n-1] — not drawn
  shownArrows: Pose[];           // what is actually drawn (SlideBars), index = bar index used by HideBar
  starPoses: Pose[];             // star rotation = rotZ + 18
  generatedAreas: JudgeArea[];   // algorithmic table (ExtendSlideDrop.BuildSlideTable)
  generatedConst: number;
  predefinedTable: string | null;
  judgeAreas: JudgeArea[];       // what the game actually uses (predefined if the shape matches, else generated)
  constModern: number; constClassic: number;
  okType: 'StraightL' | 'StraightR' | 'CircleL' | 'CircleR';
  okPose: Pose;
  startKey: number; endKey: number;
};
function createEntry(arrowRaw: Raw[], starRaw: Raw[], areaRaw: AreaRaw[], endShape: string) {    // :155
  const arrowPoses = arrowRaw.map(arrowPose);
  const n = arrowPoses.length;
  const starPoses = starRaw.map(arrowPose);
  const cond = isLastArrowConditional(arrowRaw[n - 2], arrowRaw[n - 1]);
  const areas: JudgeArea[] = [];
  let ai = 1, lastLen = 0;
  const finalMax = cond ? n - 7 : n - 6;
  for (let i = 0; i <= areaRaw.length - 2; i++) {
    let target = lastLen + 0.33 * (areaRaw[i].push - lastLen);
    while (arrowRaw[ai].len <= target) ai++;
    lastLen = areaRaw[i].push;
    const push = Math.max(ai - 1, 2);
    target = lastLen + 0.33 * (areaRaw[i].finish - lastLen);
    while (arrowRaw[ai].len <= target) ai++;
    const finish = Math.min(ai - 1, finalMax);
    lastLen = areaRaw[i].finish;
    areas.push({ areas: [SENSOR_NAMES[areaRaw[i].a]].concat(areaRaw[i].b === -1 ? [] : [SENSOR_NAMES[areaRaw[i].b]]), progressOn: push, progressFinish: finish, skippable: true, isLast: false });
  }
  const la = areaRaw[areaRaw.length - 1];
  areas.push({ areas: [SENSOR_NAMES[la.a]].concat(la.b === -1 ? [] : [SENSOR_NAMES[la.b]]), progressOn: n, progressFinish: n, skippable: true, isLast: true });
  // ExtendSlideDrop.BuildSlideTable: if ≤3 areas, area[1] (or area[0] when there are 2) is not skippable
  if (areas.length <= 3) areas[areas.length === 2 ? 0 : 1].skippable = false;
  const slideConst = calcSlideConst(starRaw, areaRaw[areaRaw.length - 2].finish);
  const endButton = la.a + 1;
  let okType: SlideMeta['okType'], okPose: Pose;
  if (endShape === 'CircleCCW') { okType = 'CircleL'; okPose = circleOkPose(endButton, true); }
  else if (endShape === 'CircleCW') { okType = 'CircleR'; okPose = circleOkPose(endButton, false); }
  else { const left = endButton > 4; okType = left ? 'StraightL' : 'StraightR'; okPose = straightOkPose(arrowRaw[n - 1], left); }
  const shownArrows = arrowPoses.filter((_, i) => !(i === 0 || i === n - 1 || (i === n - 2 && cond)));
  return { arrowPoses, starPoses, cond, areas, slideConst, okType, okPose, shownArrows, length: arrowRaw[n - 1].len, startKey: areaRaw[0].a + 1, endKey: endButton };
}

// ───────────────────────────── SlideTables.cs (predefined judge tables) ─────────────────────────────
export type TableEntry = { name: string; slideCode: string; const: number; classicConst: number; judgeQueue: { areas: string[]; on: number; finish: number; skippable: boolean; isLast: boolean }[] };
export let PREDEFINED: TableEntry[] = [];      // filled from slide_tables.json (extracted verbatim from SlideTables.cs:110-785)
const sensorDiff = (name: string, d: number): string => {   // SensorAreaExtensions.Diff
  if (name === 'C') return name;
  const g = name[0], k = +name.slice(1);
  return g + rotKey(k, d);
};
const sensorMirrorA1 = (name: string): string => {          // SensorAreaExtensions.Mirror(baseLine = A1), A/B groups
  if (name === 'C') return name;
  const g = name[0], k = +name.slice(1);
  return g + ((((1 - k) % 8) + 8) % 8 + 1);
};
export function findPredefinedTable(code: string): { entry: TableEntry; areas: JudgeArea[] } | null {
  const [norm, rot] = normalizeCode(code);
  let entry = PREDEFINED.find(t => t.slideCode === norm), mir = false;
  if (!entry) { entry = PREDEFINED.find(t => t.slideCode === mirrorCode(norm)); mir = !!entry; }
  if (!entry) return null;
  const areas = entry.judgeQueue.map(q => ({
    areas: q.areas.map(a => { let s = mir ? sensorMirrorA1(a) : a; if (rot) s = sensorDiff(s, rot); return s; }),
    progressOn: q.on, progressFinish: q.finish, skippable: q.skippable, isLast: q.isLast,
  }));
  return { entry, areas };
}

// ───────────────────────────── NoteLoader.CreateSlideMetadata ─────────────────────────────
export type PathStyle = 'Classic' | 'Medium' | 'Perfect';
/**
 * Build everything for one non-wifi simai slide body, e.g. "1-4", "1-4q7" (chain: pass ["1-4","4q7"]), "1V35".
 * `rotation` = chart rotation in keys (clockwise), default 0.
 */
export function buildSlide(segments: string[], style: PathStyle = 'Classic', rotation = 0): SlideMeta {
  const code = rotateCode(translateChain(segments), rotation);
  const chainPath = parseSlideCode(code);
  let arrowRaw: Raw[], starRaw: Raw[], endShape: string;
  const areaRaw = buildSlideAreas(chainPath);
  if (segments.length < 2 || style === 'Perfect') {
    arrowRaw = buildArrowData(chainPath);
    const cond = isLastArrowConditional(arrowRaw[arrowRaw.length - 2], arrowRaw[arrowRaw.length - 1]);
    starRaw = arrowRaw.filter((_, i) => isStarPose(i, arrowRaw.length, cond));
  } else {
    const paths = segments.map(s => parseSlideCode(rotateCode(translate(s), rotation)));
    ({ arrows: arrowRaw, stars: starRaw } = buildSegmentedArrowData(paths, style === 'Medium'));
  }
  endShape = chainPath.endShape();
  const e = createEntry(arrowRaw, starRaw, areaRaw, endShape);
  const pre = findPredefinedTable(code);
  return {
    slideCode: code, length: e.length, conditionalLastArrow: e.cond,
    arrowPoses: e.arrowPoses, shownArrows: e.shownArrows, starPoses: e.starPoses,
    generatedAreas: e.areas, generatedConst: e.slideConst,
    predefinedTable: pre ? pre.entry.name : null,
    judgeAreas: pre ? pre.areas : e.areas,
    constModern: pre ? pre.entry.const : e.slideConst,
    constClassic: pre ? pre.entry.classicConst : e.slideConst,
    okType: e.okType as SlideMeta['okType'], okPose: e.okPose, startKey: e.startKey, endKey: e.endKey,
  };
}

/** Divide all lengths by R → ring radius 1 (rotations unchanged). */
export function toNormalized(m: SlideMeta, digits = 5) {
  const f = (v: number) => +(v / R).toFixed(digits);
  const g = (v: number) => +v.toFixed(3);
  const P = (p: Pose) => [f(p.x), f(p.y), g(((p.rotZ % 360) + 360) % 360), f(p.len)];
  return {
    code: m.slideCode, len: f(m.length), cond: m.conditionalLastArrow,
    arrows: m.shownArrows.map(P), stars: m.starPoses.map(P),
    ok: { type: m.okType, x: f(m.okPose.x), y: f(m.okPose.y), rotZ: g(((m.okPose.rotZ % 360) + 360) % 360) },
    table: m.predefinedTable,
    judge: m.judgeAreas.map(a => [a.areas.join('|'), a.progressOn, a.progressFinish, a.skippable ? 1 : 0, a.isLast ? 1 : 0]),
    constModern: +m.constModern.toFixed(6), constClassic: +m.constClassic.toFixed(6),
  };
}
