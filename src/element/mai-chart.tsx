import { signal, type Signal } from '@preact/signals';
import { render } from 'preact';
import { lazy, Suspense } from 'preact/compat';
import { useEffect, useState } from 'preact/hooks';
import { installPlugin, runShortcut, type MaiCanvasPlugin } from '../ext/plugins';
import { readFileList, readZip, writeZip, type ChartFiles } from '../io/files';
import type { PlayMode } from '../play/judge';
import { createPlayer, type LoadInput, type Player, type PlayerSettings } from '../player/player';
import { t, setLang } from '../ui/i18n';
import { Icon } from '../ui/icons';
import { EDITOR_TOUR, ShortcutsDialog, Tour } from '../ui/Help';
import { readPref, writePref } from '../ui/prefs';
import { PlayerMode } from '../ui/PlayerUI';
import { createStore, type Store } from '../ui/store';
import { CSS } from '../ui/theme';
import type { EditorHandle } from '../ui/editor/EditorApp';

export type Mode = 'player' | 'editor' | 'studio';
export type TimelineOrientation = 'horizontal' | 'vertical';

const EditorApp = lazy(() => import('../ui/editor/EditorApp').then((m) => ({ default: m.EditorApp })));
const Studio = lazy(() => import('../ui/studio/Studio').then((m) => ({ default: m.Studio })));

const FORWARDED = ['ready', 'load', 'play', 'pause', 'ended', 'seek', 'timeupdate', 'change', 'judge', 'results', 'error'];

export interface ElementContext {
  host: MaiChartElement;
  store: Store;
  mode: Signal<Mode>;
  /** media of the open chart, kept for export */
  files: Signal<ChartFiles | null>;
  openFiles: (files: ChartFiles, opts?: { difficulty?: number; keepLibraryId?: boolean }) => Promise<void>;
  toggleFullscreen: () => void;
  editor: { current: EditorHandle | null };
  readonly: Signal<boolean>;
  /** editor timeline direction; the `timeline` attribute sets it, the editor's layout button changes it */
  timeline: Signal<TimelineOrientation>;
  setTimeline: (o: TimelineOrientation) => void;
  /** how difficulties are picked: one dropdown (default) or a row of tabs; the `difficulty-picker` attribute sets it */
  diffPicker: Signal<'dropdown' | 'tabs'>;
  /** whether manual interactive play toggle is enabled in player views */
  playable: Signal<boolean>;
  /** whether player mode also shows the collapsible song library */
  playerLibrary: Signal<boolean>;
  /** player transport layout: centered minimal bar (default) or compact single row */
  controlsLayout: Signal<'center' | 'compact'>;
  /** player controls placement: docked rounded panel below stage (default) or auto-hiding overlay */
  controlsStyle: Signal<'docked' | 'overlay'>;
  /** full-component layers: the shortcuts sheet or the guided tour */
  layer: Signal<'shortcuts' | 'tour' | null>;
}

/**
 * `<mai-chart>`: maimai DX chart player and editor.
 *
 * Attributes: mode (player|editor|studio), src, difficulty, autoplay, controls (auto|always|none),
 * speed, touch-speed, skin (default|deluxe), middle (combo|score|score-down|none),
 * touch-area (present = show the touch-area guide), timeline (horizontal|vertical; desktop defaults to vertical),
 * difficulty-picker (dropdown|tabs), library (open|closed, studio only), tour (off = never start the
 * editor tour by itself), lang, readonly, assets, nodrop.
 */
export class MaiChartElement extends HTMLElement {
  static observedAttributes = ['mode', 'src', 'difficulty', 'controls', 'controls-layout', 'controls-style', 'ui-style', 'glass', 'speed', 'touch-speed', 'lang', 'readonly', 'assets', 'skin', 'middle', 'touch-area', 'timeline', 'difficulty-picker', 'library', 'play-mode', 'playable'];

