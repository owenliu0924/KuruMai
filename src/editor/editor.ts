import { add, cmp, eq, frac, sub, toNum, type Frac } from '../core/frac';
import type { Chart, Dur, Note, NoteGroup, SlidePath, SlideShape, TimingEvent } from '../core/model';
import { parseChart, type Diagnostic } from '../core/simai/parse';
import { serializeChart } from '../core/simai/serialize';
import type { TimingMap } from '../core/timing';

/** The compiler takes the first explicit wait or custom BPM on each path. */
export function slideTimingSegment(path: SlidePath) {
  return path.segments.find(s => s.dur?.wait !== undefined || s.dur?.bpm !== undefined)
    ?? path.segments[path.segments.length - 1];
}

export function setSlideWait(note: Note, seconds: number | undefined) {
  if (note.kind !== 'slide') return;
  for (const path of note.paths) {
    const segment = slideTimingSegment(path);
    for (const s of path.segments) if (s.dur) delete s.dur.wait;
    if (seconds === undefined) continue;
    segment.dur ??= { div: 4, num: 1 };
    segment.dur.wait = Math.max(0, Math.round(seconds * 1000) / 1000);
  }
}

export type Tool = 'select' | 'tap' | 'hold' | 'slide' | 'touch' | 'touchHold';

/** Flags applied to newly placed notes. */
export interface PlaceFlags {
  break: boolean;
  ex: boolean;
  firework: boolean;
  /** tap drawn as a star (`$`) */
  star: boolean;
}

/** `${groupId}:${index}` — the id the compiler gives the note. */
export type NoteId = string;
export const noteId = (g: number, i: number): NoteId => `${g}:${i}`;
export function parseId(id: NoteId): [number, number] {
  const [g, i] = id.split(':');
  return [+g, +i];
}

export interface ClipNote {
  rel: Frac;
  note: Note;
}

export interface EditorHost {
  /** compile and show a new chart model */
  apply(chart: Chart, text: string): void;
  timing(): TimingMap | null;
}

const clone = <T>(x: T): T => structuredClone(x);

/**
 * Chart editing model, framework-free. Holds the working Chart, selection,
 * snap divisor and an undo history of serialized snapshots.
 */
export class Editor extends EventTarget {
  chart: Chart;
  text: string;
  diagnostics: Diagnostic[] = [];
  readonly history: { label: string; text: string }[] = [];
  private hi = -1;
  selection = new Set<NoteId>();
  /** grid = 1/divisor measure */
  divisor = 16;
  tool: Tool = 'select';
  flags: PlaceFlags = { break: false, ex: false, firework: false, star: false };
  /** default hold / slide length */
  holdLen: Dur = { div: 4, num: 1 };
  slideLen: Dur = { div: 4, num: 1 };
  clipboard: ClipNote[] = [];
  private nextGroupId = 1;

  constructor(private host: EditorHost, text: string) {
    super();
    const r = parseChart(text);
    this.chart = r.chart;
    this.diagnostics = r.diagnostics;
    this.text = text;
    this.reindex();
    this.history.push({ label: 'Open', text });
    this.hi = 0;
  }

  // ---------------------------------------------------------------- history

  get canUndo() {
    return this.hi > 0;
  }
  get canRedo() {
    return this.hi < this.history.length - 1;
  }
  get historyIndex() {
    return this.hi;
  }

  undo() {
    if (!this.canUndo) return;
    this.hi--;
    this.restore(this.history[this.hi].text);
  }
  redo() {
    if (!this.canRedo) return;
    this.hi++;
    this.restore(this.history[this.hi].text);
  }
  goto(i: number) {
    if (i < 0 || i >= this.history.length || i === this.hi) return;
    this.hi = i;
    this.restore(this.history[i].text);
  }

  private restore(text: string) {
    const r = parseChart(text);
    this.chart = r.chart;
    this.diagnostics = r.diagnostics;
    this.text = text;
    this.reindex();
    this.selection.clear();
    this.host.apply(this.chart, text);
    this.emit('change');
    this.emit('select');
  }

  /** Replace the whole chart from text (code pane). */
  setText(text: string, label = 'Edit text') {
    if (text === this.text) return;
    const r = parseChart(text);
    this.chart = r.chart;
    this.diagnostics = r.diagnostics;
    this.text = text;
    this.reindex();
    this.selection.clear();
    this.pushHistory(label, text);
    this.host.apply(this.chart, text);
    this.emit('change');
    this.emit('select');
  }

