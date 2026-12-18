import { add, frac, fromNumber, parseDecimal, toNum, ZERO, type Frac } from '../frac';
import type {
  Chart, Dur, HeadKind, Note, NoteGroup, SlidePath, SlideSegment, SlideShape, TimingEvent,
} from '../model';

export interface Diagnostic {
  severity: 'error' | 'warning';
  message: string;
  /** offsets in the chart text */
  start: number;
  end: number;
}

export type Report = (message: string, severity?: 'error' | 'warning') => void;

export interface ParseResult {
  chart: Chart;
  diagnostics: Diagnostic[];
}

const isDigit = (c: string) => c >= '0' && c <= '9';
const isNoteStart = (c: string) => isDigit(c) || (c >= 'A' && c <= 'E');

/** Parse the body of one `&inote_N`. Never throws; problems go to diagnostics. */
export function parseChart(text: string): ParseResult {
  const diagnostics: Diagnostic[] = [];
  const events: TimingEvent[] = [];
  const groups: NoteGroup[] = [];
  const divs: { pos: Frac; div: number }[] = [];
  let pos: Frac = ZERO;
  let bpm = 0;
  let step: Frac = frac(1, 4);
  let noteStart = -1;
  let noteText = '';
  let end: Frac | undefined;
  let nextId = 1;
  const report = (message: string, start: number, endIdx: number, severity: Diagnostic['severity'] = 'error') =>
    diagnostics.push({ severity, message, start, end: endIdx });

  const flushNote = (endIdx: number) => {
    if (noteStart < 0) return;
    const body = noteText.replace(/\s+/g, '');
    if (body) {
      const parts = body.split('`');
      let sub = 0;
      for (const part of parts) {
        if (!part) {
          report('Empty part between ` marks', noteStart, endIdx, 'warning');
          continue;
        }
        const notes = parseTimingPoint(part, (m, sev) => report(m, noteStart, endIdx, sev));
        if (notes.length) {
          groups.push({ id: nextId++, pos: sub ? add(pos, frac(sub, 128)) : pos, sub, notes, src: [noteStart, endIdx] });
        }
        sub++;
      }
    }
    noteStart = -1;
    noteText = '';
  };

  const readUntil = (i: number, close: string): number => {
    const j = text.indexOf(close, i + 1);
    return j;
  };

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '|' && text[i + 1] === '|') {
      const nl = text.indexOf('\n', i);
      i = nl < 0 ? text.length : nl - 1;
      continue;
    }
    if (c === '(') {
      const j = readUntil(i, ')');
      if (j < 0) {
        report('BPM "(" is not closed', i, text.length);
        break;
      }
      if (noteStart >= 0 && noteText.trim()) report('Note cut by a BPM change and ignored; end it with a comma first', noteStart, i, 'warning');
      noteStart = -1;
      noteText = '';
      const v = parseDecimal(text.slice(i + 1, j));
      if (!v || toNum(v) <= 0) report('BPM must be a positive number', i, j + 1);
      else {
        bpm = toNum(v);
        events.push({ pos, kind: 'bpm', value: bpm, exact: v });
      }
      i = j;
      continue;
    }
    if (c === '{') {
      const j = readUntil(i, '}');
      if (j < 0) {
        report('Divisor "{" is not closed', i, text.length);
        break;
      }
      if (noteStart >= 0 && noteText.trim()) report('Note cut by a divisor change and ignored; end it with a comma first', noteStart, i, 'warning');
      noteStart = -1;
      noteText = '';
      const body = text.slice(i + 1, j).trim();
      if (body.startsWith('#')) {
        const sec = Number(body.slice(1));
        if (!(sec > 0) || !bpm) report('Interval {#seconds} needs a positive number and a BPM', i, j + 1);
        else step = fromNumber((sec * bpm) / 240);
      } else {
        const v = parseDecimal(body);
        if (!v || toNum(v) <= 0) report('Divisor must be a positive number', i, j + 1);
        else {
          step = frac(v.d, v.n);
          if (v.d === 1) divs.push({ pos, div: v.n });
        }
      }
      i = j;
      continue;
    }
    if (c === '<' && noteStart < 0) {
      const j = readUntil(i, '>');
      if (j < 0) {
        report('"<" is not closed', i, text.length);
        break;
      }
      const m = /^\s*(HS|SV)\s*\*\s*([-+0-9.eE]+)\s*$/.exec(text.slice(i + 1, j));
      if (!m) report('Expected <HS*number> or <SV*number>', i, j + 1);
      else events.push({ pos, kind: m[1] === 'HS' ? 'hs' : 'sv', value: Number(m[2]) });
      i = j;
      continue;
    }
    if (c === ',') {
      flushNote(i);
      pos = add(pos, step);
      continue;
    }
    if (noteStart >= 0) {
      noteText += c;
      continue;
    }
    if (isNoteStart(c)) {
      if (c === 'E') {
        let k = i + 1;
        while (k < text.length && /\s/.test(text[k])) k++;
        if (k >= text.length || !isDigit(text[k])) {
          end = pos;
          break;
        }
      }
      noteStart = i;
      noteText = c;
      continue;
    }
    if (!/\s/.test(c)) report(`Unexpected "${c}"`, i, i + 1, 'warning');
  }
  if (noteStart >= 0 && noteText.trim()) report('Note has no comma after it and is ignored', noteStart, text.length, 'warning');

  if (!events.some((e) => e.kind === 'bpm')) report('No BPM: write (bpm) at the start, e.g. (120)', 0, 0);
  return { chart: { events, groups, end, divs }, diagnostics };
}

