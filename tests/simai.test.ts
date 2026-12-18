import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseMaidata } from '../src/core/maidata';
import { parseChart } from '../src/core/simai/parse';
import { serializeChart } from '../src/core/simai/serialize';
import { compileChart } from '../src/core/compile';

const CHARTS = '/tmp/refs/mplay/Assets/StreamingAssets/MaiCharts/Original';
const files: string[] = ['tests/fixtures/sample.txt'];
if (existsSync(CHARTS)) for (const d of readdirSync(CHARTS)) {
  const f = join(CHARTS, d, 'maidata.txt');
  if (existsSync(f)) files.push(f);
}

const sig = (text: string) => {
  const c = compileChart(parseChart(text).chart);
  return c.notes.map((n) => `${n.type}:${n.time.toFixed(5)}:${'key' in n ? n.key : (n as { sensor: string }).sensor}:${'dur' in n ? n.dur.toFixed(5) : ''}:${n.type === 'slide' ? n.start.toFixed(5) + n.segments.join('') : ''}:${n.break ? 'b' : ''}${n.ex ? 'x' : ''}${n.each ? 'e' : ''}`);
};

describe('simai', () => {
  it('parses basic notes', () => {
    const { chart, diagnostics } = parseChart('(120){4}1,2/3,4h[4:1],1-5[8:1],Ch[2:1]f,B1/E2,1b-3[8:1]b*-7[8:1],12,1`2`3,E');
    expect(diagnostics).toEqual([]);
    const c = compileChart(chart);
    expect(c.notes.map((n) => n.type)).toEqual(['tap', 'tap', 'tap', 'hold', 'tap', 'slide', 'touchHold', 'touch', 'touch', 'tap', 'slide', 'slide', 'tap', 'tap', 'tap', 'tap', 'tap']);
    const hold = c.notes.find((n) => n.type === 'hold')!;
    expect(hold.time).toBeCloseTo(1.0);
    expect('dur' in hold && hold.dur).toBeCloseTo(0.5);
    const sl = c.notes.find((n) => n.type === 'slide')!;
    expect(sl.type === 'slide' && sl.start).toBeCloseTo(1.5 + 0.5);
  });
  for (const f of files) {
    it(`round-trips ${f.split('/').slice(-2)[0]}`, () => {
      const md = parseMaidata(readFileSync(f, 'utf8'));
      expect(md.difficulties.length).toBeGreaterThan(0);
      for (const d of md.difficulties) {
        const r = parseChart(d.text);
        const errors = r.diagnostics.filter((x) => x.severity === 'error');
        expect(errors, `${f} #${d.index}: ${errors.map((e) => e.message + ' @' + d.text.slice(e.start, e.end)).join('; ')}`).toEqual([]);
        const c = compileChart(r.chart);
        expect(c.problems, `${f} #${d.index}`).toEqual([]);
        const again = serializeChart(r.chart);
        expect(sig(again)).toEqual(sig(d.text));
      }
    });
  }
});