  /** Mutate the chart as one undo step. Return false from `fn` to cancel. */
  commit(label: string, fn: (c: Chart) => void | boolean) {
    const before = clone(this.chart);
    if (fn(this.chart) === false) {
      this.chart = before;
      return false;
    }
    this.normalize();
    const text = serializeChart(this.chart);
    if (text === this.text) return false;
    this.text = text;
    this.diagnostics = [];
    this.pushHistory(label, text);
    this.host.apply(this.chart, text);
    this.emit('change');
    return true;
  }

  private pushHistory(label: string, text: string) {
    this.history.splice(this.hi + 1);
    this.history.push({ label, text });
    if (this.history.length > 300) this.history.shift();
    this.hi = this.history.length - 1;
  }

  private reindex() {
    this.nextGroupId = 1;
    for (const g of this.chart.groups) this.nextGroupId = Math.max(this.nextGroupId, g.id + 1);
  }

  /** Drop empty groups and keep groups sorted; fixes selection ids after removals. */
  private normalize() {
    const c = this.chart;
    const remap = new Map<NoteId, NoteId>();
    for (const g of c.groups) {
      const kept: Note[] = [];
      g.notes.forEach((n, i) => {
        if (!n) return;
        remap.set(noteId(g.id, i), noteId(g.id, kept.length));
        kept.push(n);
      });
      g.notes = kept;
    }
    c.groups = c.groups.filter((g) => g.notes.length).sort((a, b) => cmp(a.pos, b.pos) || a.sub - b.sub);
    // the end marker must stay after every note and timing change
    const last = c.groups.length ? c.groups[c.groups.length - 1].pos : null;
    if (c.end && last && cmp(last, c.end) >= 0) c.end = undefined;
    if (c.end && c.events.some((e) => cmp(e.pos, c.end!) >= 0)) c.end = undefined;
    const sel = new Set<NoteId>();
    for (const id of this.selection) {
      const r = remap.get(id);
      if (r) sel.add(r);
    }
    this.selection = sel;
    for (const g of c.groups) delete g.src;
  }

  // ---------------------------------------------------------------- lookup

  group(id: number): NoteGroup | undefined {
    return this.chart.groups.find((g) => g.id === id);
  }
  note(id: NoteId): Note | undefined {
    const [g, i] = parseId(id);
    return this.group(g)?.notes[i];
  }
  posOf(id: NoteId): Frac | undefined {
    return this.group(parseId(id)[0])?.pos;
  }
  selectedNotes(): { id: NoteId; note: Note; pos: Frac }[] {
    const out: { id: NoteId; note: Note; pos: Frac }[] = [];
    for (const id of this.selection) {
      const [g, i] = parseId(id);
      const grp = this.group(g);
      const n = grp?.notes[i];
      if (grp && n) out.push({ id, note: n, pos: grp.pos });
    }
    return out;
  }

  /** Snap a chart time to the grid. */
  snap(time: number, divisor = this.divisor): Frac {
    const tm = this.host.timing();
    const p = tm ? tm.posAt(time) : time / 2;
    return frac(Math.max(0, Math.round(p * divisor)), divisor);
  }
  timeOf(pos: Frac): number {
    const tm = this.host.timing();
    return tm ? tm.timeAt(pos) : toNum(pos) * 2;
  }

  // ---------------------------------------------------------------- selection

  select(ids: Iterable<NoteId>, mode: 'set' | 'add' | 'toggle' | 'remove' = 'set') {
    if (mode === 'set') this.selection = new Set(ids);
    else
      for (const id of ids) {
        if (mode === 'add') this.selection.add(id);
        else if (mode === 'remove') this.selection.delete(id);
        else if (this.selection.has(id)) this.selection.delete(id);
        else this.selection.add(id);
      }
    this.emit('select');
  }
  selectAll() {
    this.select(this.chart.groups.flatMap((g) => g.notes.map((_, i) => noteId(g.id, i))));
  }
  clearSelection() {
    if (this.selection.size) this.select([]);
  }

  // ---------------------------------------------------------------- edits

