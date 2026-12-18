import { useEffect, useRef, useState } from 'preact/hooks';
import { frac } from '../../core/frac';
import type { TimingKind } from '../../core/model';
import type { Editor } from '../../editor/editor';
import { t } from '../i18n';
import { Icon } from '../icons';
import { fmtTime, type Store } from '../store';
import { posLabel, useEditorRev } from './Panels';

/** Loud, punchy WebAudio metronome click that cuts clearly through music. */
function playTick(ctx: AudioContext, accent = false) {
  if (ctx.state !== 'running') void ctx.resume().catch(() => {});
  const now = ctx.currentTime;
  // Layer 1: crisp percussive high transient
  const osc1 = ctx.createOscillator();
  const g1 = ctx.createGain();
  osc1.type = 'triangle';
  osc1.frequency.setValueAtTime(accent ? 1760 : 1180, now);
  osc1.frequency.exponentialRampToValueAtTime(accent ? 880 : 590, now + 0.03);
  g1.gain.setValueAtTime(accent ? 0.95 : 0.7, now);
  g1.gain.exponentialRampToValueAtTime(0.0001, now + 0.042);
  osc1.connect(g1);
  g1.connect(ctx.destination);
  osc1.start(now);
  osc1.stop(now + 0.045);

  // Layer 2: sharp attack click (short high sine) for clear beat definition
  const osc2 = ctx.createOscillator();
  const g2 = ctx.createGain();
  osc2.type = 'sine';
  osc2.frequency.setValueAtTime(accent ? 3200 : 2400, now);
  g2.gain.setValueAtTime(accent ? 0.5 : 0.32, now);
  g2.gain.exponentialRampToValueAtTime(0.0001, now + 0.014);
  osc2.connect(g2);
  g2.connect(ctx.destination);
  osc2.start(now);
  osc2.stop(now + 0.016);
}

/**
 * osu!lazer-inspired stacked beat-aligned waveform visualizer:
 * Draws 7 consecutive beats stacked vertically, each centered on the exact beat line.
 * When Offset & BPM are aligned, all transient peaks form a straight vertical column
 * right on the center white line; offset error shifts them left/right, BPM drift tilts them!
 */
