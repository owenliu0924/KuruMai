import { useComputed, useSignalEffect } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { DIFFICULTY_COLORS, DIFFICULTY_NAMES } from '../core/model';
import { buttonAtStage, clientToStage, sensorAtStage } from '../play/hitTest';
import { KEY_TO_BUTTON } from '../play/judge';
import { IconButton, Popover, Slider, Toggle } from './components';
import { t } from './i18n';
import { Icon } from './icons';
import { ResultsOverlay } from './ResultsOverlay';
import { fmtTime, type Store } from './store';

/** Hosts the player's canvas (moved between layouts without recreating the player). */
export function Stage({
  store,
  children,
  onCanvasPointer,
  onMove,
  tour,
}: {
  store: Store;
  tour?: string;
  children?: preact.ComponentChildren;
  onCanvasPointer?: (e: PointerEvent) => void;
  onMove?: (e: PointerEvent) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const c = store.player.canvas;
    ref.current!.prepend(c);
    store.player.fit();
  }, []);
  useEffect(() => {
    if (!onCanvasPointer) return;
    const c = store.player.canvas;
    c.addEventListener('pointerdown', onCanvasPointer);
    return () => c.removeEventListener('pointerdown', onCanvasPointer);
  }, [onCanvasPointer]);
  return (
    <div class="stage" ref={ref} onPointerMove={onMove} data-tour={tour}>
      {store.loading.value && store.ready.value && (
        <>
          <div class="load-bar" role="progressbar" aria-label={t('loading')} />
          <div class="load-pill">
            <span class="mini-spin" />
            <span class="load-pill-txt">{formatLoadStatus(store.progress.value)}</span>
          </div>
        </>
      )}
      {!store.ready.value && !store.failed.value && <StageLoader store={store} />}
      {store.problem.value && !store.failed.value && (
        <button class="stage-problem" onClick={() => (store.problem.value = null)}>
          <Icon name="warn" size={14} />
          <span>{store.problem.value}</span>
        </button>
      )}
      {store.failed.value && (
        <div class="stage-error" role="alert">
          <Icon name="warn" size={22} />
          <b>{t('loadFailed')}</b>
          <span>{store.online.value ? store.failed.value : t('offlineHint')}</span>
          <button class="btn sm fill" onClick={() => void store.player.retry()}>
            {t('retry')}
          </button>
        </div>
      )}
      {!store.online.value && store.ready.value && <div class="offline-pill">{t('offline')}</div>}
      {children}
    </div>
  );
}

function formatLoadStatus(p: { done: number; total: number; key: string }): string {
  if (p.key === '__audio__') return t('loadAudio');
  if (p.key === '__sfx__') return t('loadSfx');
  if (p.key === '__chart__') return t('loadChart');
  if (p.key) return `${t('loadingSkin')} · ${p.key}`;
  if (p.total > 0) return `${t('loadingSkin')} (${p.done} / ${p.total})`;
  return t('loadInit');
}

/** Determinate progress bar + live jumping asset ticker during initial stage load. */
function StageLoader({ store }: { store: Store }) {
  const p = store.progress.value;
  const pct = p.total > 0 ? Math.min(100, Math.round((p.done / p.total) * 100)) : 0;
  const status = formatLoadStatus(p);
  return (
    <div class="loading">
      <div class="load-card">
        <div class="load-top">
          <span class="load-brand">KuruMai</span>
          <span class="load-pct mono">{p.total > 0 ? `${pct}%` : '…'}</span>
        </div>
        <div class="load-track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div class={'load-fill' + (p.total > 0 ? '' : ' indet')} style={p.total > 0 ? { width: `${pct}%` } : undefined} />
        </div>
        <div class="load-meta">
          <span key={status} class="load-ticker mono">{status}</span>
          {p.total > 0 && <span class="load-count mono">{p.done} / {p.total}</span>}
        </div>
      </div>
    </div>
  );
}

