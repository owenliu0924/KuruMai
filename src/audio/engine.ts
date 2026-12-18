import {
  DEFAULT_GROUP_VOLUME,
  firstAtOrAfter,
  GLOBAL_VOLUME,
  groupOf,
  MUSIC_VOLUME,
  SFX_NAMES,
  type PlannedSfx,
  type SfxGroup,
} from './plan';

export interface Volumes {
  /** overall 0..1 (multiplies MajdataPlay's Global 0.3), default 1 */
  master: number;
  /** music 0..2, default 1 */
  music: number;
  /** note SFX 0..2, default 1 */
  sfx: number;
  /** answer / count-in 0..2, default 1 */
  answer: number;
}

export const DEFAULT_VOLUMES: Volumes = { master: 1, music: 1, sfx: 1, answer: 1 };

/** How far ahead SFX and music are handed to WebAudio, in seconds of context time. */
const LOOKAHEAD = 0.3;

/** Where buffers and gains live. Works with AudioContext and OfflineAudioContext. */
export interface Mix {
  ctx: BaseAudioContext;
  music: GainNode;
  groups: Record<SfxGroup, GainNode>;
  /** answer group sits behind its own knob */
  answer: GainNode;
  sfx: GainNode;
  master: GainNode;
}

export function createMix(ctx: BaseAudioContext, v: Volumes = DEFAULT_VOLUMES): Mix {
  const master = ctx.createGain();
  master.connect(ctx.destination);
  const music = ctx.createGain();
  music.connect(master);
  const sfx = ctx.createGain();
  sfx.connect(master);
  const answer = ctx.createGain();
  answer.connect(master);
  const groups = {} as Record<SfxGroup, GainNode>;
  for (const g of Object.keys(DEFAULT_GROUP_VOLUME) as SfxGroup[]) {
    const n = ctx.createGain();
    n.gain.value = DEFAULT_GROUP_VOLUME[g];
    n.connect(g === 'answer' ? answer : sfx);
    groups[g] = n;
  }
  const mix = { ctx, music, groups, answer, sfx, master };
  setVolumes(mix, v);
  return mix;
}

export function setVolumes(mix: Mix, v: Volumes) {
  const c = (x: number, hi: number) => Math.max(0, Math.min(hi, x));
  mix.master.gain.value = GLOBAL_VOLUME * c(v.master, 1);
  mix.music.gain.value = MUSIC_VOLUME * c(v.music, 2);
  mix.sfx.gain.value = c(v.sfx, 2);
  mix.answer.gain.value = c(v.answer, 2);
}

/**
 * Starts every source that sounds in chart time [from, to).
 * `when(t)` maps chart time to context time; `rate` is the playback rate.
 * Sounds already under way at `from` (music, long SFX, the riser) start part-way in.
 */
export function scheduleWindow(
  mix: Mix,
  buffers: ReadonlyMap<string, AudioBuffer>,
  plan: readonly PlannedSfx[],
  startIndex: number,
  from: number,
  to: number,
  when: (t: number) => number,
  rate: number,
  out: (s: AudioScheduledSourceNode) => void,
  catchUp: boolean,
): number {
  let i = startIndex;
  if (catchUp) {
    // long sounds that started shortly before `from` and still ring
    const back = firstAtOrAfter(plan, from - 8);
    for (let j = back; j < plan.length && plan[j].t < from; j++) {
      const e = plan[j];
      const buf = buffers.get(e.name);
      if (!buf) continue;
      const into = from - e.t;
      const end = e.stop ?? e.t + buf.duration;
      if (into < 0.03 || end <= from || into >= buf.duration) continue;
      out(playBuffer(mix, buf, e.name, when(from), into, rate, e.stop !== undefined ? when(e.stop) : undefined));
    }
  }
  for (; i < plan.length && plan[i].t < to; i++) {
    const e = plan[i];
    if (e.t < from) continue;
    const buf = buffers.get(e.name);
    if (!buf) continue;
    out(playBuffer(mix, buf, e.name, when(e.t), 0, rate, e.stop !== undefined ? when(e.stop) : undefined));
  }
  return i;
}

function playBuffer(mix: Mix, buf: AudioBuffer, name: string, at: number, offset: number, rate: number, stopAt?: number) {
  const src = mix.ctx.createBufferSource();
  src.buffer = buf;
  // SFX keep their pitch only at rate 1; slowed test play plays them at normal speed
  src.connect(mix.groups[groupOf(name)]);
  src.start(Math.max(at, 0), offset);
  if (stopAt !== undefined) src.stop(Math.max(stopAt, at));
  void rate;
  return src;
}