function StackedBeatWaveform({
  store,
  bpm,
  offsetSec,
}: {
  store: Store;
  bpm: number;
  offsetSec: number;
}) {
  const cv = useRef<HTMLCanvasElement>(null);
  const ROWS = 7;

  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    let raf = 0;
    const draw = () => {
      const p = store.player;
      const buf = p.musicBuffer;
      const w = Math.max(120, Math.round(c.clientWidth || 180));
      const h = Math.max(100, Math.round(c.clientHeight || 132));
      const dpr = Math.min(devicePixelRatio || 1, 2);
      if (c.width !== w * dpr || c.height !== h * dpr) {
        c.width = w * dpr;
        c.height = h * dpr;
      }
      const g = c.getContext('2d');
      if (!g) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);

      const safeBpm = Math.max(20, Math.min(600, bpm || 120));
      const period = 60 / safeBpm;
      // Current beat index in chart time (chart time 0 = audio time `offsetSec`)
      const curBeat = Math.floor(p.currentTime / period);
      const startBeat = Math.max(0, curBeat - Math.floor(ROWS / 2));
      const rowH = h / ROWS;
      const halfWin = period * 0.5; // show [-0.5 beat, +0.5 beat] centered on each beat

      if (buf) {
        const ch = buf.getChannelData(0);
        const sr = buf.sampleRate;
        const cols = Math.max(80, Math.round(w));
        const amps = new Float32Array(cols);
        for (let r = 0; r < ROWS; r++) {
          const beatIdx = startBeat + r;
          const centerAudio = offsetSec + beatIdx * period;
          const cy = r * rowH + rowH / 2;
          const isCurrent = beatIdx === curBeat;
          const isDownbeat = beatIdx % 4 === 0;

          if (isCurrent) {
            g.fillStyle = 'rgba(255,255,255,0.06)';
            g.fillRect(0, r * rowH, w, rowH);
          }

          g.font = `600 9px ui-monospace, monospace`;
          g.fillStyle = isCurrent ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.28)';
          g.textBaseline = 'middle';
          g.fillText(String(beatIdx + 1), 3, cy);

          // Sample high-res envelope across [-halfWin, +halfWin]
          const samplesPerCol = Math.max(1, Math.floor(((halfWin * 2) / cols) * sr));
          const step = Math.max(1, Math.floor(samplesPerCol / 12));
          for (let x = 0; x < cols; x++) {
            const tSec = centerAudio - halfWin + ((x + 0.5) / cols) * (halfWin * 2);
            const s0 = Math.floor(tSec * sr);
            if (s0 < 0 || s0 >= ch.length) {
              amps[x] = 0;
              continue;
            }
            let peak = 0;
            const end = Math.min(ch.length, s0 + samplesPerCol);
            for (let i = s0; i < end; i += step) {
              const v = Math.abs(ch[i]);
              if (v > peak) peak = v;
            }
            // Power curve makes transients pop sharply instead of looking flat/blocky
            amps[x] = Math.pow(peak, 1.45) * (rowH * 0.48);
          }

          // Smooth continuous symmetrical waveform path
          g.fillStyle = isDownbeat ? 'rgba(94, 234, 212, 0.85)' : isCurrent ? 'rgba(94, 234, 212, 0.7)' : 'rgba(94, 234, 212, 0.44)';
          g.beginPath();
          g.moveTo(0, cy - Math.max(0.5, amps[0]));
          for (let x = 1; x < cols; x++) {
            const a = (amps[x - 1] * 0.25 + amps[x] * 0.5 + (amps[x + 1] ?? amps[x]) * 0.25);
            g.lineTo((x / (cols - 1)) * w, cy - Math.max(0.5, a));
          }
          for (let x = cols - 1; x >= 0; x--) {
            const a = ((amps[x - 1] ?? amps[x]) * 0.25 + amps[x] * 0.5 + (amps[x + 1] ?? amps[x]) * 0.25);
            g.lineTo((x / (cols - 1)) * w, cy + Math.max(0.5, a));
          }
          g.closePath();
          g.fill();
        }
      } else {
        g.fillStyle = 'rgba(255,255,255,0.25)';
        g.font = '12px sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('No audio', w / 2, h / 2);
        g.textAlign = 'left';
      }

      // Crisp vertical beat center line
      g.fillStyle = '#ffffff';
      g.fillRect(Math.round(w / 2) - 0.5, 0, 1.5, h);

      if (!p.paused) raf = requestAnimationFrame(draw);
    };

    draw();
    const onFrame = () => draw();
    store.player.addEventListener('frame', onFrame);
    store.player.addEventListener('seek', onFrame);
    store.player.addEventListener('play', onFrame);
    store.player.addEventListener('change', onFrame);
    return () => {
      cancelAnimationFrame(raf);
      store.player.removeEventListener('frame', onFrame);
      store.player.removeEventListener('seek', onFrame);
      store.player.removeEventListener('play', onFrame);
      store.player.removeEventListener('change', onFrame);
    };
  }, [store.player, bpm, offsetSec]);

  return <canvas class="beat-wf" ref={cv} />;
}