/** Seek bar with a two-tone note-density strip, optional flanking timestamps, and loop band. */
export function SeekBar({ store, showTimes = false }: { store: Store; showTimes?: boolean }) {
  const p = store.player;
  const ref = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const dens = useRef<HTMLCanvasElement>(null);
  const binsRef = useRef<{ bins: Float32Array; max: number }>({ bins: new Float32Array(0), max: 1 });
  const [drag, setDrag] = useState(false);
  const [hover, setHover] = useState<{ x: number; pct: number; t: number } | null>(null);

  const drawDensity = (frac: number) => {
    const c = dens.current;
    const { bins, max } = binsRef.current;
    if (!c || !bins.length) return;
    const g = c.getContext('2d');
    if (!g) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    g.clearRect(0, 0, c.width, c.height);
    const bw = c.width / bins.length;
    const gap = Math.max(1, dpr);
    const split = frac * bins.length;
    const playedCol = 'rgba(255, 255, 255, 0.42)';
    const restCol = 'rgba(255, 255, 255, 0.14)';
    for (let i = 0; i < bins.length; i++) {
      const v = bins[i];
      if (!v) continue;
      const h = Math.max(dpr, Math.round((v / max) * (c.height - dpr)));
      g.fillStyle = i < split ? playedCol : restCol;
      const x = i * bw;
      const w = Math.max(dpr, bw - gap);
      g.fillRect(x, c.height - h, w, h);
    }
  };

  useSignalEffect(() => {
    void store.version.value;
    const c = dens.current;
    const s = store.start.value;
    const d = store.duration.value;
    if (!c || !p.compiled) return;
    const w = Math.max(60, Math.round(c.clientWidth || 360));
    const dpr = Math.min(devicePixelRatio || 1, 2);
    c.width = w * dpr;
    c.height = 20 * dpr;
    const count = Math.max(24, Math.min(140, Math.round(w / 4.5)));
    const bins = new Float32Array(count);
    for (const n of p.compiled.notes) {
      const i = Math.floor(((n.time - s) / (d - s || 1)) * count);
      if (i >= 0 && i < count) bins[i]++;
    }
    let max = 1;
    for (const v of bins) max = Math.max(max, v);
    binsRef.current = { bins, max };
    const f = Math.max(0, Math.min(1, (store.time.value - s) / (d - s || 1)));
    drawDensity(f);
  });

  useSignalEffect(() => {
    const tt = store.time.value;
    const s = store.start.value;
    const d = store.duration.value;
    void store.playMode.value;
    const f = Math.max(0, Math.min(1, (tt - s) / (d - s || 1)));
    if (fill.current) fill.current.style.width = f * 100 + '%';
    if (knob.current) knob.current.style.left = f * 100 + '%';
    ref.current?.setAttribute('aria-valuenow', tt.toFixed(2));
    drawDensity(f);
  });

  const tAt = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    const f = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    return { f, t: store.start.value + f * (store.duration.value - store.start.value) };
  };

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = ref.current!;
    el.setPointerCapture(e.pointerId);
    const was = !p.paused;
    if (was) p.pause();
    setDrag(true);
    const hit0 = tAt(e.clientX);
    p.seek(hit0.t);
    const move = (ev: PointerEvent) => {
      const hit = tAt(ev.clientX);
      p.seek(hit.t);
      const r = el.getBoundingClientRect();
      setHover({ x: Math.max(20, Math.min(r.width - 20, ev.clientX - r.left)), pct: hit.f * 100, t: hit.t });
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      setDrag(false);
      setHover(null);
      if (was) void p.play();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };

  const loop = p.settings.loop && p.loopStart !== null && p.loopEnd !== null;
  const s = store.start.value;
  const d = store.duration.value;
  const curText = useComputed(() => fmtTime(store.time.value, false));
  const durText = useComputed(() => fmtTime(store.duration.value, false));

  const bar = (
    <div
      ref={ref}
      class={'seek' + (showTimes ? ' rich' : '') + (drag ? ' drag' : '')}
      role="slider"
      aria-label="Seek"
      aria-valuemin={s}
      aria-valuemax={d}
      tabIndex={0}
      onPointerDown={onDown}
      onPointerMove={(e) => {
        if (drag || e.pointerType !== 'mouse') return;
        const r = ref.current!.getBoundingClientRect();
        const hit = tAt(e.clientX);
        setHover({ x: Math.max(20, Math.min(r.width - 20, e.clientX - r.left)), pct: hit.f * 100, t: hit.t });
      }}
      onPointerLeave={() => !drag && setHover(null)}
    >
      <canvas class="density" ref={dens} />
      <div class="track" />
      {loop && (
        <div
          class="loopband"
          style={{ left: ((p.loopStart! - s) / (d - s)) * 100 + '%', width: ((p.loopEnd! - p.loopStart!) / (d - s)) * 100 + '%' }}
        />
      )}
      {hover && !drag && <div class="hover-fill" style={{ width: hover.pct + '%' }} />}
      <div class="fill" ref={fill} />
      <div class="knob" ref={knob} />
      {hover && (
        <div class="tip" style={{ left: hover.x }}>
          {fmtTime(hover.t, true)}
        </div>
      )}
    </div>
  );

  if (!showTimes) return bar;
  return (
    <div class="seek-row">
      <span class="seek-t mono">{curText}</span>
      {bar}
      <span class="seek-t mono">{durText}</span>
    </div>
  );
}

export function TimeText({ store, ms = true }: { store: Store; ms?: boolean }) {
  const text = useComputed(() => `${fmtTime(store.time.value, ms)} / ${fmtTime(store.duration.value, ms)}`);
  return <span class="time">{text}</span>;
}

