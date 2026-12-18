// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

// --- minimal browser stand-ins (drawing is covered by the Node snapshot tool) ---
const ctxStub = (): unknown =>
  new Proxy(
    {
      measureText: () => ({ width: 10 }),
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
      getImageData: () => ({ data: new Uint8ClampedArray(4) }),
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
      canvas: { width: 300, height: 150 },
    } as Record<string, unknown>,
    { get: (o, k) => (k in o ? o[k as string] : () => undefined), set: () => true },
  );
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctxStub();
class Node0 {
  gain = { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} };
  playbackRate = { value: 1 };
  buffer: unknown = null;
  onended: unknown = null;
  connect() {}
  disconnect() {}
  start() {}
  stop() {}
}
class FakeAudioContext {
  currentTime = 0;
  sampleRate = 48000;
  state = 'running';
  outputLatency = 0;
  baseLatency = 0;
  destination = {};
  createGain = () => new Node0();
  createBufferSource = () => new Node0();
  resume = async () => {};
  suspend = async () => {};
  decodeAudioData = async () => ({ duration: 60, numberOfChannels: 2, sampleRate: 48000, getChannelData: () => new Float32Array(48000 * 60) });
}
Object.assign(globalThis, { AudioContext: FakeAudioContext, OfflineAudioContext: FakeAudioContext });
globalThis.fetch = (async () => new Response('', { status: 404 })) as typeof fetch;

const demo = readFileSync(resolve(process.cwd(), 'tests/fixtures/sample.txt'), 'utf8');
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until<T>(f: () => T, ms = 3000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = f();
    if (v) return v;
    if (Date.now() > end) throw new Error('timeout');
    await tick(10);
  }
}
type El = HTMLElement & {
  load(i: { maidata: string }): Promise<void>;
  editor: { chart: { groups: unknown[] }; text: string; tool: string; selection: Set<string> } | null;
  chart: string;
  difficulty: number;
};

