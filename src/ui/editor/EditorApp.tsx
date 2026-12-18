import { useSignalEffect } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { add, frac, sub } from '../../core/frac';
import { DIFFICULTY_COLORS, DIFFICULTY_NAMES } from '../../core/model';
import { Editor, type NoteId, type Tool } from '../../editor/editor';
import type { ElementContext } from '../../element/mai-chart';
import { readPref } from '../prefs';
import { IconButton, Popover, Sheet } from '../components';
import { download, fileSafe, pickFiles } from '../download';
import { t } from '../i18n';
import { Icon } from '../icons';
import { DifficultyButton, ExtButtons, PlayerMode, SeekBar, Stage, Transport } from '../PlayerUI';
import { VideoDialog } from '../VideoDialog';
import { CodePane, HistoryPanel, InfoPanel, Inspector, useEditorRev, type MediaHandler } from './Panels';
import { TimingPanel } from './TimingPanel';
import { Timeline } from './Timeline';
import { createGridScroller, stepDivisor as stepSnapDivisor } from './wheelScroll';
import { useRingInput } from './useRingInput';
import { MarkingMenu, watchLongPress, type MarkRequest } from './MarkingMenu';
import { noteMenu, toolMenu } from './menus';
import type { TimelineMenu } from './Timeline';

export interface EditorHandle {
  editor: Editor;
  undo(): void;
  redo(): void;
  select(ids: NoteId[]): void;
  /** returns true when the key was handled */
  onKey(e: KeyboardEvent): boolean;
}

const TOOLS: { id: Tool; icon: string; key: string }[] = [
  { id: 'select', icon: 'cursor', key: 'Q' },
  { id: 'tap', icon: 'tap', key: 'W' },
  { id: 'hold', icon: 'hold', key: 'E' },
  { id: 'slide', icon: 'slide', key: 'R' },
  { id: 'touch', icon: 'touch', key: 'T' },
  { id: 'touchHold', icon: 'touchhold', key: 'Y' },
];
const DIVISORS = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 384];
type Tab = 'props' | 'timing' | 'code' | 'info' | 'history';
type Size = 'wide' | 'medium' | 'narrow';

const lsGet = (k: string, d: number) => {
  try {
    const v = Number(localStorage.getItem('maicanvas:' + k));
    return Number.isFinite(v) && v > 0 ? v : d;
  } catch {
    return d;
  }
};
const lsSet = (k: string, v: number) => {
  try {
    localStorage.setItem('maicanvas:' + k, String(v));
  } catch {
    /* private mode */
  }
};