/** Minimal difficulty indicator: crisp colored dot + tabular level text. */
export function DiffBadge({ index, level }: { index: number; level?: string }) {
  return (
    <span class="diff-badge" title={DIFFICULTY_NAMES[index]}>
      <i class="diff-dot" style={{ background: DIFFICULTY_COLORS[index] }} />
      {level && <span class="diff-lv mono">{level}</span>}
    </span>
  );
}

/**
 * Picks the difficulty. `dropdown` is one minimal pill that opens a list (default);
 * `tabs` lays every difficulty out in a row.
 */
export function DifficultyButton({
  store,
  compact,
  variant = 'dropdown',
  onAdd,
}: {
  store: Store;
  compact?: boolean;
  variant?: 'dropdown' | 'tabs';
  onAdd?: (index: number) => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [adding, setAdding] = useState(false);
  const p = store.player;
  void store.version.value;
  const cur = store.difficulty.value;
  const diffs = p.data.difficulties;
  const d = diffs.find((x) => x.index === cur);
  const free = onAdd ? [1, 2, 3, 4, 5, 6, 7].filter((i) => !diffs.some((x) => x.index === i)) : [];
  if (!diffs.length && !free.length) return null;
  const pick = (i: number) => {
    p.difficulty = i;
    setAnchor(null);
  };
  const list = anchor && (
    <Popover anchor={anchor} onClose={() => (setAnchor(null), setAdding(false))} align="start">
      {!adding ? (
        <>
          <div class="menu-label">{t('difficulty')}</div>
          {diffs.map((x) => (
            <button key={x.index} class={'menu-item diff-item' + (x.index === cur ? ' on' : '')} onClick={() => pick(x.index)}>
              <i class="diff-dot" style={{ background: DIFFICULTY_COLORS[x.index] }} />
              <span class="grow">{DIFFICULTY_NAMES[x.index]}</span>
              {x.level && <span class="diff-item-lv mono">{x.level}</span>}
              {x.index === cur && <Icon name="check" size={14} />}
            </button>
          ))}
          {free.length > 0 && (
            <>
              <div class="menu-sep" />
              <button class="menu-item" onClick={() => setAdding(true)}>
                <Icon name="plus" size={15} /> <span class="grow">{t('addDifficulty')}</span> <Icon name="right" size={14} />
              </button>
            </>
          )}
        </>
      ) : (
        <>
          <button class="menu-item menu-back" onClick={() => setAdding(false)}>
            <Icon name="left" size={15} /> {t('addDifficulty')}
          </button>
          {free.map((i) => (
            <button key={i} class="menu-item diff-item" onClick={() => (onAdd?.(i), setAdding(false), setAnchor(null))}>
              <i class="diff-dot" style={{ background: DIFFICULTY_COLORS[i] }} />
              <span class="grow">{DIFFICULTY_NAMES[i]}</span>
            </button>
          ))}
        </>
      )}
    </Popover>
  );
  if (variant === 'tabs')
    return (
      <div class="diff-tabs" role="tablist" aria-label={t('difficulty')}>
        {diffs.map((x) => (
          <button key={x.index} role="tab" aria-selected={x.index === cur} class={'diff-tab' + (x.index === cur ? ' on' : '')} onClick={() => (p.difficulty = x.index)} title={DIFFICULTY_NAMES[x.index]}>
            <i class="diff-dot" style={{ background: DIFFICULTY_COLORS[x.index] }} />
            {(!compact || x.index === cur) && <span>{DIFFICULTY_NAMES[x.index]}</span>}
            {x.level && <span class="diff-lv mono">{x.level}</span>}
          </button>
        ))}
        {free.length > 0 && (
          <button class="diff-tab" aria-label={t('addDifficulty')} onClick={(e) => (setAdding(true), setAnchor(e.currentTarget as HTMLElement))}>
            <Icon name="plus" size={14} />
          </button>
        )}
        {list}
      </div>
    );
  return (
    <>
      <button class={'diff-pill' + (anchor ? ' open' : '')} title={t('difficulty')} aria-haspopup="menu" aria-expanded={!!anchor} onClick={(e) => setAnchor(e.currentTarget as HTMLElement)}>
        {d ? (
          <>
            <i class="diff-dot" style={{ background: DIFFICULTY_COLORS[cur] }} />
            {!compact && <span class="diff-name">{DIFFICULTY_NAMES[cur]}</span>}
            {d.level && <span class="diff-lv mono">{d.level}</span>}
          </>
        ) : (
          <Icon name="plus" size={14} />
        )}
        <Icon name="down" size={13} class="chev" />
      </button>
      {list}
    </>
  );
}

const RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];
const MIDDLES = [
  ['combo', 'midCombo'],
  ['score', 'midScore'],
  ['score-down', 'midScoreDown'],
  ['none', 'midNone'],
] as const;

