import { SKIN_FILES } from './skinFiles';

export type Img = CanvasImageSource & { width: number; height: number };
export type Ctx2D = CanvasRenderingContext2D;
type AnyCanvas = { width: number; height: number; getContext(id: '2d'): unknown };

/** What the renderer needs from its host (browser or Node). */
export interface Platform {
  createCanvas(w: number, h: number): AnyCanvas & Img;
  loadImage(url: string): Promise<Img>;
}

export const browserPlatform: Platform = {
  createCanvas(w, h) {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h) as unknown as AnyCanvas & Img;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c as unknown as AnyCanvas & Img;
  },
  loadImage(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Cannot load ${url}`));
      img.src = url;
    });
  },
};

const q = (x: number, step: number) => Math.round(x / step) * step;

/**
 * A loaded skin: images by base name (e.g. "tap_each", "Hex"), plus cached
 * pixel variants for tints and MajdataPlay's brightness/contrast shaders.
 * Variants are computed with plain pixel loops, so they look the same in
 * every browser (no ctx.filter needed).
 */
export class Skin {
  private variants = new Map<Img, Map<string, Img>>();

  constructor(
    readonly platform: Platform,
    private images: Map<string, Img>,
  ) {}

  static async load(platform: Platform, base: string, files: readonly string[] = SKIN_FILES): Promise<Skin> {
    const images = new Map<string, Img>();
    const root = base.endsWith('/') ? base : base + '/';
    await Promise.all(
      files.map(async (f) => {
        try {
          images.set(f.replace(/^.*\//, '').replace(/\.png$/i, ''), await platform.loadImage(root + f));
        } catch {
          /* a missing sprite is drawn as nothing */
        }
      }),
    );
    return new Skin(platform, images);
  }

  /** A new skin with `over`'s sprites on top of this one's. */
  overlay(over: Skin): Skin {
    const images = new Map(this.images);
    for (const [k, v] of over.images) images.set(k, v);
    return new Skin(this.platform, images);
  }

  get(name: string): Img | undefined {
    return this.images.get(name);
  }

  /** Replace or add a sprite (custom skins). */
  set(name: string, img: Img) {
    this.images.set(name, img);
    this.variants.delete(img);
  }

  private variant(img: Img, key: string, fn: (d: Uint8ClampedArray) => void): Img {
    let m = this.variants.get(img);
    if (!m) this.variants.set(img, (m = new Map()));
    let v = m.get(key);
    if (v) return v;
    const c = this.platform.createCanvas(img.width, img.height);
    const ctx = c.getContext('2d') as Ctx2D;
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, img.width, img.height);
    fn(data.data);
    ctx.putImageData(data, 0, 0);
    v = c;
    if (m.size > 160) m.delete(m.keys().next().value as string);
    m.set(key, v);
    return v;
  }

  /** Multiply colour (0..1 channels), like a Unity SpriteRenderer colour. */
  tint(img: Img, r: number, g: number, b: number): Img {
    if (r === 1 && g === 1 && b === 1) return img;
    return this.variant(img, `t${r.toFixed(3)},${g.toFixed(3)},${b.toFixed(3)}`, (d) => {
      for (let i = 0; i < d.length; i += 4) {
        d[i] *= r;
        d[i + 1] *= g;
        d[i + 2] *= b;
      }
    });
  }

  /** rgb' = 0.5 + contrast·(rgb·brightness − 0.5) (MajdataPlay BrightnessAdjust / CSS brightness+contrast). */
  adjust(img: Img, brightness: number, contrast = 1): Img {
    const b = q(brightness, 0.02);
    const c = q(contrast, 0.02);
    if (Math.abs(b - 1) < 1e-6 && Math.abs(c - 1) < 1e-6) return img;
    return this.variant(img, `a${b.toFixed(2)},${c.toFixed(2)}`, (d) => {
      for (let i = 0; i < d.length; i += 4) {
        d[i] = 127.5 + c * (d[i] * b - 127.5);
        d[i + 1] = 127.5 + c * (d[i + 1] * b - 127.5);
        d[i + 2] = 127.5 + c * (d[i + 2] * b - 127.5);
      }
    });
  }

  /** Break-note shine (BrightnessAdjustAnimate.shader), t in seconds. */
  breakShine(img: Img, t: number): Img {
    const s = Math.sin(12.5 * t);
    return this.adjust(img, 0.95 + Math.max(0.65 * s, 0), 1 + Math.min(-0.55 * s, 0));
  }

  /** Held hold shine: rgb × (0.95 + 0.5|sin 12.5t|). */
  holdShine(img: Img, t: number): Img {
    return this.adjust(img, 0.95 + 0.5 * Math.abs(Math.sin(12.5 * t)), 1);
  }

  /** Grey-out (mines when the skin has no mine sprite). */
  grey(img: Img): Img {
    return this.variant(img, 'grey', (d) => {
      for (let i = 0; i < d.length; i += 4) {
        const l = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) * 0.55;
        d[i] = d[i + 1] = d[i + 2] = l;
      }
    });
  }

  /** Free-form cached pixel variant. */
  custom(img: Img, key: string, fn: (d: Uint8ClampedArray, w: number, h: number) => void): Img {
    return this.variant(img, 'c' + key, (d) => fn(d, img.width, img.height));
  }

  createCanvas(w: number, h: number) {
    return this.platform.createCanvas(w, h);
  }
}
