import { useEffect, useRef } from 'preact/hooks';
import type { PNote } from '../../core/compile';
import { cmp, frac, sub, toNum, type Frac } from '../../core/frac';
import type { Note } from '../../core/model';
import { setSlideWait, slideTimingSegment, durFromFrac, make, noteId, parseId, rotKey, type Editor, type NoteId } from '../../editor/editor';
import type { Store } from '../store';
import { fmtTime } from '../store';
import { watchLongPress } from './MarkingMenu';
import { t as translate } from '../i18n';
import { Icon } from '../icons';
import { createGridScroller, snapColor, stepDivisor } from './wheelScroll';

const GUTTER = 30;
const RULER_H = 22;
const RULER_V = 36;
const ROWS = 9; // keys 1–8 + touch

export const NOTE_COLORS = {
  tap: '#ff5aa5',
  each: '#ffcf33',
  brk: '#ff8a1f',
  star: '#47b6ff',
  touch: '#47b6ff',
  ex: '#ffffff',
  mine: '#8a8a8a',
};

export function noteColor(n: PNote): string {
  if (n.mine) return NOTE_COLORS.mine;
  if (n.break) return NOTE_COLORS.brk;
  if (n.each) return NOTE_COLORS.each;
  if (n.type === 'slide' || (n.type === 'tap' && n.star) || n.type === 'touch' || n.type === 'touchHold') return NOTE_COLORS.star;
  return NOTE_COLORS.tap;
}

const rowOf = (n: PNote) => (n.type === 'touch' || n.type === 'touchHold' ? 8 : n.key - 1);
const idOf = (n: PNote): NoteId => noteId(n.groupId, n.index);

/** Peaks of the music for the waveform strip, `rate` columns per second. */
function peaks(buf: AudioBuffer, rate = 200): Float32Array {
  const n = Math.ceil(buf.duration * rate);
  const out = new Float32Array(n);
  const step = buf.sampleRate / rate;
  const chans = Math.min(2, buf.numberOfChannels);
  for (let c = 0; c < chans; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) {
      let m = 0;
      const a = Math.floor(i * step);
      const b = Math.min(d.length, Math.floor((i + 1) * step));
      for (let j = a; j < b; j += 4) {
        const v = d[j] < 0 ? -d[j] : d[j];
        if (v > m) m = v;
      }
      if (m > out[i]) out[i] = m;
    }
  }
  return out;
}

interface Drag {
  kind: 'scrub' | 'pan' | 'box' | 'move' | 'delay' | 'resize' | 'place' | 'pinch';
  x0: number;
  y0: number;
  t0: number;
  row0: number;
  ids?: NoteId[];
  id?: NoteId;
  wasPlaying?: boolean;
  /** pending placement */
  pos?: Frac;
  key?: number;
  /** current preview */
  dPos?: Frac;
  dRow?: number;
  endPos?: Frac;
  headTime?: number;
  wait?: number;
  x1?: number;
  y1?: number;
  moved?: boolean;
  view0?: number;
  dist0?: number;
  pps0?: number;
  /** when the gesture started (performance.now), for two-finger tap = undo */
  at?: number;
}

/**
 * The note timeline. Horizontal: time runs left to right, one lane per button.
 * Vertical: time runs bottom to top (like falling notes), lanes side by side. Vertical is drawn
 * in the same logical space as horizontal with a rotated transform, so both share every rule.
 */
/** A long press on the timeline: the note under it (if any) and the time it points at. */
export interface TimelineMenu {
  x: number;
  y: number;
  pointerId?: number;
  id: NoteId | null;
  time: number | null;
}

