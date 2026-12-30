// @vitest-environment happy-dom
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
import { compileChart } from '../src/core/compile';
import { parseChart } from '../src/core/simai/parse';
import { Editor } from '../src/editor/editor';
import { Timeline } from '../src/ui/editor/Timeline';
import type { Store } from '../src/ui/store';

afterEach(() => vi.unstubAllGlobals());

it.each([false, true])('drags a slide launch through zero and undoes it (vertical=%s)', async vertical => {
  const text = '(120){4}1-5[4:1],,,E';
  const player = Object.assign(new EventTarget(), {
    compiled: compileChart(parseChart(text).chart), paused: true, displayTime: 0, currentTime: 0,
  });
  const editor = new Editor({
    timing: () => player.compiled.timing,
    apply: chart => { player.compiled = compileChart(chart); },
  }, text);
  let resize!: () => void;
  vi.stubGlobal('ResizeObserver', class {
    constructor(fn: () => void) { resize = fn; }
    observe() {}
    disconnect() {}
  });
  const host = document.createElement('div');
  await act(() => render(h(Timeline, {
    editor, store: { player } as unknown as Store, touchSensor: { current: 'C' }, vertical,
  }), host));
  const canvas = host.querySelector('canvas')!;
  const ctx = new Proxy({ measureText: () => ({ width: 90 }) }, {
    get: (o, k) => Reflect.get(o, k) ?? (() => {}),
  });
  Object.defineProperties(canvas, {
    clientWidth: { value: vertical ? 320 : 830 },
    clientHeight: { value: vertical ? 830 : 320 },
    getContext: { value: () => ctx },
    setPointerCapture: { value: () => {} },
    getBoundingClientRect: { value: () => ({ left: 0, top: 0, bottom: 830 }) },
  });
  resize();
  // The playhead is 25% into the 800px time area, with 180px per second.
  const pointer = (type: string, time: number) => {
    const x = 230 + 180 * time;
    canvas.dispatchEvent(new PointerEvent(type, {
      pointerId: 1, pointerType: 'mouse', clientX: vertical ? 263 : x, clientY: vertical ? 830 - x : 39,
    }));
  };
  const drag = (from: number, to: number, end = 'pointerup') => {
    pointer('pointerdown', from);
    pointer('pointermove', to);
    pointer(end, to);
  };
  const slide = () => player.compiled.notes.find(n => n.type === 'slide');
  drag(0.5, -0.2);
  expect(slide()).toMatchObject({ time: 0, start: 0, dur: 0.5 });
  drag(0, 0.74);
  expect(slide()).toMatchObject({ time: 0, start: 0.75, dur: 0.5 });
  drag(0.75, 1, 'pointercancel');
  expect(slide()?.start).toBe(0.75);
  drag(1.25, 1.5);
  expect(slide()).toMatchObject({ start: 0.75, dur: 0.75 });
  const reloaded = compileChart(parseChart(editor.text).chart);
  expect(reloaded.notes.find(n => n.type === 'slide')).toMatchObject({ start: 0.75, dur: 0.75 });
  editor.undo();
  editor.undo();
  expect(slide()).toMatchObject({ start: 0, dur: 0.5 });
  render(null, host);
});
