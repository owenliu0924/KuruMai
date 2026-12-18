/**
 * Renders chart frames to PNG in Node (no browser needed), for visual checks.
 *   npm run snap -- [maidata.txt | -] [difficulty] [t1,t2,...] [frame options JSON]
 * Without arguments it renders a built-in test chart that uses every note type.
 */
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileChart } from '../src/core/compile';
import { parseMaidata } from '../src/core/maidata';
import { parseChart } from '../src/core/simai/parse';
import { renderFrame } from '../src/render/frame';
import { buildScene } from '../src/render/scene';
import { Skin, type Img, type Platform } from '../src/render/skin';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
GlobalFonts.registerFromPath(join(root, 'public/fonts/Inter.ttf'), 'Inter');

const node: Platform = {
  createCanvas: (w, h) => createCanvas(w, h) as unknown as ReturnType<Platform['createCanvas']>,
  loadImage: async (url) => (await loadImage(readFileSync(url))) as unknown as Img,
};

const TEST = `(120){4}
1,2/6,3h[4:1],4-8[4:1],
5b,6x,Cf,A1h[4:1],
1V35[4:1],2w6[4:1],{8}2,7,3,6,
{4}1>4[4:1]*-6[4:1],8b-4[4:1],B3/B3/B3,E1h[2:1],
{2}2bx,7h[2:1],
{1},
E`;

async function main() {
  const [file, diffArg, timesArg, optsArg] = process.argv.slice(2);
  const extra = optsArg ? JSON.parse(optsArg) : {};
  let text = TEST;
  let bgPath: string | undefined;
  if (file && file !== '-') {
    const md = parseMaidata(readFileSync(file, 'utf8'));
    const want = diffArg ? +diffArg : 0;
    const d = md.difficulties.find((x) => x.index === want) ?? md.difficulties[md.difficulties.length - 1];
    text = d.text;
    for (const n of ['bg.jpg', 'bg.png']) {
      try {
        readFileSync(join(dirname(file), n));
        bgPath = join(dirname(file), n);
        break;
      } catch {}
    }
  }
  const { chart, diagnostics } = parseChart(text);
  for (const d of diagnostics) console.log(`${d.severity}: ${d.message}`);
  const compiled = compileChart(chart);
  for (const p of compiled.problems) console.log('problem:', p.message);
  const scene = buildScene(compiled, { tapSpeed: extra.tapSpeed ?? 6.5, touchSpeed: extra.touchSpeed ?? 7 });
  const skin = await Skin.load(node, join(root, 'public/skin'));
  const bg = bgPath ? ((await loadImage(readFileSync(bgPath))) as unknown as Img) : null;
  const times = timesArg ? timesArg.split(',').map(Number) : [0.3, 0.9, 1.0, 1.35, 1.7, 2.05, 2.5, 3.0, 3.7, 4.3, 5.2, 6.1, 7.2, 8.6, 9.3];
  const out = join(root, 'out');
  mkdirSync(out, { recursive: true });
  const size = 720;
  for (const t of times) {
    const c = createCanvas(size, size);
    const ctx = c.getContext('2d');
    renderFrame(ctx as unknown as CanvasRenderingContext2D, scene, skin, t, { x: size * 0.01, y: size * 0.01, size: size * 0.98, background: bg, comboHeader: 'COMBO', ...extra });
    const name = join(out, `frame_${t.toFixed(2)}.png`);
    writeFileSync(name, c.toBuffer('image/png'));
    console.log(name);
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
