import { describe, expect, it } from 'vitest';
import { compileChart } from '../src/core/compile';
import { frac } from '../src/core/frac';
import type { Chart } from '../src/core/model';
import { Editor, make, mapNote, mirrorLR, mirrorUD, noteId, rotKey } from '../src/editor/editor';
import { noteText } from '../src/core/simai/serialize';
import { parseChart } from '../src/core/simai/parse';

function mk(text: string) {
  let compiled = compileChart(parseChart(text).chart);
  const applied: string[] = [];
  const ed = new Editor(
    {
      apply: (c: Chart, t: string) => {
        compiled = compileChart(c);
        applied.push(t);
      },
      timing: () => compiled.timing,
    },
    text,
  );
  return { ed, applied, compiled: () => compiled };
}
const F = { break: false, ex: false, firework: false, star: false };
const nt = (s: string, f: (k: number, kind: any) => number, flip: boolean) => noteText(mapNote(parseChart(`{4}${s},E`).chart.groups[0].notes[0], f, flip));

describe('key maps', () => {
  it('mirrors buttons and sensors', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((k) => mirrorLR(k, 'key'))).toEqual([8, 7, 6, 5, 4, 3, 2, 1]);
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((k) => mirrorUD(k, 'key'))).toEqual([4, 3, 2, 1, 8, 7, 6, 5]);
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((k) => mirrorLR(k, 'D'))).toEqual([1, 8, 7, 6, 5, 4, 3, 2]);
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((k) => mirrorUD(k, 'E'))).toEqual([5, 4, 3, 2, 1, 8, 7, 6]);
    expect(rotKey(8, 1)).toBe(1);
    expect(rotKey(1, -1)).toBe(8);
  });
  it('mirrors slide shapes', () => {
    expect(nt('1>3[4:1]', mirrorLR, true)).toBe('8<6[4:1]');
    expect(nt('1>3[4:1]', mirrorUD, true)).toBe('4>2[4:1]');
    expect(nt('1p5[4:1]', mirrorLR, true)).toBe('8q4[4:1]');
    expect(nt('1s5[4:1]', mirrorUD, true)).toBe('4z8[4:1]');
    expect(nt('1V35[4:1]', mirrorLR, true)).toBe('8V64[4:1]');
    // rotating 1>3 (cw) by 2 → 3 cw, which is written `<` from key 3
    expect(nt('1>3[4:1]', (k) => rotKey(k, 2), false)).toBe('3<5[4:1]');
    expect(nt('B2', mirrorLR, true)).toBe('B7');
  });
});

describe('editor', () => {
  it('adds, moves, undoes and redoes', () => {
    const { ed } = mk('(120){4}1,,,,\nE');
    const ids = ed.addNotes(frac(1, 2), [make.tap(3, F)]);
    expect(ids.length).toBe(1);
    expect(ed.text).toContain('1,,3,');
    ed.move(ids, frac(1, 4));
    expect(ed.text.split('\n')[0]).toBe('(120){4}1,,,3,');
    ed.undo();
    expect(ed.text).toContain('1,,3,');
    ed.undo();
    expect(ed.text).toBe('(120){4}1,,,,\nE');
    ed.redo();
    expect(ed.text).toContain('1,,3,');
  });

  it('adds to an existing group as an each', () => {
    const { ed } = mk('(120){4}1,,,,\nE');
    ed.addNotes(frac(0), [make.tap(5, F)]);
    expect(ed.text.split('\n')[0]).toBe('(120){4}1/5,,,,');
    // same spot again does nothing
    expect(ed.addNotes(frac(0), [make.tap(5, F)])).toEqual([]);
  });

  it('deletes, copies, pastes and mirrors', () => {
    const { ed } = mk('(120){4}1,2h[4:1],3-7[8:3],B1,\nE');
    ed.selectAll();
    expect(ed.selection.size).toBe(4);
    ed.copy();
    ed.paste(frac(1));
    expect(ed.text.split('\n')[1]).toBe('1,2h[4:1],3-7[8:3],B1,');
    ed.mirror('lr');
    expect(ed.text.split('\n')[1]).toBe('8,7h[4:1],6-2[8:3],B8,');
    ed.remove();
    expect(ed.text.split('\n').length).toBe(2);
  });

  it('toggles break and ex', () => {
    const { ed } = mk('(120){4}1,2,,,\nE');
    const g = ed.chart.groups[0];
    ed.select([noteId(g.id, 0)]);
    ed.toggleFlag('break');
    expect(ed.text.startsWith('(120){4}1b,2,')).toBe(true);
    ed.toggleFlag('ex');
    expect(ed.text.startsWith('(120){4}1bx,2,')).toBe(true);
  });

  it('snaps time to the grid', () => {
    const { ed } = mk('(120){4}1,,,,\nE');
    // 120 BPM: one measure = 2 s; 1/16 grid = 0.125 s
    expect(ed.snap(0.13)).toEqual(frac(1, 16));
    ed.divisor = 12;
    expect(ed.snap(0.17)).toEqual(frac(1, 12));
  });
});
