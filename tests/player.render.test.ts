// @vitest-environment node
/**
 * Runs the real Player (skin loading, stage wiring, frame loop) in Node with @napi-rs/canvas and
 * checks that a frame actually has the playfield on it. A blank playfield once shipped because the
 * preloaded skin never reached the renderer; this catches that class of bug.
 */
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';

const root = resolve(process.cwd());

it('draws the playfield once the skin is ready', async () => {
  const realFetch = globalThis.fetch;
  const g = globalThis as Record<string, unknown>;
  const saved = { createImageBitmap: g.createImageBitmap, document: g.document, AudioContext: g.AudioContext };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (!url.startsWith('file:')) return realFetch(input, init);
    try {
      return new Response(readFileSync(fileURLToPath(url)), { headers: { 'content-type': url.endsWith('.png') ? 'image/png' : 'application/octet-stream' } });
    } catch {
      return new Response(null, { status: 404 });
    }
  }) as typeof fetch;
  g.createImageBitmap = async (b: Blob) => loadImage(Buffer.from(await b.arrayBuffer()));
  g.document = { createElement: () => createCanvas(1, 1), addEventListener() {}, removeEventListener() {}, visibilityState: 'visible' };
  class N {
    gain = { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} };
    playbackRate = { value: 1 };
    buffer: unknown = null;
    onended: unknown = null;
    connect() {}
    disconnect() {}
    start() {}
    stop() {}
  }
  g.AudioContext = class {
    currentTime = 0;
    sampleRate = 48000;
    state = 'running';
    outputLatency = 0;
    baseLatency = 0;
    destination = {};
    createGain = () => new N();
    createBufferSource = () => new N();
    resume = async () => {};
    suspend = async () => {};
    close = async () => {};
  };
  try {
    const { Player } = await import('../src/player/player');
    const main = createCanvas(540, 540);
    const p = new Player(main as unknown as HTMLCanvasElement, { autoResize: false, assetsBase: pathToFileURL(join(root, 'public') + '/').href });
    await p.whenReady();
    expect(p.isReady).toBe(true);
    await p.load({ maidata: readFileSync(join(root, 'tests/fixtures/sample.txt'), 'utf8') });
    p.seek(4);
    (p as unknown as { tick(): void }).tick();
    const d = main.getContext('2d').getImageData(0, 0, 540, 540).data;
    let lit = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 30) lit++;
    expect(lit).toBeGreaterThan(5000);
    expect(p.sprites?.get('tap')).toBeTruthy();

    // 'auto' quality: lowers the resolution when frames drop, and goes back when that did not help
    const tf = (p as unknown as { trackFrame(n: number): void }).trackFrame.bind(p);
    let now = 1;
    const run = (ms: number) => {
      for (let i = 0; i < 46; i++) tf((now += ms));
    };
    run(1000 / 60);
    expect(p.stats.fps).toBe(60);
    expect(p.stats.renderScale).toBe(1);
    run(33.4);
    expect(p.stats.renderScale).toBe(0.85);
    run(33.4); // settling
    run(33.4); // still 30 fps at the lower resolution: not render-bound, so it goes back and stays
    expect(p.stats.renderScale).toBe(1);
    run(33.4);
    expect(p.stats.renderScale).toBe(1);
    p.destroy();
  } finally {
    globalThis.fetch = realFetch;
    Object.assign(g, saved);
  }
}, 60000);
