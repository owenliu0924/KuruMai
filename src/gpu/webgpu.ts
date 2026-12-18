/** WebGPU backend: the same instanced quads as WebGL2, with mipmapped textures. */
import { QUAD_FLOATS, type Blend, type GpuBackend, type GpuTarget, type GpuTexture, type Scissor, type TexSource } from './backend';

/* eslint-disable @typescript-eslint/no-explicit-any */
type GPUDev = any;

const WGSL = /* wgsl */ `
struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) col: vec4f };
@vertex fn vs(@builtin(vertex_index) vi: u32, @location(0) p0: vec2f, @location(1) ax: vec2f, @location(2) ay: vec2f, @location(3) uvr: vec4f, @location(4) col: vec4f) -> VOut {
  let c = vec2f(f32(vi & 1u), f32(vi >> 1u));
  var o: VOut;
  o.pos = vec4f(p0 + ax * c.x + ay * c.y, 0.0, 1.0);
  o.uv = uvr.xy + uvr.zw * c;
  o.col = col;
  return o;
}
@group(0) @binding(0) var smp: sampler;
@group(0) @binding(1) var tex: texture_2d<f32>;
@fragment fn fs(i: VOut) -> @location(0) vec4f { return textureSample(tex, smp, i.uv) * i.col; }
`;

const MIP_WGSL = /* wgsl */ `
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) vi: u32) -> V {
  let c = vec2f(f32(vi & 1u), f32(vi >> 1u));
  var o: V;
  o.pos = vec4f(c.x * 2.0 - 1.0, 1.0 - c.y * 2.0, 0.0, 1.0);
  o.uv = c;
  return o;
}
@group(0) @binding(0) var smp: sampler;
@group(0) @binding(1) var tex: texture_2d<f32>;
@fragment fn fs(i: V) -> @location(0) vec4f { return textureSample(tex, smp, i.uv); }
`;

interface WTex extends GpuTexture {
  tex: any;
  width: number;
  height: number;
  flipY: false;
  version: number;
  uploads: number;
  mips: number;
  groups: Map<string, any>;
  /** submit counter of the last command buffer that sampled it */
  usedIn: number;
}
interface WTarget extends GpuTarget {
  texture?: WTex;
  width: number;
  height: number;
  screen: boolean;
}

const GPUBufferUsage_VERTEX = 0x20;
const GPUBufferUsage_COPY_DST = 0x08;
const TEX_BINDING = 0x04;
const TEX_COPY_DST = 0x02;
const TEX_RENDER = 0x10;
const TEX_COPY_SRC = 0x01;

export class WebGPUBackend implements GpuBackend {
  readonly kind = 'webgpu' as const;
  lost = false;
  onLost: ((reason: string) => void) | null = null;
  errors = 0;
  private ctx: any;
  private format: string;
  private pipes!: Record<Blend, any>;
  private mipPipe: any = null;
  private sLinear: any;
  private sNearest: any;
  private sMip: any;
  private buf: any = null;
  private bufSize = 0;
  private bufOff = 0;
  private cache = new WeakMap<object, WTex>();
  private whiteTex!: WTex;
  private scr: WTarget;
  private enc: any = null;
  private pass: any = null;
  private passTarget: WTarget | null = null;
  private screenTex: any = null;
  private submits = 1;
  private pendingUse = false;

  private constructor(
    readonly canvas: HTMLCanvasElement,
    private device: GPUDev,
  ) {
    const gpu = (navigator as any).gpu;
    this.format = gpu.getPreferredCanvasFormat();
    this.ctx = canvas.getContext('webgpu');
    if (!this.ctx) throw new Error('WebGPU canvas context is not available');
    this.ctx.configure({ device, format: this.format, alphaMode: 'opaque' });
    const c = canvas;
    this.scr = {
      screen: true,
      get width() {
        return c.width;
      },
      get height() {
        return c.height;
      },
    } as WTarget;
    this.build();
    device.lost.then((info: any) => {
      this.lost = true;
      this.onLost?.(info?.message || 'device lost');
    });
    device.addEventListener?.('uncapturederror', (e: any) => {
      this.errors++;
      if (this.errors <= 3) console.error('[KuruMai] WebGPU error', e.error?.message ?? e);
      if (this.errors === 20) {
        this.lost = true;
        this.onLost?.('too many WebGPU errors');
      }
    });
  }

  /** Resolves to a backend, or throws when WebGPU is missing or refuses to start. */
  static async create(canvas: HTMLCanvasElement): Promise<WebGPUBackend> {
    const gpu = (navigator as any).gpu;
    if (!gpu) throw new Error('WebGPU is not available');
    const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('No WebGPU adapter');
    const device = await adapter.requestDevice();
    try {
      return new WebGPUBackend(canvas, device);
    } catch (e) {
      device.destroy();
      throw Object.assign(e instanceof Error ? e : new Error(String(e)), { contextCreated: true });
    }
  }

