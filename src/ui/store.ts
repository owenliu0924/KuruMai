import { batch, signal } from '@preact/signals';
import { createExtensions } from '../ext/plugins';
import type { PlayMode, PlayStats } from '../play/judge';
import type { Player, PlayerSettings } from '../player/player';
import { noteSkinBase } from './icons';
import { readPref, writePref } from './prefs';

/** Reactive view of a Player for the UI. */
export function createStore(player: Player) {
  const s = {
    player,
    ready: signal(false),
    playing: signal(false),
    starting: signal(false),
    time: signal(player.currentTime),
    start: signal(player.startTime),
    duration: signal(player.duration),
    rate: signal(player.playbackRate),
    difficulty: signal(player.difficulty),
    settings: signal<PlayerSettings>(player.settings),
    /** bumps whenever the chart, metadata or media change */
    version: signal(0),
    loading: signal(false),
    toast: signal<{ text: string; error?: boolean; id: number } | null>(null),
    fullscreen: signal(false),
    /** why the playfield could not get ready (skin or fonts failed), or null */
    failed: signal<string | null>(null),
    /** buttons, settings sections and shortcuts added by plugins */
    ext: createExtensions(),
    online: signal(typeof navigator === 'undefined' ? true : navigator.onLine !== false),
    /** skin loading progress for the loading overlay */
    progress: signal({ done: 0, total: 0, key: '', startedAt: 0 }),
    /** something that went wrong while drawing or in the page, shown on the stage (null when fine) */
    problem: signal<string | null>(null),
    /** 'auto' (autoplay) or 'play' (interactive manual play) */
    playMode: signal<PlayMode>(player.playMode),
    /** final play results when a manual play finishes */
    results: signal<PlayStats | null>(player.results),
    /** live stats while playing manually */
    liveStats: signal<PlayStats | null>(null),
    /** 'solid' (crisp dark matte) or 'glass' (frosted dark glass over blurred song background) */
    uiStyle: signal<'solid' | 'glass'>(readPref('ui-style') === 'glass' ? 'glass' : 'solid'),
    setUiStyle(style: 'solid' | 'glass') {
      s.uiStyle.value = style;
      writePref('ui-style', style);
    },
  };
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  const sync = () =>
    batch(() => {
      s.playing.value = !player.paused;
      s.start.value = player.startTime;
      s.duration.value = player.duration;
      s.rate.value = player.playbackRate;
      s.difficulty.value = player.difficulty;
      s.settings.value = player.settings;
      s.playMode.value = player.playMode;
      s.results.value = player.results;
      s.liveStats.value = player.playMode === 'play' && player.session ? player.session.stats() : null;
    });
  player.addEventListener('ready', () => batch(() => ((s.ready.value = true), (s.failed.value = null))));
  player.addEventListener('starting', (e) => (s.starting.value = !!(e as CustomEvent).detail?.starting));
  player.addEventListener('retry', () => (s.failed.value = null));
  player.addEventListener('loadprogress', (e) => (s.progress.value = (e as CustomEvent).detail));
  player.addEventListener('drawerror', (e) => (s.problem.value = String((e as CustomEvent).detail?.message ?? 'Draw error')));
  if (typeof window !== 'undefined') {
    // without devtools (phones, embedded frames) the stage is the only place a crash can show
    window.addEventListener('error', (e) => {
      if (!s.ready.value && e.message) s.problem.value = e.message;
    });
    window.addEventListener('unhandledrejection', (e) => {
      if (!s.ready.value) s.problem.value = String((e.reason as Error)?.message ?? e.reason);
    });
  }
  player.addEventListener('frame', (e) => (s.time.value = (e as CustomEvent).detail.time));
  player.addEventListener('seek', (e) => (s.time.value = (e as CustomEvent).detail.time));
  player.addEventListener('judge', (e) => {
    const st = (e as CustomEvent).detail?.stats as PlayStats | undefined;
    if (st) s.liveStats.value = st;
  });
  player.addEventListener('results', (e) => {
    s.results.value = (e as CustomEvent).detail as PlayStats;
  });
  for (const ev of ['play', 'pause', 'ended', 'load']) player.addEventListener(ev, sync);
  player.addEventListener('change', () => {
    sync();
    s.version.value++;
  });
  player.addEventListener('load', () => s.version.value++);
  player.addEventListener('error', (e) => {
    const err = (e as CustomEvent).detail?.error;
    const msg = String(err?.message ?? err ?? 'Error');
    if (!player.isReady) s.failed.value = msg;
    else notify(msg, true);
  });
  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => {
      s.online.value = true;
      // a load that failed while offline gets a second try by itself
      if (s.failed.value) void player.retry();
    });
    window.addEventListener('offline', () => (s.online.value = false));
  }
  function notify(text: string, error = false) {
    clearTimeout(toastTimer);
    s.toast.value = { text, error, id: Date.now() };
    toastTimer = setTimeout(() => (s.toast.value = null), error ? 5000 : 2200);
  }
  const skinBase = () => {
    const b = player.assetsBase.endsWith('/') ? player.assetsBase : player.assetsBase + '/';
    noteSkinBase.value = b + (player.settings.skin === 'deluxe' ? 'skin-deluxe/' : 'skin/');
  };
  skinBase();
  player.addEventListener('change', skinBase);
  sync();
  return { ...s, notify, sync };
}

export type Store = ReturnType<typeof createStore>;

export function fmtTime(t: number, withMs = false): string {
  const neg = t < 0;
  const a = Math.abs(t);
  const m = Math.floor(a / 60);
  const sec = a - m * 60;
  const ss = withMs ? sec.toFixed(2).padStart(5, '0') : String(Math.floor(sec)).padStart(2, '0');
  return `${neg ? '-' : ''}${m}:${ss}`;
}