export function Timeline({
  store,
  editor,
  touchSensor,
  vertical = false,
  readonly = false,
  onMenu,
}: {
  store: Store;
  editor: Editor;
  touchSensor: { current: string };
  vertical?: boolean;
  readonly?: boolean;
  /** long press (touch / pen) on a note or a lane opens a ring menu there */
  onMenu?: (r: TimelineMenu) => void;
}) {
  const stopLong = useRef<(() => void) | null>(null);
  const lastType = useRef('mouse');
  const RULER = vertical ? RULER_V : RULER_H;
  const host = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const st = useRef({
    pps: 180,
    hover: null as { x: number; y: number } | null,
    drag: null as Drag | null,
    pointers: new Map<number, { x: number; y: number }>(),
    peaks: null as Float32Array | null,
    peaksFor: null as AudioBuffer | null,
    dpr: 1,
    w: 0,
    h: 0,
  }).current;
  const p = store.player;

  useEffect(() => {
    const c = cv.current!;
    const ro = new ResizeObserver(() => {
      st.dpr = Math.min(devicePixelRatio || 1, 2);
      // logical size: w runs along time, h across the lanes
      st.w = vertical ? c.clientHeight : c.clientWidth;
      st.h = vertical ? c.clientWidth : c.clientHeight;
      c.width = Math.round(c.clientWidth * st.dpr);
      c.height = Math.round(c.clientHeight * st.dpr);
      draw();
    });
    ro.observe(c);
    const onFrame = () => draw();
    p.addEventListener('frame', onFrame);
    p.addEventListener('change', onFrame);
    editor.addEventListener('select', onFrame);
    return () => {
      ro.disconnect();
      p.removeEventListener('frame', onFrame);
      p.removeEventListener('change', onFrame);
      editor.removeEventListener('select', onFrame);
    };
  }, [editor, vertical]);

  // geometry ---------------------------------------------------------------
  // Vertical layout orders keys 8..1 left-to-right followed by T (8 7 6 5 4 3 2 1 T).
  const dispRow = (r: number) => (vertical && r >= 0 && r < 8 ? 7 - r : r);
  const laneH = () => Math.max(10, Math.min(30, (st.h - RULER - 4) / ROWS));
  const rowY = (r: number) => RULER + 2 + dispRow(r) * laneH();
  const viewStart = () => p.displayTime - ((st.w - GUTTER) * 0.25) / st.pps;
  const xOf = (t: number, v0 = viewStart()) => GUTTER + (t - v0) * st.pps;
  const tOf = (x: number, v0 = viewStart()) => v0 + (x - GUTTER) / st.pps;
  const rowAt = (y: number) => {
    const s = Math.floor((y - RULER - 2) / laneH());
    return vertical && s >= 0 && s < 8 ? 7 - s : s;
  };

  function visibleNotes() {
    const c = p.compiled;
    if (!c) return [];
    const v0 = viewStart();
    const v1 = v0 + st.w / st.pps;
    return c.notes.filter((n) => {
      const end = n.type === 'hold' || n.type === 'touchHold' ? n.time + n.dur : n.type === 'slide' ? n.start + n.dur : n.time;
      return end >= v0 - 0.2 && n.time <= v1 + 0.2;
    });
  }

  // Leave the outer part of the star available for moving a zero-wait slide.
  function handleRadius(wait: number) {
    const lh = laneH();
    return wait * st.pps < Math.max(5, lh * 0.42) ? Math.min(6, lh * 0.3) : 9;
  }

  function hit(x: number, y: number): { id: NoteId; tail: boolean; delay?: boolean; n: PNote } | null {
    const r = rowAt(y);
    if (r < 0 || r >= ROWS) return null;
    const lh = laneH();
    const rad = Math.max(5, lh * 0.42);
    let best: { id: NoteId; tail: boolean; delay?: boolean; n: PNote; d: number } | null = null;
    for (const n of visibleNotes()) {
      if (rowOf(n) !== r) continue;
      const x0 = xOf(n.time);
      const len = n.type === 'hold' || n.type === 'touchHold' ? n.dur : n.type === 'slide' ? n.start + n.dur - n.time : 0;
      const x1 = xOf(n.time + len);
      if (!readonly && n.type === 'slide') {
        const radius = handleRadius(n.start - n.time);
        const distance = Math.hypot(x - xOf(n.start), y - rowY(r) - lh / 2);
        if (distance <= radius && (!best?.delay || distance < best.d)) {
          best = { id: idOf(n), tail: false, delay: true, n, d: distance };
        }
      }
      if (best?.delay) continue;
      let d = Infinity;
      let tail = false;
      if (len > 0 && Math.abs(x - x1) <= 6) {
        d = Math.abs(x - x1);
        tail = true;
      } else if (Math.abs(x - x0) <= rad) d = Math.abs(x - x0);
      else if (len > 0 && x > x0 && x < x1) d = rad;
      if (d < (best?.d ?? Infinity)) best = { id: idOf(n), tail, n, d };
    }
    return best;
  }

  // drawing ----------------------------------------------------------------
  /** The note's own sprite from the loaded skin, so the timeline shows real note icons. */
  function spriteFor(n: PNote) {
    const sk = p.sprites;
    if (!sk) return undefined;
    const v = n.break ? '_break' : n.each ? '_each' : '';
    if (n.type === 'touch' || n.type === 'touchHold') return sk.get(n.break ? 'touch_break' : n.each ? 'touch_each' : 'touch') ?? sk.get('touch');
    if (n.type === 'tap' && n.star) return sk.get(n.ex && !n.break ? 'star_ex' : 'star' + v) ?? sk.get('star');
    if (n.type === 'tap' || n.type === 'hold') return sk.get(n.ex && !n.break ? 'tap_ex' : 'tap' + v) ?? sk.get('tap');
    return undefined;
  }

  /** Draws `fn` at (x, y) the right way up on screen (undoes the vertical rotation). */
  function upright(g: CanvasRenderingContext2D, x: number, y: number, fn: () => void) {
    g.save();
    g.translate(x, y);
    if (vertical) g.rotate(Math.PI / 2);
    fn();
    g.restore();
  }
  /** Text that stays readable in both orientations; `v` overrides alignment for the vertical layout. */
  function txt(g: CanvasRenderingContext2D, s: string, x: number, y: number, v?: { align?: CanvasTextAlign; base?: CanvasTextBaseline; dx?: number; dy?: number }) {
    if (!vertical) return g.fillText(s, x, y);
    const a = g.textAlign;
    const b = g.textBaseline;
    upright(g, x + (v?.dx ?? 0), y + (v?.dy ?? 0), () => {
      if (v?.align) g.textAlign = v.align;
      if (v?.base) g.textBaseline = v.base;
      g.fillText(s, 0, 0);
    });
    g.textAlign = a;
    g.textBaseline = b;
  }

  function draw() {
    const c = cv.current;
    if (!c || !st.w) return;
    const g = c.getContext('2d')!;
    const { dpr, w, h } = st;
    // vertical: logical x (time) goes up the screen, logical y (lanes) goes right
    if (vertical) g.setTransform(0, -dpr, dpr, 0, 0, w * dpr);
    else g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#121212';
    g.fillRect(0, 0, w, h);
    const lh = laneH();
    const v0 = viewStart();
    const v1 = v0 + (w - GUTTER) / st.pps;
    const time = p.displayTime;

    // lanes
    for (let r = 0; r < ROWS; r++) {
      g.fillStyle = r === 8 ? '#161a20' : r % 2 ? '#141414' : '#171717';
      g.fillRect(GUTTER, rowY(r), w - GUTTER, lh);
    }
    // waveform
    const buf = p.musicBuffer;
    if (buf && st.peaksFor !== buf) {
      st.peaks = peaks(buf);
      st.peaksFor = buf;
    }
    if (buf && st.peaks) {
      const pk = st.peaks;
      const mid = RULER + 2 + (lh * 8) / 2;
      const amp = (lh * 8) / 2;
      g.fillStyle = 'rgba(255,255,255,0.07)';
      g.beginPath();
      const first = p.data.first;
      for (let x = GUTTER; x < w; x++) {
        const at = (tOf(x, v0) + first) * 200;
        const v = at >= 0 && at < pk.length ? pk[at | 0] : 0;
        g.rect(x, mid - v * amp, 1, Math.max(1, v * amp * 2));
      }
      g.fill();
    }

    // grid
    const tm = p.compiled?.timing;
    if (tm) {
      const div = editor.divisor;
      const pa = Math.max(0, Math.floor(tm.posAt(v0) * div));
      const pb = Math.ceil(tm.posAt(v1) * div);
      const minPx = (tm.timeAt((pa + 1) / div) - tm.timeAt(pa / div)) * st.pps;
      const stride = minPx < 4 ? Math.ceil(4 / Math.max(minPx, 0.01)) : 1;
      g.font = '10px ui-monospace, monospace';
      g.textBaseline = 'middle';
      for (let k = pa; k <= pb; k++) {
        const isMeasure = k % div === 0;
        const isBeat = (k * 4) % div === 0;
        if (!isMeasure && !isBeat && k % stride) continue;
        const x = Math.round(xOf(tm.timeAt(k / div), v0)) + 0.5;
        if (x < GUTTER) continue;
        g.fillStyle = snapColor(k, div);
        g.fillRect(x, isMeasure ? 0 : RULER, isMeasure ? 1.5 : 1, h);
        if (isMeasure) {
          g.fillStyle = '#a3a3a3';
          txt(g, String(k / div + 1), x + 4, RULER / 2, { align: 'left', base: 'bottom', dx: -2, dy: -RULER / 2 + 3 });
        }
      }
    }
    // ruler
    g.fillStyle = 'rgba(255,255,255,0.02)';
    g.fillRect(GUTTER, 0, w - GUTTER, RULER);
    // timing events
    if (tm && p.compiled) {
      g.font = '600 10px ui-monospace, monospace';
      for (const s of tm.segs) {
        const x = xOf(s.time, v0);
        if (x < GUTTER - 40 || x > w) continue;
        g.fillStyle = '#f5b83d';
        g.fillRect(x, 0, 2, RULER);
        txt(g, `${+s.bpm.toFixed(3)}`, x + 5, RULER / 2 + 0.5, { align: 'right', base: 'top', dx: -3, dy: RULER / 2 - 3 });
      }
      for (const e of tm.hs) {
        const x = xOf(e.time, v0);
        if (x < GUTTER - 40 || x > w) continue;
        g.fillStyle = '#7cc4ff';
        g.fillRect(x, RULER - 6, 2, 6);
        txt(g, `HS${e.value}`, x + 5, RULER - 4, { align: 'left', base: 'top', dx: -7, dy: 7 - RULER });
      }
    }

    // notes
    const sel = editor.selection;
    const d = st.drag;
    const rad = Math.max(4, lh * 0.36);
    const notes = visibleNotes();
    const handles: { x: number; y: number; color: string; wait: number; active: boolean }[] = [];

    for (const pass of [0, 1]) {
      for (const n of notes) {
        const id = idOf(n);
        const selected = sel.has(id);
        if ((pass === 1) !== selected) continue;
        let t = n.time;
        let row = rowOf(n);
        let extra = 0;
        if (d && selected && d.kind === 'move' && d.dPos && tm) {
          const np = toNum(editor.posOf(id) ?? frac(0)) + toNum(d.dPos);
          t = tm.timeAt(np);
          if (row < 8) row = rotKey(row + 1, d.dRow ?? 0) - 1;
        }
        if (d && d.kind === 'resize' && d.id === id && d.endPos && tm) {
          const end = tm.timeAt(d.endPos);
          const cur = n.type === 'slide' ? n.start + n.dur : n.type === 'hold' || n.type === 'touchHold' ? n.time + n.dur : n.time;
          extra = end - cur;
        }
        const x = xOf(t, v0);
        const y = rowY(row) + lh / 2;
        const col = noteColor(n);
        if (n.type === 'hold' || n.type === 'touchHold') {
          const x1 = xOf(t + n.dur + extra, v0);
          g.fillStyle = col;
          g.globalAlpha = 0.55;
          roundRect(g, x - rad, y - rad * 0.7, Math.max(rad * 2, x1 - x + rad), rad * 1.4, rad * 0.7);
          g.fill();
          g.globalAlpha = 1;
        }
        if (n.type === 'slide') {
          // Like Visual maimai: wait on the start lane, then travel to the lane of each
          // segment's end key, with the arrow landing on the end lane.
          const active = d?.kind === 'delay' && d.id === id;
          const wait = active && d.wait !== undefined ? d.wait : n.start - n.time;
          const xs = xOf(t + wait, v0);
          const xe = xOf(t + wait + n.dur + extra, v0);
          if (!readonly) handles.push({ x: xs, y, color: col, wait, active });
          const shift = row - rowOf(n);
          const laneY = (k: number) => rowY(((k - 1 + shift) % 8 + 8) % 8) + lh / 2;
          const pts: [number, number][] = [[xs, y]];
          const segs = n.segments.length ? n.segments : [`${n.key}-${n.end}`];
          segs.forEach((sg, i) => {
            const m = sg.match(/(\d)\D*$/);
            const k = i === segs.length - 1 ? n.end : m ? +m[1] : n.end;
            pts.push([xs + ((xe - xs) * (i + 1)) / segs.length, laneY(k)]);
          });
          g.strokeStyle = col;
          g.globalAlpha = 0.75;
          g.lineWidth = 1.5;
          g.setLineDash([2, 3]);
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(xs, y);
          g.stroke();
          g.setLineDash([]);
          g.lineWidth = Math.max(3, rad * 0.55);
          g.lineJoin = 'round';
          g.lineCap = 'round';
          g.beginPath();
          g.moveTo(pts[0][0], pts[0][1]);
          for (const q of pts.slice(1)) g.lineTo(q[0], q[1]);
          g.stroke();
          g.globalAlpha = 1;
          // chevrons along the path, then a filled head on the end lane
          const [ax, ay] = pts[pts.length - 2];
          const [bx, by] = pts[pts.length - 1];
          const ang = Math.atan2(by - ay, bx - ax);
          const ah = Math.max(7, rad * 0.95);
          g.fillStyle = col;
          g.beginPath();
          g.moveTo(bx + Math.cos(ang) * ah * 0.6, by + Math.sin(ang) * ah * 0.6);
          g.lineTo(bx + Math.cos(ang + 2.5) * ah, by + Math.sin(ang + 2.5) * ah);
          g.lineTo(bx + Math.cos(ang - 2.5) * ah, by + Math.sin(ang - 2.5) * ah);
          g.closePath();
          g.fill();
          g.strokeStyle = 'rgba(0,0,0,.55)';
          g.lineWidth = 1;
          g.stroke();
          if (xe - xs > 36) {
            g.font = '600 10px ui-monospace, monospace';
            g.fillStyle = '#fff';
            g.textBaseline = 'middle';
            const label = n.segments.map((s) => s.slice(1)).join('');
            txt(g, label, xs + 9, y - rad - 3 < rowY(row) ? y + 0.5 : y - rad, { align: 'left', base: 'middle', dx: 0, dy: 0 });
          }
          if (n.head === 'none' || n.head === 'sudden') continue;
          // star head drawn by its tap entry when present; a slide with its own head has none
          continue;
        }
        g.fillStyle = col;
        const spr = spriteFor(n);
        if (spr) {
          const sz = rad * (n.type === 'touch' || n.type === 'touchHold' ? 2.3 : n.type === 'tap' && n.star ? 2.9 : 2.6);
          upright(g, x, y, () => g.drawImage(spr as CanvasImageSource, -sz / 2, -sz / 2, sz, sz));
        } else if (n.type === 'tap' && n.star) star(g, x, y, rad * 1.15);
        else if (n.type === 'touch' || n.type === 'touchHold') {
          g.beginPath();
          g.moveTo(x, y - rad);
          g.lineTo(x + rad, y);
          g.lineTo(x, y + rad);
          g.lineTo(x - rad, y);
          g.closePath();
          g.fill();
        } else {
          g.beginPath();
          g.arc(x, y, rad, 0, Math.PI * 2);
          g.fill();
        }
        if ((n.type === 'touch' || n.type === 'touchHold') && spr) {
          g.font = `700 ${Math.max(9, rad * 0.95)}px ShareTechMono, ui-monospace, monospace`;
          g.textAlign = 'center';
          g.textBaseline = 'top';
          g.fillStyle = '#d4d4d4';
          if (vertical) txt(g, n.sensor === 'C1' || n.sensor === 'C2' ? 'C' : n.sensor, x, y, { align: 'center', base: 'middle', dy: 0 });
          else g.fillText(n.sensor === 'C1' || n.sensor === 'C2' ? 'C' : n.sensor, x, y + rad * 1.2);
          g.textAlign = 'left';
        }
        if (n.ex && !spr) {
          g.strokeStyle = '#fff';
          g.lineWidth = 1.5;
          g.beginPath();
          g.arc(x, y, rad + 2.5, 0, Math.PI * 2);
          g.stroke();
        }
        if ((n.type === 'touch' || n.type === 'touchHold') && !spr) {
          g.fillStyle = '#0d0d0d';
          g.font = `700 ${Math.max(8, rad)}px ui-monospace, monospace`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          txt(g, n.sensor === 'C1' || n.sensor === 'C2' ? 'C' : n.sensor, x, y + 0.5);
          g.textAlign = 'left';
        }
      }
      if (pass === 0) continue;
    }
    // selection outlines
    for (const n of notes) {
      if (!sel.has(idOf(n))) continue;
      let t = n.time;
      let row = rowOf(n);
      if (d && d.kind === 'move' && d.dPos && tm) {
        t = tm.timeAt(toNum(editor.posOf(idOf(n)) ?? frac(0)) + toNum(d.dPos));
        if (row < 8) row = rotKey(row + 1, d.dRow ?? 0) - 1;
      }
      const x = xOf(t, v0);
      const y = rowY(row) + lh / 2;
      g.strokeStyle = '#fff';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(x, y, rad + 3, 0, Math.PI * 2);
      g.stroke();
    }

    // placement ghost
    const hv = st.hover;
    const hovered = hv && !d && handles.find(h =>
      Math.hypot(hv.x - h.x, hv.y - h.y) <= handleRadius(h.wait));
    if (hv && !hovered && !d && editor.tool !== 'select' && tm) {
      const r = rowAt(hv.y);
      const wantTouch = editor.tool === 'touch' || editor.tool === 'touchHold';
      if (r >= 0 && r < ROWS && (r === 8) === wantTouch) {
        const pos = editor.snap(tOf(hv.x, v0));
        const x = xOf(tm.timeAt(pos), v0);
        const y = rowY(r) + lh / 2;
        g.globalAlpha = 0.4;
        g.fillStyle = '#fff';
        g.beginPath();
        g.arc(x, y, rad, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = 1;
      }
    }
    if (d && d.kind === 'place' && d.pos && tm) {
      const x = xOf(tm.timeAt(d.pos), v0);
      const x1 = d.endPos ? xOf(tm.timeAt(d.endPos), v0) : x;
      const y = rowY(d.row0) + lh / 2;
      g.globalAlpha = 0.6;
      g.fillStyle = '#fff';
      roundRect(g, x - rad, y - rad * 0.7, Math.max(rad * 2, x1 - x + rad), rad * 1.4, rad * 0.7);
      g.fill();
      g.globalAlpha = 1;
    }
    if (d && d.kind === 'box' && d.x1 !== undefined && d.y1 !== undefined) {
      g.fillStyle = 'rgba(255,255,255,0.08)';
      g.strokeStyle = 'rgba(255,255,255,0.5)';
      g.lineWidth = 1;
      const bx = Math.min(d.x0, d.x1);
      const by = Math.min(d.y0, d.y1);
      g.fillRect(bx, by, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
      g.strokeRect(bx + 0.5, by + 0.5, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
    }

    // Draw above heads and placement ghosts, including when the wait is zero.
    for (const h of handles) {
      const hot = h.active || h === hovered;
      g.beginPath();
      g.arc(h.x, h.y, Math.min(lh * 0.32, hot ? 6 : 5), 0, Math.PI * 2);
      g.fillStyle = hot ? '#fff' : '#171717';
      g.fill();
      g.strokeStyle = hot ? h.color : '#fff';
      g.lineWidth = 2;
      g.stroke();
      if (hot) upright(g, h.x, h.y, () => {
        const label = translate('slideWait') + ' ' + h.wait.toFixed(3) + ' s';
        g.font = '600 12px sans-serif';
        const width = g.measureText(label).width + 14;
        const left = Math.max((vertical ? RULER : GUTTER) - (vertical ? h.y : h.x),
          Math.min(-width / 2, (vertical ? st.h - h.y : st.w - h.x) - width));
        const top = (vertical ? st.w - h.x : h.y) < 34 ? 10 : -32;
        g.fillStyle = '#080808';
        roundRect(g, left, top, width, 22, 5);
        g.fill();
        g.fillStyle = '#fff';
        g.textAlign = 'left';
        g.textBaseline = 'middle';
        g.fillText(label, left + 7, top + 11);
      });
    }

    // gutter labels
    g.fillStyle = '#0d0d0d';
    g.fillRect(0, 0, GUTTER, h);
    g.fillStyle = '#6b6b6b';
    g.font = '600 11px ui-monospace, monospace';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let r = 0; r < ROWS; r++) txt(g, r === 8 ? 'T' : String(r + 1), GUTTER / 2, rowY(r) + lh / 2 + 0.5);
    g.fillStyle = '#a3a3a3';
    g.font = '10px ui-monospace, monospace';
    if (!vertical) g.fillText(fmtTime(time, true).replace(/^0:/, ''), GUTTER / 2, RULER / 2);
    g.textAlign = 'left';

    // playhead
    const px = Math.round(xOf(time, v0));
    g.fillStyle = '#fff';
    g.fillRect(px, 0, 2, h);
    g.beginPath();
    g.moveTo(px - 5, 0);
    g.lineTo(px + 7, 0);
    g.lineTo(px + 1, 7);
    g.fill();
  }

  // input ------------------------------------------------------------------
  const local = (e: PointerEvent | WheelEvent | MouseEvent) => {
    const r = cv.current!.getBoundingClientRect();
    return vertical ? { x: r.bottom - e.clientY, y: e.clientX - r.left } : { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onDown = (e: PointerEvent) => {
    lastType.current = e.pointerType;
    const c = cv.current!;
    c.setPointerCapture(e.pointerId);
    const { x, y } = local(e);
    st.pointers.set(e.pointerId, { x, y });
    host.current?.closest<HTMLElement>('.ed')?.focus?.();
    stopLong.current?.();
    stopLong.current = null;
    if (st.pointers.size === 2) {
      const [a, b] = [...st.pointers.values()];
      st.drag = { kind: 'pinch', x0: (a.x + b.x) / 2, y0: 0, t0: p.currentTime, row0: 0, dist0: Math.abs(a.x - b.x) || 1, pps0: st.pps, at: performance.now() };
      return;
    }
    if (e.button === 2) return;
    const t = tOf(x);
    const row = rowAt(y);
    if (onMenu && y >= RULER && x >= GUTTER) {
      stopLong.current = watchLongPress(e, () => {
        stopLong.current = null;
        if (st.pointers.size !== 1) return;
        const h = hit(x, y);
        // the press becomes the menu: drop the drag it started (nothing was placed or moved yet)
        st.drag = null;
        draw();
        onMenu({ x: e.clientX, y: e.clientY, pointerId: e.pointerId, id: h?.id ?? null, time: h ? null : t });
      });
    }
    const base: Drag = { kind: 'scrub', x0: x, y0: y, t0: t, row0: row, wasPlaying: !p.paused, view0: p.currentTime };
    if (y < RULER || x < GUTTER) {
      if (!p.paused) p.pause();
      p.seek(t);
      st.drag = base;
      return;
    }
    const h = hit(x, y);
    if (h) {
      if (e.shiftKey || e.ctrlKey || e.metaKey) editor.select([h.id], 'toggle');
      else if (!editor.selection.has(h.id)) editor.select([h.id]);
      if (h.delay) {
        st.drag = { ...base, kind: 'delay', id: h.id, headTime: h.n.time };
        draw();
        return;
      }
      st.drag = h.tail
        ? { ...base, kind: 'resize', id: h.id }
        : { ...base, kind: 'move', ids: [...editor.selection], dPos: frac(0), dRow: 0 };
      return;
    }
    const tool = editor.tool;
    const touchRow = row === 8;
    if (tool !== 'select' && row >= 0 && row < ROWS && (touchRow === (tool === 'touch' || tool === 'touchHold'))) {
      const pos = editor.snap(t);
      st.drag = { ...base, kind: 'place', pos, key: row + 1 };
      draw();
      return;
    }
    if (e.pointerType === 'mouse') {
      if (!(e.shiftKey || e.ctrlKey || e.metaKey)) editor.clearSelection();
      st.drag = { ...base, kind: 'box', x1: x, y1: y };
    } else st.drag = { ...base, kind: 'pan' };
  };

  const onMove = (e: PointerEvent) => {
    const { x, y } = local(e);
    if (st.pointers.has(e.pointerId)) st.pointers.set(e.pointerId, { x, y });
    const d = st.drag;
    if (!d) {
      if (e.pointerType === 'mouse') {
        st.hover = { x, y };
        const h = hit(x, y);
        cv.current!.style.cursor = h ? (h.tail || h.delay ? (vertical ? 'ns-resize' : 'ew-resize') : 'grab') : y < RULER ? (vertical ? 'row-resize' : 'col-resize') : editor.tool === 'select' ? 'default' : 'crosshair';
        draw();
      }
      return;
    }
    d.moved ||= Math.abs(x - d.x0) > 3 || Math.abs(y - d.y0) > 3;
    const tm = p.compiled?.timing;
    switch (d.kind) {
      case 'pinch': {
        const [a, b] = [...st.pointers.values()];
        if (!a || !b) return;
        st.pps = clampPps((d.pps0! * Math.abs(a.x - b.x)) / d.dist0!);
        draw();
        return;
      }
      case 'scrub':
        p.seek(tOf(x));
        return;
      case 'pan': {
        if (!d.moved) return;
        const dt = (x - d.x0) / st.pps;
        if (!p.paused) p.pause();
        p.seek(d.view0! - dt);
        return;
      }
      case 'box':
        d.x1 = x;
        d.y1 = y;
        draw();
        return;
      case 'move': {
        if (!tm || !d.moved) return;
        const dp = sub(editor.snap(tOf(x, viewStartFor(d))), editor.snap(d.t0));
        d.dPos = dp;
        const r = rowAt(y);
        d.dRow = d.row0 < 8 && r >= 0 && r < 8 ? r - d.row0 : 0;
        draw();
        return;
      }
      case 'delay': {
        if (!tm || !d.moved) return;
        const target = tOf(x, viewStartFor(d));
        const time = target <= d.headTime! ? d.headTime! : tm.timeAt(editor.snap(target));
        d.wait = Math.max(0, Math.round((time - d.headTime!) * 1000) / 1000);
        draw();
        return;
      }
      case 'resize':
      case 'place': {
        if (!tm) return;
        const id = d.id;
        const start = d.kind === 'place' ? d.pos! : editor.posOf(id!);
        if (!start) return;
        let end = editor.snap(tOf(x, viewStartFor(d)));
        if (d.kind === 'resize') {
          const n = editor.note(id!);
          if (n?.kind === 'slide') {
            // slide end: keep at least one grid step after the wait
            const timing = slideTimingSegment(n.paths[0]).dur;
            const wait = timing?.wait ?? 60 / (timing?.bpm ?? tm.bpmAt(start));
            const launch = tm.posAt(tm.timeAt(start) + wait);
            const minEnd = frac(Math.floor(launch * editor.divisor + 1e-8) + 1, editor.divisor);
            if (cmp(end, minEnd) < 0) end = minEnd;
          }
        }
        if (cmp(end, start) <= 0) end = frac(start.n * editor.divisor + start.d, start.d * editor.divisor);
        d.endPos = end;
        draw();
        return;
      }
    }
  };

  // while dragging, the view does not move with the playhead
  const viewStartFor = (d: Drag) => (d.view0 ?? p.currentTime) - ((st.w - GUTTER) * 0.25) / st.pps;

  const onUp = (e: PointerEvent) => {
    st.pointers.delete(e.pointerId);
    const d = st.drag;
    st.drag = null;
    if (!d) return;
    const tm = p.compiled?.timing;
    switch (d.kind) {
      case 'pinch':
        // a quick two-finger tap that did not zoom: undo, as in drawing apps
        if (performance.now() - (d.at ?? 0) < 260 && Math.abs(st.pps / (d.pps0 ?? st.pps) - 1) < 0.08 && !readonly) editor.undo();
        break;
      case 'scrub':
      case 'pan':
        if (d.kind === 'pan' && !d.moved) {
          // a tap on an empty lane with the select tool: seek there
          p.seek(editor.timeOf(editor.snap(d.t0)));
        }
        if (d.wasPlaying) void p.play();
        break;
      case 'box': {
        if (!d.moved) {
          p.seek(editor.timeOf(editor.snap(d.t0)));
          break;
        }
        const ta = tOf(Math.min(d.x0, d.x1!), viewStartFor(d));
        const tb = tOf(Math.max(d.x0, d.x1!), viewStartFor(d));
        const sa = Math.floor((Math.min(d.y0, d.y1!) - RULER - 2) / laneH());
        const sb = Math.floor((Math.max(d.y0, d.y1!) - RULER - 2) / laneH());
        const ids = (p.compiled?.notes ?? []).filter((n) => {
          const dr = dispRow(rowOf(n));
          return n.time >= ta && n.time <= tb && dr >= sa && dr <= sb;
        }).map(idOf);
        editor.select(ids, e.shiftKey ? 'add' : 'set');
        break;
      }
      case 'move':
        if (d.moved && d.dPos && (d.dPos.n !== 0 || d.dRow)) {
          const dr = d.dRow ?? 0;
          editor.move(d.ids!, d.dPos, dr ? (n) => shiftKey(n, dr) : undefined);
        } else if (!d.moved && !e.shiftKey) {
          const h = hit(d.x0, d.y0);
          if (h) {
            editor.select([h.id]);
            if (p.settings.seekOnSelect) p.seek(h.n.time);
          }
        }
        break;
      case 'delay':
        if (e.type !== 'pointercancel' && d.id && d.wait !== undefined) {
          editor.update([d.id], (n) => setSlideWait(n, d.wait), 'Slide delay');
        }
        break;
      case 'resize':
        if (d.endPos && d.id && tm) {
          const start = editor.posOf(d.id)!;
          editor.update([d.id], (n) => setLength(n, start, d.endPos!, tm), 'Change length');
        }
        break;
      case 'place': {
        if (!d.pos || !tm) break;
        const f = editor.flags;
        const len = d.endPos ? durFromFrac(sub(d.endPos, d.pos)) : editor.holdLen;
        let note: Note;
        switch (editor.tool) {
          case 'hold':
            note = make.hold(d.key!, f, len);
            break;
          case 'touchHold':
            note = make.touchHold(touchSensor.current === 'C' ? 'C' : touchSensor.current, f, len);
            break;
          case 'touch':
            note = make.touch(touchSensor.current, f);
            break;
          case 'slide':
            note = make.slide(d.key!, '-', [rotKey(d.key!, 4)], f, d.endPos ? durFromFrac(sub(d.endPos, d.pos)) : editor.slideLen);
            break;
          default:
            note = make.tap(d.key!, f);
        }
        const existing = editor.findAt(d.pos, note);
        if (existing) editor.select([existing]);
        else editor.addNotes(d.pos, [note]);
        break;
      }
    }
    draw();
  };

  const edRef = useRef(editor);
  edRef.current = editor;
  const scroller = useRef<ReturnType<typeof createGridScroller> | null>(null);
  useEffect(() => {
    const s = createGridScroller(p, () => edRef.current);
    scroller.current = s;
    return () => s.stop();
  }, [p]);

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      // osu!lazer style: Ctrl + Wheel steps beat-snap divisor (white 1/4, red 1/8, purple 1/12, blue 1/16, ...)
      const dir = e.deltaY < 0 ? 1 : -1;
      const next = stepDivisor(edRef.current, dir);
      store.notify(`1/${next}`);
      draw();
      return;
    }
    if (e.altKey) {
      st.pps = clampPps(st.pps * Math.exp(-e.deltaY * 0.002));
      draw();
      return;
    }
    const delta = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : vertical ? -e.deltaY : e.deltaY) * (e.deltaMode === 1 ? 16 : 1);
    scroller.current?.scroll(delta, e.shiftKey);
  };

  useEffect(() => {
    const c = cv.current!;
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => c.removeEventListener('wheel', onWheel);
  }, [editor, vertical]);

  const zoomBy = (factor: number) => {
    st.pps = clampPps(st.pps * factor);
    draw();
  };

  return (
    <div class={'timeline' + (vertical ? ' vertical' : '')} ref={host}>
      <canvas
        ref={cv}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerLeave={() => {
          st.hover = null;
          draw();
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          // a long press on a phone also fires contextmenu: it must not delete the note it holds
          if (lastType.current !== 'mouse') return;
          const { x, y } = local(e);
          const h = hit(x, y);
          if (h) editor.remove([h.id]);
        }}
        onDblClick={(e) => {
          const { x, y } = local(e);
          if (!hit(x, y)) p.seek(editor.timeOf(editor.snap(tOf(x))));
        }}
      />
      <div class="tl-zoom" onPointerDown={(e) => e.stopPropagation()}>
        <button type="button" title="Zoom in (Alt+Wheel)" aria-label="Zoom in" onClick={() => zoomBy(1.28)}>
          <Icon name="zoomin" size={14} />
        </button>
        <button type="button" title="Zoom out (Alt+Wheel)" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.28)}>
          <Icon name="zoomout" size={14} />
        </button>
      </div>
    </div>
  );
}

