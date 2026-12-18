import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../icons';

/** One choice on the ring menu. */
export interface MarkItem {
  id: string;
  icon: string;
  label: string;
  /** shown as switched on (a flag that is set) */
  on?: boolean;
  danger?: boolean;
  disabled?: boolean;
  run: () => void;
}

/** Where to open the menu (client coordinates) and for which pointer. */
export interface MarkRequest {
  x: number;
  y: number;
  items: MarkItem[];
  /** the pointer that opened it by a long press; the menu follows it until it lifts */
  pointerId?: number;
  title?: string;
}

/** outer and inner radius of the ring, and the radius the icons sit on */
const R_OUT = 104;
const R_IN = 36;
const R_ICON = (R_OUT + R_IN) / 2 + 2;
const DEAD = 22;
/** a mouse has to be held a little longer than a finger, so a slow click stays a click */
const MOUSE_MS = 460;

/** SVG path of one ring wedge between angles a0 and a1 (radians), with a small gap on each side. */
function wedge(a0: number, a1: number): string {
  const g = 0.018;
  const gi = (g * R_OUT) / R_IN;
  const pt = (r: number, a: number) => `${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${pt(R_OUT, a0 + g)}A${R_OUT} ${R_OUT} 0 ${large} 1 ${pt(R_OUT, a1 - g)}L${pt(R_IN, a1 - gi)}A${R_IN} ${R_IN} 0 ${large} 0 ${pt(R_IN, a0 + gi)}Z`;
}

/**
 * Starts watching a press for a long hold: calls `onLong` when the pointer stays within `tol` px for
 * `ms`. Moving further, lifting or cancelling first ends the watch. Returns a function that ends it.
 */
export function watchLongPress(e: PointerEvent, onLong: () => void, ms?: number, tol?: number): () => void {
  const mouse = e.pointerType === 'mouse';
  ms ??= mouse ? MOUSE_MS : 380;
  tol ??= mouse ? 5 : 9;
  if (mouse && e.button !== 0) return () => {};
  const id = e.pointerId;
  const x0 = e.clientX;
  const y0 = e.clientY;
  let timer = 0;
  const stop = () => {
    clearTimeout(timer);
    removeEventListener('pointermove', move, true);
    removeEventListener('pointerup', stop, true);
    removeEventListener('pointercancel', stop, true);
  };
  const move = (ev: PointerEvent) => {
    if (ev.pointerId === id && Math.hypot(ev.clientX - x0, ev.clientY - y0) > tol) stop();
  };
  addEventListener('pointermove', move, true);
  addEventListener('pointerup', stop, true);
  addEventListener('pointercancel', stop, true);
  timer = window.setTimeout(() => {
    stop();
    try {
      navigator.vibrate?.(12);
    } catch {
      /* not allowed here */
    }
    onLong();
  }, ms);
  return stop;
}

/**
 * A ring of up to 8 choices around the finger (a marking menu). Opened by a long press, it follows the
 * same finger: slide toward a choice and lift to apply it. Lifting near the centre keeps it open so the
 * choices can be tapped instead. A tap outside or Escape closes it.
 */