export function SettingsPanel({ store, showPlayMode = false }: { store: Store; showPlayMode?: boolean }) {
  const p = store.player;
  const s = store.settings.value;
  const rate = store.rate.value;
  const playMode = store.playMode.value;
  const set = (patch: Parameters<typeof p.updateSettings>[0]) => p.updateSettings(patch);
  const pct = (v: number) => Math.round(v * 100) + '%';
  return (
    <div class="col" style={{ gap: 0 }}>
      {showPlayMode && (
        <>
          <div class="setting col-setting">
            <label>{t('playback')}</label>
            <div class="seg">
              <button class={playMode === 'auto' ? 'on' : ''} onClick={() => p.setPlayMode('auto')}>{t('playModeAuto')}</button>
              <button class={playMode === 'play' ? 'on' : ''} onClick={() => p.setPlayMode('play')}>{t('playModeManual')}</button>
            </div>
          </div>
          <div class="setting col-setting">
            <label>{t('rate')}</label>
            <div class="seg">
              {[0.5, 0.75, 1, 1.25, 1.5].map((r) => (
                <button key={r} class={rate === r ? 'on' : ''} onClick={() => (p.playbackRate = r)}>{r}×</button>
              ))}
            </div>
          </div>
          <Slider label={t('speed')} value={s.tapSpeed} min={1} max={10} step={0.25} onInput={(v) => set({ tapSpeed: v })} format={(v) => v.toFixed(2)} />
          <Slider label={t('touchSpeed')} value={s.touchSpeed} min={1} max={10} step={0.25} onInput={(v) => set({ touchSpeed: v })} format={(v) => v.toFixed(2)} />
          <div class="hsep" />
        </>
      )}
      <div class="menu-label">{t('volume')}</div>
      <Slider label={t('volume')} value={s.volumes.master} min={0} max={1} step={0.01} onInput={(v) => set({ volumes: { ...s.volumes, master: v } })} format={pct} />
      <Slider label={t('music')} value={s.volumes.music} min={0} max={2} step={0.01} onInput={(v) => set({ volumes: { ...s.volumes, music: v } })} format={pct} />
      <Slider label={t('sfx')} value={s.volumes.sfx} min={0} max={2} step={0.01} onInput={(v) => set({ volumes: { ...s.volumes, sfx: v } })} format={pct} />
      <Toggle label={t('answer')} on={s.answer} onChange={(v) => set({ answer: v })} />
      <div class="hsep" />
      <div class="setting col-setting">
        <label>{t('skin')}</label>
        <div class="skin-tiles" role="radiogroup" aria-label={t('skin')}>
          {(['default', 'deluxe'] as const).map((k) => {
            const root = (store.player.assetsBase.endsWith('/') ? store.player.assetsBase : store.player.assetsBase + '/') + (k === 'deluxe' ? 'skin-deluxe/' : 'skin/');
            return (
              <button key={k} role="radio" aria-checked={s.skin === k} class={'skin-tile' + (s.skin === k ? ' on' : '')} onClick={() => set({ skin: k })}>
                <span class="skin-prev">
                  <img src={root + 'TapSkins/tap.png'} alt="" />
                  <img src={root + 'TapSkins/tap_each.png'} alt="" />
                  <img src={root + 'StarSkins/star.png'} alt="" />
                </span>
                <span>{k === 'default' ? 'DX' : 'Classic'}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div class="setting col-setting">
        <label>{t('renderer')}</label>
        <div class="seg">
          {(['auto', 'webgpu', 'webgl2', 'canvas2d'] as const).map((k) => (
            <button key={k} class={(s.renderer ?? 'auto') === k ? 'on' : ''} onClick={() => set({ renderer: k })} title={t('rReload')}>
              {k === 'auto' ? t('rAuto') : k === 'webgpu' ? 'WebGPU' : k === 'webgl2' ? 'WebGL2' : '2D'}
            </button>
          ))}
        </div>
      </div>
      <Slider label={t('bgDim')} value={1 - s.bgDim} min={0} max={1} step={0.01} onInput={(v) => set({ bgDim: 1 - v })} format={pct} />
      <Toggle label={t('background')} on={s.showBackground} onChange={(v) => set({ showBackground: v })} />
      <div class="hsep" />
      <div class="menu-label">{t('display')}</div>
      <div class="setting col-setting">
        <label>{t('middle')}</label>
        <div class="seg">
          {MIDDLES.map(([k, label]) => (
            <button key={k} class={(s.showCombo ? s.middleDisplay : 'none') === k ? 'on' : ''} onClick={() => set({ middleDisplay: k, showCombo: true })}>
              {t(label)}
            </button>
          ))}
        </div>
      </div>
      <Toggle label={t('touchArea')} on={s.showSensor} onChange={(v) => set({ showSensor: v })} />
      <Toggle label={t('judgeText')} on={s.showJudge} onChange={(v) => set({ showJudge: v })} />
      <Toggle label={t('fastLate')} on={s.showFastLate} onChange={(v) => set({ showFastLate: v })} />
      <Toggle label={t('effects')} on={s.showEffects} onChange={(v) => set({ showEffects: v })} />
      <div class="setting col-setting">
        <label>{t('quality')}</label>
        <div class="seg">
          {QUALITIES.map(([k, label]) => (
            <button key={k} class={(s.quality ?? 'auto') === k ? 'on' : ''} onClick={() => set({ quality: k })}>
              {t(label)}
            </button>
          ))}
        </div>
      </div>
      <Toggle label={t('showFps')} on={!!s.showFps} onChange={(v) => set({ showFps: v })} />
      <Toggle label={t('glassUI')} on={store.uiStyle.value === 'glass'} onChange={(v) => store.setUiStyle(v ? 'glass' : 'solid')} />
      <Toggle label={t('seekOnSelect')} on={!!s.seekOnSelect} onChange={(v) => set({ seekOnSelect: v })} />
      <Slider label={t('offset')} value={s.offsetMs} min={-300} max={300} step={5} onInput={(v) => set({ offsetMs: v })} format={(v) => `${v}ms`} />
      {store.ext.sections.value.map((sec) => (
        <div key={sec.id}>
          <div class="hsep" />
          <div class="menu-label">{sec.title}</div>
          <ExtSection render={sec.render} />
        </div>
      ))}
    </div>
  );
}

const QUALITIES = [
  ['auto', 'qAuto'],
  ['high', 'qHigh'],
  ['balanced', 'qBalanced'],
  ['low', 'qLow'],
] as const;

export function SettingsButton({ store, small, showPlayMode }: { store: Store; small?: boolean; showPlayMode?: boolean }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <IconButton icon="gear" label={t('settings')} small={small} onClick={(e) => setAnchor(e.currentTarget as HTMLElement)} />
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} align="end" width={320}>
          <SettingsPanel store={store} showPlayMode={showPlayMode} />
        </Popover>
      )}
    </>
  );
}

