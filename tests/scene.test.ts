import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileChart } from '../src/core/compile';
import { parseMaidata } from '../src/core/maidata';
import { parseChart } from '../src/core/simai/parse';
import { comboAt, buildScene } from '../src/render/scene';
import { keyPos, noteSpeedFor, sensorPos } from '../src/render/geom';

describe('scene', () => {
  it('uses MajdataPlay constants', () => {
    expect(noteSpeedFor(7.5)).toBeCloseTo(12.3725, 3);
    const [x, y] = keyPos(1);
    expect(Math.atan2(y, x) * 180 / Math.PI).toBeCloseTo(67.5, 6);
    const [ax, ay] = sensorPos('A1');
    expect(ax / 4.8).toBeCloseTo(0.3189, 4);
    expect(ay / 4.8).toBeCloseTo(0.7699, 4);
    const [dx, dy] = sensorPos('D1');
    expect(dx).toBeCloseTo(0, 6);
    expect(dy).toBeCloseTo(4.1, 6);
  });

  it('counts every judged note once in the combo', () => {
    const md = parseMaidata(readFileSync('tests/fixtures/sample.txt', 'utf8'));
    for (const d of md.difficulties) {
      const c = compileChart(parseChart(d.text).chart);
      const s = buildScene(c);
      expect(s.comboTimes.length).toBe(c.totals.all);
      expect(comboAt(s, c.endTime + 1)).toBe(c.totals.all);
      expect(comboAt(s, -1)).toBe(0);
    }
  });

  it('draws each lines between consecutive heads of one timing point', () => {
    const c = compileChart(parseChart('(120){4}1/5,2/3/8,E').chart);
    const s = buildScene(c);
    expect(s.eachLines.map((l) => [l.start, l.diff])).toEqual([[1, 4], [2, 1], [8, 3]]);
  });
});