  private build() {
    const d = this.device;
    const mod = d.createShaderModule({ code: WGSL });
    const layout = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: 2, sampler: { type: 'filtering' } },
        { binding: 1, visibility: 2, texture: { sampleType: 'float' } },
      ],
    });
    this.layout = layout;
    const pl = d.createPipelineLayout({ bindGroupLayouts: [layout] });
    const stride = QUAD_FLOATS * 4;
    const vbuf = {
      arrayStride: stride,
      stepMode: 'instance',
      attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x2' },
        { shaderLocation: 1, offset: 8, format: 'float32x2' },
        { shaderLocation: 2, offset: 16, format: 'float32x2' },
        { shaderLocation: 3, offset: 24, format: 'float32x4' },
        { shaderLocation: 4, offset: 40, format: 'float32x4' },
      ],
    };
    const mk = (blend: any) =>
      d.createRenderPipeline({
        layout: pl,
        vertex: { module: mod, entryPoint: 'vs', buffers: [vbuf] },
        fragment: { module: mod, entryPoint: 'fs', targets: [{ format: this.format, blend }] },
        primitive: { topology: 'triangle-strip' },
      });
    this.pipes = {
      over: mk({ color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } }),
      add: mk({ color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } }),
      clear: mk({ color: { srcFactor: 'zero', dstFactor: 'zero' }, alpha: { srcFactor: 'zero', dstFactor: 'zero' } }),
    };
    this.sLinear = d.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    this.sMip = d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    this.sNearest = d.createSampler({ magFilter: 'nearest', minFilter: 'nearest', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    const white = d.createTexture({ size: [1, 1], format: 'rgba8unorm', usage: TEX_BINDING | TEX_COPY_DST });
    d.queue.writeTexture({ texture: white }, new Uint8Array([255, 255, 255, 255]), { bytesPerRow: 4 }, [1, 1]);
    this.whiteTex = this.wrap(white, 1, 1, 1);
  }
  private layout: any;

  private wrap(tex: any, w: number, h: number, mips: number): WTex {
    return { tex, width: w, height: h, flipY: false, version: -1, uploads: 0, mips, groups: new Map(), usedIn: 0 };
  }

  screen() {
    return this.scr;
  }

  createTarget(w: number, h: number): GpuTarget {
    const t = { screen: false, width: Math.max(1, w), height: Math.max(1, h) } as WTarget;
    t.texture = this.wrap(this.allocTarget(t.width, t.height), t.width, t.height, 1);
    return t;
  }

  private allocTarget(w: number, h: number) {
    return this.device.createTexture({ size: [w, h], format: this.format, usage: TEX_BINDING | TEX_RENDER | TEX_COPY_SRC });
  }

  resizeTarget(target: GpuTarget, w: number, h: number) {
    const t = target as WTarget;
    this.endPass();
    const old = t.texture!;
    // the old texture may still be referenced by commands not yet submitted
    this.submit();
    old.tex.destroy();
    t.width = Math.max(1, w);
    t.height = Math.max(1, h);
    t.texture = this.wrap(this.allocTarget(t.width, t.height), t.width, t.height, 1);
  }

  destroyTarget(target: GpuTarget) {
    const t = target as WTarget;
    this.submit();
    t.texture?.tex.destroy();
  }

  white() {
    return this.whiteTex;
  }

  texture(source: TexSource, version: number, dynamic: boolean): GpuTexture | null {
    if (this.lost) return null;
    const src = source as any;
    const w = src.videoWidth || src.naturalWidth || src.width || 0;
    const h = src.videoHeight || src.naturalHeight || src.height || 0;
    if (!w || !h) return null;
    let t = this.cache.get(src);
    if (t && t.version === version && t.width === w && t.height === h) return t;
    const d = this.device;
    // static pictures get mipmaps; ones redrawn often do not
    const uploads = (t?.uploads ?? 0) + 1;
    const wantMips = !dynamic && uploads <= 2 ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
    if (!t || t.width !== w || t.height !== h || t.mips !== wantMips) {
      if (t) {
        this.submit();
        t.tex.destroy();
      }
      const tex = d.createTexture({ size: [w, h], format: 'rgba8unorm', mipLevelCount: wantMips, usage: TEX_BINDING | TEX_COPY_DST | TEX_RENDER });
      t = this.wrap(tex, w, h, wantMips);
      this.cache.set(src, t);
    } else if (t.usedIn === this.submits && this.pendingUse) {
      // the old picture is still needed by draws recorded this frame: send those first
      this.submit();
    }
    try {
      d.queue.copyExternalImageToTexture({ source: src, flipY: false }, { texture: t.tex, premultipliedAlpha: true }, [w, h]);
    } catch (e) {
      if (this.errors++ < 3) console.error('[KuruMai] texture upload failed', e);
      return null;
    }
    t.version = version;
    t.uploads = uploads;
    if (wantMips > 1) this.genMips(t);
    return t;
  }

  private genMips(t: WTex) {
    const d = this.device;
    if (!this.mipPipe) {
      const mod = d.createShaderModule({ code: MIP_WGSL });
      this.mipPipe = d.createRenderPipeline({
        layout: 'auto',
        vertex: { module: mod, entryPoint: 'vs' },
        fragment: { module: mod, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }] },
        primitive: { topology: 'triangle-strip' },
      });
    }
    this.endPass();
    const enc = d.createCommandEncoder();
    for (let l = 1; l < t.mips; l++) {
      const bg = d.createBindGroup({
        layout: this.mipPipe.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: this.sLinear },
          { binding: 1, resource: t.tex.createView({ baseMipLevel: l - 1, mipLevelCount: 1 }) },
        ],
      });
      const pass = enc.beginRenderPass({ colorAttachments: [{ view: t.tex.createView({ baseMipLevel: l, mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
      pass.setPipeline(this.mipPipe);
      pass.setBindGroup(0, bg);
      pass.draw(4);
      pass.end();
    }
    // keep order with frame commands: flush what was recorded, then the mip chain
    this.submit();
    d.queue.submit([enc.finish()]);
  }

  private group(t: WTex, smooth: boolean) {
    const key = smooth ? (t.mips > 1 ? 'm' : 'l') : 'n';
    let g = t.groups.get(key);
    if (!g) {
      g = this.device.createBindGroup({
        layout: this.layout,
        entries: [
          { binding: 0, resource: key === 'm' ? this.sMip : key === 'l' ? this.sLinear : this.sNearest },
          { binding: 1, resource: t.tex.createView() },
        ],
      });
      t.groups.set(key, g);
    }
    return g;
  }

  private targetView(t: WTarget) {
    if (t.screen) {
      if (!this.screenTex) this.screenTex = this.ctx.getCurrentTexture();
      return this.screenTex.createView();
    }
    return t.texture!.tex.createView();
  }

  private endPass() {
    if (this.pass) {
      this.pass.end();
      this.pass = null;
      this.passTarget = null;
    }
  }

  private submit() {
    this.endPass();
    if (this.enc) {
      this.device.queue.submit([this.enc.finish()]);
      this.enc = null;
    }
    this.submits++;
    this.pendingUse = false;
    this.bufOff = 0;
  }

  private ensureBuffer(bytes: number) {
    if (this.buf && this.bufOff + bytes <= this.bufSize) return;
    // the old buffer's data is used by recorded draws: submit them before reusing or replacing it
    if (this.enc) this.submit();
    if (!this.buf || bytes > this.bufSize) {
      this.buf?.destroy();
      this.bufSize = Math.max(bytes, this.bufSize * 2, 512 * 1024);
      this.buf = this.device.createBuffer({ size: this.bufSize, usage: GPUBufferUsage_VERTEX | GPUBufferUsage_COPY_DST });
    }
    this.bufOff = 0;
  }

  draw(target: GpuTarget, tex: GpuTexture, data: Float32Array, count: number, blend: Blend, sc: Scissor | null, smooth: boolean) {
    if (this.lost) return;
    const t = target as WTarget;
    const w = tex as WTex;
    const bytes = count * QUAD_FLOATS * 4;
    this.ensureBuffer(bytes);
    const off = this.bufOff;
    this.device.queue.writeBuffer(this.buf, off, data.buffer, data.byteOffset, bytes);
    this.bufOff += Math.ceil(bytes / 256) * 256;
    if (this.passTarget !== t) {
      this.endPass();
      if (!this.enc) this.enc = this.device.createCommandEncoder();
      this.pass = this.enc.beginRenderPass({ colorAttachments: [{ view: this.targetView(t), loadOp: 'load', storeOp: 'store' }] });
      this.passTarget = t;
    }
    const p = this.pass;
    p.setPipeline(this.pipes[blend]);
    p.setBindGroup(0, this.group(w, smooth));
    p.setVertexBuffer(0, this.buf, off, bytes);
    if (sc) p.setScissorRect(sc.x, sc.y, Math.max(0, Math.min(sc.w, t.width - sc.x)), Math.max(0, Math.min(sc.h, t.height - sc.y)));
    else p.setScissorRect(0, 0, t.width, t.height);
    p.draw(4, count);
    w.usedIn = this.submits;
    this.pendingUse = true;
  }

  beginFrame() {
    this.screenTex = null;
  }

  endFrame() {
    this.submit();
    this.screenTex = null;
  }

  destroy() {
    this.endPass();
    this.enc = null;
    try {
      this.ctx.unconfigure();
    } catch {
      /* ignore */
    }
    this.device.destroy();
  }
}
