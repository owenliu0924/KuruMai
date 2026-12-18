import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { add, frac, fstr, toNum, type Frac } from '../../core/frac';
import { getField } from '../../core/maidata';
import { DIFFICULTY_NAMES, type Dur, type Note, type TimingKind } from '../../core/model';
import { parseNote, parseTimingPoint } from '../../core/simai/parse';
import { noteText } from '../../core/simai/serialize';
import { getFlag, type Editor, type NoteId } from '../../editor/editor';
import type { ChartFiles } from '../../io/files';
import { SENSORS } from '../../editor/ring';
import { Toggle } from '../components';
import { t } from '../i18n';
import { Icon } from '../icons';
import { fmtTime, type Store } from '../store';

/** Re-render on editor change/select. */
export function useEditorRev(editor: Editor) {
  const [, set] = useState(0);
  useEffect(() => {
    const f = () => set((x) => x + 1);
    editor.addEventListener('change', f);
    editor.addEventListener('select', f);
    return () => {
      editor.removeEventListener('change', f);
      editor.removeEventListener('select', f);
    };
  }, [editor]);
}

/** "12:3/16" style measure position. */
export function posLabel(p: Frac) {
  const m = Math.floor(toNum(p));
  const r = frac(p.n - m * p.d, p.d);
  return r.n === 0 ? `${m + 1}` : `${m + 1} + ${fstr(r)}`;
}

const KIND_LABEL: Record<Note['kind'], string> = { tap: 'tap', hold: 'hold', slide: 'slide', touch: 'touch', touchHold: 'touchHold' };

// ------------------------------------------------------------------ inspector