export function MarkingMenu({ req, onClose }: { req: MarkRequest; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [origin, setOrigin] = useState<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const [hot, setHot] = useState<number>(-1);
  const [sticky, setSticky] = useState(req.pointerId === undefined);
  const items = req.items.slice(0, 8);
  const n = items.length;
  const angleOf = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / n;

  // keep the whole ring on screen: shift its centre, measured against the positioned parent
  useLayoutEffect(() => {
    const r = (ref.current?.offsetParent as HTMLElement | null)?.getBoundingClientRect();
    const left = r?.left || 0;
    const top = r?.top || 0;
    const width = r?.width || innerWidth;
    const height = r?.height || innerHeight;
    const m = R_OUT + 10;
    const lx = Math.max(m, Math.min(width - m, req.x - left));
    const ly = Math.max(m + 40, Math.min(height - m, req.y - top));
    setOrigin({ x: lx, y: ly, cx: lx + left, cy: ly + top });
  }, [req]);

  const pickAt = (x: number, y: number) => {
    if (!origin) return -1;
    const dx = x - origin.cx;
    const dy = y - origin.cy;
    if (Math.hypot(dx, dy) < DEAD) return -1;
    const a = Math.atan2(dy, dx);
    let best = -1;
    let bd = Infinity;
    items.forEach((it, i) => {
      if (it.disabled) return;
      let d = Math.abs(a - angleOf(i));
      d = Math.min(d, 2 * Math.PI - d);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return bd <= Math.PI / Math.max(1, n) + 0.01 ? best : -1;
  };

  const choose = (i: number) => {
    const it = items[i];
    if (!it || it.disabled) return;
    onClose();
    it.run();
  };

  useEffect(() => {
    if (sticky || req.pointerId === undefined || !origin) return;
    const id = req.pointerId;
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      e.preventDefault();
      setHot(pickAt(e.clientX, e.clientY));
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      // the press's own handlers still need the release (they drop it, since the press became this menu)
      e.preventDefault();
      const i = e.type === 'pointerup' ? pickAt(e.clientX, e.clientY) : -1;
      if (i >= 0) choose(i);
      else {
        setHot(-1);
        setSticky(true);
      }
    };
    addEventListener('pointermove', move, true);
    addEventListener('pointerup', up, true);
    addEventListener('pointercancel', up, true);
    return () => {
      removeEventListener('pointermove', move, true);
      removeEventListener('pointerup', up, true);
      removeEventListener('pointercancel', up, true);
    };
  }, [sticky, origin]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    addEventListener('keydown', k, true);
    return () => removeEventListener('keydown', k, true);
  }, []);

  const label = hot >= 0 ? items[hot].label : req.title ?? '';
  const step = (2 * Math.PI) / Math.max(1, n);
  return (
    <>
      {sticky && <div class="scrim" onPointerDown={(e) => (e.stopPropagation(), onClose())} />}
      <div ref={ref} class={'mark-menu' + (sticky ? ' sticky' : '')} style={{ left: origin?.x ?? -9999, top: origin?.y ?? -9999 }} role="menu" aria-label={req.title}>
        <svg class="mark-ring" width={R_OUT * 2} height={R_OUT * 2} viewBox={`${-R_OUT} ${-R_OUT} ${R_OUT * 2} ${R_OUT * 2}`}>
          {items.map((it, i) => {
            const a = angleOf(i);
            return (
              <path
                key={it.id}
                d={wedge(a - step / 2, a + step / 2)}
                role="menuitem"
                aria-label={it.label}
                aria-disabled={it.disabled}
                tabIndex={it.disabled ? -1 : 0}
                class={'mark-seg' + (i === hot ? ' hot' : '') + (it.on ? ' on' : '') + (it.danger ? ' danger' : '') + (it.disabled ? ' off' : '')}
                onPointerDown={(e) => e.stopPropagation()}
                onPointerEnter={() => sticky && !it.disabled && setHot(i)}
                onPointerLeave={() => sticky && setHot((h) => (h === i ? -1 : h))}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), choose(i))}
                onClick={() => choose(i)}
              />
            );
          })}
          <circle class="mark-hub" r={R_IN - 7} />
        </svg>
        {items.map((it, i) => {
          const a = angleOf(i);
          return (
            <span
              key={it.id}
              class={'mark-ico' + (i === hot ? ' hot' : '') + (it.on ? ' on' : '') + (it.disabled ? ' off' : '')}
              style={{ transform: `translate(${Math.cos(a) * R_ICON}px, ${Math.sin(a) * R_ICON}px)` }}
            >
              <Icon name={it.icon} size={22} />
              {it.on && <i class="mark-on" />}
            </span>
          );
        })}
        {label && <div class="mark-label">{label}</div>}
      </div>
    </>
  );
}