  readonly player: Player;
  readonly store: Store;
  private shadow: ShadowRoot;
  private mount: HTMLDivElement;
  private modeSig = signal<Mode>('player');
  private controlsSig = signal<'auto' | 'always' | 'none'>('auto');
  private readonlySig = signal(false);
  private filesSig = signal<ChartFiles | null>(null);
  private ctxObj: ElementContext;
  private srcLoaded: string | null = null;
  private teardown: ReturnType<typeof setTimeout> | null = null;
  private dragDepth = 0;
  private dropSig = signal(false);
  private plugins = new Map<MaiCanvasPlugin, () => void>();
  private static globalPlugins = new Set<MaiCanvasPlugin>();
  private static instances = new Set<MaiChartElement>();

  /** Adds a plugin to every `<mai-chart>`, present and future. Returns a function that removes it. */
  static use(plugin: MaiCanvasPlugin): () => void {
    MaiChartElement.globalPlugins.add(plugin);
    for (const el of MaiChartElement.instances) el.use(plugin);
    return () => {
      MaiChartElement.globalPlugins.delete(plugin);
      for (const el of MaiChartElement.instances) el.unuse(plugin);
    };
  }

  /** Adds a plugin to this element (see MaiCanvasPlugin). Returns a function that removes it. */
  use(plugin: MaiCanvasPlugin): () => void {
    if (!this.plugins.has(plugin))
      this.plugins.set(plugin, installPlugin(plugin, { element: this, player: this.player, ext: this.store.ext, notify: (t, e) => this.store.notify(t, e) }));
    return () => this.unuse(plugin);
  }

  /** Removes a plugin added with use(). */
  unuse(plugin: MaiCanvasPlugin) {
    this.plugins.get(plugin)?.();
    this.plugins.delete(plugin);
  }

  private layerSig = signal<'shortcuts' | 'tour' | null>(null);
  private timelineSig = signal<TimelineOrientation>(defaultTimeline());
  private diffPickerSig = signal<'dropdown' | 'tabs'>('dropdown');
  private playableSig = signal<boolean>(true);
  private playerLibrarySig = signal<boolean>(false);
  private controlsLayoutSig = signal<'center' | 'compact'>('center');
  private controlsStyleSig = signal<'docked' | 'overlay'>('docked');

