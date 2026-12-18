/**
 * A CanvasRenderingContext2D look-alike that draws with the GPU.
 *
 * Renderers written for Canvas 2D (the vendored web-mai-chart-x one included) spend nearly all
 * of a frame on drawImage with a transform and an alpha. Those calls become textured quads,
 * batched per texture and blend mode, and drawn by a GpuBackend (WebGPU or WebGL2).
 *
 * Everything else (paths, text, gradients, shadows, filters) is "spilled": drawn with real
 * Canvas 2D on a transparent shadow canvas with the same state, which is then composited onto
 * the GPU target at the same point in the draw order. Over and lighter are associative, so the
 * result matches drawing straight onto a 2D canvas. Calls that need to read what is already on
 * the target (getImageData, other composite modes, a clearRect inside a curved clip) cannot be
 * done this way; they call onUnsupported, and the surface falls back to plain Canvas 2D.
 */
import { QUAD_FLOATS, type Blend, type GpuBackend, type GpuTarget, type GpuTexture, type Scissor, type TexSource } from './backend';
import { canvasVersion } from './mutations';
import { parseColor } from './color';

type Mat = [number, number, number, number, number, number];
interface PathOp {
  m: Mat;
  op: string;
  args: unknown[];
}
interface ClipPath {
  ops: PathOp[] | null;
  path2d: unknown;
  m: Mat;
  rule: unknown;
}
interface State {
  m: Mat;
  alpha: number;
  op: string;
  smooth: boolean;
  /** device-pixel scissor from rectangular clips (intersection), or null */
  scissor: Scissor | null;
  /** clips that are not axis-aligned rectangles; drawing goes to the shadow canvas while any is set */
  clips: ClipPath[];
  /** every other property, applied to the shadow canvas when spilling */
  props: Record<string, unknown>;
  dash: number[];
}

const PROP_DEFAULTS: Record<string, unknown> = {
  fillStyle: '#000000',
  strokeStyle: '#000000',
  lineWidth: 1,
  lineCap: 'butt',
  lineJoin: 'miter',
  miterLimit: 10,
  lineDashOffset: 0,
  font: '10px sans-serif',
  textAlign: 'start',
  textBaseline: 'alphabetic',
  direction: 'inherit',
  letterSpacing: '0px',
  wordSpacing: '0px',
  fontKerning: 'auto',
  fontStretch: 'normal',
  fontVariantCaps: 'normal',
  textRendering: 'auto',
  shadowBlur: 0,
  shadowColor: 'rgba(0, 0, 0, 0)',
  shadowOffsetX: 0,
  shadowOffsetY: 0,
  filter: 'none',
  imageSmoothingQuality: 'low',
};

const PATH_OPS = ['moveTo', 'lineTo', 'quadraticCurveTo', 'bezierCurveTo', 'arcTo', 'arc', 'ellipse', 'rect', 'roundRect', 'closePath'];

const IDENT: Mat = [1, 0, 0, 1, 0, 0];

