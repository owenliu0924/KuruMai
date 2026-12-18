import type { Difficulty, MaiData } from './model';

/** Split a maidata.txt into `&key=value` fields. Values may span lines. */
export function parseMaidata(text: string): MaiData {
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const fields: [string, string][] = [];
  const lines = text.split('\n');
  let cur: [string, string] | null = null;
  for (const line of lines) {
    const m = /^&([^=\s]+)=(.*)$/.exec(line);
    if (m) {
      if (cur) fields.push(cur);
      cur = [m[1], m[2]];
    } else if (cur) {
      cur[1] += '\n' + line;
    }
  }
  if (cur) fields.push(cur);
  for (const f of fields) f[1] = f[1].replace(/\s+$/, '');
  return fromFields(fields);
}

export function getField(fields: [string, string][], key: string): string | undefined {
  for (let i = fields.length - 1; i >= 0; i--) if (fields[i][0] === key) return fields[i][1];
  return undefined;
}

export function fromFields(fields: [string, string][]): MaiData {
  const get = (k: string) => getField(fields, k);
  const difficulties: Difficulty[] = [];
  for (let i = 1; i <= 7; i++) {
    const text = get(`inote_${i}`);
    if (text === undefined || !text.trim()) continue;
    difficulties.push({
      index: i,
      level: get(`lv_${i}`) ?? '',
      designer: get(`des_${i}`) ?? get('des') ?? '',
      text: text.replace(/^\n+/, ''),
    });
  }
  return {
    fields,
    title: get('title') ?? '',
    artist: get('artist') ?? '',
    first: Number(get('first') ?? 0) || 0,
    difficulties,
  };
}

/** Set (or add) a field, keeping file order. */
export function setField(data: MaiData, key: string, value: string): MaiData {
  const fields = data.fields.map((f) => [f[0], f[1]] as [string, string]);
  const i = fields.findIndex((f) => f[0] === key);
  if (i >= 0) fields[i][1] = value;
  else {
    // keep inote_N at the end, metadata before
    const firstNote = fields.findIndex((f) => f[0].startsWith('inote_'));
    if (key.startsWith('inote_') || firstNote < 0) fields.push([key, value]);
    else fields.splice(firstNote, 0, [key, value]);
  }
  return fromFields(fields);
}

export function removeField(data: MaiData, key: string): MaiData {
  return fromFields(data.fields.filter((f) => f[0] !== key).map((f) => [f[0], f[1]]));
}

export function serializeMaidata(data: MaiData): string {
  const out: string[] = [];
  for (const [k, v] of data.fields) {
    if (k.startsWith('inote_')) out.push(`&${k}=${v.startsWith('\n') ? '' : '\n'}${v}`);
    else out.push(`&${k}=${v}`);
  }
  return out.join('\n') + '\n';
}

export function emptyMaidata(title = 'Untitled'): MaiData {
  return fromFields([
    ['title', title],
    ['artist', ''],
    ['first', '0'],
    ['des', ''],
    ['lv_5', ''],
    ['inote_5', '(120){4}\n,,,,\nE'],
  ]);
}
