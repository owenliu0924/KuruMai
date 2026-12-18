import { createCanvas, loadImage } from '@napi-rs/canvas';
import { readFileSync, writeFileSync } from 'node:fs';
const files = process.argv.slice(3);
const out = process.argv[2];
const cell = 160;
const c = createCanvas(cell * Math.min(files.length, 6), cell * Math.ceil(files.length / 6));
const ctx = c.getContext('2d');
ctx.fillStyle = '#333'; ctx.fillRect(0, 0, c.width, c.height);
let i = 0;
for (const f of files) {
  const img = await loadImage(readFileSync(f));
  const s = Math.min((cell - 10) / img.width, (cell - 20) / img.height);
  const x = (i % 6) * cell, y = Math.floor(i / 6) * cell;
  ctx.drawImage(img, x + (cell - img.width * s) / 2, y + 2, img.width * s, img.height * s);
  ctx.fillStyle = '#fff'; ctx.font = '11px sans-serif'; ctx.fillText(f.split('/').pop()! + ` ${img.width}x${img.height}`, x + 2, y + cell - 4);
  i++;
}
writeFileSync(out, c.toBuffer('image/png'));
