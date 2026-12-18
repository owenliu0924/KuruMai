/**
 * A drawing surface for the player's visible canvas: WebGPU, WebGL2 or plain Canvas 2D,
 * all behind the Canvas 2D API (see recorder.ts).
 */
import type { GpuBackend } from './backend';
import { GpuLayer, type RecorderHooks, type RecorderStats } from './recorder';
import { trackCanvasMutations } from './mutations';

export type RendererPref = 'auto' | 'webgpu' | 'webgl2' | 'canvas2d';
export type RendererKind = 'webgpu' | 'webgl2' | 'canvas2d';

export interface Surface {
  readonly kind: RendererKind;
  /** the visible canvas' 2D-style context */
  readonly ctx: CanvasRenderingContext2D;
  /** a canvas-like offscreen layer (a GPU texture on GPU surfaces) */
  createLayer(width: number, height: number): HTMLCanvasElement;
  beginFrame(): void;
  endFrame(): void;
  /** set when the GPU path hit something it cannot draw; the player then switches to 2D */
  readonly broken: string | null;
  readonly stats: RecorderStats;
  destroy(): void;
}

function emptyStats(): RecorderStats {
  return { quads: 0, draws: 0, spills: 0, uploads: 0, unsupported: [] };
}

class Canvas2DSurface implements Surface {
  readonly kind = 'canvas2d' as const;
  readonly ctx: CanvasRenderingContext2D;
  readonly broken = null;
  readonly stats = emptyStats();
  constructor(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
  }
  createLayer(w: number, h: number) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  beginFrame() {}
  endFrame() {}
  destroy() {}
}

/**
 * Plain Canvas 2D drawn into an offscreen canvas, shown through the GPU context that already owns
 * the visible canvas. Used when a GPU surface hits something it cannot draw: a canvas element can
 * never change its context type, so this keeps the same element working.
 */
class CompatSurface implements Surface {
  readonly kind: RendererKind;
  readonly ctx: CanvasRenderingContext2D;
  readonly broken = null;
  readonly stats = emptyStats();
  private off: HTMLCanvasElement;
  constructor(
    private visible: HTMLCanvasElement,
    private gpu: GpuBackend,
    private screen: GpuLayer,
  ) {
    this.kind = gpu.kind === 'webgpu' ? 'webgpu' : 'webgl2';
    this.off = document.createElement('canvas');
    this.ctx = this.off.getContext('2d', { alpha: false })!;
  }
  createLayer(w: number, h: number) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  beginFrame() {
    if (this.off.width !== this.visible.width || this.off.height !== this.visible.height) {
      this.off.width = this.visible.width;
      this.off.height = this.visible.height;
    }
    this.gpu.beginFrame();
  }
  endFrame() {
    const g = this.screen.ctx2d;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.off as any, 0, 0);
    g.flush();
    this.gpu.endFrame();
  }
  destroy() {
    this.gpu.destroy();
  }
}

class GpuSurface implements Surface {
  readonly kind: RendererKind;
  readonly ctx: CanvasRenderingContext2D;
  broken: string | null = null;
  readonly stats = emptyStats();
  readonly screen: GpuLayer;
  private hooks: RecorderHooks;
  private layers = new Set<GpuLayer>();
  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly gpu: GpuBackend,
  ) {
    this.kind = gpu.kind === 'webgpu' ? 'webgpu' : 'webgl2';
    this.hooks = {
      onUnsupported: (what) => {
        if (!this.broken) {
          this.broken = what;
          console.warn(`[KuruMai] the GPU renderer cannot draw "${what}"; switching to Canvas 2D drawing`);
        }
      },
      makeCanvas: (w, h) => {
        if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        return c;
      },
      layerOf: (src) => (src instanceof GpuLayer ? src : null),
      stats: this.stats,
    };
    this.screen = new GpuLayer(gpu, canvas.width, canvas.height, this.hooks, true);
    this.ctx = this.screen.getContext('2d')!;
  }
  createLayer(w: number, h: number) {
    const l = new GpuLayer(this.gpu, w, h, this.hooks);
    this.layers.add(l);
    return l as unknown as HTMLCanvasElement;
  }
  beginFrame() {
    this.gpu.beginFrame();
  }
  endFrame() {
    this.screen.ctx2d.flush();
    this.gpu.endFrame();
  }
  /** A surface that keeps this GPU context but draws with Canvas 2D. */
  toCompat(): Surface {
    for (const l of this.layers) l.destroy();
    this.layers.clear();
    return new CompatSurface(this.canvas, this.gpu, this.screen);
  }
  destroy() {
    this.gpu.destroy();
  }
}

export function canUseWebGPU() {
  return typeof navigator !== 'undefined' && !!(navigator as any).gpu;
}

/**
 * Makes the surface. 'auto' tries WebGPU, then WebGL2, then Canvas 2D. A canvas element keeps the
 * first context type it was given, so a failed WebGPU start is retried on WebGL2 only when the
 * WebGPU context was never created.
 */
export async function createSurface(canvas: HTMLCanvasElement, pref: RendererPref = 'auto'): Promise<Surface> {
  if (pref === 'canvas2d') return new Canvas2DSurface(canvas);
  trackCanvasMutations();
  if (pref === 'auto' || pref === 'webgpu') {
    if (canUseWebGPU()) {
      try {
        const { WebGPUBackend } = await import('./webgpu');
        const b = await WebGPUBackend.create(canvas);
        return new GpuSurface(canvas, b);
      } catch (e) {
        console.warn('[KuruMai] WebGPU unavailable, trying WebGL2', e);
        // once the canvas has a WebGPU context it can never get another kind
        if ((e as { contextCreated?: boolean })?.contextCreated) throw new Error('WebGPU failed to start on this canvas; reload the page or choose WebGL2');
      }
    }
  }
  try {
    const { WebGL2Backend } = await import('./webgl2');
    return new GpuSurface(canvas, new WebGL2Backend(canvas));
  } catch (e) {
    console.warn('[KuruMai] WebGL2 unavailable, using Canvas 2D', e);
    return new Canvas2DSurface(canvas);
  }
}

/** The fallback for a GPU surface that hit something it cannot draw (keeps the same canvas). */
export function fallbackSurface(s: Surface): Surface {
  return s instanceof GpuSurface ? s.toCompat() : s;
}