export function EditorApp({ ctx, leading }: { ctx: ElementContext; leading?: ComponentChildren }) {
  const { store } = ctx;
  const player = store.player;
  const readonly = ctx.readonly.value;

  // one editor per difficulty, so switching keeps each undo history
  const editors = useRef(new Map<number, Editor>());
  const makeEditor = () => {
    const d = player.difficulty;
    const cached = editors.current.get(d);
    if (cached && cached.text === player.chart) return cached;
    const e = new Editor({ apply: (c, text) => player.setChartModel(c, text), timing: () => player.compiled?.timing ?? null }, player.chart);
    editors.current.set(d, e);
    return e;
  };
  const [editor, setEditor] = useState(makeEditor);
  const edRef = useRef(editor);
  edRef.current = editor;
  useEffect(() => {
    const onLoad = () => {
      editors.current.clear();
      setEditor(makeEditor());
    };
    player.addEventListener('load', onLoad);
    return () => player.removeEventListener('load', onLoad);
  }, []);
  useSignalEffect(() => {
    store.difficulty.value;
    store.version.value;
    const next = makeEditor();
    if (next !== edRef.current) setEditor(next);
  });
  useEditorRev(editor);

  // layout by our own width
  const root = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>('wide');
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => {
      const w = e.contentRect.width;
      setSize(w >= 1100 ? 'wide' : w >= 700 ? 'medium' : 'narrow');
    });
    ro.observe(root.current!);
    return () => ro.disconnect();
  }, []);

  const [tab, setTab] = useState<Tab>('props');
  const [sideOpen, setSideOpen] = useState(false);
  const [dockH, setDockH] = useState(() => lsGet('dock', 210));
  const [toolsHidden, setToolsHidden] = useState(false);
  const [tlW, setTlW] = useState(() => lsGet('tlw', 300));
  // the side panel can be resized and hidden on wide screens too
  const [sideW, setSideW] = useState(() => lsGet('sidew', 340));
  const [sideShown, setSideShown] = useState(() => lsGet('side', 1) !== 0);
  const vertical = ctx.timeline.value === 'vertical';
  const [testFrom, setTestFrom] = useState<number | null>(null);
  const testFromRef = useRef<number | null>(null);
  testFromRef.current = testFrom;
  const [video, setVideo] = useState(false);
  const touchSensor = useRef('C');

  // first visit: offer the guided tour once (the `tour="off"` attribute turns this off)
  useEffect(() => {
    if (readonly || ctx.host.getAttribute('tour') === 'off' || readPref('tour-editor')) return;
    const id = setTimeout(() => {
      if (!ctx.layer.value) ctx.layer.value = 'tour';
    }, 700);
    return () => clearTimeout(id);
  }, []);

  const ring = useRingInput(player, editor, readonly);
  const ringRef = useRef(ring);
  ringRef.current = ring;

  // overlay is off during test play
  useEffect(() => {
    player.overlay = testFrom === null ? (c, v) => ringRef.current.overlay(c, v) : undefined;
    player.invalidate();
    return () => {
      player.overlay = undefined;
      player.invalidate();
    };
  }, [testFrom]);
  useEffect(() => {
    const f = () => player.invalidate();
    editor.addEventListener('select', f);
    return () => editor.removeEventListener('select', f);
  }, [editor]);

  // long press (any pointer) or right click on the stage: a ring menu of what fits that spot
  const [mark, setMark] = useState<MarkRequest | null>(null);
  const lastPointer = useRef('mouse');
  const toolRef = useRef<(tl: Tool) => void>(() => {});
  const openStageMenu = (e: { clientX: number; clientY: number }, pointerId?: number) => {
    const m = ringRef.current.menuAt(e, { setTool: (tl) => toolRef.current(tl) });
    if (m) setMark({ x: e.clientX, y: e.clientY, pointerId, items: m.items, title: m.title });
  };
  const onCanvasPointer = useMemo(
    () => (e: PointerEvent) => {
      lastPointer.current = e.pointerType;
      ringRef.current.onPointerDown(e);
      // a long press opens the ring with a mouse too; it then follows the pointer until release
      if (testFromRef.current === null) watchLongPress(e, () => openStageMenu(e, e.pointerId));
    },
    [],
  );
  useEffect(() => {
    const c = player.canvas;
    const ctxMenu = (e: MouseEvent) => {
      e.preventDefault();
      // phones also fire contextmenu on a long press; that press already has its own menu
      if (lastPointer.current !== 'mouse') return;
      if (testFromRef.current === null) openStageMenu(e);
    };
    const scroller = createGridScroller(player, () => edRef.current);
    const onWheel = (e: WheelEvent) => {
      if (testFromRef.current !== null) return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const next = stepSnapDivisor(edRef.current, e.deltaY < 0 ? 1 : -1);
        store.notify(`1/${next}`);
        return;
      }
      const raw = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : -e.deltaY) * (e.deltaMode === 1 ? 16 : 1);
      scroller.scroll(raw, e.shiftKey);
    };
    c.addEventListener('contextmenu', ctxMenu);
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      scroller.stop();
      c.removeEventListener('contextmenu', ctxMenu);
      c.removeEventListener('wheel', onWheel);
    };
  }, []);
  const timelineMenu = (r: TimelineMenu) => {
    if (r.id) return setMark({ x: r.x, y: r.y, pointerId: r.pointerId, items: noteMenu(editor, r.id) });
    if (readonly) return;
    setMark({
      x: r.x,
      y: r.y,
      pointerId: r.pointerId,
      title: t('toolMenu'),
      items: toolMenu(editor, (tl) => toolRef.current(tl), {
        seek: r.time !== null ? () => player.seek(editor.timeOf(editor.snap(r.time!))) : undefined,
        paste: r.time !== null ? () => editor.paste(editor.snap(r.time!)) : undefined,
      }),
    });
  };

  // ---------------------------------------------------------------- actions
  const setTool = (tool: Tool) => {
    editor.tool = tool;
    ring.cancel();
    editor.dispatchEvent(new Event('select'));
  };
  toolRef.current = setTool;
  const flag = (f: 'break' | 'ex' | 'firework' | 'star') => {
    if (editor.selection.size) editor.toggleFlag(f);
    else {
      editor.flags = { ...editor.flags, [f]: !editor.flags[f] };
      editor.dispatchEvent(new Event('select'));
    }
  };
  const setDivisor = (d: number) => {
    editor.divisor = d;
    editor.dispatchEvent(new Event('select'));
    player.invalidate();
  };
  const stepDivisor = (dir: number) => {
    const i = DIVISORS.indexOf(editor.divisor);
    const j = i < 0 ? DIVISORS.findIndex((d) => d > editor.divisor) : i + dir;
    setDivisor(DIVISORS[Math.max(0, Math.min(DIVISORS.length - 1, j))]);
  };
  const stepTime = (dir: 1 | -1, measures = false) => {
    const now = player.currentTime;
    const div = measures ? 1 : editor.divisor;
    let p = editor.snap(now, div);
    const tp = editor.timeOf(p);
    const step = frac(1, div);
    if (dir > 0 && tp <= now + 1e-4) p = add(p, step);
    if (dir < 0 && tp >= now - 1e-4) p = sub(p, step);
    if (p.n < 0) p = frac(0);
    player.seek(editor.timeOf(p));
  };
  const jumpGroup = (dir: 1 | -1) => {
    const now = player.currentTime;
    const gs = editor.chart.groups;
    const times = gs.map((g) => editor.timeOf(g.pos));
    let gi = -1;
    if (dir > 0) gi = times.findIndex((x) => x > now + 1e-3);
    else for (let i = times.length - 1; i >= 0; i--) if (times[i] < now - 1e-3) { gi = i; break; }
    if (gi < 0) return;
    const g = gs[gi];
    player.seek(times[gi]);
    editor.select(g.notes.map((_, i) => `${g.id}:${i}`));
  };
  const startTest = () => {
    if (testFrom !== null) return;
    const from = player.currentTime;
    setTestFrom(from);
    player.setPlayMode('auto');
    player.seek(Math.max(player.startTime, from - 2));
    void player.play();
  };
  const endTest = () => {
    if (testFrom === null) return;
    player.pause();
    player.setPlayMode('auto');
    player.seek(testFrom);
    setTestFrom(null);
  };
  const exportZip = async () => download(await ctx.host.exportZip(), fileSafe(player.data.title) + '.zip');
  const exportTxt = () => download(new Blob([player.getMaidata()], { type: 'text/plain;charset=utf-8' }), 'maidata.txt');
  const exportPng = async () => download(await ctx.host.captureFrame({ size: 1080 }), fileSafe(player.data.title) + '.png');
  const replaceMedia = async (kind: 'audio' | 'background' | 'video', given?: File | null) => {
    const files = ctx.files.value ?? { maidata: player.getMaidata(), extra: new Map() };
    if (given === null) {
      // remove
      if (kind === 'audio') await player.setAudio(null);
      else if (kind === 'background') await player.setBackground(null);
      else player.setVideo(null);
      ctx.files.value = { ...files, [kind]: undefined };
      store.version.value++;
      return;
    }
    const accept = kind === 'audio' ? 'audio/*,.mp3,.ogg,.wav,.m4a,.flac' : kind === 'video' ? 'video/*' : 'image/*';
    const f = given ?? (await pickFiles({ accept }))[0];
    if (!f) return;
    try {
      if (kind === 'audio') await player.setAudio(f);
      else if (kind === 'background') await player.setBackground(f);
      else player.setVideo(f);
    } catch (e) {
      store.notify(`${t('error')}: ${String((e as Error)?.message ?? e)}`, true);
      return;
    }
    const name = kind === 'audio' ? 'track' + ext(f.name, '.mp3') : kind === 'background' ? 'bg' + ext(f.name, '.jpg') : 'pv' + ext(f.name, '.mp4');
    ctx.files.value = { ...files, [kind]: new File([f], name, { type: f.type }) };
    store.version.value++;
  };

  // ---------------------------------------------------------------- keyboard
  const onKey = (e: KeyboardEvent): boolean => {
    if (testFrom !== null) {
      if (e.key === 'Escape' || e.key.toLowerCase() === 'p') {
        endTest();
        return true;
      }
      return false;
    }
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key;
    const lower = k.length === 1 ? k.toLowerCase() : k;
    let done = true;
    if (mod) {
      if (lower === 'z' && !e.shiftKey) editor.undo();
      else if ((lower === 'z' && e.shiftKey) || lower === 'y') editor.redo();
      else if (lower === 'c') editor.copy();
      else if (lower === 'x' && !readonly) editor.cut();
      else if (lower === 'v' && !readonly) editor.paste(editor.snap(player.currentTime));
      else if (lower === 'a') editor.selectAll();
      else if (lower === 'd' && !readonly) {
        editor.copy();
        editor.paste(add(editor.snap(player.currentTime), frac(1, editor.divisor)));
      } else done = false;
    } else if (/^Digit[1-8]$|^Numpad[1-8]$/.test(e.code) && !e.altKey) {
      done = ring.key(+e.code.slice(-1));
    } else if (k === ' ') {
      void player.toggle();
    } else if (k === 'ArrowLeft' || k === 'ArrowRight') {
      const dir = k === 'ArrowRight' ? 1 : -1;
      if (e.altKey && editor.selection.size && !readonly) editor.move(editor.selection, frac(dir, editor.divisor));
      else stepTime(dir, e.shiftKey);
    } else if (k === 'ArrowUp' || k === 'ArrowDown') {
      if (e.altKey && editor.selection.size && !readonly) editor.rotate(k === 'ArrowUp' ? 1 : -1);
      else jumpGroup(k === 'ArrowDown' ? 1 : -1);
    } else if (k === 'Delete' || k === 'Backspace') {
      if (!readonly) editor.remove();
    } else if (k === 'Escape') {
      if (!ring.cancel()) {
        if (ring.choice) ring.clearChoice();
        else if (editor.selection.size) editor.clearSelection();
        else if (editor.tool !== 'select') setTool('select');
        else done = false;
      }
    } else if (k === 'Home') player.seek(player.startTime);
    else if (k === '[') stepDivisor(-1);
    else if (k === ']') stepDivisor(1);
    else if (readonly) done = false;
    else if (lower === 'p') startTest();
    else if ('qwerty'.includes(lower) && lower.length === 1) setTool(TOOLS['qwerty'.indexOf(lower)].id);
    else if (lower === 'b') flag('break');
    else if (lower === 'x') flag('ex');
    else if (lower === 'f') flag('firework');
    else if (k === '`' || k === '$') flag('star');
    else if (lower === 'm' && editor.selection.size) editor.mirror(e.shiftKey ? 'ud' : 'lr');
    else if ((k === '<' || k === ',') && editor.selection.size) editor.rotate(-1);
    else if ((k === '>' || k === '.') && editor.selection.size) editor.rotate(1);
    else done = false;
    if (done) e.preventDefault();
    return done;
  };

  const handle: EditorHandle = {
    editor,
    undo: () => editor.undo(),
    redo: () => editor.redo(),
    select: (ids) => editor.select(ids),
    onKey,
  };
  ctx.editor.current = handle;
  useEffect(() => () => {
    if (ctx.editor.current?.editor === editor) ctx.editor.current = null;
  }, [editor]);

  // ---------------------------------------------------------------- dock resize
  const COLLAPSED_H = 68; // SeekBar + Transport only (timeline completely hidden)
  const startSplit = (e: PointerEvent) => {
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    el.classList.add('drag');
    const y0 = e.clientY;
    const h0 = dockH;
    const wasHidden = toolsHidden;
    const maxH = Math.max(220, Math.round((root.current?.clientHeight ?? 700) * 0.68));
    let moved = false;
    let lastRaw = h0;
    const move = (ev: PointerEvent) => {
      const dy = ev.clientY - y0;
      if (Math.abs(dy) > 4) moved = true;
      if (narrow && wasHidden) {
        // Stage 1 upward: reveal toolbar first
        if (dy < -20) setToolsHidden(false);
        else setToolsHidden(true);
        // Stage 2 upward: only expand timeline after toolbar is back (extra upward pull)
        const extra = -dy - 68;
        if (extra > 0) {
          const next = Math.min(maxH, COLLAPSED_H + extra);
          lastRaw = next;
          setDockH(next);
        } else {
          lastRaw = COLLAPSED_H;
          setDockH(COLLAPSED_H);
        }
        return;
      }
      const raw = h0 - dy;
      lastRaw = raw;
      if (narrow) {
        if (!wasHidden && raw < COLLAPSED_H - 42) {
          setToolsHidden(true);
          setDockH(COLLAPSED_H);
          return;
        }
        if (raw <= COLLAPSED_H + 16) {
          setDockH(COLLAPSED_H);
          return;
        }
      }
      setDockH(Math.max(COLLAPSED_H, Math.min(maxH, raw)));
    };
    const up = () => {
      el.classList.remove('drag');
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      if (!moved) {
        if (wasHidden) {
          // Tap when both hidden: restore toolbar first
          setToolsHidden(false);
          setDockH(COLLAPSED_H);
          return;
        }
        if (h0 <= COLLAPSED_H + 4) {
          // Tap when only timeline hidden: restore timeline
          setDockH(200);
          lsSet('dock', 200);
          return;
        }
      }
      setDockH((h) => {
        const snapped = lastRaw < COLLAPSED_H + 26 ? COLLAPSED_H : h;
        lsSet('dock', snapped);
        return snapped;
      });
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };

  const startSplitV = (e: PointerEvent) => {
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    el.classList.add('drag');
    const x0 = e.clientX;
    const w0 = tlW;
    const maxW = Math.max(180, (root.current?.clientWidth ?? 900) - 260);
    const move = (ev: PointerEvent) => setTlW(Math.max(150, Math.min(maxW, w0 - (ev.clientX - x0))));
    const up = () => {
      el.classList.remove('drag');
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      setTlW((w) => (lsSet('tlw', w), w));
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };

  const startSplitSide = (e: PointerEvent) => {
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    el.classList.add('drag');
    const x0 = e.clientX;
    const w0 = sideW;
    const move = (ev: PointerEvent) => setSideW(Math.max(280, Math.min(560, w0 - (ev.clientX - x0))));
    const up = () => {
      el.classList.remove('drag');
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      setSideW((w) => (lsSet('sidew', w), w));
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };
  const toggleSide = () => {
    if (size !== 'wide') return setSideOpen((v) => !v);
    setSideShown((v) => (lsSet('side', v ? 0 : 1), !v));
  };

  // ---------------------------------------------------------------- render
  const problems = editor.diagnostics.filter((d) => d.severity === 'error').length + (player.compiled?.problems.length ?? 0);
  const narrow = size === 'narrow';
  const side = (
    <SidePanel tab={tab} setTab={setTab} editor={editor} ctx={ctx} onReplaceMedia={replaceMedia} onClose={size === 'medium' ? () => setSideOpen(false) : undefined} width={size === 'wide' ? sideW : undefined} />
  );

  if (testFrom !== null)
    return (
      <div class="ed" ref={root}>
        <div class="test-view">
          <PlayerMode
            store={store}
            controls="always"
            onFullscreen={ctx.toggleFullscreen}
            retryFrom={testFrom}
            onPlayMode={(m) => {
              player.setPlayMode(m, m === 'play' ? testFrom : undefined);
              if (m === 'play') {
                player.seek(Math.max(player.startTime, testFrom - 2));
                void player.play();
              }
            }}
          />
          <button class="btn sm fill back-btn" onClick={endTest}>
            <Icon name="left" size={16} /> {t('backToEdit')}
          </button>
        </div>
      </div>
    );

  return (
    <div class="ed" ref={root}>
      <TopBar
        ctx={ctx}
        leading={leading}
        editor={editor}
        size={size}
        problems={problems}
        onTest={startTest}
        onExportZip={exportZip}
        onExportTxt={exportTxt}
        onExportPng={exportPng}
        onVideo={() => setVideo(true)}
        onProblems={() => {
          setTab('code');
          if (size !== 'wide') setSideOpen(true);
          else if (!sideShown) setSideShown(true);
        }}
        onSide={toggleSide}
        sideOpen={size === 'wide' ? sideShown : sideOpen}
      />
      <div class="ed-body">
        {!narrow && !readonly && <ToolColumn editor={editor} setTool={setTool} flag={flag} setDivisor={setDivisor} />}
        <div class={'ed-center' + (vertical ? ' vert' : '')}>
          <div class="ed-main">
          <Stage store={store} onCanvasPointer={onCanvasPointer} tour="stage">
            {ring.choice && (
              <div class="chips-float" role="listbox" aria-label={t('shape')}>
                {ring.choice.cands.map((c, i) => (
                  <button class={'chip' + (i === ring.choice!.chosen ? ' on' : '')} onClick={() => ring.choose(i)}>
                    {c.code}
                  </button>
                ))}
                <button class="chip" aria-label={t('close')} onClick={ring.clearChoice}>
                  <Icon name="x" size={14} />
                </button>
              </div>
            )}
          </Stage>
          {!vertical && <div class="splitter" onPointerDown={startSplit} role="separator" aria-orientation="horizontal" />}
          <div class={'ed-dock' + (!vertical && dockH <= COLLAPSED_H + 2 ? ' collapsed' : '')} style={vertical ? undefined : { height: Math.min(dockH, Math.round((root.current?.clientHeight ?? 700) * 0.68)) + 'px' }} data-tour="transport">
            <SeekBar store={store} />
            <Transport
              store={store}
              difficulty={false}
              onFullscreen={narrow ? undefined : ctx.toggleFullscreen}
              extra={
                narrow && !readonly ? <DivisorButton editor={editor} setDivisor={setDivisor} /> : undefined
              }
            />
            {!vertical && dockH > COLLAPSED_H + 2 && <Timeline store={store} editor={editor} touchSensor={touchSensor} readonly={readonly} onMenu={timelineMenu} />}
          </div>
          </div>
          {vertical && (
            <>
              <div class="splitter-v" onPointerDown={startSplitV} role="separator" aria-orientation="vertical" />
              <div class="ed-vtl" style={{ width: (narrow ? Math.min(tlW, Math.round((root.current?.clientWidth ?? 400) * 0.45)) : tlW) + 'px' }} data-tour="timeline">
                <Timeline store={store} editor={editor} touchSensor={touchSensor} readonly={readonly} vertical onMenu={timelineMenu} />
              </div>
            </>
          )}
        </div>
        {size === 'wide' && sideShown && (
          <>
            <div class="splitter-v side-split" onPointerDown={startSplitSide} role="separator" aria-orientation="vertical" />
            {side}
          </>
        )}
        {size === 'medium' && sideOpen && side}
      </div>
      {narrow && !readonly && <MobileTools hidden={toolsHidden} editor={editor} setTool={setTool} flag={flag} onPanel={(p) => { setTab(p); setSideOpen(true); }} />}
      {narrow && sideOpen && (
        <Sheet onClose={() => setSideOpen(false)}>
          <div style={{ height: '70vh', display: 'flex', flexDirection: 'column', minHeight: 0 }}>{side}</div>
        </Sheet>
      )}
      {video && <VideoDialog host={ctx.host} store={store} onClose={() => setVideo(false)} />}
      {mark && <MarkingMenu req={mark} onClose={() => setMark(null)} />}
    </div>
  );
}

const ext = (name: string, d: string) => {
  const m = name.match(/\.[a-z0-9]{2,5}$/i);
  return m ? m[0].toLowerCase() : d;
};

// ------------------------------------------------------------------ pieces

function TopBar(props: {
  ctx: ElementContext;
  leading?: ComponentChildren;
  editor: Editor;
  size: Size;
  problems: number;
  sideOpen: boolean;
  onTest: () => void;
  onExportZip: () => void;
  onExportTxt: () => void;
  onExportPng: () => void;
  onVideo: () => void;
  onProblems: () => void;
  onSide: () => void;
}) {
  const { ctx, editor, size } = props;
  const store = ctx.store;
  const p = store.player;
  store.version.value;
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const addDifficulty = (i: number) => {
    const bpm = Math.round((p.compiled?.timing.bpmAt(0) ?? 120) * 100) / 100 || 120;
    p.setField(`inote_${i}`, `(${bpm}){4}\n,,,,\nE`);
    p.difficulty = i;
  };
  return (
    <div class="ed-top">
      {props.leading}
      {size !== 'narrow' && (
        <div class="ed-title" style={{ maxWidth: size === 'wide' ? '240px' : '160px' }}>
          <b>{p.data.title || t('untitled')}</b>
          <span>{p.data.artist || '—'}</span>
        </div>
      )}
      <DifficultyButton
        store={store}
        variant={ctx.diffPicker.value}
        compact={size === 'narrow'}
        onAdd={ctx.readonly.value ? undefined : addDifficulty}
      />
      <div class="grow" />
      <IconButton icon="undo" label={t('undo')} kbd="Ctrl+Z" disabled={!editor.canUndo} onClick={() => editor.undo()} />
      <IconButton icon="redo" label={t('redo')} kbd="Ctrl+Y" disabled={!editor.canRedo} onClick={() => editor.redo()} />
      {props.problems > 0 && (
        <button class="btn sm" onClick={props.onProblems} title={t('problems')}>
          <Icon name="warn" size={16} style={{ color: '#f5c542' }} /> {props.problems}
        </button>
      )}
      {!ctx.readonly.value && (
        <button class="btn sm fill" onClick={props.onTest} title={`${t('testPlay')} (P)`} aria-label={t('testPlay')} data-tour="test">
          <Icon name="testplay" size={16} /> {size === 'narrow' ? '' : size === 'wide' ? t('testPlay') : t('testPlayShort')}
        </button>
      )}
      {size === 'wide' ? (
        <button class="btn sm" onClick={(e) => setMenu(e.currentTarget as HTMLElement)}>
          <Icon name="download" size={16} /> {t('export')}
        </button>
      ) : (
        <IconButton icon="download" label={t('export')} onClick={(e) => setMenu(e.currentTarget as HTMLElement)} />
      )}
      {menu && (
        <Popover anchor={menu} onClose={() => setMenu(null)} placement="bottom" align="end">
          <button class="menu-item" onClick={() => (setMenu(null), props.onExportZip())}><Icon name="download" size={16} /> {t('exportZip')}</button>
          <button class="menu-item" onClick={() => (setMenu(null), props.onExportTxt())}><Icon name="file" size={16} /> {t('exportTxt')}</button>
          <button class="menu-item" onClick={() => (setMenu(null), props.onExportPng())}><Icon name="image" size={16} /> PNG</button>
          <button class="menu-item" onClick={() => (setMenu(null), props.onVideo())}><Icon name="record" size={16} /> {t('recordVideo')}</button>
        </Popover>
      )}
      <IconButton
        tour="layout"
        icon={ctx.timeline.value === 'vertical' ? 'layoutV' : 'layoutH'}
        label={ctx.timeline.value === 'vertical' ? t('timelineVertical') : t('timelineHorizontal')}
        onClick={() => ctx.setTimeline(ctx.timeline.value === 'vertical' ? 'horizontal' : 'vertical')}
      />
      <ExtButtons store={store} where="editor" />
      <HelpButton ctx={ctx} />
      {size !== 'narrow' && <IconButton tour="side" icon="sidebar" label={t('inspector')} onClick={props.onSide} on={props.sideOpen} />}
    </div>
  );
}

function HelpButton({ ctx }: { ctx: ElementContext }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <IconButton tour="help" icon="help" label={t('help')} kbd="?" onClick={(e) => setAnchor(e.currentTarget as HTMLElement)} />
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} placement="bottom" align="end">
          <button class="menu-item" onClick={() => (setAnchor(null), (ctx.layer.value = 'tour'))}>
            <Icon name="info" size={16} /> {t('tour')}
          </button>
          <button class="menu-item" onClick={() => (setAnchor(null), (ctx.layer.value = 'shortcuts'))}>
            <Icon name="keyboard" size={16} /> {t('shortcuts')}
            <span class="hint">?</span>
          </button>
        </Popover>
      )}
    </>
  );
}