  /** Add notes at a position (same group if one exists there). Returns new ids. */
  addNotes(pos: Frac, notes: Note[], label = 'Add note'): NoteId[] {
    const ids: NoteId[] = [];
    this.commit(label, (c) => {
      let g = c.groups.find((x) => x.sub === 0 && eq(x.pos, pos));
      if (!g) {
        g = { id: this.nextGroupId++, pos, sub: 0, notes: [] };
        c.groups.push(g);
      }
      for (const n of notes) {
        if (g.notes.some((m) => sameSpot(m, n))) continue;
        g.notes.push(n);
        ids.push(noteId(g.id, g.notes.length - 1));
      }
      if (!ids.length) return false;
    });
    if (ids.length) this.select(ids);
    return ids;
  }

  /** Note at a spot (same position and key/sensor), if any. */
  findAt(pos: Frac, probe: Note): NoteId | null {
    const g = this.chart.groups.find((x) => eq(x.pos, pos));
    if (!g) return null;
    const i = g.notes.findIndex((m) => sameSpot(m, probe));
    return i >= 0 ? noteId(g.id, i) : null;
  }

  remove(ids: Iterable<NoteId> = this.selection, label = 'Delete') {
    const list = [...ids];
    if (!list.length) return;
    this.commit(label, (c) => {
      for (const id of list) {
        const [gi, i] = parseId(id);
        const g = c.groups.find((x) => x.id === gi);
        if (g && g.notes[i]) (g.notes as (Note | undefined)[])[i] = undefined;
      }
    });
    this.selection.clear();
    this.emit('select');
  }

  /** Change notes in place. */
  update(ids: Iterable<NoteId>, fn: (n: Note) => Note | void, label = 'Edit note') {
    const list = [...ids];
    this.commit(label, (c) => {
      for (const id of list) {
        const [gi, i] = parseId(id);
        const g = c.groups.find((x) => x.id === gi);
        if (!g?.notes[i]) continue;
        const r = fn(g.notes[i]);
        if (r) g.notes[i] = r;
      }
    });
  }

  /** Move notes by a position delta and/or a key rotation. */
  move(ids: Iterable<NoteId>, delta: Frac, keyMap?: (n: Note) => Note, label = 'Move') {
    const list = [...ids];
    if (!list.length) return;
    const moved: { pos: Frac; note: Note }[] = [];
    let ok = true;
    this.commit(label, (c) => {
      for (const id of list) {
        const [gi, i] = parseId(id);
        const g = c.groups.find((x) => x.id === gi);
        const n = g?.notes[i];
        if (!g || !n) continue;
        const pos = add(g.pos, delta);
        if (pos.n < 0) ok = false;
        moved.push({ pos, note: keyMap ? keyMap(n) : n });
        (g.notes as (Note | undefined)[])[i] = undefined;
      }
      if (!ok) return false;
      for (const m of moved) {
        let g = c.groups.find((x) => x.sub === 0 && eq(x.pos, m.pos) && x.notes.some(Boolean));
        if (!g) {
          g = { id: this.nextGroupId++, pos: m.pos, sub: 0, notes: [] };
          c.groups.push(g);
        }
        g.notes.push(m.note);
      }
    });
    // reselect moved notes
    const sel: NoteId[] = [];
    for (const m of moved) {
      const g = this.chart.groups.find((x) => eq(x.pos, m.pos));
      if (!g) continue;
      const i = g.notes.indexOf(m.note);
      if (i >= 0) sel.push(noteId(g.id, i));
    }
    this.select(sel);
  }

  mirror(axis: 'lr' | 'ud', ids: Iterable<NoteId> = this.selection) {
    this.update(ids, (n) => mapNote(n, axis === 'lr' ? mirrorLR : mirrorUD, true), axis === 'lr' ? 'Mirror L↔R' : 'Mirror U↕D');
  }

  rotate(steps: number, ids: Iterable<NoteId> = this.selection) {
    this.update(ids, (n) => mapNote(n, (k, kind) => rotKey(k, steps, kind), false), 'Rotate');
  }

  copy(ids: Iterable<NoteId> = this.selection) {
    const sel = [...ids].map((id) => ({ pos: this.posOf(id), note: this.note(id) })).filter((x) => x.pos && x.note) as { pos: Frac; note: Note }[];
    if (!sel.length) return 0;
    const min = sel.reduce((m, x) => (cmp(x.pos, m) < 0 ? x.pos : m), sel[0].pos);
    this.clipboard = sel.map((x) => ({ rel: sub(x.pos, min), note: clone(x.note) }));
    return sel.length;
  }

  cut() {
    if (this.copy()) this.remove(this.selection, 'Cut');
  }

