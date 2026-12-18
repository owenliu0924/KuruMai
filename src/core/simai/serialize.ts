import { cmp, floor, frac, lcm, sub as fsub, type Frac } from '../frac';
import type { Chart, Dur, Note, NoteGroup, SlidePath, TimingEvent } from '../model';

const num = (v: number) => String(+v.toFixed(6));

export function durText(d: Dur): string {
  const core = d.div !== undefined ? `${d.div}:${d.num ?? 0}` : num(d.sec ?? 0);
  if (d.wait !== undefined) {
    if (d.bpm !== undefined && d.div !== undefined) return `${num(d.wait)}##${num(d.bpm)}#${core}`;
    return `${num(d.wait)}##${core}`;
  }
  if (d.bpm !== undefined) return `${num(d.bpm)}#${core}`;
  return d.div !== undefined ? core : `#${core}`;
}

function pathText(p: SlidePath): string {
  let s = '';
  for (const seg of p.segments) {
    if (seg.shape === 'code') s += seg.code ?? '';
    else s += seg.shape + seg.keys.join('');
    if (seg.dur) s += `[${durText(seg.dur)}]`;
  }
  if (p.mine) s += 'm';
  if (p.break) s += 'b';
  return s;
}

export function noteText(n: Note): string {
  switch (n.kind) {
    case 'tap':
      return `${n.key}${n.break ? 'b' : ''}${n.ex ? 'x' : ''}${n.mine ? 'm' : ''}${'$'.repeat(n.star)}`;
    case 'hold':
      return `${n.key}${n.break ? 'b' : ''}${n.ex ? 'x' : ''}${n.mine ? 'm' : ''}h${n.dur ? `[${durText(n.dur)}]` : ''}`;
    case 'touch':
      return `${n.sensor}${n.firework ? 'f' : ''}${n.break ? 'b' : ''}${n.ex ? 'x' : ''}${n.mine ? 'm' : ''}`;
    case 'touchHold':
      return `${n.sensor}${n.break ? 'b' : ''}${n.ex ? 'x' : ''}${n.mine ? 'm' : ''}h${n.dur ? `[${durText(n.dur)}]` : ''}${n.firework ? 'f' : ''}`;
    case 'slide': {
      const head =
        `${n.key}${n.headBreak ? 'b' : ''}${n.headEx ? 'x' : ''}${n.headMine ? 'm' : ''}${'$'.repeat(n.headStar)}` +
        (n.head === 'tap' ? '@' : n.head === 'none' ? '?' : n.head === 'sudden' ? '!' : '');
      return head + n.paths.map(pathText).join('*');
    }
  }
}

export function groupText(g: NoteGroup): string {
  return g.notes.map(noteText).join('/');
}

const baseOf = (g: NoteGroup): Frac => (g.sub ? fsub(g.pos, frac(g.sub, 128)) : g.pos);

interface Slot {
  pos: Frac;
  events: TimingEvent[];
  groups: NoteGroup[];
}

/** Serialise a chart back into simai text, one measure per line. */
export function serializeChart(chart: Chart): string {
  const slots = new Map<string, Slot>();
  const slotAt = (p: Frac) => {
    const k = `${p.n}/${p.d}`;
    let s = slots.get(k);
    if (!s) slots.set(k, (s = { pos: p, events: [], groups: [] }));
    return s;
  };
  for (const e of chart.events) slotAt(e.pos).events.push(e);
  for (const g of chart.groups) slotAt(baseOf(g)).groups.push(g);
  const all = [...slots.values()].sort((a, b) => cmp(a.pos, b.pos));
  let lastPos = all.length ? all[all.length - 1].pos : frac(0);
  if (chart.end && cmp(chart.end, lastPos) > 0) lastPos = chart.end;
  const lastMeasure = floor(lastPos);
  const lines: string[] = [];
  let prevDiv = 0;
  let si = 0;
  for (let m = 0; m <= lastMeasure; m++) {
    const inMeasure: Slot[] = [];
    while (si < all.length && floor(all[si].pos) === m) inMeasure.push(all[si++]);
    let div = 1;
    for (const s of inMeasure) div = lcm(div, fsub(s.pos, frac(m)).d);
    if (chart.end && floor(chart.end) === m) div = lcm(div, fsub(chart.end, frac(m)).d);
    if (div < 4 && 4 % div === 0) div = 4;
    let line = '';
    if (div !== prevDiv) line += `{${div}}`;
    prevDiv = div;
    const isEndMeasure = chart.end ? floor(chart.end) === m : false;
    let k = 0;
    for (let slot = 0; slot < div; slot++) {
      const p = frac(m * div + slot, div);
      if (isEndMeasure && chart.end && cmp(p, chart.end) === 0) break;
      const s = k < inMeasure.length && cmp(inMeasure[k].pos, p) === 0 ? inMeasure[k++] : null;
      if (s) {
        for (const e of s.events) if (e.kind === 'bpm') line = insertBpm(line, e, slot === 0);
        for (const e of s.events) if (e.kind !== 'bpm') line += `<${e.kind.toUpperCase()}*${num(e.value)}>`;
        const gs = s.groups.slice().sort((a, b) => a.sub - b.sub);
        line += gs.map(groupText).join('`');
      }
      line += ',';
    }
    lines.push(line);
  }
  lines.push('E');
  return lines.join('\n');
}

function insertBpm(line: string, e: TimingEvent, measureStart: boolean): string {
  const t = `(${e.exact ? fracDecimal(e.exact) : num(e.value)})`;
  // a BPM at the start of a measure goes before its {div}
  if (measureStart && line.startsWith('{') && !line.includes(',')) return t + line;
  return line + t;
}

function fracDecimal(f: Frac): string {
  return num(f.n / f.d);
}
