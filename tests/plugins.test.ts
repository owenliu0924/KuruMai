import { describe, expect, it, vi } from 'vitest';
import { createExtensions, installPlugin, runShortcut } from '../src/ext/plugins';
import type { Player } from '../src/player/player';

const key = (k: string, o: Partial<KeyboardEvent> = {}) =>
  ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, preventDefault: vi.fn(), ...o }) as unknown as KeyboardEvent;

function host() {
  const ext = createExtensions();
  const player = { overlays: new Set(), invalidate: vi.fn() } as unknown as Player;
  const element = new EventTarget() as unknown as HTMLElement;
  return { ext, player, element, notify: vi.fn() };
}

describe('plugins', () => {
  it('adds and removes buttons, sections, shortcuts and overlays', () => {
    const h = host();
    const off = installPlugin(
      {
        name: 't',
        setup(api) {
          api.addButton({ id: 'b', label: 'B', onClick() {} });
          api.addSettings({ id: 's', title: 'S', render() {} });
          api.addShortcut({ key: 'k', run() {} });
          api.addOverlay(() => {});
        },
      },
      h,
    );
    expect(h.ext.buttons.value).toHaveLength(1);
    expect(h.ext.sections.value).toHaveLength(1);
    expect(h.ext.shortcuts).toHaveLength(1);
    expect(h.player.overlays.size).toBe(1);
    off();
    expect(h.ext.buttons.value).toHaveLength(0);
    expect(h.ext.sections.value).toHaveLength(0);
    expect(h.ext.shortcuts).toHaveLength(0);
    expect(h.player.overlays.size).toBe(0);
  });

  it('keeps going when a plugin throws', () => {
    const h = host();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      installPlugin({ name: 'bad', setup() { throw new Error('x'); } }, h),
    ).not.toThrow();
    err.mockRestore();
  });

  it('matches shortcuts by key, modifiers and mode', () => {
    const h = host();
    const run = vi.fn();
    h.ext.shortcuts.push({ key: 'k', ctrl: true, modes: ['editor'], run });
    expect(runShortcut(h.ext, key('k'), 'editor')).toBe(false);
    expect(runShortcut(h.ext, key('K', { ctrlKey: true }), 'player')).toBe(false);
    const e = key('K', { ctrlKey: true });
    expect(runShortcut(h.ext, e, 'editor')).toBe(true);
    expect(run).toHaveBeenCalledOnce();
    expect(e.preventDefault).toHaveBeenCalled();
  });
});