function mul(a: Mat, b: Mat): Mat {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

function finite(m: Mat) {
  return m.every(Number.isFinite);
}

function sourceSize(src: any): [number, number] {
  if (!src) return [0, 0];
  if (typeof src.videoWidth === 'number' && src.tagName === 'VIDEO') return [src.videoWidth, src.videoHeight];
  if (typeof src.naturalWidth === 'number' && src.naturalWidth) return [src.naturalWidth, src.naturalHeight];
  if (typeof src.displayWidth === 'number') return [src.displayWidth, src.displayHeight];
  return [src.width | 0, src.height | 0];
}

/** A canvas-like object backed by a GPU render target; what `createLayer()` returns. */
export class GpuLayer {
  readonly target: GpuTarget;
  readonly ctx2d: GpuContext2D;
  private w: number;
  private h: number;
  readonly style: Record<string, string> = {};

  constructor(
    readonly gpu: GpuBackend,
    width: number,
    height: number,
    hooks: RecorderHooks,
    screen = false,
  ) {
    this.w = Math.max(1, width | 0);
    this.h = Math.max(1, height | 0);
    this.target = screen ? gpu.screen() : gpu.createTarget(this.w, this.h);
    this.ctx2d = new GpuContext2D(this, hooks, screen);
  }

  get width() {
    return this.ctx2d.isScreen ? this.target.width : this.w;
  }
  set width(v: number) {
    this.setSize(v, this.h);
  }
  get height() {
    return this.ctx2d.isScreen ? this.target.height : this.h;
  }
  set height(v: number) {
    this.setSize(this.w, v);
  }

  private setSize(w: number, h: number) {
    w = Math.max(1, w | 0);
    h = Math.max(1, h | 0);
    // like a canvas: assigning a size (even the same one) clears it and resets the state
    this.ctx2d.flush();
    this.w = w;
    this.h = h;
    if (!this.ctx2d.isScreen) this.gpu.resizeTarget(this.target, w, h);
    this.ctx2d.resetAll();
  }

  getContext(type: string) {
    return type === '2d' ? (this.ctx2d as unknown as CanvasRenderingContext2D) : null;
  }

  getBoundingClientRect() {
    return { x: 0, y: 0, left: 0, top: 0, width: this.w, height: this.h, right: this.w, bottom: this.h };
  }
  addEventListener() {}
  removeEventListener() {}

  destroy() {
    if (!this.ctx2d.isScreen) this.gpu.destroyTarget(this.target);
  }
}

export interface RecorderHooks {
  /** a call the GPU path cannot reproduce exactly; the surface should fall back to Canvas 2D */
  onUnsupported(what: string): void;
  /** makes a 2D canvas for the shadow layer and text measuring */
  makeCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas;
  /** resolves a drawImage source that is itself a GPU layer */
  layerOf(src: unknown): GpuLayer | null;
  stats: RecorderStats;
}

export interface RecorderStats {
  quads: number;
  draws: number;
  spills: number;
  uploads: number;
  unsupported: string[];
}

export class GpuContext2D {
  readonly canvas: GpuLayer;
  readonly isScreen: boolean;
  private gpu: GpuBackend;
  private hooks: RecorderHooks;
  private s: State;
  private stack: State[] = [];
  private path: PathOp[] = [];

  // pending batch
  private data = new Float32Array(QUAD_FLOATS * 256);
  private count = 0;
  private bTex: GpuTexture | null = null;
  private bBlend: Blend = 'over';
  private bScissor: Scissor | null = null;
  private bSmooth = true;

  // shadow (spill) layer
  private shadow: HTMLCanvasElement | OffscreenCanvas | null = null;
  private sctx: any = null;
  private spillActive = false;
  private spillBlend: Blend = 'over';
  private spillVersion = 0;
  /** whether anything was drawn into this target since it was last cleared/resized (for layer flushes) */
  dirty = false;

  constructor(canvas: GpuLayer, hooks: RecorderHooks, screen: boolean) {
    this.canvas = canvas;
    this.gpu = canvas.gpu;
    this.hooks = hooks;
    this.isScreen = screen;
    this.s = this.fresh();
    for (const k of Object.keys(PROP_DEFAULTS)) {
      Object.defineProperty(this, k, {
        get: () => this.s.props[k],
        set: (v) => {
          this.s.props[k] = v;
        },
        enumerable: true,
      });
    }
  }

  private fresh(): State {
    return { m: [...IDENT] as Mat, alpha: 1, op: 'source-over', smooth: true, scissor: null, clips: [], props: { ...PROP_DEFAULTS }, dash: [] };
  }

  /** Called when the layer is resized: drops pending work and resets the state. */
  resetAll() {
    this.count = 0;
    this.bTex = null;
    this.endSpill(true);
    this.stack = [];
    this.path = [];
    this.s = this.fresh();
    this.dirty = false;
  }
  reset() {
    this.flush();
    this.canvas.width = this.canvas.width;
  }

  // ------------------------------------------------------------- state

  save() {
    const s = this.s;
    this.stack.push(s);
    this.s = { ...s, m: [...s.m] as Mat, props: { ...s.props }, clips: s.clips.slice(), dash: s.dash.slice() };
  }
  restore() {
    const s = this.stack.pop();
    if (s) this.s = s;
  }

  get globalAlpha() {
    return this.s.alpha;
  }
  set globalAlpha(v: number) {
    if (Number.isFinite(v) && v >= 0 && v <= 1) this.s.alpha = v;
  }
  get globalCompositeOperation() {
    return this.s.op;
  }
  set globalCompositeOperation(v: string) {
    this.s.op = v;
  }
  get imageSmoothingEnabled() {
    return this.s.smooth;
  }
  set imageSmoothingEnabled(v: boolean) {
    this.s.smooth = !!v;
  }
  setLineDash(d: number[]) {
    this.s.dash = Array.isArray(d) ? d.slice() : [];
  }
  getLineDash() {
    return this.s.dash.slice();
  }
  getContextAttributes() {
    return { alpha: !this.isScreen, desynchronized: false, colorSpace: 'srgb', willReadFrequently: false };
  }

  setTransform(a?: any, b?: number, c?: number, d?: number, e?: number, f?: number) {
    let m: Mat;
    if (typeof a === 'object' && a) m = [a.a ?? a.m11 ?? 1, a.b ?? a.m12 ?? 0, a.c ?? a.m21 ?? 0, a.d ?? a.m22 ?? 1, a.e ?? a.m41 ?? 0, a.f ?? a.m42 ?? 0];
    else if (a === undefined) m = [...IDENT] as Mat;
    else m = [a, b!, c!, d!, e!, f!];
    if (finite(m)) this.s.m = m;
  }
  resetTransform() {
    this.s.m = [...IDENT] as Mat;
  }
  transform(a: number, b: number, c: number, d: number, e: number, f: number) {
    const m = mul(this.s.m, [a, b, c, d, e, f]);
    if (finite(m)) this.s.m = m;
  }
  translate(x: number, y: number) {
    this.transform(1, 0, 0, 1, x, y);
  }
  scale(x: number, y: number) {
    this.transform(x, 0, 0, y, 0, 0);
  }
  rotate(r: number) {
    const c = Math.cos(r);
    const s = Math.sin(r);
    this.transform(c, s, -s, c, 0, 0);
  }
  getTransform() {
    const [a, b, c, d, e, f] = this.s.m;
    const D = (globalThis as any).DOMMatrix;
    if (D) return new D([a, b, c, d, e, f]);
    return { a, b, c, d, e, f, is2D: true, isIdentity: a === 1 && b === 0 && c === 0 && d === 1 && e === 0 && f === 0 };
  }

  // ------------------------------------------------------------- paths

  beginPath() {
    this.path = [];
  }

  private pathOp(op: string, args: unknown[]) {
    this.path.push({ m: [...this.s.m] as Mat, op, args });
  }

  clip(a?: unknown, b?: unknown) {
    const path2d = a && typeof a === 'object' ? a : null;
    const rule = path2d ? b : a;
    if (!path2d) {
      const r = this.axisRect(this.path);
      if (r) {
        const cur = this.s.scissor;
        const x0 = Math.max(r.x, cur ? cur.x : -Infinity);
        const y0 = Math.max(r.y, cur ? cur.y : -Infinity);
        const x1 = Math.min(r.x + r.w, cur ? cur.x + cur.w : Infinity);
        const y1 = Math.min(r.y + r.h, cur ? cur.y + cur.h : Infinity);
        this.s.scissor = { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
        return;
      }
    }
    this.s.clips = [...this.s.clips, { ops: path2d ? null : this.path.slice(), path2d, m: [...this.s.m] as Mat, rule }];
  }

  /** The device-space rectangle of a path made of one rect() under a scale/translate transform. */
  private axisRect(ops: PathOp[]): Scissor | null {
    const body = ops.filter((o) => o.op !== 'closePath');
    if (body.length !== 1 || body[0].op !== 'rect') return null;
    const { m, args } = body[0];
    if (m[1] !== 0 || m[2] !== 0) return null;
    const [x, y, w, h] = args as number[];
    const xa = m[0] * x + m[4];
    const xb = m[0] * (x + w) + m[4];
    const ya = m[3] * y + m[5];
    const yb = m[3] * (y + h) + m[5];
    return { x: Math.min(xa, xb), y: Math.min(ya, yb), w: Math.abs(xb - xa), h: Math.abs(yb - ya) };
  }

  isPointInPath(...a: unknown[]) {
    return this.withShadowPath((g) => g.isPointInPath(...a));
  }
  isPointInStroke(...a: unknown[]) {
    return this.withShadowPath((g) => g.isPointInStroke(...a));
  }
  measureText(text: string) {
    const g = this.ensureShadow();
    g.save();
    this.applyProps(g);
    const r = g.measureText(text);
    g.restore();
    return r;
  }

  // ------------------------------------------------------------- drawing

  private blendFor(op: string): Blend | null {
    if (op === 'source-over') return 'over';
    if (op === 'lighter') return 'add';
    return null;
  }

  private shadowed() {
    const p = this.s.props;
    if (!p.shadowBlur && !p.shadowOffsetX && !p.shadowOffsetY) return false;
    const c = parseColor(p.shadowColor);
    return !c || c[3] > 0;
  }

  /** Whether a call can go straight to the GPU in the current state. */
  private gpuOk() {
    return this.s.clips.length === 0 && this.s.props.filter === 'none' && !this.shadowed();
  }

  drawImage(src: any, ...a: number[]) {
    this.dirty = true;
    const blend = this.blendFor(this.s.op);
    if (!blend) return this.unsupported(`drawImage with ${this.s.op}`);
    if (!src) return;
    const layer = this.hooks.layerOf(src);
    let tex: GpuTexture | null = null;
    let sw: number;
    let sh: number;
    if (layer) {
      if (layer === this.canvas) return this.unsupported('drawImage of a layer onto itself');
      layer.ctx2d.flush();
      tex = layer.target.texture ?? null;
      sw = layer.width;
      sh = layer.height;
    } else {
      [sw, sh] = sourceSize(src);
    }
    if (!sw || !sh) return;
    let sx = 0;
    let sy = 0;
    let sW = sw;
    let sH = sh;
    let dx: number;
    let dy: number;
    let dw: number;
    let dh: number;
    if (a.length >= 8) [sx, sy, sW, sH, dx, dy, dw, dh] = a;
    else if (a.length >= 4) [dx, dy, dw, dh] = a;
    else {
      [dx, dy] = a;
      dw = sw;
      dh = sh;
    }
    if (!sW || !sH || !dw || !dh) return;
    if (!this.gpuOk()) {
      if (layer) return this.unsupported('layer drawn inside a clip/filter');
      return this.spill(blend, (g) => g.drawImage(src, ...a));
    }
    if (this.s.alpha <= 0) return;
    if (!tex) {
      const isVideo = src.tagName === 'VIDEO';
      const isCanvas = !isVideo && typeof src.getContext === 'function';
      const version = isVideo ? (src.__maiFrame = (src.__maiFrame ?? 0) + 1) : isCanvas ? canvasVersion(src) : 0;
      tex = this.gpu.texture(src as TexSource, version, isVideo);
      if (!tex) return;
    }
    // canvas clamps the source rect to the image
    if (sW < 0) {
      sx += sW;
      sW = -sW;
    }
    if (sH < 0) {
      sy += sH;
      sH = -sH;
    }
    const a2 = this.s.alpha;
    this.quad(tex, blend, dx, dy, dw, dh, sx / sw, sy / sh, sW / sw, sH / sh, a2, a2, a2, a2);
  }

  fillRect(x: number, y: number, w: number, h: number) {
    this.dirty = true;
    const blend = this.blendFor(this.s.op);
    if (!blend) return this.unsupported(`fillRect with ${this.s.op}`);
    const c = parseColor(this.s.props.fillStyle);
    if (!c || !this.gpuOk()) return this.spill(blend, (g) => g.fillRect(x, y, w, h));
    if (!w || !h) return;
    const a = c[3] * this.s.alpha;
    if (a <= 0) return;
    this.quad(this.gpu.white(), blend, x, y, w, h, 0, 0, 1, 1, c[0] * a, c[1] * a, c[2] * a, a);
  }

  clearRect(x: number, y: number, w: number, h: number) {
    if (!w || !h) return;
    if (this.s.clips.length) return this.unsupported('clearRect inside a curved clip');
    // a clear of the whole target with nothing pending can simply drop that work
    this.quad(this.gpu.white(), 'clear', x, y, w, h, 0, 0, 1, 1, 0, 0, 0, 0);
  }

  strokeRect(x: number, y: number, w: number, h: number) {
    this.spillDraw((g) => g.strokeRect(x, y, w, h));
  }
  fill(...a: unknown[]) {
    this.spillDraw((g) => g.fill(...a), true);
  }
  stroke(...a: unknown[]) {
    this.spillDraw((g) => g.stroke(...a), true);
  }
  fillText(...a: unknown[]) {
    this.spillDraw((g) => g.fillText(...a));
  }
  strokeText(...a: unknown[]) {
    this.spillDraw((g) => g.strokeText(...a));
  }
  drawFocusIfNeeded() {}

  createLinearGradient(...a: number[]) {
    return this.ensureShadow().createLinearGradient(...a);
  }
  createRadialGradient(...a: number[]) {
    return this.ensureShadow().createRadialGradient(...a);
  }
  createConicGradient(...a: number[]) {
    return this.ensureShadow().createConicGradient(...a);
  }
  createPattern(img: unknown, rep: string) {
    const l = this.hooks.layerOf(img);
    if (l) {
      this.unsupported('pattern from a GPU layer');
      return null;
    }
    return this.ensureShadow().createPattern(img, rep);
  }
  createImageData(...a: unknown[]) {
    return this.ensureShadow().createImageData(...a);
  }
  getImageData(_x: number, _y: number, w: number, h: number) {
    this.unsupported('getImageData');
    return this.ensureShadow().createImageData(Math.max(1, w | 0), Math.max(1, h | 0));
  }
  putImageData() {
    this.unsupported('putImageData');
  }

  private spillDraw(fn: (g: any) => void, usesPath = false) {
    this.dirty = true;
    const blend = this.blendFor(this.s.op);
    if (!blend) return this.unsupported(`2D drawing with ${this.s.op}`);
    this.spill(blend, fn, usesPath);
  }

  private unsupported(what: string) {
    const st = this.hooks.stats;
    if (st.unsupported.length < 20 && !st.unsupported.includes(what)) st.unsupported.push(what);
    this.hooks.onUnsupported(what);
  }

  // ------------------------------------------------------------- batching

  private quad(tex: GpuTexture, blend: Blend, dx: number, dy: number, dw: number, dh: number, u: number, v: number, uw: number, vh: number, r: number, g: number, b: number, a: number) {
    if (this.spillActive) this.endSpill();
    const t = this.canvas.target;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const sc = this.s.scissor;
    let scissor: Scissor | null = null;
    if (sc) {
      const x0 = Math.max(0, Math.floor(sc.x));
      const y0 = Math.max(0, Math.floor(sc.y));
      const x1 = Math.min(W, Math.ceil(sc.x + sc.w));
      const y1 = Math.min(H, Math.ceil(sc.y + sc.h));
      if (x1 <= x0 || y1 <= y0) return;
      if (x0 > 0 || y0 > 0 || x1 < W || y1 < H) scissor = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    const smooth = this.s.smooth;
    if (this.count && (this.bTex !== tex || this.bBlend !== blend || this.bSmooth !== smooth || !sameScissor(this.bScissor, scissor))) this.flushBatch();
    if (!this.count) {
      this.bTex = tex;
      this.bBlend = blend;
      this.bSmooth = smooth;
      this.bScissor = scissor;
    }
    if ((this.count + 1) * QUAD_FLOATS > this.data.length) {
      const n = new Float32Array(this.data.length * 2);
      n.set(this.data);
      this.data = n;
    }
    const m = this.s.m;
    // device-space corner and edge vectors, then clip space
    const px = m[0] * dx + m[2] * dy + m[4];
    const py = m[1] * dx + m[3] * dy + m[5];
    const axx = m[0] * dw;
    const axy = m[1] * dw;
    const ayx = m[2] * dh;
    const ayy = m[3] * dh;
    const sx = 2 / (t.width || W);
    const sy = -2 / (t.height || H);
    if (tex.flipY) {
      v = 1 - v;
      vh = -vh;
    }
    const o = this.count * QUAD_FLOATS;
    const d = this.data;
    d[o] = px * sx - 1;
    d[o + 1] = py * sy + 1;
    d[o + 2] = axx * sx;
    d[o + 3] = axy * sy;
    d[o + 4] = ayx * sx;
    d[o + 5] = ayy * sy;
    d[o + 6] = u;
    d[o + 7] = v;
    d[o + 8] = uw;
    d[o + 9] = vh;
    d[o + 10] = r;
    d[o + 11] = g;
    d[o + 12] = b;
    d[o + 13] = a;
    this.count++;
    this.hooks.stats.quads++;
  }

  private flushBatch() {
    if (!this.count || !this.bTex) {
      this.count = 0;
      return;
    }
    this.gpu.draw(this.canvas.target, this.bTex, this.data, this.count, this.bBlend, this.bScissor, this.bSmooth);
    this.hooks.stats.draws++;
    this.count = 0;
  }

  /** Sends everything pending (quads and the shadow layer) to the backend. */
  flush() {
    if (this.spillActive) this.endSpill();
    this.flushBatch();
  }

  // ------------------------------------------------------------- spill (real 2D shadow layer)

  private ensureShadow(): any {
    const W = Math.max(1, this.canvas.width);
    const H = Math.max(1, this.canvas.height);
    if (!this.shadow) {
      this.shadow = this.hooks.makeCanvas(W, H);
      this.sctx = (this.shadow as any).getContext('2d');
    } else if (this.shadow.width !== W || this.shadow.height !== H) {
      this.shadow.width = W;
      this.shadow.height = H;
    }
    return this.sctx;
  }

  private applyProps(g: any) {
    const p = this.s.props;
    for (const k in p) {
      try {
        g[k] = p[k];
      } catch {
        /* property not supported by this canvas */
      }
    }
    if (g.setLineDash) g.setLineDash(this.s.dash);
    g.imageSmoothingEnabled = this.s.smooth;
  }

  private replayPath(g: any, ops: PathOp[]) {
    g.beginPath();
    for (const o of ops) {
      g.setTransform(...o.m);
      if (PATH_OPS.includes(o.op) && typeof g[o.op] === 'function') g[o.op](...o.args);
    }
  }

  private applyClips(g: any) {
    const sc = this.s.scissor;
    if (sc) {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.beginPath();
      g.rect(sc.x, sc.y, sc.w, sc.h);
      g.clip();
    }
    for (const c of this.s.clips) {
      if (c.ops) {
        this.replayPath(g, c.ops);
        g.setTransform(...c.m);
        if (c.rule) g.clip(c.rule);
        else g.clip();
      } else {
        g.setTransform(...c.m);
        if (c.rule) g.clip(c.path2d, c.rule);
        else g.clip(c.path2d);
      }
    }
  }

  private withShadowPath<T>(fn: (g: any) => T): T {
    const g = this.ensureShadow();
    g.save();
    this.replayPath(g, this.path);
    g.setTransform(...this.s.m);
    const r = fn(g);
    g.restore();
    return r;
  }

  private spill(blend: Blend, fn: (g: any) => void, usesPath = false) {
    this.flushBatch();
    if (this.spillActive && this.spillBlend !== blend) this.endSpill();
    const g = this.ensureShadow();
    this.spillActive = true;
    this.spillBlend = blend;
    g.save();
    this.applyClips(g);
    if (usesPath) this.replayPath(g, this.path);
    g.setTransform(...this.s.m);
    this.applyProps(g);
    g.globalAlpha = this.s.alpha;
    g.globalCompositeOperation = blend === 'add' ? 'lighter' : 'source-over';
    try {
      fn(g);
    } finally {
      g.restore();
    }
    this.hooks.stats.spills++;
  }

  private endSpill(discard = false) {
    if (!this.spillActive) return;
    this.spillActive = false;
    const sh = this.shadow;
    if (!sh) return;
    if (!discard) {
      this.spillVersion++;
      const tex = this.gpu.texture(sh as TexSource, this.spillVersion, true);
      this.hooks.stats.uploads++;
      if (tex) {
        const saved = this.s;
        this.s = { ...saved, m: [...IDENT] as Mat, scissor: null, smooth: true };
        this.quad(tex, this.spillBlend, 0, 0, this.canvas.width, this.canvas.height, 0, 0, 1, 1, 1, 1, 1, 1);
        this.s = saved;
        this.flushBatch();
      }
    }
    const g = this.sctx;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, sh.width, sh.height);
    g.restore();
  }
}

function sameScissor(a: Scissor | null, b: Scissor | null) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

for (const op of PATH_OPS) {
  (GpuContext2D.prototype as any)[op] = function (this: any, ...args: unknown[]) {
    this.pathOp(op, args);
  };
}