/** Buttons that plugins added for this bar. */
export function ExtButtons({ store, where }: { store: Store; where: 'transport' | 'editor' }) {
  return (
    <>
      {store.ext.buttons.value
        .filter((b) => (b.where ?? 'transport') === where)
        .map((b) => (
          <IconButton key={b.id} icon={b.icon ?? 'more'} label={b.label} onClick={(e) => b.onClick(e)} />
        ))}
    </>
  );
}

/** A settings section that a plugin fills with its own DOM. */
function ExtSection({ render }: { render: (el: HTMLElement) => void | (() => void) }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let cleanup: void | (() => void);
    try {
      cleanup = render(ref.current!);
    } catch (e) {
      console.error('[KuruMai] plugin settings failed', e);
    }
    return () => typeof cleanup === 'function' && cleanup();
  }, [render]);
  return <div class="ext-section" ref={ref} />;
}

/** Playback speed and note speed, one tap away in the transport. */
export function RateButton({ store, rate }: { store: Store; rate: number }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const p = store.player;
  const s = store.settings.value;
  return (
    <>
      <button
        class={'chip rate-chip' + (rate !== 1 ? ' on' : '')}
        title={`${t('rate')} ([ ])`}
        aria-label={t('rate')}
        aria-haspopup="dialog"
        onClick={(e) => setAnchor(e.currentTarget as HTMLElement)}
      >
        {rate}×
      </button>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} align="end" width={300}>
          <div class="menu-label">{t('rate')}</div>
          <div style={{ padding: '2px 8px 6px' }}>
            <div class="seg">
              {RATES.map((r) => (
                <button key={r} class={rate === r ? 'on' : ''} onClick={() => (p.playbackRate = r)}>
                  {r}×
                </button>
              ))}
            </div>
          </div>
          <Slider label={t('speed')} value={s.tapSpeed} min={1} max={10} step={0.25} onInput={(v) => p.updateSettings({ tapSpeed: v })} format={(v) => v.toFixed(2)} />
          <Slider label={t('touchSpeed')} value={s.touchSpeed} min={1} max={10} step={0.25} onInput={(v) => p.updateSettings({ touchSpeed: v })} format={(v) => v.toFixed(2)} />
        </Popover>
      )}
    </>
  );
}

export function PlayButton({ store, small }: { store: Store; small?: boolean }) {
  const playing = store.playing.value;
  const starting = store.starting.value;
  if (starting) {
    return (
      <button class={'btn icon main' + (small ? ' sm' : '')} aria-label={t('loading')} disabled>
        <span class="mini-spin" />
      </button>
    );
  }
  return (
    <IconButton icon={playing ? 'pause' : 'play'} label={playing ? t('pause') : t('play')} kbd="Space" small={small} cls="main" onClick={() => void store.player.toggle()} />
  );
}

