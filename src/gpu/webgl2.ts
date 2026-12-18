/** WebGL2 backend: instanced textured quads, premultiplied alpha. */
import { QUAD_FLOATS, type Blend, type GpuBackend, type GpuTarget, type GpuTexture, type Scissor, type TexSource } from './backend';

const VS = `#version 300 es
layout(location=0) in vec2 p0;
layout(location=1) in vec2 ax;
layout(location=2) in vec2 ay;
layout(location=3) in vec4 uvr;
layout(location=4) in vec4 col;
out vec2 vUv;
out vec4 vCol;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  gl_Position = vec4(p0 + ax * c.x + ay * c.y, 0.0, 1.0);
  vUv = uvr.xy + uvr.zw * c;
  vCol = col;
}`;

const FS = `#version 300 es
precision highp float;
uniform sampler2D tex;
in vec2 vUv;
in vec4 vCol;
out vec4 o;
void main() { o = texture(tex, vUv) * vCol; }`;

interface GLTex extends GpuTexture {
  tex: WebGLTexture | null;
  width: number;
  height: number;
  flipY: boolean;
  mips: boolean;
  version: number;
  uploads: number;
  gen: number;
}
interface GLTarget extends GpuTarget {
  fb: WebGLFramebuffer | null;
  texture: GLTex;
  width: number;
  height: number;
}