/** Starts the music so that chart time `from` sounds at context time `at`. */
export function scheduleMusic(mix: Mix, music: AudioBuffer, first: number, from: number, at: number, rate: number) {
  const src = mix.ctx.createBufferSource();
  src.buffer = music;
  src.playbackRate.value = rate;
  src.connect(mix.music);
  const audioPos = from + first;
  if (audioPos >= 0) src.start(at, audioPos);
  else src.start(at + -audioPos / rate, 0);
  return src;
}

export async function loadSfx(ctx: BaseAudioContext, base: string, fetcher: typeof fetch = fetch): Promise<Map<string, AudioBuffer>> {
  const root = base.endsWith('/') ? base : base + '/';
  const map = new Map<string, AudioBuffer>();
  await Promise.all(
    SFX_NAMES.map(async (n) => {
      try {
        const res = await fetcher(root + n + '.wav');
        if (!res.ok) return;
        map.set(n, await ctx.decodeAudioData(await res.arrayBuffer()));
      } catch {
        /* missing sample: silent */
      }
    }),
  );
  return map;
}

/**
 * Real-time engine: owns the AudioContext, the music source and a lookahead
 * scheduler for SFX. The chart clock is derived from the audio clock so
 * the picture follows what is heard.
 */
export class AudioEngine {
  readonly ctx: AudioContext;
  readonly mix: Mix;
  sfx: Map<string, AudioBuffer> = new Map();
  music: AudioBuffer | null = null;
  /** &first: audio time = chart time + first */
  first = 0;
  plan: PlannedSfx[] = [];
  /** extra visual offset in seconds (positive = picture later) */
  userOffset = 0;

  private playing = false;
  private rate = 1;
  private startCtx = 0;
  private startChart = 0;
  private scheduledTo = 0;
  private planIndex = 0;
  private musicSrc: AudioScheduledSourceNode | null = null;
  private sources = new Set<AudioScheduledSourceNode>();
  private track = (s: AudioScheduledSourceNode) => {
    this.sources.add(s);
    s.onended = () => this.sources.delete(s);
  };
  private timer: ReturnType<typeof setInterval> | null = null;
  private unlocked = false;

  constructor(ctx?: AudioContext, volumes: Volumes = DEFAULT_VOLUMES) {
    this.ctx = ctx ?? new AudioContext({ latencyHint: 'interactive' });
    this.mix = createMix(this.ctx, volumes);
  }

