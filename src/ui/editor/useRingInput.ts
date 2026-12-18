import { useEffect, useRef, useState } from 'preact/hooks';
import type { PNote } from '../../core/compile';
import type { Note } from '../../core/model';
import { make, noteId, type Editor, type NoteId, type Tool } from '../../editor/editor';
import { t } from '../i18n';
import type { MarkItem } from './MarkingMenu';
import { noteMenu, placeFlagItems } from './menus';
import { keyAt, rankCandidates, sensorAt, slideCandidates, type SlideCandidate } from '../../editor/ring';
import type { FrameView, Player } from '../../player/player';
import { keyPos, RING, sensorPos } from '../../render/geom';

type Pt = [number, number];
type Target = { kind: 'key'; key: number } | { kind: 'sensor'; sensor: string };

/** A slide just placed whose shape can still be switched from the chips. */
export interface SlideChoice {
  id: NoteId;
  from: number;
  cands: SlideCandidate[];
  chosen: number;
}

interface State {
  hover: Target | null;
  stroke: Pt[] | null;
  from: number | null;
  /** first key typed for a keyboard slide */
  keyFrom: number | null;
  /** the press turned into a long-press menu: its release places nothing */
  aborted: boolean;
}

const HIT = 0.95; // u

/**
 * Pointer and keyboard input on the ring: places notes with the current
 * tool at the snapped playhead, selects visible notes with the select
 * tool, draws slides by dragging between buttons, and paints the overlay.
 */
