import { AudioEngine, DEFAULT_VOLUMES, type Volumes } from '../audio/engine';
import { planSfx } from '../audio/plan';
import { compileChart, type CompiledChart } from '../core/compile';
import { getField, parseMaidata, serializeMaidata, setField } from '../core/maidata';
import type { Chart, MaiData } from '../core/model';
import { parseChart, type Diagnostic } from '../core/simai/parse';
import type { ChartFiles } from '../io/files';
import { clamp } from '../render/geom';
import { buildScene, comboAt, type Scene } from '../render/scene';
import { renderFrame } from '../render/frame';
import type { Ctx2D, Skin } from '../render/skin';
import { PlaySession, type PlayMode, type PlayStats } from '../play/judge';
import { createSurface, fallbackSurface, type RendererKind, type RendererPref, type Surface } from '../gpu/surface';
import { clearSkinCache, defaultAssetsBase, loadImage, loadSfxFor, loadSkin, loadUiFonts, sleep, type Img } from './assets';

/** One skin request or decode may take this long before it is skipped. */
const ASSET_TIMEOUT_MS = 15000;
/** The whole skin load may take this long before the stage says where it stopped. */
const LOAD_WATCHDOG_MS = 30000;

export interface PlayerSettings {
  /** note speed (hi-speed, 1–10, default 6.5) */
  tapSpeed: number;
  /** touch speed (default 7) */
  touchSpeed: number;
  /** background dim 0..1 (MajdataPlay default 0.8) */
  bgDim: number;
  showBackground: boolean;
  /** what the centre of the ring shows */
  middleDisplay: MiddleDisplay;
  /** @deprecated use middleDisplay: 'none' */
  showCombo: boolean;
  /** @deprecated the centre text is drawn by the stage */
  comboHeader: string;
  /** touch-area guide (A1–E8 sensors with labels) */
  showSensor: boolean;
  /** judgement text (CRITICAL PERFECT …) */
  showJudge: boolean;
  /** FAST / LATE labels */
  showFastLate: boolean;
  /** hit effects and fireworks */
  showEffects: boolean;
  /** slide tracks */
  showSlideTrack: boolean;
  /**
   * Advanced render settings. Supported: { playfieldScale } (0.5–1, share of the square the
   * playfield fills, default 1).
   */
  render: Record<string, unknown>;
  /** answer (guide) and count-in clicks */
  answer: boolean;
  /** note SFX */
  noteSfx: boolean;
  volumes: Volumes;
  /** visual offset in ms, positive = notes later */
  offsetMs: number;
  /** loop between loopStart and loopEnd when both are set */
  loop: boolean;
  /** note sprites: 'default' (maimai DX) or 'deluxe' (glossy classic look) */
  skin: SkinName;
  /**
   * Rendering resolution. 'auto' (default) starts at up to 2× the CSS size and lowers the resolution
   * by itself when frames are dropped, then raises it again once playback is smooth.
   * 'high' renders at the full device pixel ratio, 'balanced' at up to 2×, 'low' at up to 1.25×.
   */
  quality: Quality;
  /** small frame-rate readout in the corner (fps and render scale) */
  showFps: boolean;
  /**
   * How frames are drawn. 'auto' (default) uses WebGPU where the browser has it, then WebGL2, then
   * Canvas 2D. A canvas keeps the kind it started with, so a change applies fully after a reload.
   */
  renderer: RendererPref;
  /** jump playhead to a note when clicking it on the editor timeline (default false) */
  seekOnSelect: boolean;
}

export type Quality = 'auto' | 'high' | 'balanced' | 'low';
const MAX_DPR: Record<Quality, number> = { auto: 2, high: 3, balanced: 2, low: 1.25 };

export type SkinName = 'default' | 'deluxe';
/** combo, DX achievement counting up (101%+), counting down (101%-), or nothing */
export type MiddleDisplay = 'combo' | 'score' | 'score-down' | 'none';

/** Note sprites by skin key (tap, tap_each, star_ex, touch_break …), for UIs such as the editor timeline. */
export interface Sprites {
  get(name: string): Img | undefined;
}

export const DEFAULT_SETTINGS: PlayerSettings = {
  tapSpeed: 6.5,
  touchSpeed: 7,
  bgDim: 0.8,
  showBackground: true,
  middleDisplay: 'combo',
  showCombo: true,
  comboHeader: 'COMBO',
  showSensor: false,
  showJudge: true,
  showFastLate: true,
  showEffects: true,
  showSlideTrack: true,
  render: {},
  answer: true,
  noteSfx: true,
  volumes: { ...DEFAULT_VOLUMES },
  offsetMs: 0,
  loop: false,
  skin: 'default',
  quality: 'auto',
  showFps: false,
  renderer: 'auto',
  seekOnSelect: false,
};

export interface LoadInput {
  /** maidata.txt text or parsed data */
  maidata?: string | MaiData;
  /** music: file, bytes, URL or decoded buffer; null clears it */
  audio?: Blob | ArrayBuffer | string | AudioBuffer | null;
  /** background image (bg.jpg / bg.png) */
  background?: Blob | string | null;
  /** background video (pv.mp4) */
  video?: Blob | string | null;
  /** 1 Easy … 5 Re:Master, 6/7 Utage/Original; default: highest present */
  difficulty?: number;
  /** a whole folder as read by readZip / readFileList */
  files?: ChartFiles;
}