  paste(at: Frac) {
    if (!this.clipboard.length) return;
    const added: { pos: Frac; note: Note }[] = [];
    this.commit('Paste', (c) => {
      for (const cn of this.clipboard) {
        const pos = add(at, cn.rel);
        let g = c.groups.find((x) => x.sub === 0 && eq(x.pos, pos));
        if (!g) {
          g = { id: this.nextGroupId++, pos, sub: 0, notes: [] };
          c.groups.push(g);
        }
        const n = clone(cn.note);
        if (g.notes.some((m) => sameSpot(m, n))) continue;
        g.notes.push(n);
        added.push({ pos, note: n });
      }
      if (!added.length) return false;
    });
    const sel: NoteId[] = [];
    for (const a of added) {
      const g = this.chart.groups.find((x) => eq(x.pos, a.pos));
      const i = g ? g.notes.indexOf(a.note) : -1;
      if (g && i >= 0) sel.push(noteId(g.id, i));
    }
    this.select(sel);
  }

  /** Toggle a flag on the selection (B / X / F / star). */
  toggleFlag(flag: 'break' | 'ex' | 'firework' | 'star' | 'mine', ids: Iterable<NoteId> = this.selection) {
    const list = [...ids].map((id) => this.note(id)).filter(Boolean) as Note[];
    if (!list.length) return;
    const on = !list.every((n) => getFlag(n, flag));
    this.update(ids, (n) => setFlag(clone(n), flag, on), `${on ? 'Set' : 'Clear'} ${flag}`);
  }

  // ---------------------------------------------------------------- timing events

  setEvent(pos: Frac, kind: TimingEvent['kind'], value: number | null) {
    this.commit(value === null ? `Remove ${kind.toUpperCase()}` : `${kind.toUpperCase()} ${value}`, (c) => {
      c.events = c.events.filter((e) => !(e.kind === kind && eq(e.pos, pos)));
      if (value !== null) c.events.push({ pos, kind, value });
      c.events.sort((a, b) => cmp(a.pos, b.pos));
    });
  }

  setEnd(pos: Frac | undefined) {
    this.commit('Set end', (c) => {
      c.end = pos;
    });
  }

  private emit(type: string) {
    this.dispatchEvent(new Event(type));
  }
}

// -------------------------------------------------------------------- note helpers

export function keyOf(n: Note): number | null {
  return n.kind === 'tap' || n.kind === 'hold' || n.kind === 'slide' ? n.key : null;
}
export function sensorOf(n: Note): string | null {
  return n.kind === 'touch' || n.kind === 'touchHold' ? n.sensor : null;
}

/** Two notes that would sit on the same spot (same key or sensor, same family). */
export function sameSpot(a: Note, b: Note): boolean {
  const ka = keyOf(a);
  const kb = keyOf(b);
  if (ka !== null && kb !== null) {
    // a slide may share a key with a tap/hold only if neither is a plain head
    if (a.kind === 'slide' || b.kind === 'slide') return a.kind === b.kind && ka === kb && JSON.stringify(a) === JSON.stringify(b);
    return ka === kb;
  }
  const sa = sensorOf(a);
  const sb = sensorOf(b);
  return sa !== null && sa === sb && a.kind === b.kind;
}

export function getFlag(n: Note, f: 'break' | 'ex' | 'firework' | 'star' | 'mine'): boolean {
  switch (f) {
    case 'firework':
      return n.kind === 'touch' || n.kind === 'touchHold' ? n.firework : false;
    case 'star':
      return n.kind === 'tap' ? n.star > 0 : false;
    case 'break':
      return n.kind === 'slide' ? n.headBreak : n.break;
    case 'ex':
      return n.kind === 'slide' ? n.headEx : n.ex;
    case 'mine':
      return n.kind === 'slide' ? n.headMine : n.mine;
  }
}

export function setFlag(n: Note, f: 'break' | 'ex' | 'firework' | 'star' | 'mine', on: boolean): Note {
  switch (f) {
    case 'firework':
      if (n.kind === 'touch' || n.kind === 'touchHold') n.firework = on;
      break;
    case 'star':
      if (n.kind === 'tap') n.star = on ? Math.max(1, n.star) : 0;
      break;
    case 'break':
      if (n.kind === 'slide') n.headBreak = on;
      else n.break = on;
      break;
    case 'ex':
      if (n.kind === 'slide') n.headEx = on;
      else n.ex = on;
      break;
    case 'mine':
      if (n.kind === 'slide') n.headMine = on;
      else n.mine = on;
      break;
  }
  return n;
}

