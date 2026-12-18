import type { SVGAttributes } from 'preact';
import { signal } from '@preact/signals';

/** 1.5 px stroke icons on a 24 grid. */
const P: Record<string, string> = {
  play: 'M7 5.5v13l11-6.5z',
  testplay: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM10.2 8.8v6.4l5.3-3.2z',
  pause: 'M8 5v14M16 5v14',
  stop: 'M6.5 6.5h11v11h-11z',
  back: 'M11 7l-5 5 5 5M18 7l-5 5 5 5',
  fwd: 'M13 7l5 5-5 5M6 7l5 5-5 5',
  prev: 'M7 6v12M18 6l-8 6 8 6z',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
  full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  unfull: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
  down: 'M6 9l6 6 6-6',
  up: 'M6 15l6-6 6 6',
  right: 'M9 6l6 6-6 6',
  left: 'M15 6l-6 6 6 6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  x: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  vol: 'M4 9.5h3.5L12 6v12l-4.5-3.5H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11',
  mute: 'M4 9.5h3.5L12 6v12l-4.5-3.5H4zM16 10l4 4M20 10l-4 4',
  upload: 'M12 16V4M7 9l5-5 5 5M5 20h14',
  download: 'M12 4v12M7 11l5 5 5-5M5 20h14',
  folder: 'M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z',
  file: 'M7 3.5h7l4 4v13H7zM14 3.5v4h4',
  trash: 'M5 7h14M10 11v6M14 11v6M6.5 7l1 13h9l1-13M9.5 7V4.5h5V7',
  undo: 'M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  redo: 'M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13',
  copy: 'M8.5 8.5h11v11h-11zM15.5 8.5v-4h-11v11h4',
  paste: 'M9 4.5h6v3H9zM15 5.5h3v15H6v-15h3',
  cut: 'M6.5 8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM6.5 20.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM8.5 7.5L19 17M8.5 16.5L19 7',
  record: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z',
  film: 'M4 5h16v14H4zM8 5v14M16 5v14M4 9.5h4M4 14.5h4M16 9.5h4M16 14.5h4',
  code: 'M9 7l-5 5 5 5M15 7l5 5-5 5',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM20 20l-4.8-4.8',
  menu: 'M4 7h16M4 12h16M4 17h16',
  sidebar: 'M4 5h16v14H4zM9.5 5v14',
  music: 'M9 18V6l11-2v12M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9M13 5v4M7 15v4',
  edit: 'M15 5l4 4L8.5 19.5H4.5v-4zM13 7l4 4',
  cursor: 'M6 4l12 7.5-5.5 1.5L10 19z',
  tap: 'M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9z',
  hold: 'M8 7.5l4-3.5 4 3.5v9l-4 3.5-4-3.5z',
  slide: 'M4.5 18c4-1 7.5-4.5 9-9M12 5h5.5v5.5M4.5 18h.01',
  star: 'M12 4l2.3 5 5.2.6-3.9 3.5 1.1 5.2L12 15.7l-4.7 2.6 1.1-5.2-3.9-3.5 5.2-.6z',
  touch: 'M12 8v8M8 12h8M6.5 6.5l2 2M17.5 6.5l-2 2M6.5 17.5l2-2M17.5 17.5l-2-2',
  touchhold: 'M12 4a8 8 0 1 1-8 8M12 4v4M4 12h4',
  bpm: 'M8.5 20l3.5-16 3.5 16M6 20h12M12 13l4.5-3.5',
  magnet: 'M6 4v8a6 6 0 0 0 12 0V4M6 8h4M14 8h4',
  mirror: 'M12 3v18M8 7l-4 5 4 5zM16 7l4 5-4 5z',
  rotate: 'M19.5 12A7.5 7.5 0 1 1 17 6.4M19.5 4v4h-4',
  break: 'M13 3L5.5 13.5H11L10 21l7.5-10.5H12z',
  ex: 'M12 3.5l7.5 4.3v8.4L12 20.5l-7.5-4.3V7.8z',
  firework: 'M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01',
  warn: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  keyboard: 'M3.5 7h17v10h-17zM7 10.5h.01M10.5 10.5h.01M14 10.5h.01M17.5 10.5h.01M8 14h8',
  more: 'M6 12h.01M12 12h.01M18 12h.01',
  loop: 'M17 4l3 3-3 3M20 7H8a4 4 0 0 0-4 4M7 20l-3-3 3-3M4 17h12a4 4 0 0 0 4-4',
  eye: 'M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  metronome: 'M9 3.5h6l3.5 17h-13zM12 15l5-8M8 15h8',
  waveform: 'M3 12h2M7 8v8M11 5v14M15 9v6M19 7v10M21 12h0',
  library: 'M5 4v16M9.5 4v16M14 4.5l4.5 15',
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  share: 'M12 15V4M7.5 8.5L12 4l4.5 4.5M5 13v6.5h14V13',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 2.5-2.5L20 17M15.5 9.5h.01',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  zoomin: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM20 20l-4.8-4.8M10.5 8v5M8 10.5h5',
  zoomout: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM20 20l-4.8-4.8M8 10.5h5',
  layoutH: 'M4 5h16v14H4zM4 14h16M7 16.5h4',
  layoutV: 'M4 5h16v14H4zM15 5v14M17.5 8v4',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6M12 17h.01',
  storage: 'M22 12H2M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11zM6 16h.01M10 16h.01',
};