export class WebGL2Backend implements GpuBackend {
  readonly kind = 'webgl2' as const;
  lost = false;
  private gl: WebGL2RenderingContext;
  private prog!: WebGLProgram;
  private vao!: WebGLVertexArrayObject;
  private buf!: WebGLBuffer;
  private bufSize = 0;
  private ringOff = 0;
  private cache = new WeakMap<object, GLTex>();
  private whiteTex!: GLTex;
  private targets = new Set<GLTarget>();
  private scr: GpuTarget;
  private gen = 0;
  private bound: GLTarget | null | undefined;
  private maxTex: number;
  onLost: (() => void) | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: true, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    const c = canvas;
    this.scr = {
      get width() {
        return c.width;
      },
      get height() {
        return c.height;
      },
    };
    this.init();
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      this.init();
      this.onLost?.();
    });
  }

  private init() {
    const gl = this.gl;
    this.gen++;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error('shader: ' + gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('program: ' + gl.getProgramInfoLog(p));
    this.prog = p;
    gl.useProgram(p);
    gl.uniform1i(gl.getUniformLocation(p, 'tex'), 0);
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    this.buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    this.bufSize = 0;
    for (let i = 0; i < 5; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribDivisor(i, 1);
    }
    this.pointers(0);
    gl.enable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    this.whiteTex = this.newTex(1, 1, false);
    gl.bindTexture(gl.TEXTURE_2D, this.whiteTex.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    for (const t of this.targets) this.allocTarget(t);
    this.bound = undefined;
  }

  /** Points the instance attributes at byte offset `base` of the instance buffer. */
  private pointers(base: number) {
    const gl = this.gl;
    const stride = QUAD_FLOATS * 4;
    const at = [0, 2, 4, 6, 10];
    const sz = [2, 2, 2, 4, 4];
    for (let i = 0; i < 5; i++) gl.vertexAttribPointer(i, sz[i], gl.FLOAT, false, stride, base + at[i] * 4);
  }

  private newTex(w: number, h: number, flipY: boolean): GLTex {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return { tex, width: w, height: h, flipY, mips: false, version: -1, uploads: 0, gen: this.gen };
  }

  screen() {
    return this.scr;
  }

  private allocTarget(t: GLTarget) {
    const gl = this.gl;
    const tx = this.newTex(t.width, t.height, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, t.width, t.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    t.texture.tex = tx.tex;
    t.texture.gen = this.gen;
    t.fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.texture.tex, 0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.bound = undefined;
  }

  createTarget(w: number, h: number): GpuTarget {
    const t = { fb: null, width: Math.max(1, Math.min(w, this.maxTex)), height: Math.max(1, Math.min(h, this.maxTex)), texture: { tex: null, width: 0, height: 0, flipY: true, mips: false, version: 0, uploads: 0, gen: 0 } } as GLTarget;
    t.texture.width = t.width;
    t.texture.height = t.height;
    this.targets.add(t);
    this.allocTarget(t);
    return t;
  }

  resizeTarget(target: GpuTarget, w: number, h: number) {
    const t = target as GLTarget;
    const gl = this.gl;
    t.width = t.texture.width = Math.max(1, Math.min(w, this.maxTex));
    t.height = t.texture.height = Math.max(1, Math.min(h, this.maxTex));
    gl.deleteFramebuffer(t.fb);
    gl.deleteTexture(t.texture.tex);
    this.allocTarget(t);
  }

  destroyTarget(target: GpuTarget) {
    const t = target as GLTarget;
    this.gl.deleteFramebuffer(t.fb);
    this.gl.deleteTexture(t.texture.tex);
    this.targets.delete(t);
  }

  white() {
    return this.whiteTex;
  }

  texture(source: TexSource, version: number, dynamic: boolean): GpuTexture | null {
    const gl = this.gl;
    const src = source as any;
    let t = this.cache.get(src);
    if (t && t.gen !== this.gen) t = undefined;
    const w = src.videoWidth || src.naturalWidth || src.width || 0;
    const h = src.videoHeight || src.naturalHeight || src.height || 0;
    if (!w || !h) return null;
    if (t && t.version === version && t.width === w && t.height === h) return t;
    if (!t) {
      t = this.newTex(w, h, false);
      this.cache.set(src, t);
    }
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    } catch {
      return null;
    }
    t.width = w;
    t.height = h;
    t.version = version;
    t.uploads++;
    // static pictures get mipmaps so small notes stay smooth; things redrawn often do not
    const wantMips = !dynamic && t.uploads <= 2;
    if (wantMips) gl.generateMipmap(gl.TEXTURE_2D);
    t.mips = wantMips;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, wantMips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    return t;
  }

  private bind(target: GpuTarget) {
    const gl = this.gl;
    const t = this.targets.has(target as GLTarget) ? (target as GLTarget) : null;
    if (this.bound !== t) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null);
      this.bound = t;
    }
    gl.viewport(0, 0, target.width, target.height);
  }

  draw(target: GpuTarget, tex: GpuTexture, data: Float32Array, count: number, blend: Blend, sc: Scissor | null, smooth: boolean) {
    if (this.lost) return;
    const gl = this.gl;
    const t = tex as GLTex;
    if (t.gen !== this.gen) return;
    this.bind(target);
    if (sc) {
      gl.enable(gl.SCISSOR_TEST);
      // GL counts rows from the bottom
      gl.scissor(sc.x, target.height - sc.y - sc.h, sc.w, sc.h);
    } else gl.disable(gl.SCISSOR_TEST);
    if (blend === 'over') gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    else if (blend === 'add') gl.blendFunc(gl.ONE, gl.ONE);
    else gl.blendFunc(gl.ZERO, gl.ZERO);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    const minF = smooth ? (t.mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR) : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minF);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, smooth ? gl.LINEAR : gl.NEAREST);
    const bytes = count * QUAD_FLOATS * 4;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    if (bytes > this.bufSize) {
      this.bufSize = Math.max(bytes * 2, this.bufSize * 2, 256 * 1024);
      gl.bufferData(gl.ARRAY_BUFFER, this.bufSize, gl.STREAM_DRAW);
      this.ringOff = 0;
    } else if (this.ringOff + bytes > this.bufSize) {
      // orphan the old storage instead of waiting for the GPU to finish with it
      gl.bufferData(gl.ARRAY_BUFFER, this.bufSize, gl.STREAM_DRAW);
      this.ringOff = 0;
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, this.ringOff, data, 0, count * QUAD_FLOATS);
    this.pointers(this.ringOff);
    this.ringOff += bytes;
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  }

  beginFrame() {
    this.bound = undefined;
  }
  endFrame() {}

  destroy() {
    for (const t of [...this.targets]) this.destroyTarget(t);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