function SidePanel({
  tab,
  setTab,
  editor,
  ctx,
  onReplaceMedia,
  onClose,
  width,
}: {
  tab: Tab;
  setTab: (t: Tab) => void;
  editor: Editor;
  ctx: ElementContext;
  onReplaceMedia: MediaHandler;
  onClose?: () => void;
  width?: number;
}) {
  const tabs: [Tab, string][] = [
    ['props', t('inspector')],
    ['timing', t('timingTab')],
    ['code', t('code')],
    ['info', t('metadata')],
    ['history', t('history')],
  ];
  return (
    <div class={'ed-side' + (onClose ? ' drawer' : '')} data-tour="side" style={width ? { width: width + 'px' } : undefined}>
      <div class="tabs">
        {tabs.map(([id, label]) => (
          <button class={'tab' + (tab === id ? ' on' : '')} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
        {onClose && (
          <>
            <span class="grow" />
            <IconButton icon="x" label={t('close')} onClick={onClose} />
          </>
        )}
      </div>
      {tab === 'props' && <Inspector editor={editor} store={ctx.store} />}
      {tab === 'timing' && <TimingPanel editor={editor} store={ctx.store} />}
      {tab === 'code' && <CodePane editor={editor} store={ctx.store} />}
      {tab === 'info' && <InfoPanel editor={editor} store={ctx.store} files={ctx.files.value} onReplaceMedia={onReplaceMedia} />}
      {tab === 'history' && <HistoryPanel editor={editor} />}
    </div>
  );
}

function ToolColumn({ editor, setTool, flag, setDivisor }: { editor: Editor; setTool: (t: Tool) => void; flag: (f: 'break' | 'ex' | 'firework' | 'star') => void; setDivisor: (d: number) => void }) {
  return (
    <div class="ed-tools" role="toolbar" aria-orientation="vertical" aria-label={t('tools')} data-tour="tools">
      {TOOLS.map((tl) => (
        <button class={'tool' + (editor.tool === tl.id ? ' on' : '')} title={`${t(tl.id)} (${tl.key})`} aria-pressed={editor.tool === tl.id} onClick={() => setTool(tl.id)}>
          <Icon name={tl.icon} />
          <span class="k">{tl.key}</span>
        </button>
      ))}
      <div class="sep-h" />
      <FlagButtons editor={editor} flag={flag} />
      <div class="sep-h" />
      <DivisorButton editor={editor} setDivisor={setDivisor} />
    </div>
  );
}

function FlagButtons({ editor, flag }: { editor: Editor; flag: (f: 'break' | 'ex' | 'firework' | 'star') => void }) {
  const sel = editor.selectedNotes();
  const on = (f: 'break' | 'ex' | 'firework' | 'star') =>
    sel.length ? sel.every((s) => (f === 'star' ? s.note.kind === 'tap' && s.note.star > 0 : f === 'firework' ? 'firework' in s.note && s.note.firework : f === 'break' ? (s.note.kind === 'slide' ? s.note.headBreak : s.note.break) : s.note.kind === 'slide' ? s.note.headEx : s.note.ex)) : editor.flags[f];
  const items: { f: 'break' | 'ex' | 'firework' | 'star'; icon: string; key: string; label: string }[] = [
    { f: 'break', icon: 'break', key: 'B', label: 'Break' },
    { f: 'ex', icon: 'ex', key: 'X', label: 'EX' },
    { f: 'firework', icon: 'firework', key: 'F', label: t('firework') },
    { f: 'star', icon: 'star', key: '`', label: t('star') },
  ];
  return (
    <>
      {items.map((it) => (
        <button class={'tool flag' + (on(it.f) ? ' on' : '')} title={`${it.label} (${it.key})`} aria-pressed={on(it.f)} onClick={() => flag(it.f)}>
          <Icon name={it.icon} />
          <span class="k">{it.key}</span>
        </button>
      ))}
    </>
  );
}

function DivisorButton({ editor, setDivisor }: { editor: Editor; setDivisor: (d: number) => void }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <button class="div-btn" title={`${t('divisor')} ([ ])`} onClick={(e) => setAnchor(e.currentTarget as HTMLElement)}>
        1/{editor.divisor}
      </button>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)}>
          <div class="menu-label">{t('divisor')}</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '4px', padding: '4px' }}>
            {DIVISORS.map((d) => (
              <button class={'chip' + (d === editor.divisor ? ' on' : '')} style={{ justifyContent: 'center' }} onClick={() => (setDivisor(d), setAnchor(null))}>
                {d}
              </button>
            ))}
          </div>
        </Popover>
      )}
    </>
  );
}

