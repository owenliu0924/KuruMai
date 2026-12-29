import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Dialog } from './components';
import { t, type TKey } from './i18n';

// ------------------------------------------------------------------ shortcuts

type Row = [keys: string, what: TKey];

const PLAYER_KEYS: Row[] = [
  ['Space / K', 'kPlay'],
  ['← → / J L', 'kSeek5'],
  ['Shift + ← →', 'kSeek1'],
  [', .', 'kFrame'],
  ['[ ]', 'kRate'],
  ['0 – 9', 'kPercent'],
  ['Home / End', 'kEnds'],
  ['M', 'kMute'],
  ['F', 'fullscreen'],
  ['?', 'shortcuts'],
];

const EDITOR_KEYS: Row[] = [
  ['Q W E R T Y', 'kTools'],
  ['1 – 8', 'kRingKeys'],
  ['B / X / F / `', 'kFlags'],
  ['← →', 'kStep'],
  ['Shift + ← →', 'kStepMeasure'],
  ['↑ ↓', 'kGroups'],
  ['Alt + ← →', 'kMoveNotes'],
  ['Alt + ↑ ↓  ·  < >', 'kRotate'],
  ['M / Shift + M', 'kMirror'],
  ['[ ]', 'kDivisor'],
  ['Ctrl + Z / Ctrl + Y', 'kUndo'],
  ['Ctrl + C / X / V / D', 'kClipboard'],
  ['Ctrl + A', 'selectAll'],
  ['Delete', 'delete'],
  ['P', 'testPlay'],
  ['Esc', 'kEscape'],
];

const GESTURES_PLAYER: Row[] = [
  ['tapOnce', 'gToggleControls'],
  ['tapTwiceSide', 'kSeek5'],
  ['holdPress', 'gHold2x'],
  ['dragSideways', 'gScrub'],
];
const GESTURES_EDITOR: Row[] = [
  ['pinch', 'gZoom'],
  ['twoFingerTap', 'kUndo'],
  ['dragEmpty', 'gPan'],
  ['dragNoteEnd', 'gResize'],
  ['dragSlideStart', 'slideWait'],
  ['longPress', 'gRingMenu'],
];