export function Inspector({ editor, store }: { editor: Editor; store: Store }) {
  useEditorRev(editor);
  const sel = editor.selectedNotes();
  if (!sel.length) return <PlacementDefaults editor={editor} />;
  const one = sel.length === 1 ? sel[0] : null;
  const kinds = new Set(sel.map((s) => s.note.kind));
  const flagOn = (f: 'break' | 'ex' | 'firework' | 'star' | 'mine') => sel.every((s) => getFlag(s.note, f));
  const ids = sel.map((s) => s.id);
  const step = frac(1, editor.divisor);
  return (
    <div class="panel">
      <div class="insp-hero">
        <div class="insp-hero-icon">
          <Icon name={one ? (one.note.kind === 'touchHold' ? 'touchhold' : one.note.kind) : 'select'} size={18} />
        </div>
        <div class="insp-hero-main">
          <b class="insp-hero-title">
            {one ? t(KIND_LABEL[one.note.kind] as 'tap') : `${sel.length} ${t('selected')}`}
          </b>
          <span class="muted mono sm">
            {one ? `${posLabel(one.pos)} · ${fmtTime(editor.timeOf(one.pos), true)}` : [...kinds].map((k) => t(KIND_LABEL[k] as 'tap')).join(' / ')}
          </span>
        </div>
        <button type="button" class="btn icon sm" title={t('play')} onClick={() => store.player.seek(editor.timeOf(sel[0].pos) - 0.5)}>
          <Icon name="play" size={14} />
        </button>
      </div>

      {one && <SimaiField key={one.id} editor={editor} id={one.id} note={one.note} />}

      <div class="card">
        <h3>{t('position')}</h3>
        <div class="row" style={{ gap: '6px' }}>
          <button class="btn sm" onClick={() => editor.move(ids, frac(-step.n, step.d))} title="Alt+←">
            <Icon name="left" size={16} /> 1/{editor.divisor}
          </button>
          <button class="btn sm" onClick={() => editor.move(ids, step)} title="Alt+→">
            1/{editor.divisor} <Icon name="right" size={16} />
          </button>
          <span class="grow" />
          <button class="btn sm" onClick={() => store.player.seek(editor.timeOf(sel[0].pos) - 0.5)}>
            <Icon name="play" size={14} />
          </button>
        </div>
        {one && (one.note.kind === 'touch' || one.note.kind === 'touchHold') ? (
          <label class="field">
            <span>{t('sensor')}</span>
            <select class="input" value={one.note.sensor} onChange={(e) => editor.update(ids, (n) => {
              if (n.kind === 'touch' || n.kind === 'touchHold') n.sensor = (e.target as HTMLSelectElement).value;
            }, 'Sensor')}>
              {SENSORS.map((s) => <option value={s}>{s}</option>)}
            </select>
          </label>
        ) : (
          one && (
            <div class="field">
              <span>{t('key')}</span>
              <div class="keys8">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((k) => (
                  <button class={'key' in one.note && one.note.key === k ? 'on' : ''} onClick={() => editor.update(ids, (n) => {
                    if ('key' in n) n.key = k;
                  }, 'Button')}>
                    {k}
                  </button>
                ))}
              </div>
            </div>
          )
        )}
      </div>

      {sel.some((s) => s.note.kind === 'hold' || s.note.kind === 'touchHold' || s.note.kind === 'slide') && (
        <div class="card">
          <h3>{t('length')}</h3>
          <DurInput
            value={durOf(sel.find((s) => s.note.kind !== 'tap' && s.note.kind !== 'touch')!.note)}
            onChange={(d) => editor.update(ids, (n) => setDur(n, d), 'Length')}
          />
        </div>
      )}

      {kinds.has('slide') && (() => {
        const firstSlide = sel.find((s) => s.note.kind === 'slide')!;
        const sNote = firstSlide.note as Extract<Note, { kind: 'slide' }>;
        const curDur = durOf(sNote);
        const bpmAtNote = store.player.compiled?.timing.bpmAt(editor.timeOf(firstSlide.pos)) || 120;
        const beatSec = 60 / bpmAtNote;
        const setWait = (w: number | undefined) =>
          editor.update(ids, (n) => {
            if (n.kind !== 'slide') return;
            for (const p of n.paths) {
              const last = p.segments[p.segments.length - 1];
              const base: Dur = last.dur ? { ...last.dur } : { div: 4, num: 1 };
              if (w === undefined) delete base.wait;
              else base.wait = Math.max(0, Math.round(w * 1000) / 1000);
              last.dur = base;
            }
          }, 'Slide delay');
        const setHead = (h: 'star' | 'tap' | 'none' | 'sudden') =>
          editor.update(ids, (n) => {
            if (n.kind === 'slide') n.head = h;
          }, 'Slide head');
        const waitVal = curDur?.wait;
        const presets: { lbl: string; w: number | undefined }[] = [
          { lbl: t('slideWaitDefault'), w: undefined },
          { lbl: '0', w: 0 },
          { lbl: '½', w: beatSec * 0.5 },
          { lbl: '1.5', w: beatSec * 1.5 },
          { lbl: '2', w: beatSec * 2 },
        ];
        return (
          <div class="card">
            <h3>{t('slideWait')}</h3>
            <div class="row" style={{ gap: '4px', flexWrap: 'wrap' }}>
              {presets.map((pr) => {
                const active = pr.w === undefined ? waitVal === undefined : waitVal !== undefined && Math.abs(waitVal - pr.w) < 0.005;
                return (
                  <button key={pr.lbl} type="button" class={'btn sm' + (active ? ' fill' : '')} onClick={() => setWait(pr.w)}>
                    {pr.lbl}
                  </button>
                );
              })}
            </div>
            <div class="row" style={{ gap: '6px' }}>
              <input
                class="input mono"
                type="number"
                step="0.05"
                min="0"
                placeholder={`${beatSec.toFixed(2)}`}
                value={waitVal === undefined ? '' : waitVal}
                style={{ width: '96px' }}
                onChange={(e) => {
                  const raw = (e.target as HTMLInputElement).value.trim();
                  if (!raw) setWait(undefined);
                  else {
                    const v = parseFloat(raw);
                    if (Number.isFinite(v) && v >= 0) setWait(v);
                  }
                }}
                onKeyDown={(e) => e.stopPropagation()}
              />
              <span class="muted sm">s</span>
              <span class="grow" />
              <button type="button" class="btn icon sm" aria-label="−0.05s" onClick={() => setWait(Math.max(0, (waitVal ?? beatSec) - 0.05))}>
                <Icon name="minus" size={14} />
              </button>
              <button type="button" class="btn icon sm" aria-label="+0.05s" onClick={() => setWait((waitVal ?? beatSec) + 0.05)}>
                <Icon name="plus" size={14} />
              </button>
            </div>
            <div class="field" style={{ marginTop: '4px' }}>
              <span>{t('head')}</span>
              <div class="seg" style={{ display: 'flex', width: '100%', background: 'var(--s2)', padding: '3px', borderRadius: '10px', gap: '2px' }}>
                {([
                  ['star', t('slideHeadStar')],
                  ['tap', t('slideHeadTap')],
                  ['none', t('slideHeadNone')],
                  ['sudden', t('slideHeadSudden')],
                ] as const).map(([hk, hl]) => (
                  <button
                    key={hk}
                    type="button"
                    class={sNote.head === hk ? 'on' : ''}
                    style={{ flex: 1, minWidth: 0, padding: '0 4px', fontSize: '11.5px' }}
                    onClick={() => setHead(hk)}
                  >
                    {hl}
                  </button>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      <div class="card">
        <h3>{t('more')}</h3>
        <Toggle label="Break" on={flagOn('break')} onChange={() => editor.toggleFlag('break', ids)} />
        <Toggle label="EX" on={flagOn('ex')} onChange={() => editor.toggleFlag('ex', ids)} />
        {kinds.has('tap') && <Toggle label={t('star')} on={flagOn('star')} onChange={() => editor.toggleFlag('star', ids)} />}
        {(kinds.has('touch') || kinds.has('touchHold')) && <Toggle label={t('firework')} on={flagOn('firework')} onChange={() => editor.toggleFlag('firework', ids)} />}
        <Toggle label={t('mine')} on={flagOn('mine')} onChange={() => editor.toggleFlag('mine', ids)} />
      </div>

      <div class="grid2">
        <button class="btn" onClick={() => editor.mirror('lr')}><Icon name="mirror" size={16} /> {t('mirrorLR')}</button>
        <button class="btn" onClick={() => editor.mirror('ud')}><Icon name="mirror" size={16} style={{ transform: 'rotate(90deg)' }} /> {t('mirrorUD')}</button>
        <button class="btn" onClick={() => editor.rotate(-1)}><Icon name="rotate" size={16} style={{ transform: 'scaleX(-1)' }} /> {t('rotate')} −45°</button>
        <button class="btn" onClick={() => editor.rotate(1)}><Icon name="rotate" size={16} /> {t('rotate')} +45°</button>
        <button class="btn" onClick={() => editor.copy()}><Icon name="copy" size={16} /> {t('copy')}</button>
        <button class="btn" onClick={() => editor.remove()} style={{ color: 'var(--red)' }}><Icon name="trash" size={16} /> {t('delete')}</button>
      </div>
    </div>
  );
}

/** One note as simai text, editable in place (covers every property). */
function SimaiField({ editor, id, note }: { editor: Editor; id: NoteId; note: Note }) {
  const text = noteText(note);
  const [v, setV] = useState(text);
  const [err, setErr] = useState('');
  useEffect(() => {
    setV(text);
    setErr('');
  }, [text]);
  const apply = () => {
    if (v === text) return;
    const errs: string[] = [];
    const n = parseNote(v.trim(), (m, sev) => sev !== 'warning' && errs.push(m));
    if (!n || errs.length) {
      setErr(errs[0] ?? 'Invalid');
      return;
    }
    editor.update([id], () => n, 'Edit note');
  };
  return (
    <label class="field">
      <span>simai</span>
      <input
        class="input mono"
        value={v}
        spellcheck={false}
        onInput={(e) => setV((e.target as HTMLInputElement).value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') apply();
          if (e.key === 'Escape') setV(text);
        }}
        onBlur={apply}
      />
      {err && <span style={{ color: 'var(--red)', fontSize: '12px' }}>{err}</span>}
    </label>
  );
}

function durOf(n: Note): Dur | undefined {
  if (n.kind === 'hold' || n.kind === 'touchHold') return n.dur;
  if (n.kind === 'slide') return n.paths[0]?.segments[n.paths[0].segments.length - 1]?.dur;
  return undefined;
}
function setDur(n: Note, d: Dur) {
  if (n.kind === 'hold' || n.kind === 'touchHold') n.dur = { ...d };
  if (n.kind === 'slide') for (const p of n.paths) {
    p.segments.forEach((s) => delete s.dur);
    p.segments[p.segments.length - 1].dur = { ...d, wait: p.segments[p.segments.length - 1].dur?.wait };
    if (p.segments[p.segments.length - 1].dur!.wait === undefined) delete p.segments[p.segments.length - 1].dur!.wait;
  }
}

/** `[div:num]` or seconds. */
export function DurInput({ value, onChange }: { value: Dur | undefined; onChange: (d: Dur) => void }) {
  const secMode = value?.sec !== undefined && value.div === undefined;
  const div = value?.div ?? 4;
  const num = value?.num ?? 1;
  if (secMode)
    return (
      <div class="row" style={{ gap: '6px' }}>
        <input class="input mono" type="number" step="0.05" min="0" value={value!.sec} style={{ width: '96px' }}
          onChange={(e) => onChange({ ...value, sec: +(e.target as HTMLInputElement).value })} onKeyDown={(e) => e.stopPropagation()} />
        <span class="muted">s</span>
        <button class="btn sm" onClick={() => onChange({ div: 4, num: 1 })}>[4:1]</button>
      </div>
    );
  const set = (d: number, n: number) => onChange({ ...value, div: Math.max(1, d), num: Math.max(0, n), sec: undefined, bpm: value?.bpm });
  return (
    <div class="row" style={{ gap: '8px' }}>
      <div class="dur" title="[divisor : count]">
        <input type="number" min="1" value={div} aria-label="divisor"
          onChange={(e) => set(+(e.target as HTMLInputElement).value, num)} onKeyDown={(e) => e.stopPropagation()} />
        <span>:</span>
        <input type="number" min="0" value={num} aria-label="count"
          onChange={(e) => set(div, +(e.target as HTMLInputElement).value)} onKeyDown={(e) => e.stopPropagation()} />
      </div>
      <span class="grow" />
      <button class="btn icon sm fill" aria-label="−" onClick={() => set(div, Math.max(0, num - 1))}><Icon name="minus" size={14} /></button>
      <button class="btn icon sm fill" aria-label="+" onClick={() => set(div, num + 1)}><Icon name="plus" size={14} /></button>
    </div>
  );
}

function PlacementDefaults({ editor }: { editor: Editor }) {
  const f = editor.flags;
  const setF = (k: keyof typeof f, v: boolean) => {
    editor.flags = { ...f, [k]: v };
    editor.dispatchEvent(new Event('select'));
  };
  return (
    <div class="panel">
      <p class="muted" style={{ margin: 0 }}>{t('noSelection')}</p>
      <div class="card">
        <h3>{t('length')}</h3>
        <div class="dur-row">
          <span class="dur-row-lbl">{t('hold')}</span>
          <div class="grow">
            <DurInput value={editor.holdLen} onChange={(d) => { editor.holdLen = d; editor.dispatchEvent(new Event('select')); }} />
          </div>
        </div>
        <div class="dur-row">
          <span class="dur-row-lbl">{t('slide')}</span>
          <div class="grow">
            <DurInput value={editor.slideLen} onChange={(d) => { editor.slideLen = d; editor.dispatchEvent(new Event('select')); }} />
          </div>
        </div>
      </div>
      <div class="card">
        <h3>{t('more')}</h3>
        <Toggle label="Break (B)" on={f.break} onChange={(v) => setF('break', v)} />
        <Toggle label="EX (X)" on={f.ex} onChange={(v) => setF('ex', v)} />
        <Toggle label={`${t('star')} ($)`} on={f.star} onChange={(v) => setF('star', v)} />
        <Toggle label={`${t('firework')} (F)`} on={f.firework} onChange={(v) => setF('firework', v)} />
      </div>
      <Shortcuts />
    </div>
  );
}

export function Shortcuts() {
  const rows: [string, string][] = [
    ['1–8', `${t('tap')} / ${t('slide')}`],
    ['Q W E R T Y', t('tools')],
    ['B X F', 'Break / EX / ' + t('firework')],
    ['Space', `${t('play')} / ${t('pause')}`],
    ['P', t('testPlay')],
    ['← →', t('divisor')],
    ['↑ ↓', t('notes')],
    ['Alt + ← →', t('position')],
    ['[ ]', t('divisor')],
    ['M / Shift+M', `${t('mirrorLR')} / ${t('mirrorUD')}`],
    ['< >', t('rotate')],
    ['Ctrl+Z / Y', `${t('undo')} / ${t('redo')}`],
    ['Ctrl+C / X / V', `${t('copy')} / ${t('cut')} / ${t('paste')}`],
    ['Del', t('delete')],
  ];
  return (
    <div class="card">
      <h3>{t('shortcuts')}</h3>
      <div class="kbd-list">
        {rows.map(([k, v]) => (
          <div key={k} class="kbd-row">
            <span>{v}</span>
            <kbd>{k}</kbd>
          </div>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ code

/** Measure position of a text offset in serializer output. */
export function posAtOffset(text: string, offset: number): Frac {
  let pos = frac(0);
  let div = 4;
  let depth = 0;
  for (let i = 0; i < offset && i < text.length; i++) {
    const c = text[i];
    if (c === '{' && depth === 0) {
      const j = text.indexOf('}', i);
      if (j > 0) {
        const v = text.slice(i + 1, j);
        div = v.startsWith('#') ? div : Math.max(1, parseInt(v) || div);
        i = j;
      }
    } else if (c === '[' || c === '(') depth++;
    else if (c === ']' || c === ')') depth = Math.max(0, depth - 1);
    else if (c === ',' && depth === 0) pos = add(pos, frac(1, div));
  }
  return pos;
}

export function CodePane({ editor, store }: { editor: Editor; store: Store }) {
  useEditorRev(editor);
  const ta = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const value = draft ?? editor.text;
  const problems = [
    ...editor.diagnostics.map((d) => ({ sev: d.severity, msg: d.message, start: d.start, end: d.end })),
    ...(store.player.compiled?.problems ?? []).map((p) => ({ sev: 'warning' as const, msg: p.message, start: -1, end: -1, group: p.groupId })),
  ];
  const flush = (v: string) => {
    clearTimeout(timer.current);
    editor.setText(v);
    setDraft(null);
  };
  const seekCaret = () => {
    const el = ta.current;
    if (!el || draft !== null) return;
    const pos = posAtOffset(el.value, el.selectionStart);
    store.player.seek(editor.timeOf(pos));
  };
  return (
    <div class="panel" style={{ gap: '8px' }}>
      <QuickInput editor={editor} store={store} />
      <textarea
        ref={ta}
        class="code"
        spellcheck={false}
        value={value}
        onInput={(e) => {
          const v = (e.target as HTMLTextAreaElement).value;
          setDraft(v);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => flush(v), 600);
        }}
        onBlur={() => draft !== null && flush(draft)}
        onClick={seekCaret}
        onKeyUp={(e) => (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') && seekCaret()}
        onKeyDown={(e) => e.stopPropagation()}
      />
      <div class="col" style={{ gap: '2px', maxHeight: '160px', overflow: 'auto', flex: 'none' }}>
        {!problems.length ? (
          <span class="muted sm row" style={{ gap: '6px' }}><Icon name="check" size={14} /> {t('noProblems')}</span>
        ) : (
          problems.slice(0, 100).map((p) => (
            <button class="diag" onClick={() => {
              const el = ta.current;
              if (el && p.start >= 0) {
                el.focus();
                el.setSelectionRange(p.start, Math.max(p.start + 1, p.end));
              } else if ('group' in p) {
                const g = editor.group(p.group as number);
                if (g) {
                  editor.select(g.notes.map((_, i) => `${g.id}:${i}`));
                  store.player.seek(editor.timeOf(g.pos) - 0.3);
                }
              }
            }}>
              <Icon name={p.sev === 'error' ? 'x' : 'warn'} style={{ color: p.sev === 'error' ? 'var(--red)' : '#f5c542' }} />
              <span>{p.msg}</span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

/** Type simai (e.g. `1/5h[4:1]` or `1-5[8:3]`) and press Enter to insert at the playhead. */
export function QuickInput({ editor, store }: { editor: Editor; store: Store }) {
  const [v, setV] = useState('');
  const [err, setErr] = useState('');
  const go = () => {
    const s = v.trim();
    if (!s) return;
    const errs: string[] = [];
    const notes = parseTimingPoint(s, (m, sev) => sev !== 'warning' && errs.push(m));
    if (errs.length || !notes.length) {
      setErr(errs[0] ?? 'Invalid');
      return;
    }
    editor.addNotes(editor.snap(store.player.currentTime), notes, 'Insert');
    setV('');
    setErr('');
  };
  return (
    <div class="col" style={{ gap: '4px', flex: 'none' }}>
      <div class="row" style={{ gap: '6px' }}>
        <input class="input mono grow" placeholder={t('quickInput')} value={v} spellcheck={false}
          onInput={(e) => { setV((e.target as HTMLInputElement).value); setErr(''); }}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') go(); }} />
        <button class="btn" onClick={go} aria-label={t('apply')}><Icon name="plus" size={16} /></button>
      </div>
      {err && <span style={{ color: 'var(--red)', fontSize: '12px' }}>{err}</span>}
    </div>
  );
}

// ------------------------------------------------------------------ info

export function InfoPanel({ editor, store, files, onReplaceMedia }: { editor: Editor; store: Store; files?: ChartFiles | null; onReplaceMedia: MediaHandler }) {
  useEditorRev(editor);
  const p = store.player;
  store.version.value; // subscribe
  const d = p.difficulty;
  const get = (k: string) => getField(p.data.fields, k) ?? '';
  const totals = p.compiled?.totals;
  const field = (label: string, key: string, type: 'text' | 'number' = 'text') => (
    <label class="field">
      <span>{label}</span>
      {type === 'number' ? (
        <input class="input" type="number" step="0.001" value={get(key)}
          onChange={(e) => p.setField(key, (e.target as HTMLInputElement).value)} onKeyDown={(e) => e.stopPropagation()} />
      ) : (
        <input class="input" type="text" value={get(key)}
          onChange={(e) => p.setField(key, (e.target as HTMLInputElement).value)} onKeyDown={(e) => e.stopPropagation()} />
      )}
    </label>
  );
  const [bgUrl, setBgUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!files?.background) return setBgUrl(null);
    const u = URL.createObjectURL(files.background);
    setBgUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [files?.background]);
  return (
    <div class="panel">
      <div class="info-hero">
        <button type="button" class="info-jacket" title={t('bgFile')} onClick={() => void onReplaceMedia('background')}>
          {bgUrl ? <img src={bgUrl} alt="" /> : <Icon name="image" size={20} />}
        </button>
        <div class="info-hero-meta">
          <div class="info-hero-title">{get('title') || t('untitled')}</div>
          <div class="muted sm" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{get('artist') || '—'}</div>
          <div class="info-hero-tags">
            <span class="stg-chip">{DIFFICULTY_NAMES[d] ?? d} {get(`lv_${d}`)}</span>
            {totals && <span class="stg-chip mono">{totals.all} notes</span>}
          </div>
        </div>
      </div>
      <div class="card">
        <h3>{t('metadata')}</h3>
        {field(t('title'), 'title')}
        {field(t('artist'), 'artist')}
        <div class="grid2">
          {field(`${t('level')} (${DIFFICULTY_NAMES[d] ?? d})`, `lv_${d}`)}
          {field(t('designer'), `des_${d}`)}
        </div>
        {field(t('first'), 'first', 'number')}
      </div>
      {totals && (
        <div class="card">
          <h3>{t('noteCount')}</h3>
          <div class="stats">
            <div class="stat"><b>{totals.all}</b><span>Total</span></div>
            <div class="stat"><b>{totals.tap}</b><span>Tap</span></div>
            <div class="stat"><b>{totals.hold}</b><span>Hold</span></div>
            <div class="stat"><b>{totals.slide}</b><span>Slide</span></div>
            <div class="stat"><b>{totals.touch}</b><span>Touch</span></div>
            <div class="stat"><b>{totals.break}</b><span>Break</span></div>
          </div>
        </div>
      )}
      <EventsCard editor={editor} store={store} />
      <div class="card">
        <h3>{t('media')}</h3>
        <MediaCard kind="audio" file={files?.audio} ready={!!p.musicBuffer} detail={p.musicBuffer ? fmtTime(p.musicBuffer.duration) : undefined} onSet={onReplaceMedia} />
        <MediaCard kind="background" file={files?.background} ready={!!p.background} onSet={onReplaceMedia} />
        <MediaCard kind="video" file={files?.video} ready={!!p.video} onSet={onReplaceMedia} />
      </div>
    </div>
  );
}

function EventsCard({ editor, store }: { editor: Editor; store: Store }) {
  const [kind, setKind] = useState<TimingKind>('bpm');
  const [val, setVal] = useState('');
  const timing = store.player.compiled?.timing;
  const events = editor.chart.events;
  const add = () => {
    const v = parseFloat(val);
    if (!(v > 0)) return;
    editor.setEvent(editor.snap(store.player.currentTime), kind, v);
    setVal('');
  };
  const here = timing ? timing.bpmAt(store.player.currentTime) : 0;
  return (
    <div class="card">
      <h3>{t('events')}</h3>
      <div class="col" style={{ gap: '2px', maxHeight: '200px', overflow: 'auto' }}>
        {events.map((e) => (
          <div class="row hist-item" style={{ cursor: 'default' }}>
            <button class="btn sm" style={{ border: 0 }} onClick={() => store.player.seek(editor.timeOf(e.pos))}>
              <span class="mono">{posLabel(e.pos)}</span>
            </button>
            <span class="grow mono">{e.kind === 'bpm' ? `${e.value} BPM` : `${e.kind.toUpperCase()} ×${e.value}`}</span>
            <button class="btn sm" style={{ border: 0 }} aria-label={t('delete')} onClick={() => editor.setEvent(e.pos, e.kind, null)}>
              <Icon name="x" size={14} />
            </button>
          </div>
        ))}
      </div>
      <div class="row" style={{ gap: '6px' }}>
        <div class="seg" role="radiogroup" aria-label={t('events')}>
          {(['bpm', 'hs'] as TimingKind[]).map((k) => (
            <button key={k} role="radio" aria-checked={kind === k} class={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{k.toUpperCase()}</button>
          ))}
        </div>
        <label class="num-field grow">
          <input type="number" inputMode="decimal" min="0" step={kind === 'bpm' ? '0.01' : '0.05'} placeholder={kind === 'bpm' ? String(Math.round(here * 100) / 100 || 120) : '1'}
            value={val} onInput={(e) => setVal((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') add(); }} />
          <span class="unit">{kind === 'bpm' ? 'BPM' : '×'}</span>
        </label>
        <button class="btn" onClick={add}>{t('addEvent')}</button>
      </div>
      <TapBpm store={store} currentBpm={parseFloat(val) || Math.round(here * 100) / 100 || 120} onBpm={(b) => setVal(String(b))} />
    </div>
  );
}

/** Synthesizes a crisp zero-latency metronome/tap click via WebAudio. */
function playTick(ctx: AudioContext, accent = false) {
  if (ctx.state !== 'running') void ctx.resume().catch(() => {});
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(accent ? 1320 : 880, now);
  osc.frequency.exponentialRampToValueAtTime(accent ? 660 : 440, now + 0.028);
  gain.gain.setValueAtTime(accent ? 0.32 : 0.2, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.036);
}

function TapBpm({ store, currentBpm, onBpm }: { store: Store; currentBpm: number; onBpm: (b: number) => void }) {
  const taps = useRef<number[]>([]);
  const [bpm, setBpm] = useState(0);
  const [count, setCount] = useState(0);
  const [pulse, setPulse] = useState(0);
  const [metro, setMetro] = useState(false);
  const activeBpm = bpm || currentBpm || 120;

  // Live metronome: locked to chart clock when playing, free-running when paused
  useEffect(() => {
    if (!metro || !(activeBpm > 0)) return;
    const p = store.player;
    const period = 60 / activeBpm;
    let lastBeat = -Infinity;
    let freeNext = performance.now();
    let freeBeat = 0;
    const id = window.setInterval(() => {
      if (!p.paused) {
        const t = p.currentTime;
        const beat = Math.floor(t / period);
        if (beat !== lastBeat && t >= -0.02) {
          lastBeat = beat;
          playTick(p.audio.ctx, ((beat % 4) + 4) % 4 === 0);
          setPulse((n) => n + 1);
        }
      } else {
        lastBeat = -Infinity;
        const now = performance.now();
        if (now >= freeNext) {
          playTick(p.audio.ctx, freeBeat % 4 === 0);
          setPulse((n) => n + 1);
          freeBeat++;
          freeNext = now + period * 1000;
        }
      }
    }, 16);
    return () => clearInterval(id);
  }, [metro, activeBpm, store.player]);

  const tap = () => {
    const now = performance.now();
    const prev = taps.current;
    // Reset if paused for more than 2.2 s
    const fresh = prev.length && now - prev[prev.length - 1] > 2200 ? [] : prev.slice(-15);
    fresh.push(now);
    taps.current = fresh;
    setCount(fresh.length);
    playTick(store.player.audio.ctx, (fresh.length - 1) % 4 === 0);
    setPulse((n) => n + 1);
    if (fresh.length >= 2) {
      const ivs: number[] = [];
      for (let i = 1; i < fresh.length; i++) ivs.push(fresh[i] - fresh[i - 1]);
      const sorted = ivs.slice().sort((a, b) => a - b);
      const med = sorted[sorted.length >> 1];
      const clean = ivs.filter((d) => Math.abs(d - med) <= med * 0.35);
      const avg = (clean.length ? clean : ivs).reduce((a, b) => a + b, 0) / (clean.length || ivs.length);
      if (avg > 80) {
        const b = Math.round(60000 / avg);
        setBpm(b);
        onBpm(b);
      }
    }
  };

  const scale = (k: number) => {
    const next = Math.round(activeBpm * k * 10) / 10;
    if (next <= 0) return;
    setBpm(next);
    onBpm(next);
  };

  const reset = () => {
    taps.current = [];
    setBpm(0);
    setCount(0);
  };

  return (
    <div class="tap-bpm">
      <button class="btn sm fill grow tap-btn" onClick={tap}>
        <i key={pulse} class={'beat-dot' + (pulse ? ' flash' : '')} />
        <span>{t('tapBpm')}</span>
        {bpm > 0 && <b class="mono">{bpm}</b>}
        {count > 0 && <span class="muted sm mono">({count})</span>}
      </button>
      <button
        class={'btn icon sm' + (metro ? ' on' : '')}
        title={`${t('metronome')} (${activeBpm} BPM)`}
        aria-label={t('metronome')}
        aria-pressed={metro}
        onClick={() => setMetro((v) => !v)}
      >
        <Icon name="metronome" size={15} />
      </button>
      {bpm > 0 && (
        <>
          <button class="btn sm" style={{ padding: '0 7px' }} title="÷2" onClick={() => scale(0.5)}>½×</button>
          <button class="btn sm" style={{ padding: '0 7px' }} title="×2" onClick={() => scale(2)}>2×</button>
          <button class="btn icon sm" aria-label={t('close')} onClick={reset}><Icon name="x" size={13} /></button>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ history

export function HistoryPanel({ editor }: { editor: Editor }) {
  useEditorRev(editor);
  const listRef = useRef<HTMLDivElement>(null);
  const hi = editor.historyIndex;
  const items = useMemo(() => editor.history.map((h, i) => ({ ...h, i })).reverse(), [editor.history.length, hi]);
  return (
    <div class="panel" ref={listRef} style={{ gap: '2px' }}>
      {items.map((h) => (
        <button class={'hist-item' + (h.i === hi ? ' on' : h.i > hi ? ' future' : '')} onClick={() => editor.goto(h.i)}>
          <Icon name={h.i === hi ? 'check' : 'undo'} size={14} style={{ opacity: h.i === hi ? 1 : 0.4 }} />
          <span class="grow">{h.label}</span>
          <span class="mono sm muted">#{h.i}</span>
        </button>
      ))}
    </div>
  );
}

export type MediaKind = 'audio' | 'background' | 'video';
/** Replace a media file (a given file, or ask for one with `undefined`), or remove it with `null`. */
export type MediaHandler = (kind: MediaKind, file?: File | null) => void | Promise<void>;

const fmtSize = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/**
 * One media slot (music, background image, background video): a preview, the file's
 * name and size, and Replace / Remove. A file dropped on the card replaces it.
 */
function MediaCard({ kind, file, ready, detail, onSet }: { kind: MediaKind; file?: Blob; ready: boolean; detail?: string; onSet: MediaHandler }) {
  const [url, setUrl] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!file || kind === 'audio') return setUrl(null);
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file, kind]);
  const label = kind === 'audio' ? t('mediaAudio') : kind === 'background' ? t('mediaBg') : t('mediaVideo');
  const want = kind === 'audio' ? /^audio\//i : kind === 'video' ? /^video\//i : /^image\//i;
  const extOk = kind === 'audio' ? /\.(mp3|ogg|wav|m4a|flac|aac|opus)$/i : kind === 'video' ? /\.(mp4|webm|mov|m4v)$/i : /\.(png|jpe?g|webp|gif|avif|bmp)$/i;
  const has = ready || !!file;
  const name = file instanceof File ? file.name : undefined;
  return (
    <div
      class={'media' + (over ? ' over' : '') + (has ? '' : ' empty')}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        const f = [...(e.dataTransfer?.files ?? [])].find((x) => want.test(x.type) || extOk.test(x.name));
        if (f) void onSet(kind, f);
      }}
    >
      <button class="media-thumb" aria-label={has ? t('replace') : t('choose')} onClick={() => void onSet(kind)}>
        {kind === 'background' && url ? <img src={url} alt="" /> : kind === 'video' && url ? <video src={url + '#t=0.5'} muted playsInline preload="metadata" /> : <Icon name={kind === 'audio' ? 'music' : kind === 'video' ? 'film' : 'image'} size={20} />}
      </button>
      <div class="media-meta">
        <b>{label}</b>
        <span>{has ? [name, detail, file ? fmtSize(file.size) : ''].filter(Boolean).join(' · ') || '✓' : t('dropOrChoose')}</span>
      </div>
      <button class="btn sm" onClick={() => void onSet(kind)}>{has ? t('replace') : t('choose')}</button>
      {has && (
        <button class="btn icon sm" aria-label={t('remove')} title={t('remove')} onClick={() => void onSet(kind, null)}>
          <Icon name="trash" size={15} />
        </button>
      )}
    </div>
  );
}