describe('<mai-chart> smoke (happy-dom)', () => {
  let el: El;
  beforeAll(async () => {
    await import('../src/index');
    el = document.createElement('mai-chart') as El;
    el.setAttribute('mode', 'editor');
    el.style.cssText = 'width:1280px;height:800px;display:block';
    document.body.append(el);
    await el.load({ maidata: demo });
  });

  it('renders the editor chrome', async () => {
    const root = el.shadowRoot!;
    await until(() => root.querySelector('.ed-top'));
    expect(root.querySelector('.timeline canvas')).toBeTruthy();
    expect(root.querySelectorAll('.tool').length).toBeGreaterThanOrEqual(6);
    expect(root.querySelector('.ed-top .diff-pill .diff-dot')).toBeTruthy();
    expect(el.editor).toBeTruthy();
  });

  it('places, undoes and edits notes from the keyboard', async () => {
    const ed = (await until(() => el.editor))!;
    const before = ed.text;
    const key = (key: string, code = '', extra: KeyboardEventInit = {}) =>
      el.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true, composed: true, ...extra }));
    (el as unknown as { currentTime: number }).currentTime = 7.3;
    key('w');
    expect(ed.tool).toBe('tap');
    key('1', 'Digit1');
    await tick();
    const after = el.editor!.text;
    expect(after).not.toBe(before);
    expect(el.chart).toBe(after);
    key('z', 'KeyZ', { ctrlKey: true });
    expect(el.editor!.text).toBe(before);
    key('y', 'KeyY', { ctrlKey: true });
    expect(el.editor!.text).toBe(after);
    // slide by two keys
    key('r');
    key('3', 'Digit3');
    key('7', 'Digit7');
    expect(el.editor!.text).toMatch(/3-7/);
    await tick(20);
    expect(el.shadowRoot!.querySelector('.chips-float')).toBeTruthy();
  });

  it('switches panels and difficulty', async () => {
    const root = el.shadowRoot!;
    const tabs = [...root.querySelectorAll<HTMLButtonElement>('.tab')];
    expect(tabs.length).toBe(5);
    for (const t of tabs) {
      t.click();
      await tick(20);
    }
    tabs[2].click();
    await until(() => root.querySelector('textarea.code'));
    const diffs = [...root.querySelectorAll<HTMLButtonElement>('.diff-tab')].filter((b) => !b.classList.contains('on') && b.querySelector('.dot'));
    if (diffs.length) {
      const d0 = el.difficulty;
      diffs[0].click();
      await tick(20);
      expect(el.difficulty).not.toBe(d0);
    }
  });

  it('keeps the stage sized when test play swaps the editor out', async () => {
    const root = el.shadowRoot!;
    const btn = (await until(() => root.querySelector<HTMLButtonElement>('.ed-top button.fill')))!;
    btn.click();
    const stage = (await until(() => root.querySelector<HTMLElement>('.test-view .pm > .stage')))!;
    // The stage only has height through flex: its parent chain must be a sized flex column.
    const pm = getComputedStyle(stage.parentElement!);
    expect(pm.display).toBe('flex');
    expect(pm.position).toBe('absolute');
    expect(getComputedStyle(root.querySelector('.test-view')!).position).toBe('relative');
    expect(stage.querySelector('canvas')).toBeTruthy();
    expect(root.querySelector('.overlay-bar .transport')).toBeTruthy();
    root.querySelector<HTMLButtonElement>('.back-btn')!.click();
    await until(() => root.querySelector('.ed-top'));
  });

  it('flips the timeline, opens the shortcuts sheet and the tour', async () => {
    const root = el.shadowRoot!;
    const api = el as unknown as { timelineOrientation: string; startTour(): void; showShortcuts(): void };
    api.timelineOrientation = 'vertical';
    await until(() => root.querySelector('.ed-vtl .timeline.vertical canvas'));
    expect(root.querySelector('.ed-dock .timeline')).toBeNull();
    api.timelineOrientation = 'horizontal';
    await until(() => root.querySelector('.ed-dock .timeline canvas'));
    api.showShortcuts();
    await until(() => root.querySelector('.keys kbd'));
    await tick(30); // effects (the Esc listener) run after paint
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
    await until(() => !root.querySelector('.keys'));
    // happy-dom has no layout: with nothing visible the tour must end by itself
    api.startTour();
    await tick(30);
    expect(root.querySelector('.tour')).toBeNull();
    // with sizes, it spotlights steps and Esc ends it
    const rect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = () => ({ x: 10, y: 10, left: 10, top: 10, width: 120, height: 40, right: 130, bottom: 50, toJSON() {} }) as DOMRect;
    try {
      api.startTour();
      await until(() => root.querySelector('.tour-card .tour-count'));
      await tick(30);
      expect(root.querySelector('.tour-count')!.textContent).toMatch(/^1 \/ \d+/);
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
      await until(() => !root.querySelector('.tour-card'));
    } finally {
      Element.prototype.getBoundingClientRect = rect;
    }
  });

  it('shows plugin buttons and settings', async () => {
    const root = el.shadowRoot!;
    const clicked: string[] = [];
    const off = (el as unknown as { use(p: unknown): () => void }).use({
      name: 'demo',
      setup(api: { addButton(b: unknown): void }) {
        api.addButton({ id: 'x', label: 'Plugin X', where: 'editor', onClick: () => clicked.push('x') });
      },
    });
    const btn = (await until(() => root.querySelector<HTMLButtonElement>('.ed-top [aria-label="Plugin X"]')))!;
    btn.click();
    expect(clicked).toEqual(['x']);
    off();
    await until(() => !root.querySelector('.ed-top [aria-label="Plugin X"]'));
  });

  it('renders player and studio modes', async () => {
    el.setAttribute('mode', 'player');
    await until(() => el.shadowRoot!.querySelector('.pm .transport'));
    el.setAttribute('mode', 'studio');
    await until(() => el.shadowRoot!.querySelector('.lib'));
    await until(() => el.shadowRoot!.querySelector('.ed-top'));
  });
});
