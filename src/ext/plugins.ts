import { signal } from '@preact/signals';
import type { FrameView, Player } from '../player/player';

/**
 * Extension points of `<mai-chart>`. A plugin is an object with a `setup(api)` function; everything it
 * adds through the api is removed again when the returned cleanup runs or the plugin is removed.
 *
 * ```js
 * el.use({
 *   name: 'bookmark',
 *   setup(api) {
 *     api.addButton({ id: 'mark', label: 'Bookmark', icon: 'M6 4h12v16l-6-4-6 4z', onClick: () => api.notify('Marked') });
 *     api.addShortcut({ key: 'b', ctrl: true, description: 'Bookmark', run: () => api.notify('Marked') });
 *   },
 * });
 * ```
 */
export interface KuruMaiPlugin {
  name: string;
  setup(api: PluginAPI): void | (() => void);
}

/** @deprecated Use KuruMaiPlugin */
export type MaiCanvasPlugin = KuruMaiPlugin;

export interface ToolbarButton {
  id: string;
  label: string;
  /** icon name from KuruMai's set, or a 24×24 SVG path ("M…") */
  icon?: string;
  /** 'transport' (player bar, default) or 'editor' (editor top bar) */
  where?: 'transport' | 'editor';
  onClick(e: MouseEvent): void;
}

export interface SettingsSection {
  id: string;
  title: string;
  /** fill `container` with your own DOM; return a cleanup if needed */
  render(container: HTMLElement): void | (() => void);
}

export interface Shortcut {
  /** KeyboardEvent.key, compared case-insensitively for letters */
  key: string;
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
  description?: string;
  /** modes it works in; all modes by default */
  modes?: ('player' | 'editor' | 'studio')[];
  run(e: KeyboardEvent): void;
}

export type OverlayDraw = (ctx: CanvasRenderingContext2D, view: FrameView) => void;

export interface PluginAPI {
  /** the `<mai-chart>` element */
  readonly element: HTMLElement;
  readonly player: Player;
  /** listen to an element event ('load', 'play', 'timeupdate', 'change', 'judge', …) */
  on(type: string, fn: (e: CustomEvent) => void): () => void;
  addButton(b: ToolbarButton): () => void;
  addSettings(s: SettingsSection): () => void;
  addShortcut(s: Shortcut): () => void;
  /** draw on top of the playfield every frame, in canvas pixels */
  addOverlay(draw: OverlayDraw): () => void;
  notify(text: string, error?: boolean): void;
}

/** What the UI reads to show plugin buttons and settings. */
export function createExtensions() {
  return {
    buttons: signal<ToolbarButton[]>([]),
    sections: signal<SettingsSection[]>([]),
    shortcuts: [] as Shortcut[],
  };
}
export type Extensions = ReturnType<typeof createExtensions>;

/** Runs the first plugin shortcut that matches, returns whether one did. */
export function runShortcut(ext: Extensions, e: KeyboardEvent, mode: 'player' | 'editor' | 'studio'): boolean {
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  for (const s of ext.shortcuts) {
    const want = s.key.length === 1 ? s.key.toLowerCase() : s.key;
    if (want !== k || !!s.ctrl !== (e.ctrlKey || e.metaKey) || !!s.alt !== e.altKey) continue;
    if (s.shift !== undefined && s.shift !== e.shiftKey) continue;
    if (s.modes && !s.modes.includes(mode)) continue;
    e.preventDefault();
    try {
      s.run(e);
    } catch (err) {
      console.error('[KuruMai] shortcut failed', err);
    }
    return true;
  }
  return false;
}

/** Installs a plugin on one element; the returned function removes everything it added. */
export function installPlugin(
  plugin: MaiCanvasPlugin,
  host: { element: HTMLElement; player: Player; ext: Extensions; notify: (text: string, error?: boolean) => void },
): () => void {
  const undo: (() => void)[] = [];
  const track = (f: () => void) => {
    let done = false;
    const once = () => {
      if (done) return;
      done = true;
      f();
    };
    undo.push(once);
    return once;
  };
  const { ext, player, element } = host;
  const api: PluginAPI = {
    element,
    player,
    on(type, fn) {
      const l = (e: Event) => fn(e as CustomEvent);
      element.addEventListener(type, l);
      return track(() => element.removeEventListener(type, l));
    },
    addButton(b) {
      ext.buttons.value = [...ext.buttons.value.filter((x) => x.id !== b.id), b];
      return track(() => (ext.buttons.value = ext.buttons.value.filter((x) => x !== b)));
    },
    addSettings(s) {
      ext.sections.value = [...ext.sections.value.filter((x) => x.id !== s.id), s];
      return track(() => (ext.sections.value = ext.sections.value.filter((x) => x !== s)));
    },
    addShortcut(s) {
      ext.shortcuts.push(s);
      return track(() => {
        const i = ext.shortcuts.indexOf(s);
        if (i >= 0) ext.shortcuts.splice(i, 1);
      });
    },
    addOverlay(draw) {
      player.overlays.add(draw);
      player.invalidate();
      return track(() => {
        player.overlays.delete(draw);
        player.invalidate();
      });
    },
    notify: host.notify,
  };
  try {
    const cleanup = plugin.setup(api);
    if (typeof cleanup === 'function') undo.push(cleanup);
  } catch (e) {
    console.error(`[KuruMai] plugin "${plugin.name}" failed to start`, e);
  }
  return () => {
    for (const f of undo.splice(0).reverse()) {
      try {
        f();
      } catch (e) {
        console.error(`[KuruMai] plugin "${plugin.name}" cleanup failed`, e);
      }
    }
  };
}