  constructor() {
    super();
    this.shadow = this.attachShadow({ mode: 'open', delegatesFocus: false });
    const style = document.createElement('style');
    style.textContent = CSS;
    this.shadow.append(style);
    this.mount = document.createElement('div');
    this.mount.className = 'root';
    this.shadow.append(this.mount);
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', 'maimai playfield');
    this.player = createPlayer(canvas, { assetsBase: this.getAttribute('assets') ?? undefined });
    this.store = createStore(this.player);
    for (const ev of FORWARDED)
      this.player.addEventListener(ev, (e) => this.dispatchEvent(new CustomEvent(ev, { detail: (e as CustomEvent).detail, bubbles: false, composed: true })));
    this.ctxObj = {
      host: this,
      store: this.store,
      mode: this.modeSig,
      files: this.filesSig,
      openFiles: (f, o) => this.openFiles(f, o),
      toggleFullscreen: () => this.toggleFullscreen(),
      editor: { current: null },
      readonly: this.readonlySig,
      timeline: this.timelineSig,
      diffPicker: this.diffPickerSig,
      playable: this.playableSig,
      playerLibrary: this.playerLibrarySig,
      controlsLayout: this.controlsLayoutSig,
      controlsStyle: this.controlsStyleSig,
      layer: this.layerSig,
      setTimeline: (o) => {
        this.timelineSig.value = o;
        writePref('timeline', o);
        this.dispatchEvent(new CustomEvent('layoutchange', { detail: { timeline: o }, composed: true }));
      },
    };
    this.addEventListener('keydown', (e) => this.onKey(e));
    this.addEventListener('pointerdown', this.onPointerFocus, true);
    this.addEventListener('touchstart', () => this.player.audio.unlock(), { capture: true, passive: true });
    this.addEventListener('pointerdown', () => this.player.audio.unlock(), true);
    this.addEventListener('dragenter', (e) => this.onDrag(e, 1));
    this.addEventListener('dragleave', (e) => this.onDrag(e, -1));
    this.addEventListener('dragover', (e) => {
      if (this.hasAttribute('nodrop') || !e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
    });
    this.addEventListener('drop', (e) => void this.onDrop(e));
    document.addEventListener('fullscreenchange', () => (this.store.fullscreen.value = document.fullscreenElement === this || this.hasAttribute('fullscreen')));
  }

  connectedCallback() {
    if (this.teardown) clearTimeout(this.teardown);
    this.teardown = null;
    if (!this.hasAttribute('tabindex')) this.tabIndex = 0;
    MaiChartElement.instances.add(this);
    window.addEventListener('keydown', this.onWinKey);
    for (const pl of MaiChartElement.globalPlugins) this.use(pl);
    this.applyAttrs();
    render(<Root ctx={this.ctxObj} controls={this.controlsSig} drop={this.dropSig} mount={this.mount} />, this.mount);
    const src = this.getAttribute('src');
    if (src && src !== this.srcLoaded) void this.loadSrc(src);
  }

  disconnectedCallback() {
    // the element may be moved in the DOM: only tear down if it stays detached
    this.teardown = setTimeout(() => {
      render(null, this.mount);
      this.player.pause();
      window.removeEventListener('keydown', this.onWinKey);
      MaiChartElement.instances.delete(this);
    }, 0);
  }

  attributeChangedCallback(name: string, _old: string | null, value: string | null) {
    if (!this.isConnected) return;
    if (name === 'src') {
      if (value && value !== this.srcLoaded) void this.loadSrc(value);
      return;
    }
    this.applyAttrs();
  }

  private applyAttrs() {
    const m = (this.getAttribute('mode') ?? 'player') as Mode;
    this.modeSig.value = m === 'editor' || m === 'studio' ? m : 'player';
    const c = this.getAttribute('controls');
    this.controlsSig.value = c === 'always' || c === 'none' ? c : 'auto';
    this.readonlySig.value = this.hasAttribute('readonly');
    const tl = this.getAttribute('timeline');
    if (tl === 'horizontal' || tl === 'vertical') this.timelineSig.value = tl;
    this.diffPickerSig.value = this.getAttribute('difficulty-picker') === 'tabs' ? 'tabs' : 'dropdown';
    const plAttr = this.getAttribute('playable');
    this.playableSig.value = plAttr !== 'off' && plAttr !== 'false';
    const libAttr = this.getAttribute('library');
    this.playerLibrarySig.value = libAttr === 'open' || libAttr === 'closed';
    this.controlsLayoutSig.value = this.getAttribute('controls-layout') === 'compact' ? 'compact' : 'center';
    this.controlsStyleSig.value = this.getAttribute('controls-style') === 'overlay' ? 'overlay' : 'docked';
    const us = this.getAttribute('ui-style');
    if (us === 'glass' || us === 'solid') this.store.uiStyle.value = us;
    else if (this.hasAttribute('glass')) this.store.uiStyle.value = 'glass';
    const pm = this.getAttribute('play-mode');
    if ((pm === 'auto' || pm === 'play') && pm !== this.player.playMode) this.player.setPlayMode(pm);
    setLang(this.getAttribute('lang') ?? document.documentElement.lang);
    const patch: Partial<PlayerSettings> = {};
    const sp = parseFloat(this.getAttribute('speed') ?? '');
    if (sp > 0) patch.tapSpeed = sp;
    const ts = parseFloat(this.getAttribute('touch-speed') ?? '');
    if (ts > 0) patch.touchSpeed = ts;
    const sk = this.getAttribute('skin');
    if ((sk === 'default' || sk === 'deluxe') && sk !== this.player.settings.skin) patch.skin = sk;
    const mid = this.getAttribute('middle');
    if ((mid === 'combo' || mid === 'score' || mid === 'score-down' || mid === 'none') && mid !== this.player.settings.middleDisplay) patch.middleDisplay = mid;
    if (this.hasAttribute('touch-area')) {
      const on = this.getAttribute('touch-area') !== 'off' && this.getAttribute('touch-area') !== 'false';
      if (on !== this.player.settings.showSensor) patch.showSensor = on;
    }
    if (Object.keys(patch).length) this.player.updateSettings(patch);
    const d = parseInt(this.getAttribute('difficulty') ?? '', 10);
    if (d > 0 && this.player.data.difficulties.some((x) => x.index === d)) this.player.difficulty = d;
  }

  // ------------------------------------------------------------- loading API

  /** Load a chart from parts: maidata text, audio, background, video. */
  async load(input: LoadInput) {
    this.store.loading.value = true;
    try {
      const prev = this.filesSig.value;
      const nextFiles: ChartFiles = input.files
        ? {
            maidata: input.files.maidata,
            audio: input.files.audio,
            background: input.files.background,
            video: input.files.video,
            extra: new Map(input.files.extra),
            folder: input.files.folder,
          }
        : {
            maidata: typeof input.maidata === 'string' ? input.maidata : prev?.maidata ?? '',
            audio: input.audio instanceof Blob ? input.audio : input.audio === null ? undefined : prev?.audio,
            background: input.background instanceof Blob ? input.background : input.background === null ? undefined : prev?.background,
            video: input.video instanceof Blob ? input.video : input.video === null ? undefined : prev?.video,
            extra: prev?.extra ? new Map(prev.extra) : new Map(),
            folder: prev?.folder,
          };
      // Set filesSig BEFORE player.load() so Studio's synchronous 'load' handler always sees the new blobs.
      this.filesSig.value = nextFiles;
      const d = input.difficulty ?? (parseInt(this.getAttribute('difficulty') ?? '', 10) || undefined);
      await this.player.load({ ...input, difficulty: d });
      this.filesSig.value = { ...nextFiles, maidata: this.player.getMaidata() };
      if (this.hasAttribute('autoplay')) void this.player.play().catch(() => {});
    } finally {
      this.store.loading.value = false;
    }
  }

  /** Load a .zip / .adx (Blob, bytes or URL). */
  async loadZip(src: Blob | ArrayBuffer | Uint8Array | string) {
    const data = typeof src === 'string' ? await (await fetch(src)).arrayBuffer() : src;
    await this.openFiles(await readZip(data));
  }

  /** Load from a FileList / File[] (folder pick or drop). */
  async loadFiles(files: Iterable<File>) {
    await this.openFiles(await readFileList(files));
  }

  private async openFiles(files: ChartFiles, o: { difficulty?: number } = {}) {
    await this.load({ files, difficulty: o.difficulty });
    this.store.notify(`${t('loaded')}: ${this.player.data.title || files.folder || t('untitled')}`);
  }

  private async loadSrc(src: string) {
    this.srcLoaded = src;
    try {
      if (/\.(zip|adx)(\?|#|$)/i.test(src)) return await this.loadZip(src);
      const dir = /\.txt(\?|#|$)/i.test(src) ? src.replace(/[^/]*$/, '') : src.endsWith('/') ? src : src + '/';
      const txtUrl = /\.txt(\?|#|$)/i.test(src) ? src : dir + 'maidata.txt';
      const res = await fetch(txtUrl);
      if (!res.ok) throw new Error(`${res.status} ${txtUrl}`);
      const maidata = await res.text();
      const tryFetch = async (names: string[]) => {
        for (const n of names) {
          try {
            const r = await fetch(dir + n);
            if (r.ok && !/text\/html/.test(r.headers.get('content-type') ?? '')) return await r.blob();
          } catch {
            /* next */
          }
        }
        return undefined;
      };
      const [audio, background, video] = await Promise.all([
        tryFetch(['track.mp3', 'track.ogg', 'track.wav', 'track.m4a']),
        tryFetch(['bg.jpg', 'bg.png', 'bg.jpeg', 'bg.webp']),
        this.hasAttribute('video') ? tryFetch(['pv.mp4', 'mv.mp4', 'bg.mp4']) : Promise.resolve(undefined),
      ]);
      await this.load({ files: { maidata, audio, background, video, extra: new Map() } });
    } catch (e) {
      this.player.dispatchEvent(new CustomEvent('error', { detail: { error: e } }));
    }
  }

  getMaidata() {
    return this.player.getMaidata();
  }
  setMaidata(text: string) {
    this.player.setMaidata(text);
  }
  /** simai text of the current difficulty */
  get chart() {
    return this.player.chart;
  }
  set chart(text: string) {
    this.player.chart = text;
  }

  // ------------------------------------------------------------- transport

  play() {
    return this.player.play();
  }
  pause() {
    this.player.pause();
  }
  stop() {
    this.player.stop();
  }
  get paused() {
    return this.player.paused;
  }
  get currentTime() {
    return this.player.currentTime;
  }
  set currentTime(v: number) {
    this.player.seek(v);
  }
  get duration() {
    return this.player.duration;
  }
  get startTime() {
    return this.player.startTime;
  }
  get playbackRate() {
    return this.player.playbackRate;
  }
  set playbackRate(v: number) {
    this.player.playbackRate = v;
  }
  get difficulty() {
    return this.player.difficulty;
  }
  set difficulty(v: number) {
    this.player.difficulty = v;
  }
  get difficulties() {
    return this.player.data.difficulties.map((d) => ({ index: d.index, level: d.level, designer: d.designer }));
  }
  get volume() {
    return this.player.settings.volumes.master;
  }
  set volume(v: number) {
    this.player.updateSettings({ volumes: { ...this.player.settings.volumes, master: v } });
  }
  get sfxVolume() {
    return this.player.settings.volumes.sfx;
  }
  set sfxVolume(v: number) {
    this.player.updateSettings({ volumes: { ...this.player.settings.volumes, sfx: v } });
  }
  get settings(): PlayerSettings {
    return this.player.settings;
  }
  set settings(patch: Partial<PlayerSettings>) {
    this.player.updateSettings(patch);
  }
  /** Loop playback between two chart times; pass nulls to clear. */
  setLoop(start: number | null, end: number | null) {
    this.player.loopStart = start;
    this.player.loopEnd = end;
    this.player.updateSettings({ loop: start !== null && end !== null });
  }

  /** Opens the guided tour of the editor (editor and studio modes). */
  startTour() {
    if (this.modeSig.value !== 'player') this.layerSig.value = 'tour';
  }
  /** Opens the keyboard shortcuts and gestures sheet. */
  showShortcuts() {
    this.layerSig.value = 'shortcuts';
  }

  /** Editor timeline direction. */
  get timelineOrientation(): TimelineOrientation {
    return this.timelineSig.value;
  }
  set timelineOrientation(o: TimelineOrientation) {
    this.ctxObj.setTimeline(o === 'vertical' ? 'vertical' : 'horizontal');
  }

  get mode(): Mode {
    return this.modeSig.value;
  }
  set mode(m: Mode) {
    this.setAttribute('mode', m);
  }
  get playMode(): PlayMode {
    return this.player.playMode;
  }
  set playMode(m: PlayMode) {
    this.player.setPlayMode(m);
  }

  // ------------------------------------------------------------- export

  /** The open chart as a .zip (maidata.txt + media). */
  async exportZip(): Promise<Blob> {
    const f: ChartFiles = this.filesSig.value ?? { maidata: '', extra: new Map() };
    const bytes = await writeZip({ ...f, maidata: this.player.getMaidata() }, safeName(this.player.data.title) || f.folder || 'chart');
    return new Blob([bytes as BlobPart], { type: 'application/zip' });
  }

  /** One frame as an image. */
  async captureFrame(opts: { time?: number; size?: number; type?: string; quality?: number } = {}): Promise<Blob> {
    await this.player.whenReady();
    const size = opts.size ?? 1080;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d')!;
    this.player.drawTo(g, opts.time ?? this.player.currentTime, 0, 0, size);
    return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), opts.type ?? 'image/png', opts.quality));
  }

  /** Renders the chart to a video file (see export/video.ts). */
  async recordVideo(opts: import('../export/video').VideoOptions = {}): Promise<Blob> {
    const { renderVideo } = await import('../export/video');
    return renderVideo(this.player, opts);
  }

  // ------------------------------------------------------------- editor

  undo() {
    this.ctxObj.editor.current?.undo();
  }
  redo() {
    this.ctxObj.editor.current?.redo();
  }
  /** Select notes by id (`"groupId:index"`, as in `chart` and the 'judge'/'change' events). */
  select(ids: string[]) {
    this.ctxObj.editor.current?.select(ids);
  }
  /** The editing model in editor modes (null in player mode). */
  get editor() {
    return this.ctxObj.editor.current?.editor ?? null;
  }

  // ------------------------------------------------------------- ui helpers

  private toggleFullscreen() {
    const on = document.fullscreenElement === this || this.hasAttribute('fullscreen');
    if (on) {
      if (document.fullscreenElement === this) void document.exitFullscreen();
      this.removeAttribute('fullscreen');
      this.store.fullscreen.value = false;
      return;
    }
    if (this.requestFullscreen && document.fullscreenEnabled) {
      this.requestFullscreen({ navigationUI: 'hide' }).catch(() => this.pseudoFullscreen());
    } else this.pseudoFullscreen();
  }

  private pseudoFullscreen() {
    this.setAttribute('fullscreen', '');
    this.store.fullscreen.value = true;
  }

  private onWinKey = (e: KeyboardEvent) => {
    const active = document.activeElement;
    if (active === this) return; // already handled by this's own keydown listener
    if (active && active !== document.body && active !== document.documentElement) return;
    if (MaiChartElement.instances.size === 1) this.onKey(e);
  };

  private onPointerFocus = (e: PointerEvent) => {
    const target = (e.composedPath?.()[0] ?? e.target) as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    if (document.activeElement !== this) this.focus({ preventScroll: true });
  };

  private onKey(e: KeyboardEvent) {
    const path = e.composedPath();
    const target = path[0] as HTMLElement;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
    if (this.layerSig.value === 'tour') return;
    if (runShortcut(this.store.ext, e, this.modeSig.value)) return;
    if (this.modeSig.value !== 'player' && this.ctxObj.editor.current?.onKey(e)) return;
    const p = this.player;
    const k = e.key;
    let handled = true;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k === '?') this.layerSig.value = this.layerSig.value === 'shortcuts' ? null : 'shortcuts';
    else if (k === ' ' || k === 'k') void p.toggle();
    else if (k === 'ArrowLeft' || k === 'j') p.seek(p.currentTime - (e.shiftKey ? 1 : 5));
    else if (k === 'ArrowRight' || k === 'l') p.seek(p.currentTime + (e.shiftKey ? 1 : 5));
    else if (/^[0-9]$/.test(k) && this.modeSig.value === 'player') p.seek(p.startTime + ((p.duration - p.startTime) * +k) / 10);
    else if (k === ',') p.seek(p.currentTime - 1 / 60);
    else if (k === '.') p.seek(p.currentTime + 1 / 60);
    else if (k === 'Home') p.seek(p.startTime);
    else if (k === 'End') p.seek(p.duration);
    else if (k === 'f') this.toggleFullscreen();
    else if (k === 'm') this.volume = this.volume > 0 ? 0 : 1;
    else if (k === '[') p.playbackRate = Math.max(0.25, +(p.playbackRate - 0.25).toFixed(2));
    else if (k === ']') p.playbackRate = Math.min(2, +(p.playbackRate + 0.25).toFixed(2));
    else if (k === 'Escape' && this.hasAttribute('fullscreen')) this.toggleFullscreen();
    else handled = false;
    if (handled) e.preventDefault();
  }

  private onDrag(e: DragEvent, d: number) {
    if (this.hasAttribute('nodrop') || !e.dataTransfer?.types.includes('Files')) return;
    this.dragDepth = Math.max(0, this.dragDepth + d);
    this.dropSig.value = this.dragDepth > 0;
  }

  private async onDrop(e: DragEvent) {
    if (this.hasAttribute('nodrop') || !e.dataTransfer) return;
    e.preventDefault();
    this.dragDepth = 0;
    this.dropSig.value = false;
    try {
      const files = await filesFromDrop(e.dataTransfer);
      if (files.length) await this.loadFiles(files);
    } catch (err) {
      this.player.dispatchEvent(new CustomEvent('error', { detail: { error: err } }));
    }
  }
}

function safeName(s: string) {
  return s.replace(/[\\/:*?"<>|]+/g, '_').trim().slice(0, 80);
}

/** Collects files from a drop, walking dropped folders. */
async function filesFromDrop(dt: DataTransfer): Promise<File[]> {
  const items = [...dt.items].filter((i) => i.kind === 'file');
  const entries = items.map((i) => (i as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntry | null }).webkitGetAsEntry?.()).filter(Boolean) as FileSystemEntry[];
  if (!entries.length || !entries.some((e) => e.isDirectory)) return [...dt.files];
  const out: File[] = [];
  const walk = async (entry: FileSystemEntry, path: string): Promise<void> => {
    if (entry.isFile) {
      const f = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej));
      out.push(new File([f], f.name, { type: f.type, lastModified: f.lastModified }));
      Object.defineProperty(out[out.length - 1], 'webkitRelativePath', { value: path + f.name });
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      let batch: FileSystemEntry[];
      do {
        batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
        for (const c of batch) await walk(c, path + entry.name + '/');
      } while (batch.length);
    }
  };
  for (const e of entries) await walk(e, '');
  return out;
}

