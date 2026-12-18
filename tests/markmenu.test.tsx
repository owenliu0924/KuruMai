// @vitest-environment happy-dom
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { MarkingMenu, watchLongPress, type MarkItem } from '../src/ui/editor/MarkingMenu';

const items = (log: string[]): MarkItem[] =>
  ['a', 'b', 'c', 'd'].map((id) => ({ id, icon: 'tap', label: id, run: () => log.push(id) }));

const ptr = (type: string, x: number, y: number, pointerId = 7) => {
  const e = new Event(type, { bubbles: true, cancelable: true }) as Event & Record<string, unknown>;
  Object.assign(e, { clientX: x, clientY: y, pointerId, pointerType: 'touch' });
  return e;
};

describe('ring menu', () => {
  it('applies the choice the finger slides to and lifts on', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const log: string[] = [];
    let closed = false;
    await act(() => render(h(MarkingMenu, { req: { x: 200, y: 200, pointerId: 7, items: items(log) }, onClose: () => (closed = true) }), host));
    // the ring opens centred on the press (200, 200), well inside the window
    const cx = 200;
    const cy = 200;
    // items are laid out clockwise from the top: a = up, b = right, c = down, d = left
    await act(() => void dispatchEvent(ptr('pointermove', cx + 60, cy + 2)));
    expect(host.querySelector('.mark-seg.hot')?.getAttribute('aria-label')).toBe('b');
    await act(() => void dispatchEvent(ptr('pointerup', cx + 60, cy + 2)));
    expect(log).toEqual(['b']);
    expect(closed).toBe(true);
  });

  it('stays open for tapping when lifted at the centre', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const log: string[] = [];
    await act(() => render(h(MarkingMenu, { req: { x: 200, y: 200, pointerId: 3, items: items(log) }, onClose: () => {} }), host));
    await act(() => void dispatchEvent(ptr('pointerup', 204, 200, 3)));
    expect(log).toEqual([]);
    expect(host.querySelector('.mark-menu.sticky')).not.toBeNull();
    await act(() => void host.querySelectorAll('.mark-seg')[2].dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(log).toEqual(['c']);
  });

  it('long press fires only when the finger stays still', () => {
    vi.useFakeTimers();
    const fired: number[] = [];
    watchLongPress(ptr('pointerdown', 10, 10) as unknown as PointerEvent, () => fired.push(1));
    vi.advanceTimersByTime(500);
    watchLongPress(ptr('pointerdown', 10, 10) as unknown as PointerEvent, () => fired.push(2));
    dispatchEvent(ptr('pointermove', 40, 10));
    vi.advanceTimersByTime(500);
    watchLongPress(ptr('pointerdown', 10, 10) as unknown as PointerEvent, () => fired.push(3));
    dispatchEvent(ptr('pointerup', 10, 10));
    vi.advanceTimersByTime(500);
    expect(fired).toEqual([1]);
    vi.useRealTimers();
  });
});