/** osu!lazer-style 6-step symmetric nudge buttons (e.g. -10 -5 -1 | +1 +5 +10) with hold-to-repeat. */
function StepStrip({
  label,
  value,
  unit,
  steps,
  precision,
  onChange,
}: {
  label: string;
  value: number;
  unit: string;
  /** 3 positive step sizes, small to large (e.g. [1, 5, 10]) */
  steps: [number, number, number];
  precision: number;
  onChange: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const valRef = useRef(value);
  valRef.current = value;

  const startRepeat = (delta: number, e: PointerEvent) => {
    e.preventDefault();
    const apply = () => onChange(Number((valRef.current + delta).toFixed(precision)));
    apply();
    let iv = 0;
    const tm = window.setTimeout(() => {
      iv = window.setInterval(apply, 65);
    }, 320);
    const stop = () => {
      clearTimeout(tm);
      clearInterval(iv);
      removeEventListener('pointerup', stop, true);
      removeEventListener('pointercancel', stop, true);
    };
    addEventListener('pointerup', stop, true);
    addEventListener('pointercancel', stop, true);
  };

  const commit = (raw: string) => {
    const v = parseFloat(raw);
    if (Number.isFinite(v)) onChange(Number(v.toFixed(precision)));
    setDraft(null);
  };

  const buttons = [
    { d: -steps[2], lbl: `−${steps[2]}`, tier: 2 },
    { d: -steps[1], lbl: `−${steps[1]}`, tier: 1 },
    { d: -steps[0], lbl: `−${steps[0]}`, tier: 0 },
    { d: steps[0], lbl: `+${steps[0]}`, tier: 0 },
    { d: steps[1], lbl: `+${steps[1]}`, tier: 1 },
    { d: steps[2], lbl: `+${steps[2]}`, tier: 2 },
  ];

  return (
    <div class="scrub-row">
      <div class="scrub-meta">
        <span>{label}</span>
        <div class="scrub-val-wrap">
          <input
            class="scrub-input mono"
            value={draft ?? value.toFixed(precision)}
            onInput={(e) => setDraft((e.target as HTMLInputElement).value)}
            onBlur={(e) => commit((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') commit((e.target as HTMLInputElement).value);
              if (e.key === 'Escape') setDraft(null);
            }}
          />
          <span class="scrub-unit">{unit}</span>
        </div>
      </div>
      <div class="step-strip">
        {buttons.map((b, i) => (
          <button
            key={i}
            type="button"
            class={`step-btn t${b.tier}`}
            title={`${b.lbl} ${unit}`}
            onPointerDown={(e) => startRepeat(b.d, e)}
          >
            {b.lbl}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Dedicated osu!lazer-inspired Timing & Offset Panel:
 * - Stacked beat-aligned waveform visualizer + animated pendulum metronome
 * - Tactile scrub wheels for Offset (ms) and BPM + "Use current time"
 * - Big circular "Tap the beat!" button with instant click sound & outlier filtering
 * - Quick playback rate buttons (0.5× / 0.75× / 1×) to verify sync by ear
 * - Timing points (BPM / HS) list
 */
export function TimingPanel({ editor, store }: { editor: Editor; store: Store }) {
  useEditorRev(editor);
  const p = store.player;
  store.version.value;
  const rate = store.rate.value;
  const timing = p.compiled?.timing;
  const currentBpm = timing ? Math.round(timing.bpmAt(p.currentTime) * 100) / 100 || 120 : 120;
  const offsetMs = Math.round((p.data.first || 0) * 1000);

  const [metro, setMetro] = useState(false);
  const [beatIdx, setBeatIdx] = useState(0);
  const [taps, setTaps] = useState<number[]>([]);
  const [tapBpm, setTapBpm] = useState<number | null>(null);
  const [pulse, setPulse] = useState(0);
  const [evKind, setEvKind] = useState<TimingKind>('bpm');
  const [evVal, setEvVal] = useState('');

  const displayBpm = tapBpm ?? currentBpm;

  const setOffsetMs = (ms: number) => {
    const sec = Math.round(ms) / 1000;
    p.setField('first', sec.toFixed(3));
  };

  const applyBpm = (b: number) => {
    const clamped = Math.max(10, Math.min(999, Math.round(b * 100) / 100));
    const firstBpmEv = editor.chart.events.find((e) => e.kind === 'bpm');
    editor.setEvent(firstBpmEv ? firstBpmEv.pos : frac(0), 'bpm', clamped);
  };

  // Live synced metronome + pendulum swing
  useEffect(() => {
    if (!metro || !(displayBpm > 0)) return;
    const period = 60 / displayBpm;
    let lastBeat = -Infinity;
    let freeNext = performance.now();
    let freeBeat = 0;
    const id = window.setInterval(() => {
      if (!p.paused) {
        const tSec = p.currentTime;
        const b = Math.floor(tSec / period);
        if (b !== lastBeat && tSec >= -0.02) {
          lastBeat = b;
          playTick(p.audio.ctx, ((b % 4) + 4) % 4 === 0);
          setBeatIdx(b);
          setPulse((n) => n + 1);
        }
      } else {
        lastBeat = -Infinity;
        const now = performance.now();
        if (now >= freeNext) {
          playTick(p.audio.ctx, freeBeat % 4 === 0);
          setBeatIdx(freeBeat);
          setPulse((n) => n + 1);
          freeBeat++;
          freeNext = now + period * 1000;
        }
      }
    }, 16);
    return () => clearInterval(id);
  }, [metro, displayBpm, p]);

  const onTap = () => {
    const now = performance.now();
    const fresh = taps.length && now - taps[taps.length - 1] > 2200 ? [] : taps.slice(-15);
    fresh.push(now);
    setTaps(fresh);
    playTick(p.audio.ctx, (fresh.length - 1) % 4 === 0);
    setBeatIdx(fresh.length - 1);
    setPulse((n) => n + 1);
    if (fresh.length >= 2) {
      const ivs: number[] = [];
      for (let i = 1; i < fresh.length; i++) ivs.push(fresh[i] - fresh[i - 1]);
      const sorted = ivs.slice().sort((a, b) => a - b);
      const med = sorted[sorted.length >> 1];
      const clean = ivs.filter((d) => Math.abs(d - med) <= med * 0.35);
      const avg = (clean.length ? clean : ivs).reduce((a, b) => a + b, 0) / (clean.length || ivs.length);
      if (avg > 80) {
        const b = Math.round(60000 / avg);
        setTapBpm(b);
        applyBpm(b);
      }
    }
  };

  const resetTap = () => {
    setTaps([]);
    setTapBpm(null);
  };

  const useCurrentTime = () => {
    // Current audio time = chartTime + first; setting first to current audio time puts beat 0 right here
    const audioNow = Math.max(0, p.currentTime + (p.data.first || 0));
    setOffsetMs(Math.round(audioNow * 1000));
  };

  const addEvent = () => {
    const v = parseFloat(evVal);
    if (!(v > 0)) return;
    editor.setEvent(editor.snap(p.currentTime), evKind, v);
    setEvVal('');
  };

  const pendulumDeg = metro || taps.length > 0 ? (beatIdx % 2 === 0 ? -18 : 18) : 0;

  return (
    <div class="panel timing-panel">
      {/* Stacked beat-aligned waveform + animated pendulum metronome */}
      <div class="timing-hero">
        <div class="metro-box" onClick={() => setMetro((v) => !v)} role="button" tabIndex={0} title={t('metronome')}>
          <svg class="metro-svg" viewBox="0 0 64 78" aria-hidden="true">
            <path d="M18 68 L28 10 L36 10 L46 68 Z" fill="var(--s3)" stroke="var(--border-strong)" stroke-width="1.5" />
            <g class="metro-arm" style={{ transform: `rotate(${pendulumDeg}deg)` }}>
              <line x1="32" y1="62" x2="32" y2="14" stroke={metro ? '#5eead4' : 'var(--text-2)'} stroke-width="2" stroke-linecap="round" />
              <rect x="27" y="24" width="10" height="7" rx="2" fill={metro ? '#5eead4' : 'var(--text)'} />
            </g>
            <circle cx="32" cy="62" r="3" fill="var(--text-2)" />
          </svg>
          <span class="metro-bpm mono">{displayBpm}</span>
          <span class={'metro-tag' + (metro ? ' on' : '')}>{metro ? 'ON' : 'OFF'}</span>
        </div>
        <div class="beat-wf-wrap">
          <StackedBeatWaveform store={store} bpm={displayBpm} offsetSec={p.data.first || 0} />
        </div>
      </div>

      {/* Quick offset align & rate verification */}
      <div class="row" style={{ gap: '6px' }}>
        <button class="btn sm fill grow" onClick={useCurrentTime}>
          <Icon name="magnet" size={14} /> {t('useCurrentTime')}
        </button>
        <div class="seg" role="radiogroup" aria-label={t('rate')}>
          {[0.5, 0.75, 1].map((r) => (
            <button key={r} class={rate === r ? 'on' : ''} style={{ padding: '0 8px', height: '28px', fontSize: '12px' }} onClick={() => (p.playbackRate = r)}>
              {r}×
            </button>
          ))}
        </div>
      </div>

      {/* osu!lazer style 6-step Offset & BPM nudge strips */}
      <StepStrip label="Offset" value={offsetMs} unit="ms" steps={[1, 5, 10]} precision={0} onChange={setOffsetMs} />
      <StepStrip label="BPM" value={displayBpm} unit="BPM" steps={[0.1, 1, 5]} precision={1} onChange={(b) => { setTapBpm(null); applyBpm(b); }} />

      {/* Big circular "Tap the beat!" pad + metronome / half / double controls */}
      <div class="tap-deck">
        <div class="tap-side-btns">
          <button
            class={'btn icon sm' + (metro ? ' on' : '')}
            title={t('metronome')}
            aria-pressed={metro}
            onClick={() => setMetro((v) => !v)}
          >
            <Icon name="metronome" size={16} />
          </button>
          <button class="btn icon sm" title={t('play')} onClick={() => void p.toggle()}>
            <Icon name={store.playing.value ? 'pause' : 'play'} size={15} />
          </button>
        </div>
        <button class={'tap-pad' + (pulse ? ' hit' : '')} key={pulse} onPointerDown={(e) => (e.preventDefault(), onTap())}>
          <b>Tap</b>
          <span>{taps.length ? `${taps.length} taps` : 'the beat'}</span>
        </button>
        <div class="tap-side-btns">
          <button class="btn sm" style={{ padding: '0 6px', height: '28px', fontSize: '12px' }} title="÷2" onClick={() => { const b = Math.round(displayBpm * 5) / 10; setTapBpm(b); applyBpm(b); }}>½×</button>
          <button class="btn sm" style={{ padding: '0 6px', height: '28px', fontSize: '12px' }} title="×2" onClick={() => { const b = Math.round(displayBpm * 20) / 10; setTapBpm(b); applyBpm(b); }}>2×</button>
          {taps.length > 0 && (
            <button class="btn icon sm" aria-label={t('close')} onClick={resetTap}><Icon name="x" size={13} /></button>
          )}
        </div>
      </div>

      {/* BPM / HS events list */}
      <div class="card" style={{ paddingTop: '14px' }}>
        <h3>{t('events')}</h3>
        <div class="col" style={{ gap: '2px', maxHeight: '160px', overflow: 'auto' }}>
          {editor.chart.events.map((e) => (
            <div class="row hist-item" style={{ cursor: 'default' }}>
              <button class="btn sm" style={{ border: 0 }} onClick={() => p.seek(editor.timeOf(e.pos))}>
                <span class="mono">{posLabel(e.pos)}</span>
              </button>
              <span class="grow mono">{e.kind === 'bpm' ? `${e.value} BPM` : `${e.kind.toUpperCase()} ×${e.value}`}</span>
              <span class="muted sm mono">{fmtTime(editor.timeOf(e.pos), true)}</span>
              <button class="btn sm" style={{ border: 0 }} aria-label={t('delete')} onClick={() => editor.setEvent(e.pos, e.kind, null)}>
                <Icon name="x" size={14} />
              </button>
            </div>
          ))}
        </div>
        <div class="row" style={{ gap: '6px' }}>
          <div class="seg" role="radiogroup" aria-label={t('events')}>
            {(['bpm', 'hs'] as TimingKind[]).map((k) => (
              <button key={k} role="radio" aria-checked={evKind === k} class={evKind === k ? 'on' : ''} onClick={() => setEvKind(k)}>{k.toUpperCase()}</button>
            ))}
          </div>
          <label class="num-field grow">
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step={evKind === 'bpm' ? '0.01' : '0.05'}
              placeholder={evKind === 'bpm' ? String(currentBpm) : '1'}
              value={evVal}
              onInput={(e) => setEvVal((e.target as HTMLInputElement).value)}
              onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') addEvent(); }}
            />
            <span class="unit">{evKind === 'bpm' ? 'BPM' : '×'}</span>
          </label>
          <button class="btn" onClick={addEvent}>{t('addEvent')}</button>
        </div>
      </div>
    </div>
  );
}