export interface PlayerOptions {
  audioContext?: AudioContext;
  /** URL of the folder that holds skin/, sfx/, fonts/ */
  assetsBase?: string;
  settings?: Partial<PlayerSettings>;
  /** keep the canvas backing store matched to its CSS size × devicePixelRatio (default true) */
  autoResize?: boolean;
  /** drawn after each frame, in canvas pixels (editor overlays) */
  overlay?: (ctx: CanvasRenderingContext2D, view: FrameView) => void;
  /** makes the drawing surface (tests and custom backends); default picks WebGPU, WebGL2 or Canvas 2D */
  surface?: (canvas: HTMLCanvasElement, pref: RendererPref) => Surface | Promise<Surface>;
}

export interface FrameView {
  /** playfield square in canvas px */
  x: number;
  y: number;
  size: number;
  /** canvas px per stage unit (the judgement ring has radius 4.8 units) */
  unit: number;
  /** chart time drawn */
  time: number;
  dpr: number;
}

export interface PlayerState {
  ready: boolean;
  playing: boolean;
  time: number;
  start: number;
  duration: number;
  rate: number;
  difficulty: number;
  combo: number;
  total: number;
}

/**
 * Canvas player: chart + music + SFX + renderer + clock.
 * Events (CustomEvent): ready, load, play, pause, ended, seek, timeupdate, frame, change, judge, error.
 */
export class Player extends EventTarget {
  readonly canvas: HTMLCanvasElement;
  private surface: Surface | null = null;
  private surfaceJob: Promise<Surface>;
  readonly audio: AudioEngine;
  readonly assetsBase: string;
  settings: PlayerSettings;
  overlay?: PlayerOptions['overlay'];
  /** extra layers drawn after `overlay` on every live frame (plugins add theirs here) */
  readonly overlays = new Set<(ctx: CanvasRenderingContext2D, view: FrameView) => void>();

  data: MaiData = parseMaidata('&title=\n&first=0\n');
  chartText = '';
  diagnostics: Diagnostic[] = [];
  compiled: CompiledChart | null = null;
  scene: Scene | null = null;
  musicBuffer: AudioBuffer | null = null;
  background: Img | null = null;
  video: HTMLVideoElement | null = null;
  loopStart: number | null = null;
  loopEnd: number | null = null;

  /** 'auto' (autoplay) or 'play' (manual interactive gameplay with judgement & results) */
  private _playMode: PlayMode = 'auto';
  session: PlaySession | null = null;
  results: PlayStats | null = null;

  /** the note skin, cut from the game's sprites (tools/import-kit.py) */
  private skin: Skin | null = null;
  private lastDraw = 0;
  private diff = 0;
  private raf = 0;
  private dirty = true;
  private ready = false;
  private starting = false;
  private lastTimeupdate = 0;
  private smoothTime: number | null = null;
  private smoothLast = 0;
  private lastCombo = -1;
  private resizeObs: ResizeObserver | null = null;
  private dpr = 1;
  /** 0.5..1, lowered by the 'auto' quality when frames are dropped */
  private renderScale = 1;
  private perf = { last: 0, intervals: [] as number[], best: 1000 / 60, good: 0, cooldown: 0, fps: 0, before: 0, locked: false };
  private destroyed = false;
  private readyPromise: Promise<void>;
  private sfxReady: Promise<void> | null = null;
  private videoUrl: string | null = null;
  private renderErrors = 0;
  /** Progress of the skin loading, for the loading overlay. */
  loadProgress = { done: 0, total: 0, key: '', startedAt: 0 };
  /** The last error thrown while drawing a frame, or null. Shown on the stage so problems are visible without devtools. */
  drawError: string | null = null;
  private onVisible = () => {
    // phones suspend audio in the background; bring it back with the page
    if (document.visibilityState === 'visible' && this.audio.isPlaying && this.audio.ctx.state !== 'running') {
      const t = this.audio.now();
      void this.audio.start(t, this.audio.playbackRate).catch(() => {});
    }
    this.invalidate();
  };
  /** The last error that kept the player from getting ready (null once ready). */
  loadError: unknown = null;