/** Parse one timing point's notes (no commas, no backticks). */
export function parseTimingPoint(content: string, report: Report): Note[] {
  const out: Note[] = [];
  if (/^\d+$/.test(content)) {
    for (const ch of content) {
      const k = +ch;
      if (k >= 1 && k <= 8) out.push(tap(k));
      else report(`Key ${ch} is not 1–8`);
    }
    return out;
  }
  for (const part of content.split('/')) {
    if (!part) {
      report('Empty note between "/"');
      continue;
    }
    const n = parseNote(part, report);
    if (n) out.push(n);
  }
  return out;
}

const tap = (key: number): Note => ({ kind: 'tap', key, break: false, ex: false, mine: false, star: 0 });

const SHAPE_START = new Set(['-', '>', '<', '^', 'v', 'V', 'p', 'q', 's', 'z', 'w']);

export function parseNote(s: string, report: Report): Note | null {
  const c0 = s[0];
  // touch
  if (c0 >= 'A' && c0 <= 'E') {
    let i = 1;
    let sensor = c0;
    if (c0 === 'C') {
      if (s[1] === '1' || s[1] === '2') i = 2;
    } else {
      const k = +s[1];
      if (!(k >= 1 && k <= 8)) {
        report(`Touch "${s}" needs a sensor number 1–8`);
        return null;
      }
      sensor += k;
      i = 2;
    }
    const rest = s.slice(i);
    const { flags, dur, bad } = readFlags(rest, 'fhbxm');
    if (bad) report(`Unknown mark "${bad}" in touch "${s}"`);
    if (flags.has('h')) {
      return {
        kind: 'touchHold', sensor, dur, firework: flags.has('f'), break: flags.has('b'), ex: flags.has('x'), mine: flags.has('m'),
      };
    }
    if (dur) report(`Touch "${s}" has a length but no "h"`);
    return { kind: 'touch', sensor, firework: flags.has('f'), break: flags.has('b'), ex: flags.has('x'), mine: flags.has('m') };
  }
  const key = +c0;
  if (!(key >= 1 && key <= 8)) {
    report(`Note "${s}" must start with a key 1–8 or a sensor A–E`);
    return null;
  }
  if (isDigit(s[1] ?? '')) {
    // MajdataPlay reads only the first digit of "71h[4:1]"
    report(`Extra digit in "${s}" is ignored`, 'warning');
    s = s[0] + s.slice(1).replace(/^\d+/, '');
  }
  // find first slide shape char after the head marks
  let i = 1;
  let headMarks = '';
  while (i < s.length && 'bx$@?!mh'.includes(s[i])) headMarks += s[i++];
  if (i < s.length && (SHAPE_START.has(s[i]) || s[i] === 'K' || s.slice(1).includes('K'))) {
    return parseSlide(s, key, headMarks, i, report);
  }
  const { flags, dur, bad, stars } = readFlags(s.slice(1), 'bxmh$');
  if (bad) report(`Unknown mark "${bad}" in "${s}"`);
  if (flags.has('h')) {
    return { kind: 'hold', key, dur, break: flags.has('b'), ex: flags.has('x'), mine: flags.has('m') };
  }
  if (dur) report(`"${s}" has a length but is not a hold; add "h"`);
  return { kind: 'tap', key, break: flags.has('b'), ex: flags.has('x'), mine: flags.has('m'), star: Math.min(stars, 2) };
}