function MobileTools({ hidden = false, editor, setTool, flag, onPanel }: { hidden?: boolean; editor: Editor; setTool: (t: Tool) => void; flag: (f: 'break' | 'ex' | 'firework' | 'star') => void; onPanel: (t: Tab) => void }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const pullRef = useRef<{ y0: number; dy: number; moved: boolean } | null>(null);
  const onPullDown = (e: PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pullRef.current = { y0: e.clientY, dy: 0, moved: false };
    if (wrapRef.current) wrapRef.current.style.transition = 'none';
  };
  const onPullMove = (e: PointerEvent) => {
    const d = pullRef.current;
    if (!d) return;
    d.dy = Math.max(0, d.y0 - e.clientY);
    if (d.dy > 4) d.moved = true;
    if (wrapRef.current) wrapRef.current.style.transform = `translateY(${-Math.min(44, d.dy * 0.55)}px)`;
  };
  const onPullUp = () => {
    const d = pullRef.current;
    pullRef.current = null;
    if (wrapRef.current) {
      wrapRef.current.style.transition = '';
      wrapRef.current.style.transform = '';
    }
    if (!d) return;
    if (!d.moved || d.dy >= 22) onPanel('props');
  };
  return (
    <div class={'mobile-tools-wrap' + (hidden ? ' hidden' : '')} ref={wrapRef}>
      <div
        class="mobile-pull"
        role="button"
        aria-label={t('inspector')}
        onPointerDown={onPullDown}
        onPointerMove={onPullMove}
        onPointerUp={onPullUp}
        onPointerCancel={onPullUp}
      >
        <i />
      </div>
      <div class="mobile-tools" role="toolbar" aria-label={t('tools')} data-tour="tools">
        {TOOLS.map((tl) => (
          <button class={'tool' + (editor.tool === tl.id ? ' on' : '')} aria-label={t(tl.id)} aria-pressed={editor.tool === tl.id} onClick={() => setTool(tl.id)}>
            <Icon name={tl.icon} />
          </button>
        ))}
        <div class="hsep" />
        <FlagButtons editor={editor} flag={flag} />
        <div class="hsep" />
        <button class="tool" aria-label={t('undo')} disabled={!editor.canUndo} onClick={() => editor.undo()}><Icon name="undo" /></button>
        <button class="tool" aria-label={t('delete')} disabled={!editor.selection.size} onClick={() => editor.remove()}><Icon name="trash" /></button>
        <button class="tool" aria-label={t('inspector')} onClick={() => onPanel('props')}><Icon name="sliders" /></button>
        <button class="tool" aria-label={t('code')} onClick={() => onPanel('code')}><Icon name="code" /></button>
        <button class="tool" aria-label={t('metadata')} onClick={() => onPanel('info')}><Icon name="info" /></button>
      </div>
    </div>
  );
}