/** Keyboard shortcuts and touch gestures for the current mode. */
export function ShortcutsDialog({ mode, onClose }: { mode: 'player' | 'editor' | 'studio'; onClose: () => void }) {
  const editing = mode !== 'player';
  const touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  const section = (title: TKey, rows: Row[], gesture = false) => (
    <div class="keys-sec">
      <div class="menu-label">{t(title)}</div>
      {rows.map(([k, what]) => (
        <div class="keys-row">
          <span>{t(what)}</span>
          {gesture ? <span class="gesture">{t(k as TKey)}</span> : <kbd>{k}</kbd>}
        </div>
      ))}
    </div>
  );
  const gestures = section('gestures', editing ? GESTURES_EDITOR : GESTURES_PLAYER, true);
  return (
    <Dialog title={t('shortcuts')} onClose={onClose} width={560}>
      <div class="keys">
        {touch && gestures}
        {editing && section('editing', EDITOR_KEYS)}
        {section('playback', PLAYER_KEYS.filter(([, w]) => !(editing && (w === 'kPercent' || w === 'kRate'))))}
        {!touch && gestures}
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------------ guided tour

export interface TourStep {
  /** CSS selector inside the component; steps whose target is missing or hidden are skipped */
  target: string;
  title: TKey;
  body: TKey;
}

export const EDITOR_TOUR: TourStep[] = [
  { target: '[data-tour="stage"]', title: 'tourRingTitle', body: 'tourRing' },
  { target: '[data-tour="tools"]', title: 'tourToolsTitle', body: 'tourTools' },
  { target: '[data-tour="timeline"], .timeline', title: 'tourTimelineTitle', body: 'tourTimeline' },
  { target: '[data-tour="timeline"], .timeline', title: 'slideWait', body: 'tourSlideWait' },
  { target: '[data-tour="transport"] .transport', title: 'tourTransportTitle', body: 'tourTransport' },
  { target: '[data-tour="test"]', title: 'testPlay', body: 'tourTest' },
  { target: '[data-tour="layout"]', title: 'tourLayoutTitle', body: 'tourLayout' },
  { target: '[data-tour="side"]', title: 'tourSideTitle', body: 'tourSide' },
  { target: '[data-tour="help"]', title: 'help', body: 'tourHelp' },
];

const visible = (el: Element | null): el is HTMLElement => {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 4 && r.height > 4;
};

/**
 * A spotlight tour: dims everything but one element at a time and explains it in a card beside it.
 * Arrow keys / Enter move on, Esc ends it.
 */
export function Tour({ steps, onDone }: { steps: TourStep[]; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number; W: number; H: number } | null>(null);
  const [list, setList] = useState<TourStep[]>([]);

  // keep only steps whose target exists now (layouts differ between phone and desktop)
  useLayoutEffect(() => {
    const root = ref.current?.getRootNode() as ParentNode | undefined;
    if (!root) return;
    const found = steps.filter((s) => visible(root.querySelector(s.target)));
    // nothing to point at (hidden or zero-size host): end at once so keys are not left captured
    if (!found.length) onDone();
    else setList(found);
  }, []);

  const step = list[i];
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !step) return;
    const place = () => {
      const target = (el.getRootNode() as ParentNode).querySelector(step.target);
      const host = el.parentElement!.getBoundingClientRect();
      if (!visible(target)) return setBox(null);
      const r = target.getBoundingClientRect();
      const pad = 6;
      setBox({ x: r.left - host.left - pad, y: r.top - host.top - pad, w: r.width + pad * 2, h: r.height + pad * 2, W: host.width, H: host.height });
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el.parentElement!);
    return () => ro.disconnect();
  }, [step]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDone();
      else if (e.key === 'ArrowRight' || e.key === 'Enter') next();
      else if (e.key === 'ArrowLeft') setI((v) => Math.max(0, v - 1));
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    addEventListener('keydown', k, true);
    return () => removeEventListener('keydown', k, true);
  });

  const next = () => (i + 1 >= list.length ? onDone() : setI(i + 1));
  if (!list.length) return <div ref={ref} />;

  // card beside the spotlight: below if there is room, else above, else centred
  const cardW = Math.min(320, (box?.W ?? 360) - 24);
  let cs: Record<string, string | number> = { width: cardW };
  if (box) {
    const left = Math.max(12, Math.min(box.W - cardW - 12, box.x + box.w / 2 - cardW / 2));
    if (box.y + box.h + 180 < box.H) cs = { ...cs, left, top: box.y + box.h + 10 };
    else if (box.y > 190) cs = { ...cs, left, bottom: box.H - box.y + 10 };
    else cs = { ...cs, left: (box.W - cardW) / 2, top: Math.max(12, box.H / 2 - 90) };
  }
  return (
    <div class="tour" ref={ref} role="dialog" aria-modal="true" aria-label={t('tour')}>
      <div class={'tour-catch' + (box ? '' : ' dim')} onClick={next} />
      {box && <div class="tour-hole" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />}
      <div class="tour-card" key={i} style={cs}>
        <div class="tour-count">
          {i + 1} / {list.length}
        </div>
        <b>{t(step.title)}</b>
        <p>{t(step.body)}</p>
        <div class="row">
          <button class="btn sm" onClick={onDone}>
            {t('tourSkip')}
          </button>
          <span class="grow" />
          {i > 0 && (
            <button class="btn sm" onClick={() => setI(i - 1)}>
              {t('tourBack')}
            </button>
          )}
          <button class="btn sm fill" onClick={next}>
            {i + 1 >= list.length ? t('tourDone') : t('tourNext')}
          </button>
        </div>
      </div>
    </div>
  );
}
