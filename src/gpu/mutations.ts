/**
 * Version counters for 2D canvases, so GPU textures made from them are re-uploaded only after
 * something was drawn on them. Installed once by patching the 2D context prototypes.
 */
const versions = new WeakMap<object, number>();
let installed = false;

const DRAWING = [
  'drawImage', 'fillRect', 'strokeRect', 'clearRect', 'fill', 'stroke', 'fillText', 'strokeText',
  'putImageData', 'reset', 'drawFocusIfNeeded',
];

function bump(canvas: object | null | undefined) {
  if (canvas) versions.set(canvas, (versions.get(canvas) ?? 0) + 1);
}

/** The draw count of a canvas (0 if never drawn on since tracking started). */
export function canvasVersion(canvas: object): number {
  return versions.get(canvas) ?? 0;
}

export function markCanvasChanged(canvas: object) {
  bump(canvas);
}

/** Patch 2D context prototypes (browser or a test canvas library) to count draws per canvas. */
export function trackCanvasMutations(extraProtos: object[] = []) {
  const protos: any[] = [...extraProtos];
  if (!installed) {
    installed = true;
    const g = globalThis as any;
    if (g.CanvasRenderingContext2D) protos.push(g.CanvasRenderingContext2D.prototype);
    if (g.OffscreenCanvasRenderingContext2D) protos.push(g.OffscreenCanvasRenderingContext2D.prototype);
    for (const C of [g.HTMLCanvasElement, g.OffscreenCanvas]) {
      if (!C) continue;
      for (const k of ['width', 'height']) {
        const d = Object.getOwnPropertyDescriptor(C.prototype, k);
        if (!d?.set || !d.get) continue;
        const { get, set } = d;
        Object.defineProperty(C.prototype, k, {
          configurable: true,
          enumerable: d.enumerable,
          get,
          set(v) {
            set.call(this, v);
            bump(this);
          },
        });
      }
    }
  }
  for (const p of protos) {
    if (!p || p.__maiTracked) continue;
    Object.defineProperty(p, '__maiTracked', { value: true });
    for (const k of DRAWING) {
      const d = Object.getOwnPropertyDescriptor(p, k);
      if (!d || typeof d.value !== 'function') continue;
      const f = d.value;
      p[k] = function (this: any, ...a: unknown[]) {
        bump(this.canvas);
        return f.apply(this, a);
      };
    }
  }
}
