import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '../src/audio/engine';
import { fmtTime } from '../src/ui/store';

/** An AudioContext whose clock only moves in whole buffers, like many phones. */
function fakeCtx(opts: { quantum: number; withTimestamp: boolean; latency?: number }) {
  let perf = 1000;
  const gain = () => ({ gain: { value: 1, setValueAtTime() {} }, connect() {} });
  const ctx = {
    state: 'running',
    destination: {},
    outputLatency: opts.latency ?? 0,
    baseLatency: 0,
    get currentTime() {
      const real = (perf - 1000) / 1000;
      return Math.floor(real / opts.quantum) * opts.quantum;
    },
    createGain: gain,
    resume: async () => {},
    close: async () => {},
    getOutputTimestamp: opts.withTimestamp
      ? () => {
          // the output position is reported at the last buffer boundary, with its performance time
          const real = (perf - 1000) / 1000;
          const at = Math.floor(real / opts.quantum) * opts.quantum;
          return { contextTime: at - (opts.latency ?? 0), performanceTime: 1000 + at * 1000 };
        }
      : undefined,
  };
  vi.spyOn(performance, 'now').mockImplementation(() => perf);
  return { ctx: ctx as unknown as AudioContext, advance: (ms: number) => (perf += ms) };
}

afterEach(() => vi.restoreAllMocks());

async function frames(withTimestamp: boolean) {
  const { ctx, advance } = fakeCtx({ quantum: 0.04, withTimestamp, latency: 0.03 });
  const a = new AudioEngine(ctx);
  await a.start(10);
  const out: number[] = [];
  for (let i = 0; i < 120; i++) {
    advance(1000 / 60);
    out.push(a.now());
  }
  a.dispose?.();
  return out;
}

describe('audio clock', () => {
  it('moves smoothly every frame when the context reports output timestamps', async () => {
    const t = await frames(true);
    const steps = t.slice(30).map((v, i, arr) => (i ? v - arr[i - 1] : 1 / 60)).slice(1);
    // every frame advances by about one frame, never stalls or jumps back
    for (const s of steps) {
      expect(s).toBeGreaterThan(0.012);
      expect(s).toBeLessThan(0.022);
    }
  });

  it('never runs backwards with only a coarse currentTime', async () => {
    const t = await frames(false);
    for (let i = 1; i < t.length; i++) expect(t[i]).toBeGreaterThanOrEqual(t[i - 1]);
    // and keeps up with real time overall
    expect(t[t.length - 1] - t[20]).toBeGreaterThan(1.4);
  });
});

describe('time display', () => {
  it('shows hundredths of a second', () => {
    expect(fmtTime(65.432, true)).toBe('1:05.43');
    expect(fmtTime(3.5, true)).toBe('0:03.50');
    expect(fmtTime(-1.25, true)).toBe('-0:01.25');
  });
});
