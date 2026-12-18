import { unzipSync, zipSync, strToU8 } from 'fflate';

/** A chart folder: maidata text plus optional media, as found in a zip / .adx / folder drop. */
export interface ChartFiles {
  maidata: string;
  audio?: Blob;
  background?: Blob;
  video?: Blob;
  /** every other file, by its path inside the folder */
  extra: Map<string, Blob>;
  /** name of the folder the chart came from, if any */
  folder?: string;
}

const AUDIO = /\.(mp3|ogg|wav|m4a|aac|flac|opus)$/i;
const IMAGE = /\.(jpe?g|png|webp|gif|avif)$/i;
const VIDEO = /\.(mp4|webm|mov|m4v)$/i;

function mime(name: string): string {
  const ext = name.toLowerCase().replace(/^.*\./, '');
  return (
    {
      mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', opus: 'audio/ogg',
      jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif',
      mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', txt: 'text/plain',
    } as Record<string, string>
  )[ext] ?? 'application/octet-stream';
}

const base = (p: string) => p.replace(/^.*\//, '');

/**
 * Picks the chart files out of a list of (path, data). Follows the usual
 * names (maidata.txt, track, bg, pv or mv with any extension) and falls back to the first
 * file of each kind. When several maidata.txt exist, the shallowest wins.
 */
export function pickChartFiles(entries: { path: string; blob: Blob }[], maidataText: (b: Blob) => Promise<string>): Promise<ChartFiles> {
  const usable = entries.filter((e) => !/(^|\/)(__MACOSX|\.)/.test(e.path));
  const charts = usable.filter((e) => base(e.path).toLowerCase() === 'maidata.txt').sort((a, b) => depth(a.path) - depth(b.path));
  const chart = charts[0] ?? usable.find((e) => /\.txt$/i.test(e.path));
  if (!chart) return Promise.reject(new Error('No maidata.txt found'));
  const dir = chart.path.includes('/') ? chart.path.replace(/\/[^/]*$/, '/') : '';
  const local = usable.filter((e) => e.path.startsWith(dir) && e !== chart);
  const find = (re: RegExp, names: string[]) =>
    local.find((e) => names.includes(base(e.path).toLowerCase().replace(/\.[^.]*$/, '')) && re.test(e.path)) ?? local.find((e) => re.test(e.path));
  const audio = find(AUDIO, ['track', 'music', 'song', 'audio']);
  const background = find(IMAGE, ['bg', 'background', 'jacket', 'cover']);
  const video = find(VIDEO, ['pv', 'mv', 'bg', 'video']);
  const extra = new Map<string, Blob>();
  for (const e of local) if (e !== audio && e !== background && e !== video) extra.set(e.path.slice(dir.length), e.blob);
  return maidataText(chart.blob).then((maidata) => ({
    maidata,
    audio: audio?.blob,
    background: background?.blob,
    video: video?.blob,
    extra,
    folder: dir ? base(dir.slice(0, -1)) : undefined,
  }));
}

const depth = (p: string) => p.split('/').length;

/** Text of a maidata.txt: UTF-8, falling back to Shift-JIS / GBK when UTF-8 is invalid. */
export async function decodeText(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  for (const enc of ['utf-8', 'shift_jis', 'gbk']) {
    try {
      return new TextDecoder(enc, { fatal: true }).decode(buf);
    } catch {
      /* next */
    }
  }
  return new TextDecoder().decode(buf);
}

/** Reads a .zip / .adx (zip with a folder per song). */
export async function readZip(data: Blob | ArrayBuffer | Uint8Array): Promise<ChartFiles> {
  const u8 = data instanceof Uint8Array ? data : new Uint8Array(data instanceof Blob ? await data.arrayBuffer() : data);
  const files = unzipSync(u8);
  const entries = Object.entries(files)
    .filter(([p]) => !p.endsWith('/'))
    .map(([path, bytes]) => ({ path, blob: new Blob([bytes as BlobPart], { type: mime(path) }) }));
  return pickChartFiles(entries, decodeText);
}

/** Reads files from an <input type=file multiple webkitdirectory> or a drop. */
export async function readFileList(files: Iterable<File>): Promise<ChartFiles> {
  const list = [...files];
  if (list.length === 1 && /\.(zip|adx)$/i.test(list[0].name)) return readZip(list[0]);
  const entries = list.map((f) => ({ path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name, blob: f }));
  return pickChartFiles(entries, decodeText);
}

/** Builds a zip of a chart folder. */
export async function writeZip(files: ChartFiles, folder = files.folder ?? 'chart'): Promise<Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  const add = async (name: string, b?: Blob) => {
    if (b) out[`${folder}/${name}`] = new Uint8Array(await b.arrayBuffer());
  };
  out[`${folder}/maidata.txt`] = strToU8(files.maidata);
  await add('track' + ext(files.audio, '.mp3'), files.audio);
  await add('bg' + ext(files.background, '.jpg'), files.background);
  await add('pv' + ext(files.video, '.mp4'), files.video);
  for (const [p, b] of files.extra) await add(p, b);
  return zipSync(out, { level: 0 });
}

function ext(b: Blob | undefined, dflt: string) {
  if (!b) return dflt;
  const t = b.type;
  const m: Record<string, string> = {
    'audio/mpeg': '.mp3', 'audio/ogg': '.ogg', 'audio/wav': '.wav', 'audio/x-wav': '.wav', 'audio/mp4': '.m4a', 'audio/flac': '.flac',
    'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'video/mp4': '.mp4', 'video/webm': '.webm',
  };
  return m[t] ?? ((b as File).name?.match(/\.[^.]+$/)?.[0] ?? dflt);
}