type KeyKind = 'key' | 'A' | 'B' | 'D' | 'E';
export const mirrorLR = (k: number, kind: KeyKind) => (kind === 'D' || kind === 'E' ? (10 - k) % 8 || 8 : 9 - k);
export const mirrorUD = (k: number, kind: KeyKind) => (kind === 'D' || kind === 'E' ? (14 - k) % 8 || 8 : ((12 - k) % 8) + 1);
export const rotKey = (k: number, steps: number, _kind?: KeyKind) => ((((k - 1 + steps) % 8) + 8) % 8) + 1;

/** simai `>` is clockwise for start keys 1, 2, 7, 8 and counter-clockwise for 3–6. */
export const isCwArrow = (start: number, shape: '>' | '<') => ((start <= 2 || start >= 7) === (shape === '>'));
export const arrowFor = (start: number, cw: boolean): '>' | '<' => ((start <= 2 || start >= 7) === cw ? '>' : '<');

const FLIP: Partial<Record<SlideShape, SlideShape>> = { p: 'q', q: 'p', pp: 'qq', qq: 'pp', s: 'z', z: 's' };

function mapSensor(s: string, f: (k: number, kind: KeyKind) => number): string {
  if (s === 'C' || s === 'C1' || s === 'C2') return s;
  const g = s[0] as KeyKind;
  return g + f(+s.slice(1), g);
}

/** Apply a key mapping to a note; `flip` reverses rotation direction (mirrors). */
export function mapNote(n: Note, f: (k: number, kind: KeyKind) => number, flip: boolean): Note {
  const c = clone(n);
  switch (c.kind) {
    case 'tap':
    case 'hold':
      c.key = f(c.key, 'key');
      return c;
    case 'touch':
    case 'touchHold':
      c.sensor = mapSensor(c.sensor, f);
      return c;
    case 'slide': {
      const start = c.key;
      c.key = f(c.key, 'key');
      c.paths = c.paths.map((p) => mapPath(p, start, c.key, f, flip));
      return c;
    }
  }
}

function mapPath(p: SlidePath, start: number, newStart: number, f: (k: number, kind: KeyKind) => number, flip: boolean): SlidePath {
  let from = start;
  let newFrom = newStart;
  return {
    ...p,
    segments: p.segments.map((s) => {
      if (s.shape === 'code') return s;
      let shape: SlideShape = s.shape;
      if (shape === '>' || shape === '<') {
        const cw = isCwArrow(from, shape) !== flip;
        shape = arrowFor(newFrom, cw);
      } else if (flip && FLIP[shape]) shape = FLIP[shape]!;
      const keys = s.keys.map((k) => f(k, 'key'));
      from = s.keys[s.keys.length - 1];
      newFrom = keys[keys.length - 1];
      return { ...s, shape, keys };
    }),
  };
}

/** Durations as written: `[div:num]`. */
export function durFromFrac(len: Frac): Dur {
  return { div: len.d, num: len.n };
}
export function durToMeasures(d: Dur | undefined): number | null {
  if (!d || d.div === undefined || d.sec !== undefined || d.bpm !== undefined) return null;
  return (d.num ?? 0) / d.div;
}

/** Simple note factories. */
export const make = {
  tap: (key: number, f: PlaceFlags): Note => ({ kind: 'tap', key, break: f.break, ex: f.ex, mine: false, star: f.star ? 1 : 0 }),
  hold: (key: number, f: PlaceFlags, dur: Dur): Note => ({ kind: 'hold', key, dur: { ...dur }, break: f.break, ex: f.ex, mine: false }),
  touch: (sensor: string, f: PlaceFlags): Note => ({ kind: 'touch', sensor, firework: f.firework, break: f.break, ex: f.ex, mine: false }),
  touchHold: (sensor: string, f: PlaceFlags, dur: Dur): Note => ({
    kind: 'touchHold', sensor, dur: { ...dur }, firework: f.firework, break: f.break, ex: f.ex, mine: false,
  }),
  slide: (key: number, shape: SlideShape, keys: number[], f: PlaceFlags, dur: Dur): Note => ({
    kind: 'slide', key, head: 'star', headBreak: f.break, headEx: f.ex, headMine: false, headStar: 0,
    paths: [{ segments: [{ shape, keys, dur: { ...dur } }], break: false, mine: false }],
  }),
};