function readFlags(s: string, allowed: string) {
  const flags = new Set<string>();
  let dur: Dur | undefined;
  let bad = '';
  let stars = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '[') {
      const j = s.indexOf(']', i);
      if (j < 0) {
        bad = '[';
        break;
      }
      dur = parseDur(s.slice(i + 1, j), false) ?? undefined;
      if (!dur) bad = s.slice(i, j + 1);
      i = j;
      continue;
    }
    if (c === '$') stars++;
    if (allowed.includes(c)) flags.add(c);
    else if (!bad) bad = c;
  }
  return { flags, dur, bad, stars };
}

/** Parse the inside of `[...]`. Slides accept the wait forms too. */
export function parseDur(body: string, slide: boolean): Dur | null {
  const ratio = (t: string): { div: number; num: number } | null => {
    const m = /^\s*(\d+)\s*:\s*(\d+)\s*$/.exec(t);
    return m && +m[1] > 0 ? { div: +m[1], num: +m[2] } : null;
  };
  const num = (t: string) => (/^\s*[-+]?\d*\.?\d+(e[-+]?\d+)?\s*$/i.test(t) ? Number(t) : NaN);
  const parts = body.split('#');
  if (parts.length === 1) return ratio(body);
  if (parts.length === 2) {
    const [a, b] = parts;
    if (!a.trim()) {
      const sec = num(b);
      return Number.isFinite(sec) ? { sec } : null;
    }
    const bpm = num(a);
    if (!(bpm > 0)) return null;
    const r = ratio(b);
    if (r) return { ...r, bpm };
    const sec = num(b);
    return slide && Number.isFinite(sec) ? { sec, bpm } : null;
  }
  if (!slide || parts[1] !== '') return null;
  const wait = num(parts[0]);
  if (!Number.isFinite(wait)) return null;
  if (parts.length === 3) {
    const r = ratio(parts[2]);
    if (r) return { ...r, wait };
    const sec = num(parts[2]);
    return Number.isFinite(sec) ? { sec, wait } : null;
  }
  if (parts.length === 4) {
    const bpm = num(parts[2]);
    const r = ratio(parts[3]);
    return bpm > 0 && r ? { ...r, bpm, wait } : null;
  }
  return null;
}