const clampPps = (v: number) => Math.max(15, Math.min(3000, v));

function shiftKey(n: Note, dr: number): Note {
  const c = structuredClone(n);
  if (c.kind === 'tap' || c.kind === 'hold') c.key = rotKey(c.key, dr);
  else if (c.kind === 'slide') {
    c.key = rotKey(c.key, dr);
    for (const pth of c.paths) for (const s of pth.segments) if (s.shape !== 'code') s.keys = s.keys.map((k) => rotKey(k, dr));
  }
  return c;
}

/** New length for a hold (end − start) or slide (end − start − wait). */
function setLength(n: Note, start: Frac, end: Frac, tm: { timeAt(p: Frac | number): number; bpmAt(p: Frac | number): number }): Note {
  const c = structuredClone(n);
  const len = sub(end, start);
  if (c.kind === 'hold' || c.kind === 'touchHold') c.dur = durFromFrac(len);
  else if (c.kind === 'slide') {
    const path = c.paths[0];
    const timing = slideTimingSegment(path).dur;
    const wait = timing?.wait;
    const bpm = timing?.bpm;
    const seconds = tm.timeAt(end) - tm.timeAt(start) - (wait ?? 60 / (bpm ?? tm.bpmAt(start)));
    if (seconds > 0) {
      const last = path.segments[path.segments.length - 1];
      for (const s of path.segments) delete s.dur;
      if (wait !== undefined) last.dur = { sec: seconds, wait };
      else if (bpm !== undefined) last.dur = { ...durFromFrac(frac(seconds * bpm / 240)), bpm };
      else last.dur = durFromFrac(frac(seconds * tm.bpmAt(start) / 240));
    }
  }
  return c;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, w, h, Math.min(r, h / 2, w / 2));
  else g.rect(x, y, w, h);
}

function star(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
  g.fill();
}

export { parseId };
