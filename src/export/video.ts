import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  WebMOutputFormat,
  type AudioCodec,
  type VideoCodec,
} from 'mediabunny';
import { createMix, scheduleMusic, scheduleWindow } from '../audio/engine';
import { loadSfxFor } from '../player/assets';
import type { Player } from '../player/player';

export interface VideoOptions {
  /** chart seconds; default: the player's start (count-in included) */
  from?: number;
  /** chart seconds; default: the end of the chart */
  to?: number;
  /** square output edge in pixels, default 1080 */
  size?: number;
  /** default 60 */
  fps?: number;
  /** default true */
  audio?: boolean;
  /** 'mp4' (default) or 'webm' */
  format?: 'mp4' | 'webm';
  /** bits per second, default: high quality for the size */
  bitrate?: number;
  onProgress?: (done: number) => void;
  signal?: AbortSignal;
}

const SAMPLE_RATE = 48000;

/** Mixes music and note sounds for [from, to) offline. */
export async function renderAudio(player: Player, from: number, to: number): Promise<AudioBuffer> {
  const len = Math.max(1, Math.ceil((to - from) * SAMPLE_RATE));
  const off = new OfflineAudioContext(2, len, SAMPLE_RATE);
  const mix = createMix(off, player.settings.volumes);
  const sfx = await loadSfxFor(player.audio.ctx, player.assetsBase);
  if (player.musicBuffer) scheduleMusic(mix, player.musicBuffer, player.data.first, from, 0, 1);
  scheduleWindow(mix, sfx, player.audio.plan, 0, from, to, (t) => t - from, 1, () => {}, true);
  return off.startRendering();
}

/**
 * Renders the open chart to a video file. Uses WebCodecs (faster than real
 * time, exact frames) and falls back to recording the canvas in real time
 * where WebCodecs or a suitable encoder is missing.
 */
export async function renderVideo(player: Player, opts: VideoOptions = {}): Promise<Blob> {
  await player.whenReady();
  const from = opts.from ?? player.startTime;
  const to = Math.max(from + 0.1, opts.to ?? player.duration);
  const size = Math.round(opts.size ?? 1080);
  const fps = opts.fps ?? 60;
  const withAudio = opts.audio !== false;
  const wasPlaying = !player.paused;
  if (wasPlaying) player.pause();
  try {
    const audio = withAudio ? await renderAudio(player, from, to) : null;
    check(opts.signal);
    if (typeof VideoEncoder !== 'undefined') {
      const blob = await encodeWebCodecs(player, { ...opts, from, to, size, fps }, audio);
      if (blob) return blob;
    }
    return await recordRealtime(player, { ...opts, from, to, size, fps }, audio);
  } finally {
    player.invalidate();
  }
}

type Resolved = VideoOptions & { from: number; to: number; size: number; fps: number };

async function encodeWebCodecs(player: Player, o: Resolved, audio: AudioBuffer | null): Promise<Blob | null> {
  const webm = o.format === 'webm';
  const vCodecs: VideoCodec[] = webm ? ['vp9', 'vp8', 'av1'] : ['avc', 'hevc', 'vp9', 'av1'];
  const aCodecs: AudioCodec[] = webm ? ['opus', 'vorbis'] : ['aac', 'opus'];
  const bitrate = o.bitrate ?? QUALITY_HIGH;
  const vc = await getFirstEncodableVideoCodec(vCodecs, { width: o.size, height: o.size, bitrate, frameRate: o.fps });
  if (!vc) return null;
  const ac = audio ? await getFirstEncodableAudioCodec(aCodecs, { numberOfChannels: 2, sampleRate: SAMPLE_RATE, bitrate: QUALITY_HIGH }) : null;

  const canvas = new OffscreenCanvas(o.size, o.size);
  const g = canvas.getContext('2d')!;
  const output = new Output({ format: webm ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const video = new CanvasSource(canvas, { codec: vc, bitrate, keyFrameInterval: 2 });
  output.addVideoTrack(video, { frameRate: o.fps });
  let audioSrc: AudioBufferSource | null = null;
  if (audio && ac) {
    audioSrc = new AudioBufferSource({ codec: ac, bitrate: QUALITY_HIGH });
    output.addAudioTrack(audioSrc);
  }
  await output.start();
  const frames = Math.ceil((o.to - o.from) * o.fps);
  const bg = player.background;
  try {
    if (audioSrc && audio) await audioSrc.add(audio);
    for (let i = 0; i < frames; i++) {
      check(o.signal);
      const t = o.from + i / o.fps;
      g.setTransform(1, 0, 0, 1, 0, 0);
      player.drawTo(g, t, 0, 0, o.size, bg, { playing: true, dt: 1 / o.fps });
      await video.add(i / o.fps, 1 / o.fps);
      if (i % 15 === 0) {
        o.onProgress?.(i / frames);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    await output.finalize();
  } catch (e) {
    await output.cancel().catch(() => {});
    throw e;
  }
  o.onProgress?.(1);
  const buf = (output.target as BufferTarget).buffer!;
  return new Blob([buf], { type: webm ? 'video/webm' : 'video/mp4' });
}

/** Real-time fallback: canvas.captureStream + MediaRecorder. */
async function recordRealtime(player: Player, o: Resolved, audio: AudioBuffer | null): Promise<Blob> {
  if (typeof MediaRecorder === 'undefined') throw new Error('This browser cannot record video.');
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = o.size;
  const g = canvas.getContext('2d')!;
  const stream = canvas.captureStream(o.fps);
  const actx = player.audio.ctx;
  await actx.resume();
  let src: AudioBufferSourceNode | null = null;
  if (audio) {
    const dest = actx.createMediaStreamDestination();
    src = actx.createBufferSource();
    src.buffer = audio;
    src.connect(dest);
    for (const tr of dest.stream.getAudioTracks()) stream.addTrack(tr);
  }
  const types = ['video/mp4;codecs=avc1,mp4a', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
  const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: o.bitrate ?? 12_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise<void>((r) => (rec.onstop = () => r()));
  const bg = player.background;
  const total = o.to - o.from;
  player.drawTo(g, o.from, 0, 0, o.size, bg);
  rec.start(1000);
  const t0 = actx.currentTime + 0.1;
  src?.start(t0);
  await new Promise<void>((resolve, reject) => {
    const tick = () => {
      if (o.signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'));
      const el = actx.currentTime - t0;
      player.drawTo(g, o.from + Math.max(0, el), 0, 0, o.size, bg, { playing: true, dt: 1 / o.fps });
      o.onProgress?.(Math.max(0, Math.min(1, el / total)));
      if (el >= total) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }).finally(() => {
    try {
      src?.stop();
    } catch {
      /* not started */
    }
    rec.stop();
  });
  await done;
  return new Blob(chunks, { type: mimeType.split(';')[0] || 'video/webm' });
}

function check(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
}