  constructor(canvas: HTMLCanvasElement, opts: PlayerOptions = {}) {
    super();
    this.canvas = canvas;
    this.assetsBase = opts.assetsBase ?? defaultAssetsBase();
    this.settings = { ...DEFAULT_SETTINGS, ...opts.settings, volumes: { ...DEFAULT_VOLUMES, ...opts.settings?.volumes } };
    this.overlay = opts.overlay;
    this.audio = new AudioEngine(opts.audioContext, this.settings.volumes);
    this.audio.userOffset = this.settings.offsetMs / 1000;
    const make = opts.surface ?? createSurface;
    this.surfaceJob = Promise.resolve(make(canvas, this.settings.renderer ?? 'auto')).then((s) => {
      this.surface = s;
      this.emit('renderer', { kind: s.kind });
      this.invalidate();
      return s;
    });
    if (opts.autoResize !== false && typeof ResizeObserver !== 'undefined') {
      this.resizeObs = new ResizeObserver(() => this.fit());
      this.resizeObs.observe(canvas);
    }
    this.fit();
    this.readyPromise = this.initStage().catch((e) => this.failInit(e));
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisible);
    this.loop();
  }

  /** The visible canvas' context (a GPU-backed look-alike on WebGPU/WebGL2). Null until it is set up. */
  get ctx(): CanvasRenderingContext2D | null {
    return this.surface?.ctx ?? null;
  }

  /** How frames are drawn right now: 'webgpu', 'webgl2' or 'canvas2d' (null while starting). */
  get renderer(): RendererKind | null {
    return this.surface?.kind ?? null;
  }

  /** Whether the skin and fonts are loaded and the playfield can draw. */
  get isReady() {
    return this.ready;
  }

  /** Tries the skin and font loading again after a failure (for example after going back online). */
  retry(): Promise<void> {
    if (this.ready || this.destroyed) return this.readyPromise;
    this.loadError = null;
    clearSkinCache();
    this.emit('retry');
    this.readyPromise = this.initStage().catch((e) => this.failInit(e));
    return this.readyPromise;
  }

  private failInit(e: unknown) {
    this.loadError = e;
    this.invalidate();
    this.fail(e);
  }

  /**
   * Loads the skin and fonts. The playfield is drawn by our own renderer (src/render/frame.ts)
   * straight onto the surface: WebGPU, WebGL2 or Canvas 2D.
   */
  private async initStage() {
    if (typeof document === 'undefined') return;
    const base = this.assetsBase;
    const started = Date.now();
    this.loadProgress = { done: 0, total: 0, key: '', startedAt: started };
    const onProgress = (done: number, total: number, key: string) => {
      this.loadProgress = { done, total, key, startedAt: started };
      this.emit('loadprogress', { ...this.loadProgress });
      this.invalidate();
    };
    const ticker = setInterval(() => (this.ready || this.destroyed ? clearInterval(ticker) : this.invalidate()), 1000);
    const skinJob = loadSkin(base, { name: this.settings.skin, timeoutMs: ASSET_TIMEOUT_MS, onProgress });
    const fontsJob = Promise.race([loadUiFonts(base), sleep(10000)]);
    // a stuck request must never leave the playfield blank without a word
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    const stalled = new Promise<never>((_, reject) => {
      watchdog = setTimeout(() => {
        const p = this.loadProgress;
        reject(new Error(`Skin loading stopped at ${p.done}/${p.total || '?'} after ${Math.round((Date.now() - started) / 1000)} s (last: ${p.key || 'none'}). Assets path: ${base}`));
      }, LOAD_WATCHDOG_MS);
    });
    let skin: Skin;
    try {
      [skin] = await Promise.race([Promise.all([skinJob, fontsJob]), stalled]);
    } finally {
      clearTimeout(watchdog);
      clearInterval(ticker);
    }
    if (this.destroyed) return;
    // missing sprites are skipped; without the core notes there is nothing to draw
    const missing = ['tap', 'hold', 'star', 'touch', 'outline'].filter((k) => !skin.get(k));
    if (missing.length >= 3) {
      clearSkinCache();
      throw new Error(`Could not load the note skin (${missing.join(', ')}). Check the connection or the assets path: ${this.assetsBase}`);
    }
    await this.surfaceJob;
    if (this.destroyed) return;
    this.skin = skin;
    this.ready = true;
    this.loadError = null;
    this.invalidate();
    this.emit('ready');
  }

  /** Note sprites of the loaded skin, or null while they load (the editor timeline draws with them). */
  get sprites(): Sprites | null {
    const sk = this.skin;
    return sk ? { get: (name) => sk.get(name) } : null;
  }

  /** Resolves once skin and fonts are loaded. */
  whenReady() {
    return this.readyPromise;
  }

  // ---------------------------------------------------------------- loading

  async load(input: LoadInput) {
    try {
      const f = input.files;
      const md = input.maidata ?? f?.maidata;
      if (md !== undefined) this.data = typeof md === 'string' ? parseMaidata(md) : md;
      const audio = input.audio !== undefined ? input.audio : f ? (f.audio ?? null) : undefined;
      const bg = input.background !== undefined ? input.background : f ? (f.background ?? null) : undefined;
      const video = input.video !== undefined ? input.video : f ? (f.video ?? null) : undefined;
      const jobs: Promise<unknown>[] = [];
      if (audio !== undefined) jobs.push(this.setAudio(audio));
      if (bg !== undefined) jobs.push(this.setBackground(bg));
      if (video !== undefined) this.setVideo(video);
      this.pause();
      const want = input.difficulty;
      const present = this.data.difficulties.map((d) => d.index);
      this.diff = want !== undefined && present.includes(want) ? want : (present.includes(5) ? 5 : (present[present.length - 1] ?? 5));
      this.recompile(true);
      await Promise.all(jobs);
      this.seek(this.startTime);
      this.emit('load');
    } catch (e) {
      this.fail(e);
      throw e;
    }
  }

  async setAudio(src: Blob | ArrayBuffer | string | AudioBuffer | null) {
    if (src === null) {
      this.musicBuffer = null;
    } else if (src instanceof AudioBuffer) {
      this.musicBuffer = src;
    } else {
      this.emit('loadprogress', { done: 0, total: 0, key: '__audio__', startedAt: Date.now() });
      const bytes = typeof src === 'string' ? await (await fetch(src)).arrayBuffer() : src instanceof Blob ? await src.arrayBuffer() : src.slice(0);
      this.musicBuffer = await this.audio.ctx.decodeAudioData(bytes);
    }
    this.audio.music = this.musicBuffer;
    this.emit('change', { what: 'audio' });
    this.invalidate();
  }

  async setBackground(src: Blob | string | null) {
    this.background = src === null ? null : ((await loadImage(src)) as Img);
    this.invalidate();
  }

  setVideo(src: Blob | string | null) {
    if (this.videoUrl) URL.revokeObjectURL(this.videoUrl);
    this.videoUrl = null;
    if (this.video) this.video.src = '';
    this.video = null;
    if (src === null || typeof document === 'undefined') return;
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.crossOrigin = 'anonymous';
    const url = typeof src === 'string' ? src : (this.videoUrl = URL.createObjectURL(src));
    v.src = url;
    v.addEventListener('loadedmetadata', () => {
      v.width = v.videoWidth;
      v.height = v.videoHeight;
      this.syncVideo(true);
      this.invalidate();
    });
    v.addEventListener('seeked', () => this.invalidate());
    this.video = v;
  }

  /** Full maidata text (all difficulties, with current edits). */
  getMaidata(): string {
    return serializeMaidata(this.data);
  }
  setMaidata(text: string | MaiData) {
    this.data = typeof text === 'string' ? parseMaidata(text) : text;
    if (!this.data.difficulties.some((d) => d.index === this.diff)) this.diff = this.data.difficulties[0]?.index ?? 5;
    this.recompile(false);
  }

  get difficulty() {
    return this.diff;
  }
  set difficulty(i: number) {
    if (i === this.diff) return;
    this.diff = i;
    this.recompile(false);
  }

  /** simai text of the current difficulty. */
  get chart() {
    return this.chartText;
  }
  /** Replace the current difficulty's simai text (editor). Keeps the playhead. */
  set chart(text: string) {
    this.data = setField(this.data, `inote_${this.diff}`, text);
    this.recompile(false);
  }

  /**
   * Editor path: show a chart model directly, so compiled note ids
   * (`groupId:index`) match the model. `text` is stored as the difficulty's simai.
   */
  setChartModel(chart: Chart, text: string) {
    this.data = setField(this.data, `inote_${this.diff}`, text);
    this.chartText = text;
    this.diagnostics = [];
    this.compiled = compileChart(chart);
    this.audio.first = this.data.first;
    this.rebuildScene();
    this.emit('change', { what: 'chart' });
  }

  /** Change one `&key=value` (title, first, lv_5, …). */
  setField(key: string, value: string) {
    this.data = setField(this.data, key, value);
    if (key === 'first') this.audio.first = this.data.first;
    if (key === 'first' || key === 'clock_count') this.rebuildScene();
    this.invalidate();
    this.emit('change', { what: 'meta', key });
  }

  /** Re-applies settings that change the scene (speeds) or the mix. */
  updateSettings(patch: Partial<PlayerSettings>) {
    const prev = this.settings;
    this.settings = { ...prev, ...patch, volumes: { ...prev.volumes, ...patch.volumes } };
    this.audio.setVolumes(this.settings.volumes);
    this.audio.userOffset = this.settings.offsetMs / 1000;
    if (patch.skin !== undefined && patch.skin !== prev.skin && this.skin) {
      const want = this.settings.skin;
      void loadSkin(this.assetsBase, { name: want, timeoutMs: ASSET_TIMEOUT_MS })
        .then((sk) => {
          if (this.settings.skin !== want || this.destroyed) return;
          this.skin = sk;
          this.invalidate();
          this.emit('change', { what: 'skin' });
        })
        .catch((e) => this.fail(e));
    }
    if (patch.renderer !== undefined && patch.renderer !== prev.renderer) this.switchRenderer(patch.renderer);
    if (patch.quality !== undefined && patch.quality !== prev.quality) {
      this.renderScale = 1;
      this.perf.cooldown = 1;
      this.perf.locked = false;
      this.perf.before = 0;
      this.fit();
    }
    if (patch.tapSpeed !== undefined || patch.touchSpeed !== undefined) this.rebuildScene();
    else if (patch.answer !== undefined || patch.noteSfx !== undefined) this.audio.setPlan(this.plan());
    this.invalidate();
    this.emit('change', { what: 'settings' });
  }

  private recompile(fresh: boolean) {
    const d = this.data.difficulties.find((x) => x.index === this.diff);
    this.chartText = d?.text ?? '';
    const { chart, diagnostics } = parseChart(this.chartText);
    this.diagnostics = diagnostics;
    this.compiled = compileChart(chart);
    this.audio.first = this.data.first;
    this.rebuildScene();
    if (!fresh) this.emit('change', { what: 'chart' });
  }

  private rebuildScene() {
    if (!this.compiled) return;
    const cc = Number(getField(this.data.fields, 'clock_count'));
    this.scene = buildScene(this.compiled, {
      tapSpeed: this.settings.tapSpeed,
      touchSpeed: this.settings.touchSpeed,
      clockCount: Number.isFinite(cc) && cc >= 0 ? cc : 4,
    });
    if (this._playMode === 'play') this.initSession();
    this.audio.setPlan(this.plan());
    this.lastCombo = -1;
    this.invalidate();
  }

  private plan() {
    return this.scene
      ? planSfx(this.scene.sfx, { answer: this.settings.answer, notes: this._playMode === 'play' ? false : this.settings.noteSfx })
      : [];
  }

  // ---------------------------------------------------------------- gameplay

  get playMode(): PlayMode {
    return this._playMode;
  }
  set playMode(m: PlayMode) {
    this.setPlayMode(m);
  }

  /** Switch between 'auto' (autoplay) and 'play' (manual judgement & results). */
  setPlayMode(mode: PlayMode, skipBefore?: number) {
    if (mode === this._playMode && skipBefore === undefined) return;
    this._playMode = mode;
    this.results = null;
    if (mode === 'play') this.initSession(skipBefore);
    else this.session = null;
    this.audio.setPlan(this.plan());
    this.invalidate();
    this.emit('change', { what: 'playMode', playMode: mode });
  }

  resetSession(skipBefore?: number) {
    this.results = null;
    if (this._playMode === 'play') this.initSession(skipBefore);
    this.invalidate();
    this.emit('change', { what: 'results' });
  }

  clearResults() {
    if (!this.results) return;
    this.results = null;
    this.emit('change', { what: 'results' });
  }

  private initSession(skipBefore?: number) {
    if (!this.compiled) {
      this.session = null;
      return;
    }
    this.session = new PlaySession(this.compiled, {
      onSfx: (name) => {
        if (this.settings.noteSfx) this.audio.playSfx(name);
      },
      onJudge: (result, stats) => {
        this.emit('judge', { result, stats, combo: stats.combo, total: stats.total, time: result.time });
      },
      onFinish: () => {
        /* results emitted on song end so the last notes & effects finish cleanly */
      },
    });
    if (skipBefore !== undefined) this.session.skipBefore(skipBefore);
  }

  pressKey(key: number) {
    if (this._playMode !== 'play' || !this.session) return;
    this.session.pressKey(key, this.audio.now());
    this.invalidate();
  }

  releaseKey(key: number) {
    if (this._playMode !== 'play' || !this.session) return;
    this.session.releaseKey(key);
    this.invalidate();
  }

  activateSensor(sensor: string) {
    if (this._playMode !== 'play' || !this.session) return;
    this.session.activateSensor(sensor, this.audio.now());
    this.invalidate();
  }

  setActiveSensors(sensors: ReadonlySet<string>) {
    if (this._playMode !== 'play' || !this.session) return;
    this.session.setActiveSensors(sensors, this.audio.now());
    this.invalidate();
  }

  // ---------------------------------------------------------------- transport

  /** Chart time where playback starts (count-in / lead-in, negative). */
  get startTime() {
    return this.scene ? this.scene.startTime : 0;
  }

  /** Chart time where playback ends. */
  get duration() {
    const chartEnd = this.compiled ? this.compiled.endTime + 1.5 : 0;
    const musicEnd = this.musicBuffer ? this.musicBuffer.duration - this.data.first : 0;
    return Math.max(chartEnd, musicEnd, 1);
  }

  /** True logical/audio chart time in seconds. */
  get currentTime() {
    return this.audio.now();
  }
  /** Smoothly interpolated visual time for playfield & timeline (osu!lazer-style CurrentTimeSmooth). */
  get displayTime() {
    return this.smoothTime ?? this.audio.now();
  }
  set currentTime(t: number) {
    this.seek(t);
  }

  get paused() {
    return !this.audio.isPlaying;
  }

  get playbackRate() {
    return this.audio.playbackRate;
  }
  set playbackRate(r: number) {
    r = Math.max(0.1, Math.min(4, r));
    this.audio.setRate(r);
    if (this.video) this.video.playbackRate = r;
    this.emit('change', { what: 'rate' });
  }

  async play() {
    if (this.audio.isPlaying || this.starting) return;
    this.starting = true;
    this.emit('starting', { starting: true });
    try {
      // Unlock WebAudio synchronously inside the user gesture (critical on mobile Safari/Chrome)
      if (this.audio.ctx.state !== 'running') {
        void this.audio.ctx.resume().catch(() => {});
      }
      // Load SFX in the background without blocking playback start
      if (!this.sfxReady) {
        this.sfxReady = loadSfxFor(this.audio.ctx, this.assetsBase)
          .then((m) => {
            this.audio.sfx = m;
          })
          .catch(() => {
            this.sfxReady = null;
          });
      }
      let t = this.audio.now();
      if (t >= this.duration - 0.05) t = this.startTime;
      await this.audio.start(t);
      this.syncVideo(true);
      this.emit('play');
      this.loop();
    } finally {
      this.starting = false;
      this.emit('starting', { starting: false });
    }
  }

  pause() {
    if (!this.audio.isPlaying) return;
    this.audio.pause();
    this.video?.pause();
    this.invalidate();
    this.emit('pause');
  }

  toggle() {
    return this.audio.isPlaying ? (this.pause(), Promise.resolve()) : this.play();
  }

  /** Pause and go back to the start (lead-in). */
  stop() {
    this.pause();
    this.seek(this.startTime);
  }

  seek(t: number) {
    t = Math.max(this.startTime, Math.min(this.duration, t));
    this.smoothTime = null;
    this.audio.seek(t);
    this.syncVideo(true);
    this.lastCombo = -1;
    this.invalidate();
    this.emit('seek', { time: t });
  }

  /**
   * Seeks the audio clock immediately to `t` (flushing old SFX cleanly) while letting
   * `displayTime` glide smoothly toward `t` inside the single synchronized RAF loop.
   */
  seekSmooth(t: number) {
    t = Math.max(this.startTime, Math.min(this.duration, t));
    if (this.smoothTime === null) {
      this.smoothTime = this.audio.now();
      this.smoothLast = typeof performance !== 'undefined' ? performance.now() : Date.now();
    }
    this.audio.seek(t);
    this.syncVideo(false);
    this.lastCombo = -1;
    this.invalidate();
    this.emit('seek', { time: t });
  }

  state(): PlayerState {
    const time = this.audio.now();
    return {
      ready: this.ready,
      playing: this.audio.isPlaying,
      time,
      start: this.startTime,
      duration: this.duration,
      rate: this.audio.playbackRate,
      difficulty: this.diff,
      combo: this.scene ? comboAt(this.scene, time) : 0,
      total: this.compiled?.totals.all ?? 0,
    };
  }

  // ---------------------------------------------------------------- drawing

  invalidate() {
    this.dirty = true;
    this.loop();
  }

  /** Resize the backing store to the element's CSS size × devicePixelRatio (capped by the quality setting). */
  fit() {
    const c = this.canvas;
    const q = this.settings.quality ?? 'auto';
    const device = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
    const dpr = Math.max(0.5, Math.min(device, MAX_DPR[q] ?? 2) * (q === 'auto' ? this.renderScale : 1));
    const w = Math.max(1, Math.round((c.clientWidth || c.width) * dpr));
    const h = Math.max(1, Math.round((c.clientHeight || c.height) * dpr));
    if (c.clientWidth && (c.width !== w || c.height !== h)) {
      c.width = w;
      c.height = h;
    }
    this.dpr = c.clientWidth ? dpr : 1;
    this.invalidate();
  }

  /** Frame rate over the last second of playback and the current render scale (1 = full quality). */
  get stats() {
    return {
      fps: this.perf.fps,
      renderScale: this.settings.quality === 'auto' ? this.renderScale : 1,
      dpr: this.dpr,
      width: this.canvas.width,
      height: this.canvas.height,
      renderer: this.renderer,
      gpu: this.surface ? { ...this.surface.stats, unsupported: this.surface.stats.unsupported.slice() } : null,
    };
  }

  /**
   * Watches frame intervals while playing. With quality 'auto' it lowers the resolution in steps when
   * frames are clearly dropped (median interval well above the display's own), and raises it again
   * after a stretch of smooth frames. Hysteresis keeps it from flipping back and forth.
   */
  private trackFrame(now: number) {
    const pf = this.perf;
    if (pf.last) {
      const d = now - pf.last;
      if (d > 0 && d < 250) pf.intervals.push(d);
    }
    pf.last = now;
    if (pf.intervals.length < 45) return;
    const sorted = pf.intervals.slice().sort((a, b) => a - b);
    pf.intervals.length = 0;
    const med = sorted[sorted.length >> 1];
    const low = sorted[Math.floor(sorted.length * 0.1)];
    // the display's refresh interval: the fastest steady interval seen (60 Hz → 16.7 ms, 120 Hz → 8.3 ms)
    pf.best = Math.max(6.5, Math.min(pf.best, low));
    pf.fps = Math.round(1000 / med);
    if (this.settings.quality !== 'auto') return;
    if (pf.cooldown > 0) {
      pf.cooldown--;
      return;
    }
    if (pf.before) {
      // the last step down did not help (e.g. a phone's power saving caps the frame rate):
      // the resolution is not what limits it, so go back and stop lowering
      const helped = med < pf.before * 0.9;
      pf.before = 0;
      if (!helped) {
        pf.locked = true;
        this.renderScale = Math.min(1, +(this.renderScale + 0.15).toFixed(2));
        this.fit();
        this.emit('quality', this.stats);
        return;
      }
    }
    if (med > pf.best * 1.35 && this.renderScale > 0.5 && !pf.locked) {
      pf.before = med;
      this.renderScale = Math.max(0.5, +(this.renderScale - 0.15).toFixed(2));
      pf.good = 0;
      pf.cooldown = 1;
      this.fit();
      this.emit('quality', this.stats);
    } else if (med < pf.best * 1.1) {
      if (++pf.good >= 8 && this.renderScale < 1) {
        this.renderScale = Math.min(1, +(this.renderScale + 0.1).toFixed(2));
        pf.good = 0;
        pf.cooldown = 4;
        this.fit();
        this.emit('quality', this.stats);
      }
    } else pf.good = 0;
  }

  private drawFps(ctx: CanvasRenderingContext2D) {
    const st = this.stats;
    const fs = Math.max(11, Math.round(12 * this.dpr));
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.font = `${fs}px ui-monospace, monospace`;
    ctx.textBaseline = 'top';
    const kind = { webgpu: 'WebGPU', webgl2: 'WebGL2', canvas2d: '2D' }[st.renderer ?? 'canvas2d'] ?? '';
    const text = `${st.fps || '–'} fps · ${kind} · ${st.width}×${st.height}${st.renderScale < 1 ? ` · ${Math.round(st.renderScale * 100)}%` : ''}`;
    const w = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    ctx.fillRect(4 * this.dpr, 4 * this.dpr, w + 12 * this.dpr, fs + 8 * this.dpr);
    ctx.fillStyle = '#cfcfcf';
    ctx.fillText(text, 10 * this.dpr, 8 * this.dpr);
    ctx.restore();
  }

  /** The GPU path met something it cannot draw: keep the canvas and draw with Canvas 2D from now on. */
  private useFallback() {
    const s = this.surface;
    if (!s) return;
    const next = fallbackSurface(s);
    if (next === s) return;
    this.surface = next;
    this.emit('renderer', { kind: next.kind, fallback: s.broken });
    this.invalidate();
  }

  /**
   * Applies a renderer change. Turning the GPU off works at once; turning it on, or switching
   * between WebGPU and WebGL2, needs a new canvas, so it applies after a reload.
   */
  private switchRenderer(pref: RendererPref) {
    const s = this.surface;
    if (!s) return;
    if (pref === 'canvas2d' && s.kind !== 'canvas2d') {
      const next = fallbackSurface(s);
      if (next !== s) {
        this.surface = next;
        this.emit('renderer', { kind: next.kind });
        this.invalidate();
      }
    }
  }

  /** The playfield square in canvas px, and px per stage unit. */
  view(): { x: number; y: number; size: number; unit: number } {
    const { width: w, height: h } = this.canvas;
    const size = Math.min(w, h);
    return { x: Math.round((w - size) / 2), y: Math.round((h - size) / 2), size, unit: unitFor(size, this.stagePlayfieldScale()) };
  }

  private stagePlayfieldScale() {
    const v = this.settings.render.playfieldScale;
    return typeof v === 'number' && v > 0 ? v : STAGE_SCALE;
  }

  /**
   * Draws chart time `t` into `ctx` at the square (x, y, size): background, dim, then the stage.
   * Used by the live view, video export and thumbnails.
   */
  drawTo(
    ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    t: number,
    x: number,
    y: number,
    size: number,
    background: Img | null = this.currentBackground(),
    opts: { playing?: boolean; dt?: number } = {},
  ) {
    ctx.fillStyle = '#000';
    ctx.fillRect(x, y, size, size);
    const scale = clamp(this.stagePlayfieldScale(), 0.3, 1);
    const inner = size * scale;
    const dim = clamp(this.settings.bgDim, 0, 1);
    if (background && this.settings.showBackground && dim < 1) {
      // MajdataPlay fades the background in over the last 0.25 s of the lead-in
      let bright = 1 - dim;
      if (t < 0 && this.scene) {
        const fadeStart = Math.min(this.scene.firstClock, -0.25);
        bright = t <= fadeStart ? 0 : clamp((t - fadeStart) / 0.25, 0, 1) * (1 - dim);
      }
      if (bright > 0 && background.width > 0 && background.height > 0) {
        // Clip background image/video to a circle slightly larger than the 4.8u judgement ring (5.32u)
        const cx = x + size / 2;
        const cy = y + size / 2;
        const bgR = inner * (5.32 / 10.8);
        const d = bgR * 2;
        const s = Math.max(d / background.width, d / background.height);
        const bw = background.width * s;
        const bh = background.height * s;
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, bgR, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(background, cx - bw / 2, cy - bh / 2, bw, bh);
        ctx.fillStyle = `rgba(0,0,0,${1 - bright})`;
        ctx.fillRect(cx - bgR, cy - bgR, d, d);
        ctx.restore();
      }
    }
    const scene = this.scene;
    const skin = this.skin;
    if (!scene || !skin || size < 2) return;
    const st = this.settings;
    try {
      renderFrame(ctx as Ctx2D, scene, skin, t, {
        x: x + (size - inner) / 2,
        y: y + (size - inner) / 2,
        size: inner,
        drawBackground: false,
        middle: st.showCombo ? st.middleDisplay : 'none',
        comboHeader: st.comboHeader,
        font: '"MaiInter", Inter, system-ui, sans-serif',
        showSensor: st.showSensor,
        showJudge: st.showJudge,
        showFastLate: st.showFastLate,
        showEffects: st.showEffects,
        showSlideTrack: st.showSlideTrack,
        live: this._playMode === 'play' ? this.session?.liveState() : undefined,
      });
    } catch (e) {
      // keep the frame going without the playfield instead of stopping the loop
      if (this.renderErrors++ < 3) console.error('[KuruMai] frame render failed', e);
      this.noteDrawError(e);
    }
  }

  private currentBackground(): Img | null {
    const v = this.video;
    if (v && v.readyState >= 2 && v.videoWidth) return v as unknown as Img;
    return this.background;
  }

  private loop() {
    if (this.raf || this.destroyed || typeof requestAnimationFrame === 'undefined') return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.tick();
    });
  }

  /**
   * Writes the loading state onto the playfield itself while the skin is not ready, so a stall or an
   * error is readable on any device, even where the page's own overlays or devtools are not.
   */
  private drawLoadStatus(ctx: CanvasRenderingContext2D, v: { x: number; y: number; size: number }) {
    const p = this.loadProgress;
    const secs = p.startedAt ? Math.floor((Date.now() - p.startedAt) / 1000) : 0;
    const err = this.loadError ? String((this.loadError as Error)?.message ?? this.loadError) : '';
    if (!err && secs < 2) return;
    const lines = err ? ['Could not load the playfield', ...wrapText(err, 46)] : [`Loading skin ${p.done}${p.total ? ' / ' + p.total : ''} · ${secs} s`, p.key ? `last: ${p.key}` : ''];
    const fs = Math.max(11, Math.round(v.size / 36));
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.font = `${fs}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = err ? '#f5a524' : '#8f8f8f';
    const cx = v.x + v.size / 2;
    const y0 = v.y + v.size * 0.62;
    lines.filter(Boolean).forEach((l, i) => ctx.fillText(l, cx, y0 + i * fs * 1.5));
    ctx.restore();
  }

  private noteDrawError(e: unknown) {
    const msg = String((e as Error)?.message ?? e);
    if (msg === this.drawError) return;
    this.drawError = msg;
    this.emit('drawerror', { error: e, message: msg });
  }

  private tick() {
    try {
      this.tickInner();
    } catch (e) {
      console.error('[KuruMai] frame failed', e);
      this.noteDrawError(e);
      // keep the clock running so playback and the UI do not freeze on one bad frame
      if (this.audio.isPlaying) this.loop();
    }
  }

  private tickInner() {
    const playing = this.audio.isPlaying;
    let t = this.audio.now();
    if (playing) {
      if (this.settings.loop && this.loopStart !== null && this.loopEnd !== null && this.loopEnd > this.loopStart && t >= this.loopEnd) {
        this.seek(this.loopStart);
        t = this.loopStart;
      } else if (t >= this.duration) {
        if (this._playMode === 'play' && this.session) {
          this.session.update(t + 1);
          this.results = this.session.stats();
          this.emit('results', this.results);
          this.emit('change', { what: 'results' });
        }
        this.audio.pause();
        this.audio.seek(this.duration);
        this.video?.pause();
        this.emit('pause');
        this.emit('ended');
        t = this.duration;
      }
      if (this._playMode === 'play' && this.session && this.audio.isPlaying) {
        this.session.update(t);
      }
      this.syncVideo(false);
    }
    const now = performance.now();
    let vt = t;
    if (this.smoothTime !== null) {
      const sdt = this.smoothLast ? Math.min(0.05, Math.max(0.001, (now - this.smoothLast) / 1000)) : 1 / 60;
      this.smoothLast = now;
      const diff = t - this.smoothTime;
      if (Math.abs(diff) < 0.0006) {
        this.smoothTime = null;
        vt = t;
      } else {
        this.smoothTime += diff * (1 - Math.exp(-(playing ? 48 : 44) * sdt));
        vt = this.smoothTime;
      }
    }
    const surface = this.surface;
    if (surface && (playing || this.dirty || this.smoothTime !== null)) {
      this.dirty = false;
      const ctx = surface.ctx;
      const { width: w, height: h } = this.canvas;
      surface.beginFrame();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, h);
      const v = this.view();
      if (playing) this.trackFrame(now);
      else this.perf.last = 0;
      const dt = playing && this.lastDraw ? Math.min(0.1, ((now - this.lastDraw) / 1000) * this.audio.playbackRate) : 0;
      this.lastDraw = playing ? now : 0;
      this.drawTo(ctx, vt, v.x, v.y, v.size, this.currentBackground(), { playing, dt });
      if (!this.ready) this.drawLoadStatus(ctx, v);
      if (this.overlay) {
        ctx.save();
        this.overlay(ctx, { ...v, time: vt, dpr: this.dpr });
        ctx.restore();
      }
      for (const draw of this.overlays) {
        ctx.save();
        try {
          draw(ctx, { ...v, time: vt, dpr: this.dpr });
        } catch (e) {
          console.error('[KuruMai] overlay failed', e);
        }
        ctx.restore();
      }
      if (this.settings.showFps) this.drawFps(ctx);
      surface.endFrame();
      if (surface.broken) this.useFallback();
      this.emit('frame', { time: vt });
      if (!playing || now - this.lastTimeupdate > 66) {
        this.lastTimeupdate = now;
        this.emit('timeupdate', { time: t });
      }
      if (this.scene && playing) {
        const combo = comboAt(this.scene, t);
        if (this.lastCombo >= 0 && combo > this.lastCombo) this.emit('judge', { combo, total: this.compiled?.totals.all ?? 0, time: t });
        this.lastCombo = combo;
      }
    }
    if (this.audio.isPlaying || this.smoothTime !== null) this.loop();
  }

  private syncVideo(force: boolean) {
    const v = this.video;
    if (!v || v.readyState < 1) return;
    const want = this.audio.now() + this.data.first;
    const playing = this.audio.isPlaying && want >= 0 && want < (v.duration || Infinity);
    if (force || Math.abs(v.currentTime - Math.max(0, want)) > 0.12) {
      try {
        v.currentTime = Math.max(0, Math.min(v.duration || 0, want));
      } catch {
        /* not seekable yet */
      }
    }
    v.playbackRate = this.audio.playbackRate;
    if (playing && v.paused) void v.play().catch(() => {});
    else if (!playing && !v.paused) v.pause();
  }

  // ---------------------------------------------------------------- misc

  private emit(type: string, detail?: unknown) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  private fail(e: unknown) {
    this.emit('error', { error: e });
  }

  destroy() {
    this.destroyed = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisible);
    this.resizeObs?.disconnect();
    this.audio.dispose();
    this.setVideo(null);
    this.surface?.destroy();
  }
}

/** web-mai-chart-x default playfield scale: the judgement ring spans 88.9% × 0.98 of the shorter side */
const STAGE_SCALE = 0.98;
/** canvas px per stage unit: the playfield square is 10.8 units wide */
const unitFor = (size: number, scale: number) => (size * scale) / 10.8;

/** Framework-free entry: a player on your own canvas. */
export function createPlayer(canvas: HTMLCanvasElement, opts?: PlayerOptions) {
  return new Player(canvas, opts);
}

/** Splits `s` into lines of at most `n` characters at spaces or slashes (for messages drawn on a canvas). */
function wrapText(s: string, n: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const part of s.split(/(?<=[ /])/)) {
    if ((line + part).length > n && line) {
      out.push(line.trimEnd());
      line = '';
    }
    line += part;
    while (line.length > n) {
      out.push(line.slice(0, n));
      line = line.slice(n);
    }
  }
  if (line) out.push(line.trimEnd());
  return out.slice(0, 8);
}