const FILLED = new Set(['play', 'record', 'stop']);

/**
 * Folder of the loaded note skin (…/skin/ or …/skin-deluxe/). While it is set, note
 * icons (tap, hold, slide, touch, …) are drawn from the skin's own sprites, so an
 * editor button shows the very note it places.
 */
export const noteSkinBase = signal<string | null>(null);

type Part = { href: string; x: number; y: number; w: number; h: number; r?: number; o?: number };
const NOTE_PARTS: Record<string, () => Part[]> = {
  tap: () => [{ href: 'TapSkins/tap.png', x: 8, y: 8, w: 84, h: 84 }],
  each: () => [{ href: 'TapSkins/tap_each.png', x: 8, y: 8, w: 84, h: 84 }],
  break: () => [{ href: 'TapSkins/tap_break.png', x: 8, y: 8, w: 84, h: 84 }],
  ex: () => [
    { href: 'TapSkins/tap.png', x: 12, y: 12, w: 76, h: 76 },
    { href: 'TapSkins/tap_ex.png', x: 2, y: 2, w: 96, h: 96 },
  ],
  star: () => [{ href: 'StarSkins/star.png', x: 4, y: 3, w: 92, h: 98 }],
  hold: () => [{ href: 'HoldSkins/hold.png', x: 22, y: 0, w: 56, h: 100 }],
  slide: () => [
    { href: 'SlideSkins/slide.png', x: 58, y: 34, w: 24, h: 32, r: 180, o: 0.55 },
    { href: 'SlideSkins/slide.png', x: 72, y: 34, w: 24, h: 32, r: 180 },
    { href: 'StarSkins/star.png', x: 0, y: 24, w: 50, h: 53 },
  ],
  touch: () => fans(() => 'TouchSkins/touch.png', 0),
  touchhold: () => fans((i) => `TouchHoldSkins/touchhold_${i}.png`, 45, 1, 21),
  firework: () => [
    { href: 'effects/ColorBall.png', x: 6, y: 6, w: 88, h: 88, o: 0.85 },
    ...fans(() => 'TouchSkins/touch.png', 0, 0.72),
  ],
};
NOTE_PARTS.touchHold = NOTE_PARTS.touchhold;
/** Four touch fans pointing at the centre, plus the centre dot. */
function fans(file: (i: number) => string, start: number, s = 1, dist = 27): Part[] {
  const out: Part[] = [];
  const w = 46 * s, h = 34 * s, d = dist * s;
  for (let i = 0; i < 4; i++) {
    const a = ((start + 90 + i * 90) * Math.PI) / 180; // 90° = below the centre
    const cx = 50 + Math.cos(a) * d, cy = 50 + Math.sin(a) * d;
    // the sprite's tip points up; turn it so the tip faces the centre
    out.push({ href: file(i), x: cx - w / 2, y: cy - h / 2, w, h, r: start + i * 90 });
  }
  out.push({ href: 'TouchSkins/touch_point.png', x: 50 - 7 * s, y: 50 - 7 * s, w: 14 * s, h: 14 * s });
  return out;
}

/** A note drawn from the skin's own sprites, or null when that note or skin is unknown. The classic skin only has
 * tap/star/hold/slide sprites, so touch notes and effects always come from the DX skin. */
export function NoteIcon({ name, size, ...rest }: { name: string; size?: number } & SVGAttributes<SVGSVGElement>) {
  const base = noteSkinBase.value;
  const parts = NOTE_PARTS[name];
  if (!base || !parts) return null;
  const root = base.endsWith('/') ? base : base + '/';
  return (
    <svg class="note-ico" viewBox="0 0 100 100" width={size} height={size} aria-hidden="true" {...rest}>
      {parts().map((p, i) => (
        <image
          key={i}
          href={(/^(Tap|Star|Hold|Slide)Skins\//.test(p.href) ? root : root.replace(/skin-deluxe\/$/, 'skin/')) + p.href}
          x={p.x}
          y={p.y}
          width={p.w}
          height={p.h}
          opacity={p.o}
          preserveAspectRatio="xMidYMid meet"
          transform={p.r ? `rotate(${p.r} ${p.x + p.w / 2} ${p.y + p.h / 2})` : undefined}
        />
      ))}
    </svg>
  );
}
export const isNoteIcon = (name: string) => name in NOTE_PARTS;

export function Icon({ name, size, ...rest }: { name: keyof typeof P | string; size?: number } & SVGAttributes<SVGSVGElement>) {
  if (noteSkinBase.value && name in NOTE_PARTS) return <NoteIcon name={name} size={size} {...rest} />;
  // a name from the set, or a raw 24×24 SVG path (plugins pass their own)
  const d = P[name] ?? (/^[Mm][\d\s.,-]/.test(name) ? name : P.info);
  const fill = FILLED.has(name);
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill={fill ? 'currentColor' : 'none'}
      stroke="currentColor"
      stroke-width={fill ? 1 : 1.5}
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      {...rest}
    >
      <path d={d} />
    </svg>
  );
}