/** Minimal toggle between Autoplay and manual Play mode. */
export function PlayModeToggle({ store, onSwitch }: { store: Store; onSwitch?: (m: 'auto' | 'play') => void }) {
  const mode = store.playMode.value;
  const toggle = () => {
    const next = mode === 'play' ? 'auto' : 'play';
    if (onSwitch) onSwitch(next);
    else store.player.setPlayMode(next);
  };
  return (
    <button
      class={'mode-chip' + (mode === 'play' ? ' on' : '')}
      title={mode === 'play' ? t('playModeManual') : t('playModeAuto')}
      aria-pressed={mode === 'play'}
      onClick={toggle}
    >
      <i class="mode-dot" />
      <span>{mode === 'play' ? t('playModeManual') : t('playModeAuto')}</span>
    </button>
  );
}

/** The minimal transport used by player mode (overlay) and by the editor dock. */
export function Transport({
  store,
  onFullscreen,
  extra,
  difficulty = true,
  playToggle = false,
  onPlayMode,
}: {
  store: Store;
  onFullscreen?: () => void;
  extra?: preact.ComponentChildren;
  difficulty?: boolean;
  playToggle?: boolean;
  onPlayMode?: (m: 'auto' | 'play') => void;
}) {
  const rate = store.rate.value;
  return (
    <div class="transport">
      <PlayButton store={store} />
      <TimeText store={store} />
      <div class="grow" />
      {playToggle && <PlayModeToggle store={store} onSwitch={onPlayMode} />}
      <RateButton store={store} rate={rate} />
      <ExtButtons store={store} where="transport" />
      {extra}
      {difficulty && <DifficultyButton store={store} />}
      <SettingsButton store={store} />
      {onFullscreen && <IconButton icon={store.fullscreen.value ? 'unfull' : 'full'} label={store.fullscreen.value ? t('exitFullscreen') : t('fullscreen')} kbd="F" onClick={onFullscreen} />}
    </div>
  );
}

/** Minimal centered transport for the player page: only ±5s + play/pause in center, settings & fullscreen on right. */
function PlayerTransport({
  store,
  onFullscreen,
  playToggle = true,
}: {
  store: Store;
  onFullscreen?: () => void;
  playToggle?: boolean;
}) {
  const p = store.player;
  const playing = store.playing.value;
  const starting = store.starting.value;
  return (
    <div class="transport player-transport">
      <div class="pt-left">
        <DifficultyButton store={store} />
      </div>
      <div class="pt-center">
        <button
          class={'play-center' + (playing ? ' on' : '')}
          aria-label={starting ? t('loading') : playing ? t('pause') : t('play')}
          title={`${playing ? t('pause') : t('play')} (Space)`}
          disabled={starting}
          onClick={() => void p.toggle()}
        >
          {starting ? <span class="mini-spin dark" /> : <Icon name={playing ? 'pause' : 'play'} size={18} />}
        </button>
      </div>
      <div class="pt-right">
        <ExtButtons store={store} where="transport" />
        <SettingsButton store={store} small showPlayMode={playToggle} />
        {onFullscreen && <IconButton icon={store.fullscreen.value ? 'unfull' : 'full'} label={store.fullscreen.value ? t('exitFullscreen') : t('fullscreen')} kbd="F" small onClick={onFullscreen} />}
      </div>
    </div>
  );
}