function parseSlide(s: string, key: number, _headMarks: string, _i: number, report: Report): Note | null {
  const note: Note = {
    kind: 'slide', key, head: 'star', headBreak: false, headEx: false, headMine: false, headStar: 0, paths: [],
  };
  const parts = s.split('*');
  parts.forEach((part, pi) => {
    if (!part) {
      report(`Empty slide after "*" in "${s}"`);
      return;
    }
    // MajSimai rules: x $ ? ! @ anywhere belong to the head; b/m before the first shape mark the head,
    // after it they mark the path only when written right before "[" or at the end.
    let clean = '';
    let pathBreak = false;
    let pathMine = false;
    let inSlide = pi > 0;
    const body = pi === 0 ? part.slice(1) : part;
    for (let i = 0; i < body.length; i++) {
      const c = body[i];
      if (c === 'x') { if (pi === 0) note.headEx = true; continue; }
      if (c === '$') { if (pi === 0) note.headStar++; continue; }
      if (c === '?' || c === '!' || c === '@') {
        if (pi === 0) note.head = c === '?' ? 'none' : c === '!' ? 'sudden' : note.head === 'star' ? 'tap' : note.head;
        continue;
      }
      if (c === 'b' || c === 'm') {
        if (!inSlide) {
          if (c === 'b') note.headBreak = true;
          else note.headMine = true;
        } else if (i === body.length - 1 || body[i + 1] === '[') {
          if (c === 'b') pathBreak = true;
          else pathMine = true;
        } else report(`"${c}" in "${part}" has no effect; write it right before "[" or at the end`, 'warning');
        continue;
      }
      if (!inSlide && (SHAPE_START.has(c) || 'ABCPQK'.includes(c))) inSlide = true;
      clean += c;
    }
    const p = parsePath(clean, key, report);
    if (p) {
      p.break = p.break || pathBreak;
      p.mine = p.mine || pathMine;
      note.paths.push(p);
    }
  });
  if (!note.paths.length) return null;
  return note;
}

function parsePath(t: string, start: number, report: Report): SlidePath | null {
  const path: SlidePath = { segments: [], break: false, mine: false };
  let i = 0;
  let from = start;
  // raw slide code: everything up to the first [ is code
  if (/[ABCPQK]/.test(t.split('[')[0])) {
    const j = t.indexOf('[');
    const code = j < 0 ? t : t.slice(0, j);
    const seg: SlideSegment = { shape: 'code', keys: [], code };
    if (j >= 0) {
      const k = t.indexOf(']', j);
      seg.dur = parseDur(t.slice(j + 1, k < 0 ? t.length : k), true) ?? undefined;
      for (const c of t.slice(k + 1)) if (c === 'b') path.break = true;
    }
    path.segments.push(seg);
    return path;
  }
  while (i < t.length) {
    const c = t[i];
    if (c === 'b') {
      path.break = true;
      i++;
      continue;
    }
    if (c === 'm') {
      path.mine = true;
      i++;
      continue;
    }
    if (c === 'x' || c === '$' || c === '?' || c === '!' || c === '@') {
      i++;
      continue;
    }
    if (c === '[') {
      const j = t.indexOf(']', i);
      if (j < 0) {
        report(`Slide length "${t.slice(i)}" is not closed`);
        return null;
      }
      const last = path.segments[path.segments.length - 1];
      const d = parseDur(t.slice(i + 1, j), true);
      if (!d) report(`Cannot read slide length "${t.slice(i, j + 1)}"`);
      if (last && d) last.dur = d;
      i = j + 1;
      continue;
    }
    let shape: SlideShape;
    if ((c === 'p' || c === 'q') && t[i + 1] === c) {
      shape = (c + c) as SlideShape;
      i += 2;
    } else if (SHAPE_START.has(c)) {
      shape = c as SlideShape;
      i++;
    } else {
      report(`Unexpected "${c}" in slide "${t}"`);
      i++;
      continue;
    }
    const need = shape === 'V' ? 2 : 1;
    const keys: number[] = [];
    while (keys.length < need && i < t.length && isDigit(t[i])) keys.push(+t[i++]);
    if (keys.length < need || keys.some((k) => k < 1 || k > 8)) {
      report(`Slide "${shape}" needs ${need === 2 ? 'two keys' : 'an end key'} 1–8`);
      return null;
    }
    path.segments.push({ shape, keys });
    from = keys[keys.length - 1];
  }
  void from;
  if (!path.segments.length) {
    report(`Slide "${t}" has no shape`);
    return null;
  }
  if (!path.segments.some((s) => s.dur)) report(`Slide "${t}" has no length like [8:1]`);
  return path;
}
