import { useEffect, useRef, useState } from 'preact/hooks';
import type { MaiChartElement } from '../element/mai-chart';
import { Dialog, Toggle } from './components';
import { download, fileSafe } from './download';
import { t } from './i18n';
import { fmtTime, type Store } from './store';

function Seg<T extends string | number>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div class="seg" role="radiogroup">
      {options.map(([v, label]) => (
        <button key={String(v)} role="radio" aria-checked={v === value} class={v === value ? 'on' : ''} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** Parse "m:ss.xx" or plain seconds into a number, or null if invalid. */
function parseTime(s: string): number | null {
  const str = s.trim();
  if (!str) return null;
  const neg = str.startsWith('-');
  const body = neg ? str.slice(1) : str;
  const parts = body.split(':');
  if (parts.length === 1) {
    const v = Number(parts[0]);
    return Number.isFinite(v) ? (neg ? -v : v) : null;
  }
  if (parts.length === 2) {
    const m = Number(parts[0]);
    const sec = Number(parts[1]);
    if (!Number.isFinite(m) || !Number.isFinite(sec)) return null;
    const v = m * 60 + sec;
    return neg ? -v : v;
  }
  return null;
}

/** Dual-handle range scrubber with note-density backdrop for selecting [from, to]. */
function RangeScrubber({
  store,
  min,
  max,
  from,
  to,
  onChange,
}: {
  store: Store;
  min: number;
  max: number;
  from: number;
  to: number;
  onChange: (a: number, b: number) => void;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const span = Math.max(0.1, max - min);
  const pct = (v: number) => Math.max(0, Math.min(100, ((v - min) / span) * 100));
  const pFrom = pct(from);
  const pTo = pct(to);
  const pCur = pct(store.player.currentTime);

  useEffect(() => {
    const c = canvasRef.current;
    const comp = store.player.compiled;
    if (!c || !comp) return;
    const w = Math.max(120, Math.round(c.clientWidth || 340));
    const dpr = Math.min(devicePixelRatio || 1, 2);
    c.width = w * dpr;
    c.height = 28 * dpr;
    const count = Math.max(32, Math.min(120, Math.round(w / 4)));
    const bins = new Float32Array(count);
    for (const n of comp.notes) {
      const i = Math.floor(((n.time - min) / span) * count);
      if (i >= 0 && i < count) bins[i]++;
    }
    let peak = 1;
    for (const v of bins) peak = Math.max(peak, v);
    const g = c.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, c.width, c.height);
    const bw = c.width / count;
    const gap = Math.max(1, dpr);
    const iA = ((from - min) / span) * count;
    const iB = ((to - min) / span) * count;
    for (let i = 0; i < count; i++) {
      const v = bins[i];
      if (!v) continue;
      const h = Math.max(dpr, Math.round((v / peak) * (c.height - 2 * dpr)));
      g.fillStyle = i >= iA && i <= iB ? 'rgba(255,255,255,0.48)' : 'rgba(255,255,255,0.12)';
      g.fillRect(i * bw, c.height - h, Math.max(dpr, bw - gap), h);
    }
  }, [from, to, min, max, store.version.value]);

  const timeAt = (clientX: number) => {
    const r = barRef.current!.getBoundingClientRect();
    const f = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    return Math.round((min + f * span) * 100) / 100;
  };

  const startDrag = (mode: 'from' | 'to' | 'band', e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const a0 = from;
    const b0 = to;
    const minGap = Math.min(0.5, span * 0.05);
    const move = (ev: PointerEvent) => {
      if (mode === 'from') {
        const next = Math.max(min, Math.min(b0 - minGap, timeAt(ev.clientX)));
        onChange(next, b0);
      } else if (mode === 'to') {
        const next = Math.min(max, Math.max(a0 + minGap, timeAt(ev.clientX)));
        onChange(a0, next);
      } else {
        const r = barRef.current!.getBoundingClientRect();
        const dt = ((ev.clientX - x0) / r.width) * span;
        const len = b0 - a0;
        const na = Math.max(min, Math.min(max - len, Math.round((a0 + dt) * 100) / 100));
        onChange(na, Math.round((na + len) * 100) / 100);
      }
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };

  return (
    <div class="vrange" ref={barRef}>
      <canvas class="vrange-dens" ref={canvasRef} />
      <div class="vrange-dim" style={{ left: 0, width: pFrom + '%' }} />
      <div class="vrange-dim" style={{ left: pTo + '%', right: 0 }} />
      <div class="vrange-cur" style={{ left: pCur + '%' }} />
      <div class="vrange-band" style={{ left: pFrom + '%', width: Math.max(1, pTo - pFrom) + '%' }} onPointerDown={(e) => startDrag('band', e)} />
      <button
        type="button"
        class="vrange-handle"
        style={{ left: pFrom + '%' }}
        aria-label={t('start')}
        onPointerDown={(e) => startDrag('from', e)}
      />
      <button
        type="button"
        class="vrange-handle"
        style={{ left: pTo + '%' }}
        aria-label={t('end')}
        onPointerDown={(e) => startDrag('to', e)}
      />
    </div>
  );
}

/** Video export settings and progress. */
export function VideoDialog({ host, store, onClose }: { host: MaiChartElement; store: Store; onClose: () => void }) {
  const p = store.player;
  const minT = p.startTime;
  const maxT = p.duration;
  const hasLoop = p.loopStart !== null && p.loopEnd !== null && p.loopEnd > p.loopStart;
  const [size, setSize] = useState(1080);
  const [fps, setFps] = useState(60);
  const [audio, setAudio] = useState(true);
  const [from, setFrom] = useState(minT);
  const [to, setTo] = useState(maxT);
  const [fromDraft, setFromDraft] = useState<string | null>(null);
  const [toDraft, setToDraft] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const abort = useRef<AbortController | null>(null);

  const clampRange = (a: number, b: number) => {
    const na = Math.max(minT, Math.min(maxT - 0.1, a));
    const nb = Math.min(maxT, Math.max(na + 0.1, b));
    setFrom(na);
    setTo(nb);
    setFromDraft(null);
    setToDraft(null);
  };

  const commitFrom = (raw: string) => {
    const v = parseTime(raw);
    if (v !== null) clampRange(v, to);
    else setFromDraft(null);
  };
  const commitTo = (raw: string) => {
    const v = parseTime(raw);
    if (v !== null) clampRange(from, v);
    else setToDraft(null);
  };

  const start = async () => {
    setError('');
    setProgress(0);
    const ac = new AbortController();
    abort.current = ac;
    try {
      const blob = await host.recordVideo({ from, to, size, fps, audio, signal: ac.signal, onProgress: setProgress });
      download(blob, `${fileSafe(p.data.title)}.${blob.type.includes('mp4') ? 'mp4' : 'webm'}`);
      store.notify(t('done'));
      onClose();
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError(String((e as Error).message ?? e));
      setProgress(null);
    }
  };
  const cancel = () => {
    abort.current?.abort();
    if (progress === null) onClose();
  };

  const dur = Math.max(0, to - from);
  const isAll = Math.abs(from - minT) < 0.05 && Math.abs(to - maxT) < 0.05;
  const isLoop = hasLoop && Math.abs(from - p.loopStart!) < 0.05 && Math.abs(to - p.loopEnd!) < 0.05;
  const isHere = Math.abs(from - p.currentTime) < 0.05 && Math.abs(to - maxT) < 0.05;

  return (
    <Dialog title={t('recordVideo')} onClose={cancel}>
      <div class="col vdlg">
        <div class="setting">
          <label>{t('resolution')}</label>
          <Seg value={size} options={[[720, '720p'], [1080, '1080p'], [1440, '1440p'], [2160, '4K']]} onChange={setSize} />
        </div>
        <div class="setting">
          <label>{t('fps')}</label>
          <Seg value={fps} options={[[30, '30'], [60, '60'], [120, '120']]} onChange={setFps} />
        </div>

        <div class="vrange-sec">
          <div class="vrange-head">
            <span>{t('duration')}</span>
            <div class="row" style={{ gap: '2px' }}>
              <button class={'chip sm' + (isAll ? ' on' : '')} onClick={() => clampRange(minT, maxT)}>{t('selectAll')}</button>
              <button class={'chip sm' + (isHere ? ' on' : '')} onClick={() => clampRange(p.currentTime, maxT)}>{t('start')} ▸</button>
              {hasLoop && <button class={'chip sm' + (isLoop ? ' on' : '')} onClick={() => clampRange(p.loopStart!, p.loopEnd!)}>{t('loop')}</button>}
            </div>
          </div>
          <RangeScrubber store={store} min={minT} max={maxT} from={from} to={to} onChange={clampRange} />
          <div class="vrange-inputs">
            <input
              class="vrange-in mono"
              aria-label={t('start')}
              value={fromDraft ?? fmtTime(from, true)}
              onInput={(e) => setFromDraft((e.target as HTMLInputElement).value)}
              onBlur={(e) => commitFrom((e.target as HTMLInputElement).value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') commitFrom((e.target as HTMLInputElement).value);
              }}
            />
            <span class="muted sm mono">{dur.toFixed(1)}s</span>
            <input
              class="vrange-in mono"
              aria-label={t('end')}
              value={toDraft ?? fmtTime(to, true)}
              onInput={(e) => setToDraft((e.target as HTMLInputElement).value)}
              onBlur={(e) => commitTo((e.target as HTMLInputElement).value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') commitTo((e.target as HTMLInputElement).value);
              }}
            />
          </div>
        </div>

        <Toggle label={t('sfx') + ' / ' + t('music')} on={audio} onChange={setAudio} />
        <div class="vrange-meta muted sm mono">
          {size}×{size} · {fps} fps · {Math.ceil(dur * fps)} frames
        </div>
        {progress !== null && (
          <div class="col" style={{ gap: '6px' }}>
            <div class="progress" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
              <div style={{ width: `${progress * 100}%` }} />
            </div>
            <span class="muted sm">{t('recording')} {Math.round(progress * 100)}%</span>
          </div>
        )}
        {error && <span style={{ color: 'var(--red)', fontSize: '13px' }}>{error}</span>}
        <div class="row" style={{ gap: '8px', justifyContent: 'flex-end', marginTop: '4px' }}>
          <button class="btn" onClick={cancel}>{t('cancel')}</button>
          <button class="btn primary" disabled={progress !== null} onClick={start}>{t('start')}</button>
        </div>
      </div>
    </Dialog>
  );
}