export function useRingInput(player: Player, editor: Editor, readonly: boolean) {
  const st = useRef<State>({ hover: null, stroke: null, from: null, keyFrom: null, aborted: false });
  const [choice, setChoice] = useState<SlideChoice | null>(null);
  const choiceRef = useRef(choice);
  choiceRef.current = choice;

  const toUnits = (e: PointerEvent): Pt => {
    const c = player.canvas;
    const r = c.getBoundingClientRect();
    const sx = c.width / (r.width || 1);
    const sy = c.height / (r.height || 1);
    const v = player.view();
    const k = v.unit;
    const px = (e.clientX - r.left) * sx;
    const py = (e.clientY - r.top) * sy;
    return [(px - (v.x + v.size / 2)) / k, -(py - (v.y + v.size / 2)) / k];
  };

  const targetAt = (u: Pt): Target =>
    editor.tool === 'touch' || editor.tool === 'touchHold' ? { kind: 'sensor', sensor: sensorAt(u[0], u[1]) } : { kind: 'key', key: keyAt(u[0], u[1]) };

  /** Visible notes near the playhead, nearest to the point first. */
  const pick = (u: Pt): PNote | null => {
    const c = player.compiled;
    if (!c) return null;
    const t = player.currentTime;
    let best: PNote | null = null;
    let bd = HIT;
    for (const n of c.notes) {
      const end = n.type === 'hold' || n.type === 'touchHold' ? n.time + n.dur : n.type === 'slide' ? n.start + n.dur : n.time;
      if (t < n.time - 0.35 || t > end + 0.05) continue;
      const p = n.type === 'touch' || n.type === 'touchHold' ? sensorPos(n.sensor) : keyPos(n.key, RING);
      const d = Math.hypot(p[0] - u[0], p[1] - u[1]) + Math.abs(n.time - t) * 0.6;
      if (d < bd) {
        bd = d;
        best = n;
      }
    }
    return best;
  };

  const placeAt = (target: Target) => {
    const pos = editor.snap(player.currentTime);
    const f = editor.flags;
    let n: Note;
    switch (editor.tool) {
      case 'hold':
        n = make.hold((target as { key: number }).key, f, editor.holdLen);
        break;
      case 'touch':
        n = make.touch((target as { sensor: string }).sensor, f);
        break;
      case 'touchHold':
        n = make.touchHold((target as { sensor: string }).sensor, f, editor.holdLen);
        break;
      default:
        n = make.tap((target as { key: number }).key, f);
    }
    return editor.addNotes(pos, [n]);
  };

  const placeSlide = (from: number, to: number, stroke: Pt[]) => {
    const cands = rankCandidates(stroke, slideCandidates(from, to));
    if (!cands.length) return;
    // keep one entry per distinct path shape
    const uniq: SlideCandidate[] = [];
    for (const c of cands) if (!uniq.some((u) => samePath(u.path, c.path))) uniq.push(c);
    const best = uniq[0];
    const pos = editor.snap(player.currentTime);
    const ids = editor.addNotes(pos, [make.slide(from, best.shape, best.keys, editor.flags, editor.slideLen)], 'Add slide');
    if (ids[0]) setChoice({ id: ids[0], from, cands: uniq.slice(0, 6), chosen: 0 });
  };

  const choose = (i: number) => {
    const c = choiceRef.current;
    if (!c) return;
    const cand = c.cands[i];
    editor.update([c.id], (n) => {
      if (n.kind !== 'slide') return;
      const seg = n.paths[0].segments[0];
      seg.shape = cand.shape;
      seg.keys = [...cand.keys];
    }, 'Slide shape');
    setChoice({ ...c, chosen: i });
  };

  // clear the chips when the selection moves away from that slide
  useEffect(() => {
    const onSel = () => {
      const c = choiceRef.current;
      if (c && (!editor.selection.has(c.id) || editor.selection.size !== 1)) setChoice(null);
    };
    editor.addEventListener('select', onSel);
    return () => editor.removeEventListener('select', onSel);
  }, [editor]);

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const u = toUnits(e);
    const r = Math.hypot(u[0], u[1]);
    if (r > 5.6) return;
    st.current.aborted = false;
    if (editor.tool === 'select' || readonly) {
      const n = pick(u);
      const additive = e.shiftKey || e.ctrlKey || e.metaKey;
      if (n) editor.select([noteId(n.groupId, n.index)], additive ? 'toggle' : 'set');
      else if (!additive) editor.clearSelection();
      player.invalidate();
      return;
    }
    e.preventDefault();
    const canvas = player.canvas;
    canvas.setPointerCapture(e.pointerId);
    const s = st.current;
    s.hover = targetAt(u);
    if (editor.tool === 'slide') {
      s.from = keyAt(u[0], u[1]);
      s.stroke = [keyPos(s.from), u];
    }
    player.invalidate();
    const move = (ev: PointerEvent) => {
      const p = toUnits(ev);
      if (s.stroke) s.stroke.push(p);
      else s.hover = targetAt(p);
      player.invalidate();
    };
    const up = (ev: PointerEvent) => {
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      const p = toUnits(ev);
      if (ev.type === 'pointerup' && !s.aborted) {
        if (s.stroke && s.from != null) {
          const to = keyAt(p[0], p[1]);
          const far = Math.hypot(p[0], p[1]) > 2.6 || s.stroke.length > 3;
          if (to !== s.from && far) placeSlide(s.from, to, [...s.stroke, keyPos(to)]);
        } else if (s.hover) placeAt(s.hover);
      }
      s.stroke = null;
      s.from = null;
      if (e.pointerType !== 'mouse') s.hover = null;
      player.invalidate();
    };
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
  };

  const onHover = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || st.current.stroke) return;
    const u = toUnits(e);
    const next = editor.tool === 'select' || readonly || Math.hypot(u[0], u[1]) > 5.6 ? null : targetAt(u);
    const cur = st.current.hover;
    if (JSON.stringify(next) !== JSON.stringify(cur)) {
      st.current.hover = next;
      player.invalidate();
    }
  };

  useEffect(() => {
    const c = player.canvas;
    const leave = () => {
      st.current.hover = null;
      player.invalidate();
    };
    c.addEventListener('pointermove', onHover);
    c.addEventListener('pointerleave', leave);
    return () => {
      c.removeEventListener('pointermove', onHover);
      c.removeEventListener('pointerleave', leave);
    };
  });

  /** Number keys 1–8: place with the current tool (slides take two keys). */
  const key = (k: number) => {
    if (readonly) return false;
    const s = st.current;
    if (editor.tool === 'select') return false;
    if (editor.tool === 'touch' || editor.tool === 'touchHold') {
      placeAt({ kind: 'sensor', sensor: 'A' + k });
      return true;
    }
    if (editor.tool === 'slide') {
      if (s.keyFrom == null || s.keyFrom === k) {
        s.keyFrom = k;
        s.hover = { kind: 'key', key: k };
        player.invalidate();
        return true;
      }
      const from = s.keyFrom;
      s.keyFrom = null;
      s.hover = null;
      placeSlide(from, k, [keyPos(from), keyPos(k)]);
      return true;
    }
    placeAt({ kind: 'key', key: k });
    return true;
  };

  const overlay = (ctx: CanvasRenderingContext2D, v: FrameView) => {
    const k = v.unit;
    const cx = v.x + v.size / 2;
    const cy = v.y + v.size / 2;
    const X = (p: Pt) => cx + p[0] * k;
    const Y = (p: Pt) => cy - p[1] * k;
    const s = st.current;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // selection markers for notes near the playhead
    const c = player.compiled;
    if (c && editor.selection.size) {
      for (const n of c.notes) {
        if (!editor.selection.has(noteId(n.groupId, n.index))) continue;
        const dt = n.time - v.time;
        if (dt < -0.25 || dt > 1) continue;
        const a = 1 - Math.max(0, dt) / 1;
        const p = n.type === 'touch' || n.type === 'touchHold' ? sensorPos(n.sensor) : keyPos(n.key, RING);
        ctx.strokeStyle = `rgba(255,255,255,${0.25 + 0.65 * a})`;
        ctx.lineWidth = Math.max(2, k * 0.08);
        ctx.setLineDash([k * 0.18, k * 0.12]);
        ctx.beginPath();
        ctx.arc(X(p), Y(p), k * 0.78, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    // hover / armed target
    if (s.hover) {
      const p = s.hover.kind === 'key' ? keyPos(s.hover.key, RING) : sensorPos(s.hover.sensor);
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = Math.max(1.5, k * 0.05);
      ctx.beginPath();
      ctx.arc(X(p), Y(p), k * (s.hover.kind === 'key' ? 0.62 : 0.55), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = `600 ${Math.round(k * 0.42)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = s.hover.kind === 'key' ? String(s.hover.key) : s.hover.sensor;
      const lp = s.hover.kind === 'key' ? keyPos(s.hover.key, RING + 0.85) : p;
      ctx.fillText(label, X(lp), Y(lp) + (s.hover.kind === 'key' ? 0 : -k * 0.75));
    }
    // slide being drawn
    if (s.stroke && s.from != null && s.stroke.length > 1) {
      const last = s.stroke[s.stroke.length - 1];
      const to = keyAt(last[0], last[1]);
      if (to !== s.from) {
        const best = rankCandidates([...s.stroke, keyPos(to)], slideCandidates(s.from, to))[0];
        if (best) {
          ctx.strokeStyle = 'rgba(71,182,255,0.9)';
          ctx.lineWidth = k * 0.22;
          ctx.globalAlpha = 0.55;
          poly(ctx, best.path, X, Y);
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#fff';
          ctx.font = `600 ${Math.round(k * 0.4)}px ui-monospace, monospace`;
          ctx.textAlign = 'center';
          ctx.fillText(best.code, cx, cy + k * 5.9 > v.y + v.size ? cy - k * 0.2 : cy + k * 0.2);
        }
        const tp = keyPos(to, RING);
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = Math.max(1.5, k * 0.05);
        ctx.beginPath();
        ctx.arc(X(tp), Y(tp), k * 0.62, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = Math.max(2, k * 0.06);
      poly(ctx, s.stroke, X, Y);
    }
    ctx.restore();
  };

  /**
   * What a long press at this point offers: actions on the note under it, or, on an empty spot, notes
   * to place right there (with the break / EX flags for new notes) and the select tool.
   */
  const menuAt = (e: { clientX: number; clientY: number }, h: { setTool: (tl: Tool) => void }): { items: MarkItem[]; title: string } | null => {
    const u = toUnits(e as PointerEvent);
    if (Math.hypot(u[0], u[1]) > 5.6) return null;
    const s = st.current;
    s.aborted = true;
    s.stroke = null;
    s.from = null;
    s.hover = null;
    player.invalidate();
    const n = pick(u);
    if (n) return { items: noteMenu(editor, noteId(n.groupId, n.index)), title: '' };
    if (readonly) return null;
    const key = keyAt(u[0], u[1]);
    const sensor = sensorAt(u[0], u[1]);
    const place = (tool: Tool, target: Target) => () => {
      const prev = editor.tool;
      editor.tool = tool;
      placeAt(target);
      editor.tool = prev;
    };
    const items: MarkItem[] = [
      { id: 'p-tap', icon: 'tap', label: `${t('tap')} · ${key}`, run: place('tap', { kind: 'key', key }) },
      { id: 'p-hold', icon: 'hold', label: `${t('hold')} · ${key}`, run: place('hold', { kind: 'key', key }) },
      { id: 'p-touch', icon: 'touch', label: `${t('touch')} · ${sensor}`, run: place('touch', { kind: 'sensor', sensor }) },
      { id: 'p-touchHold', icon: 'touchhold', label: `${t('touchHold')} · ${sensor}`, run: place('touchHold', { kind: 'sensor', sensor }) },
      ...placeFlagItems(editor),
      { id: 'slide', icon: 'slide', label: t('slide'), on: editor.tool === 'slide', run: () => h.setTool('slide') },
      { id: 'select', icon: 'cursor', label: t('select'), on: editor.tool === 'select', run: () => h.setTool('select') },
    ];
    return { items, title: t('placeHere') };
  };

  return { onPointerDown, overlay, key, choice, choose, menuAt, clearChoice: () => setChoice(null), cancel: () => {
    const had = st.current.keyFrom != null;
    st.current.keyFrom = null;
    st.current.hover = null;
    player.invalidate();
    return had;
  } };
}

function poly(ctx: CanvasRenderingContext2D, pts: Pt[], X: (p: Pt) => number, Y: (p: Pt) => number) {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(X(p), Y(p)) : ctx.moveTo(X(p), Y(p))));
  ctx.stroke();
}

function samePath(a: Pt[], b: Pt[]) {
  if (a.length !== b.length) {
    // compare by resampled endpoints and midpoint
    const m = (p: Pt[]) => p[Math.floor(p.length / 2)];
    return Math.hypot(m(a)[0] - m(b)[0], m(a)[1] - m(b)[1]) < 0.05 && a.length > 2 === b.length > 2;
  }
  return a.every((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1]) < 0.05);
}
