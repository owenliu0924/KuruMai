/** CSS colour strings to premultiplied rgba (0..1), cached. Gradients/patterns return null. */
const cache = new Map<string, [number, number, number, number] | null>();
let probe: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;

function probeCtx() {
  if (probe) return probe;
  const g = globalThis as any;
  if (g.OffscreenCanvas) probe = new g.OffscreenCanvas(1, 1).getContext('2d');
  else if (g.document) probe = g.document.createElement('canvas').getContext('2d');
  return probe;
}

export function setColorProbe(ctx: any) {
  probe = ctx;
  cache.clear();
}

/** Straight (not premultiplied) rgba in 0..1 for a CSS colour, or null when it is not a plain colour. */
export function parseColor(style: unknown): [number, number, number, number] | null {
  if (typeof style !== 'string') return null;
  let v = cache.get(style);
  if (v !== undefined) return v;
  v = null;
  const p = probeCtx();
  if (p) {
    p.fillStyle = '#000';
    p.fillStyle = style;
    const s = String(p.fillStyle);
    let m: RegExpMatchArray | null;
    if ((m = s.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i))) v = [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255, 1];
    else if ((m = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i))) {
      const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
      v = [+m[1] / 255, +m[2] / 255, +m[3] / 255, a];
    }
  }
  if (cache.size > 512) cache.clear();
  cache.set(style, v);
  return v;
}