function Root({ ctx, controls, drop, mount }: { ctx: ElementContext; controls: Signal<'auto' | 'always' | 'none'>; drop: Signal<boolean>; mount: HTMLDivElement }) {
  const mode = ctx.mode.value;
  const fullscreen = ctx.store.fullscreen.value;
  const toast = ctx.store.toast.value;
  const glass = ctx.store.uiStyle.value === 'glass';
  const bgBlob = ctx.files.value?.background;

  useEffect(() => {
    mount.classList.toggle('glass', glass);
  }, [glass, mount]);

  useEffect(() => {
    if (!glass || !bgBlob) {
      mount.style.removeProperty('--glass-bg');
      return;
    }
    const url = URL.createObjectURL(bgBlob);
    mount.style.setProperty('--glass-bg', `url("${url}")`);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [glass, bgBlob, mount]);
  return (
    <>
      {fullscreen || (mode === 'player' && !ctx.playerLibrary.value) ? (
        <PlayerMode store={ctx.store} controls={fullscreen ? 'auto' : controls.value} controlsLayout={ctx.controlsLayout.value} controlsStyle={ctx.controlsStyle.value} onFullscreen={ctx.toggleFullscreen} playable={ctx.playable.value} />
      ) : (
        <Suspense fallback={<Loading />}>{mode === 'studio' || (mode === 'player' && ctx.playerLibrary.value) ? <Studio ctx={ctx} playerOnly={mode === 'player'} /> : <EditorApp ctx={ctx} />}</Suspense>
      )}
      {toast && (
        <div key={toast.id} class={'toast' + (toast.error ? ' err' : '')} role="status">
          {toast.text}
        </div>
      )}
      {ctx.layer.value === 'shortcuts' && <ShortcutsDialog mode={mode} onClose={() => (ctx.layer.value = null)} />}
      {ctx.layer.value === 'tour' && mode !== 'player' && (
        <Tour
          steps={EDITOR_TOUR}
          onDone={() => {
            ctx.layer.value = null;
            writePref('tour-editor', 'done');
          }}
        />
      )}
      {drop.value && (
        <div class="dropzone">
          <div class="col" style={{ alignItems: 'center' }}>
            <Icon name="upload" size={28} />
            {t('dropHere')}
          </div>
        </div>
      )}
    </>
  );
}

function Loading() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setShow(true), 150);
    return () => clearTimeout(id);
  }, []);
  return <div class="loading" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>{show && <div class="spinner" />}</div>;
}

export function define(name = 'mai-chart') {
  if (!customElements.get(name)) customElements.define(name, class extends MaiChartElement {});
  if (name === 'mai-chart' && !customElements.get('kuru-mai')) customElements.define('kuru-mai', class extends MaiChartElement {});
}

declare global {
  interface HTMLElementTagNameMap {
    'mai-chart': MaiChartElement;
    'kuru-mai': MaiChartElement;
  }
}

/** A saved choice wins; otherwise desktops (a fine pointer and room) start with the vertical timeline. */
function defaultTimeline(): TimelineOrientation {
  const saved = readPref('timeline');
  if (saved === 'vertical' || saved === 'horizontal') return saved;
  try {
    return matchMedia('(pointer: fine)').matches && innerWidth >= 900 ? 'vertical' : 'horizontal';
  } catch {
    return 'horizontal';
  }
}