  /**
   * Synchronously unlocks WebAudio inside a user gesture (iOS Safari & Android Chrome):
   * - Sets AudioSession type to 'playback' (iOS 17+ plays audio even if the hardware mute switch is on)
   * - Resumes suspended/interrupted AudioContext
   * - Plays a 1-sample silent buffer to wake the iOS audio hardware immediately
   */
  unlock() {
    try {
      const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { audioSession?: { type: string } }) : null;
      if (nav?.audioSession && nav.audioSession.type !== 'playback') {
        nav.audioSession.type = 'playback';
      }
    } catch {
      /* ignore */
    }
    if (this.ctx.state !== 'running') {
      void this.ctx.resume().catch(() => {});
    }
    if (!this.unlocked) {
      this.unlocked = true;
      try {
        const b = this.ctx.createBuffer(1, 1, this.ctx.sampleRate || 44100);
        const s = this.ctx.createBufferSource();
        s.buffer = b;
        s.connect(this.ctx.destination);
        s.start(0);
      } catch {
        /* ignore */
      }
    }
  }

  get isPlaying() {
    return this.playing;
  }
  get playbackRate() {
    return this.rate;
  }

  setVolumes(v: Volumes) {
    setVolumes(this.mix, v);
  }

  /** Play a one-shot SFX immediately (used in manual play mode). */
  playSfx(name: string) {
    const buf = this.sfx.get(name);
    if (!buf) return;
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.mix.groups[groupOf(name)]);
    this.track(src);
    try {
      src.start();
    } catch {
      /* ignore */
    }
  }

  /** Chart time that is being heard now. */
  now(): number {
    if (!this.playing) return this.startChart;
    return this.startChart + Math.max(0, this.heardCtxTime() - this.startCtx) * this.rate - this.userOffset;
  }

  /**
   * Audio-context time of the sample reaching the speaker right now, as a smooth clock.
   * ctx.currentTime moves in whole audio buffers (10 to 40 ms steps on many phones), which makes notes
   * judder and look like a low frame rate. getOutputTimestamp() pairs the output position with
   * performance.now(), so the time can be read between buffers; small disagreements are eased out
   * instead of jumping, and the clock never runs backwards while playing.
   */
  private heardCtxTime(): number {
    const perfNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let raw: number;
    const ts = typeof this.ctx.getOutputTimestamp === 'function' ? this.ctx.getOutputTimestamp() : null;
    if (ts && ts.contextTime && ts.performanceTime && perfNow - ts.performanceTime < 500) {
      raw = ts.contextTime + (perfNow - ts.performanceTime) / 1000;
    } else {
      raw = this.ctx.currentTime - (this.ctx.outputLatency || 0) - (this.ctx.baseLatency || 0);
    }
    const c = this.clock;
    if (c.perf === 0) {
      c.perf = perfNow;
      c.value = raw;
      return raw;
    }
    const predicted = c.value + (perfNow - c.perf) / 1000;
    const err = raw - predicted;
    // ease small drift (keeps motion smooth); snap on big jumps (seek, device change, stall)
    let v = Math.abs(err) > 0.05 ? raw : predicted + err * 0.08;
    if (v < c.value && Math.abs(err) <= 0.05) v = c.value;
    c.perf = perfNow;
    c.value = v;
    return v;
  }
  private clock = { perf: 0, value: 0 };

  async start(chartTime: number, rate = this.rate, quick = false) {
    this.halt();
    this.unlock();
    if (this.ctx.state !== 'running') {
      await Promise.race([this.ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 350))]);
    }
    this.rate = rate;
    this.startChart = chartTime;
    this.startCtx = this.ctx.currentTime + (quick ? 0.008 : 0.015);
    this.clock = { perf: 0, value: 0 };
    this.playing = true;
    if (this.music) this.musicSrc = scheduleMusic(this.mix, this.music, this.first, chartTime, this.startCtx, rate);
    this.planIndex = firstAtOrAfter(this.plan, chartTime);
    this.scheduledTo = chartTime;
    this.pump(true);
    this.timer = setInterval(() => this.pump(false), 50);
  }

  /** Stops sound and freezes the clock at the current time. */
  pause(): number {
    const t = this.now();
    this.halt();
    this.startChart = t;
    return t;
  }

  /** Moves the clock; keeps playing if playing (synchronous zero-gap swap when AudioContext is running). */
  seek(chartTime: number) {
    if (!this.playing) {
      this.startChart = chartTime;
      return;
    }
    if (this.ctx.state !== 'running') {
      void this.start(chartTime, this.rate, true);
      return;
    }
    const at = this.ctx.currentTime + 0.002;
    const oldMusic = this.musicSrc;
    this.musicSrc = null;
    for (const s of this.sources) stopQuiet(s);
    this.sources.clear();
    if (oldMusic) {
      try {
        oldMusic.stop(at);
      } catch {
        stopQuiet(oldMusic);
      }
    }
    this.startChart = chartTime;
    this.startCtx = at;
    this.clock = { perf: performance.now(), value: at };
    if (this.music) this.musicSrc = scheduleMusic(this.mix, this.music, this.first, chartTime, at, this.rate);
    this.planIndex = firstAtOrAfter(this.plan, chartTime);
    this.scheduledTo = chartTime;
    this.pump(false);
  }

  setRate(rate: number) {
    if (this.playing) void this.start(this.now(), rate);
    else this.rate = rate;
  }

  /** Replace the SFX plan (chart edited while playing). */
  setPlan(plan: PlannedSfx[]) {
    this.plan = plan;
    if (this.playing) {
      for (const s of this.sources) stopQuiet(s);
      this.sources.clear();
      const t = this.now();
      this.planIndex = firstAtOrAfter(this.plan, t);
      this.scheduledTo = t;
      this.pump(false);
    }
  }

  private when = (t: number) => this.startCtx + (t - this.startChart) / this.rate;

  private pump(first: boolean) {
    if (!this.playing) return;
    const horizon = this.startChart + (this.ctx.currentTime + LOOKAHEAD - this.startCtx) * this.rate;
    if (horizon <= this.scheduledTo) return;
    this.planIndex = scheduleWindow(
      this.mix, this.sfx, this.plan, this.planIndex, this.scheduledTo, horizon, this.when, this.rate, this.track, first,
    );
    this.scheduledTo = horizon;
  }

  private halt() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const s of this.sources) stopQuiet(s);
    this.sources.clear();
    if (this.musicSrc) stopQuiet(this.musicSrc);
    this.musicSrc = null;
    this.playing = false;
  }

  dispose() {
    this.halt();
    void this.ctx.close();
  }
}

function stopQuiet(s: AudioScheduledSourceNode) {
  try {
    s.stop();
  } catch {
    /* not started */
  }
  try {
    s.disconnect();
  } catch {
    /* */
  }
}
