/** A GpuBackend that draws the quads with Canvas 2D, to test the recorder against plain Canvas 2D in Node. */
import { createCanvas, type Canvas } from '@napi-rs/canvas';
import { QUAD_FLOATS, type Blend, type GpuBackend, type GpuTarget, type GpuTexture, type Scissor, type TexSource } from '../src/gpu/backend';

interface RefTex extends GpuTexture {
  src: any;
}
interface RefTarget extends GpuTarget {
  canvas: Canvas;
  texture: RefTex;
}

export class ReferenceBackend implements GpuBackend {
  readonly kind = 'reference' as const;
  lost = false;
  uploads = 0;
  private whiteTex: RefTex;
  private scr: RefTarget;
  constructor(readonly screenCanvas: Canvas) {
    const w = createCanvas(1, 1);
    const g = w.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 1, 1);
    this.whiteTex = { width: 1, height: 1, flipY: false, src: w };
    const sc = screenCanvas;
    this.scr = {
      canvas: sc,
      get width() {
        return sc.width;
      },
      get height() {
        return sc.height;
      },
      texture: { width: 0, height: 0, flipY: false, src: sc },
    };
  }
  screen() {
    return this.scr;
  }
  createTarget(w: number, h: number): GpuTarget {
    const c = createCanvas(w, h);
    const t: RefTarget = { canvas: c, width: w, height: h, texture: { width: w, height: h, flipY: false, src: c } };
    return t;
  }
  resizeTarget(t: GpuTarget, w: number, h: number) {
    const r = t as RefTarget & { width: number; height: number };
    r.canvas.width = w;
    r.canvas.height = h;
    (r as any).width = w;
    (r as any).height = h;
    (r.texture as any).width = w;
    (r.texture as any).height = h;
  }
  destroyTarget() {}
  private cache = new WeakMap<object, { v: number; t: RefTex }>();
  texture(source: TexSource, version: number): GpuTexture {
    const s: any = source;
    const c = this.cache.get(s);
    if (c && c.v === version) return c.t;
    this.uploads++;
    const t = { width: s.width, height: s.height, flipY: false, src: s } as RefTex;
    this.cache.set(s, { v: version, t });
    return t;
  }
  white() {
    return this.whiteTex;
  }
  draw(target: GpuTarget, tex: GpuTexture, d: Float32Array, count: number, blend: Blend, sc: Scissor | null, smooth: boolean) {
    const t = target as RefTarget;
    const g = t.canvas.getContext('2d');
    const W = t.width;
    const H = t.height;
    const src = (tex as RefTex).src;
    const TW = src.width;
    const TH = src.height;
    g.save();
    if (sc) {
      g.beginPath();
      g.rect(sc.x, sc.y, sc.w, sc.h);
      g.clip();
    }
    g.imageSmoothingEnabled = smooth;
    g.imageSmoothingQuality = 'high';
    g.globalCompositeOperation = blend === 'add' ? 'lighter' : blend === 'clear' ? 'destination-out' : 'source-over';
    for (let i = 0; i < count; i++) {
      const o = i * QUAD_FLOATS;
      const px = ((d[o] + 1) * W) / 2;
      const py = ((1 - d[o + 1]) * H) / 2;
      const axx = (d[o + 2] * W) / 2;
      const axy = (-d[o + 3] * H) / 2;
      const ayx = (d[o + 4] * W) / 2;
      const ayy = (-d[o + 5] * H) / 2;
      g.setTransform(axx, axy, ayx, ayy, px, py);
      if (tex === this.whiteTex) {
        const a = blend === 'clear' ? 1 : d[o + 13];
        if (a <= 0) continue;
        g.globalAlpha = 1;
        const r = Math.round((d[o + 10] / a) * 255);
        const gg = Math.round((d[o + 11] / a) * 255);
        const b = Math.round((d[o + 12] / a) * 255);
        g.fillStyle = `rgba(${r},${gg},${b},${a})`;
        g.fillRect(0, 0, 1, 1);
      } else {
        g.globalAlpha = d[o + 13];
        g.drawImage(src, d[o + 6] * TW, d[o + 7] * TH, d[o + 8] * TW, d[o + 9] * TH, 0, 0, 1, 1);
      }
    }
    g.restore();
  }
  beginFrame() {}
  endFrame() {}
  destroy() {}
}
