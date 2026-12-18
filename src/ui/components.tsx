import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon } from './icons';

const reduceMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Plays the exit animation (class `out`) before calling `onClose`. */
export function useExit(onClose: () => void, ms = 140): [boolean, () => void] {
  const [out, setOut] = useState(false);
  const done = useRef(false);
  const close = () => {
    if (done.current) return;
    done.current = true;
    if (reduceMotion()) return onClose();
    setOut(true);
    setTimeout(onClose, ms);
  };
  return [out, close];
}

/** Floating panel anchored to an element, kept inside the component. */
export function Popover(props: {
  anchor: HTMLElement | null;
  onClose: () => void;
  placement?: 'top' | 'bottom';
  align?: 'start' | 'end' | 'center';
  children: ComponentChildren;
  class?: string;
  width?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; up: boolean } | null>(null);
  const [out, close] = useExit(props.onClose, 110);
  useLayoutEffect(() => {
    const el = ref.current;
    const a = props.anchor;
    if (!el || !a) return;
    const host = el.closest('.root') as HTMLElement | null;
    const rr = host?.getBoundingClientRect() ?? { left: 0, top: 0, right: innerWidth, bottom: innerHeight, width: innerWidth, height: innerHeight };
    const ar = a.getBoundingClientRect();
    const maxH = Math.max(160, Math.min(520, rr.height - 24));
    el.style.maxHeight = maxH + 'px';
    const w = el.offsetWidth;
    const h = Math.min(el.offsetHeight, maxH);
    let left = props.align === 'end' ? ar.right - w : props.align === 'center' ? ar.left + ar.width / 2 - w / 2 : ar.left;
    left = Math.max(rr.left + 8, Math.min(rr.left + rr.width - w - 8, left));
    const above = ar.top - h - 8;
    const below = ar.bottom + 8;
    let top =
      props.placement === 'bottom'
        ? below + h > rr.top + rr.height - 8 && above >= rr.top + 8
          ? above
          : below
        : above < rr.top + 8
          ? below
          : above;
    top = Math.max(rr.top + 8, Math.min(rr.top + rr.height - h - 8, top));
    setPos({ left, top, up: top < ar.top });
  }, [props.anchor]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), close());
    addEventListener('keydown', k, true);
    return () => removeEventListener('keydown', k, true);
  }, []);
  return (
    <>
      <div class="scrim" onPointerDown={(e) => (e.stopPropagation(), close())} />
      <div
        ref={ref}
        class={'pop ' + (pos?.up ? 'up ' : 'down ') + (out ? 'out ' : '') + (props.class ?? '')}
        style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, width: props.width }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {props.children}
      </div>
    </>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  return <button class={'switch' + (on ? ' on' : '')} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />;
}

export function Slider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onInput: (v: number) => void;
  format?: (v: number) => string;
}) {
  return (
    <div class="setting">
      <label>{props.label}</label>
      <input
        class="range"
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        aria-label={props.label}
        onInput={(e) => props.onInput(+(e.currentTarget as HTMLInputElement).value)}
      />
      <span class="val">{props.format ? props.format(props.value) : props.value}</span>
    </div>
  );
}

export function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div class="setting">
      <label>{label}</label>
      <Switch on={on} onChange={onChange} label={label} />
    </div>
  );
}

export function IconButton(props: {
  icon: string;
  label: string;
  onClick?: (e: MouseEvent) => void;
  small?: boolean;
  on?: boolean;
  disabled?: boolean;
  btnRef?: (el: HTMLButtonElement | null) => void;
  kbd?: string;
  cls?: string;
  /** marks the button for the guided tour */
  tour?: string;
}) {
  return (
    <button
      ref={props.btnRef}
      data-tour={props.tour}
      class={'btn icon' + (props.small ? ' sm' : '') + (props.on ? ' on' : '') + (props.cls ? ' ' + props.cls : '')}
      title={props.kbd ? `${props.label} (${props.kbd})` : props.label}
      aria-label={props.label}
      aria-pressed={props.on === undefined ? undefined : props.on}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <Icon name={props.icon} />
    </button>
  );
}

export function Sheet({ onClose: done, children, title }: { onClose: () => void; children: ComponentChildren; title?: string }) {
  const [out, onClose] = useExit(done, 180);
  const drag = useRef<{ y0: number; dy: number } | null>(null);
  const el = useRef<HTMLDivElement>(null);
  // drag the grab handle down to dismiss
  const onGrab = (e: PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { y0: e.clientY, dy: 0 };
  };
  const onGrabMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || !el.current) return;
    d.dy = Math.max(0, e.clientY - d.y0);
    el.current.style.transform = `translateY(${d.dy}px)`;
    el.current.style.transition = 'none';
  };
  const onGrabUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!el.current || !d) return;
    el.current.style.transition = '';
    el.current.style.transform = '';
    if (d.dy > 80) onClose();
  };
  return (
    <>
      <div class={'sheet-scrim' + (out ? ' out' : '')} onClick={onClose} />
      <div class={'sheet' + (out ? ' out' : '')} role="dialog" aria-label={title} ref={el}>
        <div class="grab-zone" onPointerDown={onGrab} onPointerMove={onGrabMove} onPointerUp={onGrabUp} onPointerCancel={onGrabUp}>
          <div class="grab" />
        </div>
        {title && (
          <div class="row" style={{ padding: '0 12px 6px' }}>
            <strong class="grow">{title}</strong>
            <IconButton icon="x" label="Close" small onClick={onClose} />
          </div>
        )}
        <div style={{ overflow: 'auto', padding: '0 8px 12px' }}>{children}</div>
      </div>
    </>
  );
}

export function Dialog({ onClose: done, children, title, width }: { onClose: () => void; children: ComponentChildren; title: string; width?: number }) {
  const [out, onClose] = useExit(done, 140);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), onClose());
    addEventListener('keydown', k, true);
    return () => removeEventListener('keydown', k, true);
  }, []);
  return (
    <>
      <div class={'sheet-scrim' + (out ? ' out' : '')} onClick={onClose} />
      <div class={'dialog' + (out ? ' out' : '')} role="dialog" aria-modal="true" aria-label={title} style={width ? { width: `min(${width}px, calc(100% - 32px))` } : undefined}>
        <div class="row" style={{ marginBottom: 8 }}>
          <h2 class="grow" style={{ margin: 0 }}>
            {title}
          </h2>
          <IconButton icon="x" label="Close" small onClick={onClose} />
        </div>
        {children}
      </div>
    </>
  );
}