/** Player mode: playfield with auto-hiding overlay controls, mobile gestures, and interactive manual play. */
export function PlayerMode({
  store,
  controls,
  controlsLayout = 'center',
  controlsStyle = 'docked',
  onFullscreen,
  playable = true,
  retryFrom,
  onPlayMode,
}: {
  store: Store;
  controls: 'auto' | 'always' | 'none';
  controlsLayout?: 'center' | 'compact';
  controlsStyle?: 'docked' | 'overlay';
  onFullscreen: () => void;
  playable?: boolean;
  retryFrom?: number;
  onPlayMode?: (m: 'auto' | 'play') => void;
}) {
  const [visible, setVisible] = useState(true);
  const [flash, setFlash] = useState<{ side: 'l' | 'r'; id: number } | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastTap = useRef<{ t: number; x: number }>({ t: 0, x: 0 });
  const pointers = useRef(new Map<number, { btn: number | null; sensor: string | null }>());
  const playing = store.playing.value;
  const fs = store.fullscreen.value;
  const fsRef = useRef(fs);
  fsRef.current = fs;
  const lastPtr = useRef({ x: -1, y: -1 });
  const leaveLock = useRef(0);
  const playMode = store.playMode.value;
  const manual = playMode === 'play';
  const results = store.results.value;
  const liveStats = store.liveStats.value;
  const p = store.player;

  const hideNow = () => {
    clearTimeout(timer.current);
    leaveLock.current = performance.now() + 500;
    if (!p.paused) setVisible(false);
  };
  const poke = (e?: PointerEvent) => {
    if (e && e.type === 'pointermove') {
      if (performance.now() < leaveLock.current) {
        lastPtr.current = { x: e.clientX, y: e.clientY };
        return;
      }
      if (Math.abs(e.clientX - lastPtr.current.x) < 2 && Math.abs(e.clientY - lastPtr.current.y) < 2) return;
      lastPtr.current = { x: e.clientX, y: e.clientY };
    }
    setVisible(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (!p.paused) setVisible(false);
    }, fsRef.current ? 900 : 1800);
  };
  useEffect(() => {
    if (!playing) {
      clearTimeout(timer.current);
      setVisible(true);
    } else poke();
    return () => clearTimeout(timer.current);
  }, [playing, fs]);

  // Keyboard gameplay input when in manual play mode
  useEffect(() => {
    if (!manual) return;
    const heldCodes = new Set<string>();
    const onDown = (e: KeyboardEvent) => {
      const target = (e.composedPath?.()[0] ?? e.target) as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const btn = KEY_TO_BUTTON[e.code];
      if (btn) {
        e.preventDefault();
        e.stopPropagation();
        heldCodes.add(e.code);
        p.pressKey(btn);
      } else if (e.code === 'KeyS') {
        e.preventDefault();
        e.stopPropagation();
        heldCodes.add(e.code);
        p.activateSensor('C');
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (!heldCodes.has(e.code)) return;
      heldCodes.delete(e.code);
      const btn = KEY_TO_BUTTON[e.code];
      if (btn) p.releaseKey(btn);
      else if (e.code === 'KeyS') {
        const active = new Set<string>();
        for (const v of pointers.current.values()) if (v.sensor) active.add(v.sensor);
        p.setActiveSensors(active);
      }
    };
    addEventListener('keydown', onDown, true);
    addEventListener('keyup', onUp, true);
    return () => {
      removeEventListener('keydown', onDown, true);
      removeEventListener('keyup', onUp, true);
      for (const code of heldCodes) {
        const btn = KEY_TO_BUTTON[code];
        if (btn) p.releaseKey(btn);
      }
      heldCodes.clear();
    };
  }, [manual, p]);

  const syncPointerSensors = () => {
    const active = new Set<string>();
    for (const v of pointers.current.values()) if (v.sensor) active.add(v.sensor);
    p.setActiveSensors(active);
  };

  const onManualPointer = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    const c = p.canvas;
    const v = p.view();
    const [ux, uy] = clientToStage(c, v, e.clientX, e.clientY);
    const btn = buttonAtStage(ux, uy);
    const sensor = sensorAtStage(ux, uy);
    pointers.current.set(e.pointerId, { btn, sensor });
    if (btn) p.pressKey(btn);
    syncPointerSensors();
    try {
      c.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const [mx, my] = clientToStage(c, p.view(), ev.clientX, ev.clientY);
      const ns = sensorAtStage(mx, my);
      const cur = pointers.current.get(e.pointerId);
      if (cur && cur.sensor !== ns) {
        cur.sensor = ns;
        syncPointerSensors();
      }
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      c.removeEventListener('pointermove', move);
      c.removeEventListener('pointerup', up);
      c.removeEventListener('pointercancel', up);
      const cur = pointers.current.get(e.pointerId);
      pointers.current.delete(e.pointerId);
      if (cur?.btn) p.releaseKey(cur.btn);
      syncPointerSensors();
    };
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
  };

  const onCanvasPointer = (e: PointerEvent) => {
    if (manual && playing) {
      onManualPointer(e);
      return;
    }
    if (e.button !== 0) return;
    const c = p.canvas;
    const r = c.getBoundingClientRect();
    if (e.pointerType === 'mouse') {
      void p.toggle();
      poke();
      return;
    }
    // touch: tap toggles the controls, double-tap at a side skips 5 s,
    // hold plays at 2× until released, a sideways drag scrubs
    const x0 = e.clientX;
    const y0 = e.clientY;
    const t0 = p.currentTime;
    const wasPlaying = !p.paused;
    const rate0 = p.playbackRate;
    let mode: 'tap' | 'hold' | 'scrub' = 'tap';
    const hold = setTimeout(() => {
      if (mode !== 'tap' || p.paused) return;
      mode = 'hold';
      p.playbackRate = Math.min(2, rate0 * 2);
      setHint(`${p.playbackRate}×`);
    }, 450);
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const dx = ev.clientX - x0;
      if (mode === 'tap' && Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(ev.clientY - y0)) {
        mode = 'scrub';
        clearTimeout(hold);
        if (wasPlaying) p.pause();
      }
      if (mode === 'scrub') {
        // one canvas width scrubs 30 s
        const span = Math.min(30, Math.max(5, p.duration - p.startTime));
        const to = Math.max(p.startTime, Math.min(p.duration, t0 + (dx / r.width) * span));
        p.seek(to);
        setHint(`${fmtTime(to)} (${dx >= 0 ? '+' : '−'}${Math.abs(to - t0).toFixed(1)}s)`);
      }
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      clearTimeout(hold);
      c.removeEventListener('pointermove', move);
      c.removeEventListener('pointerup', up);
      c.removeEventListener('pointercancel', up);
      if (mode === 'hold') {
        p.playbackRate = rate0;
        setHint(null);
        return;
      }
      if (mode === 'scrub') {
        setHint(null);
        if (wasPlaying) void p.play();
        poke();
        return;
      }
      const x = (x0 - r.left) / r.width;
      const now = performance.now();
      const dbl = now - lastTap.current.t < 300 && Math.abs(x - lastTap.current.x) < 0.15;
      lastTap.current = { t: now, x };
      if (dbl && (x < 0.35 || x > 0.65)) {
        const side = x < 0.5 ? 'l' : 'r';
        p.seek(p.currentTime + (side === 'l' ? -5 : 5));
        setFlash({ side, id: now });
        return;
      }
      if (visible && playing) setVisible(false);
      else poke();
    };
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
  };

  const retryPlay = () => {
    const startAt = retryFrom !== undefined ? Math.max(p.startTime, retryFrom - 2) : p.startTime;
    p.resetSession(retryFrom);
    p.seek(startAt);
    void p.play();
  };

  const show = (!fs && controls === 'always') || ((controls === 'auto' || fs) && (visible || !playing));
  const dockedBar = !fs && controlsStyle === 'docked' && controls !== 'none' && !results;
  const fsFloat = fs && controlsStyle === 'docked';
  const barContent = (
    <>
      <SeekBar store={store} showTimes={controlsLayout === 'center'} />
      {controlsLayout === 'center' ? (
        <PlayerTransport store={store} onFullscreen={onFullscreen} playToggle={playable} />
      ) : (
        <Transport store={store} onFullscreen={onFullscreen} playToggle={playable} onPlayMode={onPlayMode} />
      )}
    </>
  );
  return (
    <div class={'pm' + (dockedBar ? ' docked' : '') + (fs && !show && playing ? ' fs-idle' : '')} onPointerLeave={hideNow}>
    <Stage store={store} onCanvasPointer={onCanvasPointer} onMove={poke}>
      {manual && !results && (
        <div class="play-hud" onPointerDown={(e) => e.stopPropagation()}>
          <span class="play-ach mono">{(liveStats?.achievement ?? 0).toFixed(4)}%</span>
          {liveStats && (liveStats.fast > 0 || liveStats.late > 0) && (
            <span class="play-fl mono">
              <i class="fast">F {liveStats.fast}</i>
              <i class="late">L {liveStats.late}</i>
            </span>
          )}
          <button class="btn icon sm" title={t('retryPlay')} aria-label={t('retryPlay')} onClick={retryPlay}>
            <Icon name="rotate" size={14} />
          </button>
        </div>
      )}
      {manual && !playing && !results && store.ready.value && (
        <div class="play-hint">{t('playHintKeys')}</div>
      )}
      {controls !== 'none' && !playing && !results && store.ready.value && (
        <button class="bigplay" aria-label={t('play')} onClick={() => void p.play()}>
          <Icon name="play" />
        </button>
      )}
      {flash && (
        <div
          key={flash.id}
          class="toast"
          style={{ top: '50%', left: flash.side === 'l' ? '20%' : '80%', transform: 'translate(-50%,-50%)' }}
          onAnimationEnd={() => setTimeout(() => setFlash(null), 400)}
        >
          {flash.side === 'l' ? '−5s' : '+5s'}
        </div>
      )}
      {hint && (
        <div class="toast hint-toast" style={{ top: '14%', left: '50%', transform: 'translateX(-50%)', bottom: 'auto' }}>
          {hint}
        </div>
      )}
      {!dockedBar && controls !== 'none' && !results && (
        <div
          class={
            'overlay-bar' +
            (fsFloat ? ' fs-float' : controlsLayout === 'center' ? ' player-dock' : '') +
            (show ? '' : ' hide')
          }
          onPointerMove={poke}
          onPointerLeave={hideNow}
          onPointerDown={(e) => { e.stopPropagation(); poke(); }}
        >
          {barContent}
        </div>
      )}
      {results && (
        <ResultsOverlay
          store={store}
          stats={results}
          onRetry={retryPlay}
          onAuto={() => p.setPlayMode('auto')}
          onClose={() => p.clearResults()}
        />
      )}
    </Stage>
    {dockedBar && (
      <div class="pm-dock-wrap" onPointerDown={(e) => e.stopPropagation()}>
        <div class="overlay-bar pm-dock">{barContent}</div>
      </div>
    )}
    </div>
  );
}
