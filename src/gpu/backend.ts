/**
 * GPU backend contract used by the Canvas 2D recorder (see recorder.ts).
 *
 * The recorder turns 2D calls into batches of textured quads. A backend only has to draw
 * those quads into a render target with one of three blend modes. Positions arrive already
 * in clip space, so shaders need no uniforms.
 */

/** Per-quad floats: p0.xy, ax.xy, ay.xy (clip space), uv rect x,y,w,h, premultiplied rgba. */
export const QUAD_FLOATS = 14;

/** over = source-over, add = lighter, clear = clearRect (writes transparent black). */
export type Blend = 'over' | 'add' | 'clear';

export type TexSource =
  | HTMLImageElement
  | HTMLCanvasElement
  | HTMLVideoElement
  | ImageBitmap
  | OffscreenCanvas
  | ImageData;

export interface GpuTexture {
  readonly width: number;
  readonly height: number;
  /** true when row 0 of the texture is the bottom of the picture (WebGL render targets) */
  readonly flipY: boolean;
}

export interface GpuTarget {
  readonly width: number;
  readonly height: number;
  /** the target's colour as a texture (undefined for the screen) */
  readonly texture?: GpuTexture;
}

export interface Scissor {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface GpuBackend {
  readonly kind: 'webgpu' | 'webgl2' | 'reference';
  /** The visible canvas. Its size is read at every frame. */
  screen(): GpuTarget;
  createTarget(width: number, height: number): GpuTarget;
  resizeTarget(target: GpuTarget, width: number, height: number): void;
  destroyTarget(target: GpuTarget): void;
  /**
   * The texture for an image or canvas. `version` changes when a canvas was drawn on since the
   * last upload; the backend re-uploads then. `dynamic` hints that it changes often (no mipmaps).
   */
  texture(source: TexSource, version: number, dynamic: boolean): GpuTexture | null;
  /** 1×1 white texture used for solid fills and clears. */
  white(): GpuTexture;
  draw(target: GpuTarget, tex: GpuTexture, data: Float32Array, count: number, blend: Blend, scissor: Scissor | null, smooth: boolean): void;
  beginFrame(): void;
  endFrame(): void;
  /** true after the GPU device or context was lost and not restored */
  readonly lost: boolean;
  destroy(): void;
}
