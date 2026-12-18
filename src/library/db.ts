import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { ChartFiles } from '../io/files';

/** One saved chart folder in the browser's IndexedDB. */
export interface LibraryEntry {
  id: string;
  title: string;
  artist: string;
  /** "Master 13+, Re:Master 14" */
  levels: string;
  updated: number;
  maidata: string;
  audio?: Blob;
  background?: Blob;
  video?: Blob;
  extra: [string, Blob][];
  folder?: string;
  /** small cover for the list */
  thumb?: Blob;
}

export type LibrarySummary = Pick<LibraryEntry, 'id' | 'title' | 'artist' | 'levels' | 'updated' | 'thumb'>;

interface Schema extends DBSchema {
  charts: { key: string; value: LibraryEntry; indexes: { updated: number } };
  meta: { key: string; value: LibrarySummary };
}

let dbp: Promise<IDBPDatabase<Schema>> | null = null;
function db() {
  dbp ??= openDB<Schema>('maicanvas', 1, {
    upgrade(d) {
      const s = d.createObjectStore('charts', { keyPath: 'id' });
      s.createIndex('updated', 'updated');
      d.createObjectStore('meta', { keyPath: 'id' });
    },
  });
  return dbp;
}

export const newId = () => (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36));

/** Newest first, without the heavy blobs. */
export async function listCharts(): Promise<LibrarySummary[]> {
  const all = await (await db()).getAll('meta');
  return all.sort((a, b) => b.updated - a.updated);
}

export async function getChart(id: string): Promise<LibraryEntry | undefined> {
  return (await db()).get('charts', id);
}

export async function putChart(e: LibraryEntry) {
  const d = await db();
  const tx = d.transaction(['charts', 'meta'], 'readwrite');
  await tx.objectStore('charts').put(e);
  await tx.objectStore('meta').put({ id: e.id, title: e.title, artist: e.artist, levels: e.levels, updated: e.updated, thumb: e.thumb });
  await tx.done;
}

export async function deleteChart(id: string) {
  const d = await db();
  const tx = d.transaction(['charts', 'meta'], 'readwrite');
  await tx.objectStore('charts').delete(id);
  await tx.objectStore('meta').delete(id);
  await tx.done;
}

export function entryToFiles(e: LibraryEntry): ChartFiles {
  return { maidata: e.maidata, audio: e.audio, background: e.background, video: e.video, extra: new Map(e.extra), folder: e.folder };
}

export function filesToEntry(id: string, f: ChartFiles, meta: { title: string; artist: string; levels: string; maidata: string; thumb?: Blob }): LibraryEntry {
  return {
    id,
    title: meta.title,
    artist: meta.artist,
    levels: meta.levels,
    updated: Date.now(),
    maidata: meta.maidata,
    audio: f.audio,
    background: f.background,
    video: f.video,
    extra: [...f.extra],
    folder: f.folder,
    thumb: meta.thumb,
  };
}

/** Asks the browser to keep the library when storage runs low. */
export async function persist(): Promise<boolean> {
  try {
    if (navigator.storage?.persisted) {
      if (await navigator.storage.persisted()) return true;
      return Boolean(await navigator.storage.persist?.());
    }
  } catch {
    /* not supported */
  }
  return false;
}

export interface ChartStorageItem {
  id: string;
  title: string;
  artist: string;
  updated: number;
  maidataBytes: number;
  audioBytes: number;
  bgBytes: number;
  videoBytes: number;
  extraBytes: number;
  totalBytes: number;
}

export interface CacheBucket {
  name: string;
  count: number;
  bytes: number;
}

export interface StorageReport {
  persisted: boolean;
  quota: number;
  usage: number;
  charts: ChartStorageItem[];
  chartsTotalBytes: number;
  caches: CacheBucket[];
  cacheTotalBytes: number;
}

/** Measures every chart in IndexedDB plus Cache Storage and browser quota. */
export async function inspectStorage(): Promise<StorageReport> {
  const [persisted, est, entries] = await Promise.all([
    navigator.storage?.persisted?.().catch(() => false) ?? Promise.resolve(false),
    navigator.storage?.estimate?.().catch(() => ({ quota: 0, usage: 0 })) ?? Promise.resolve({ quota: 0, usage: 0 }),
    (await db()).getAll('charts').catch(() => [] as LibraryEntry[]),
  ]);

  const enc = new TextEncoder();
  const charts: ChartStorageItem[] = entries
    .map((e) => {
      const maidataBytes = enc.encode(e.maidata || '').byteLength;
      const audioBytes = e.audio?.size ?? 0;
      const bgBytes = (e.background?.size ?? 0) + (e.thumb?.size ?? 0);
      const videoBytes = e.video?.size ?? 0;
      const extraBytes = (e.extra ?? []).reduce((s, [, b]) => s + (b?.size ?? 0), 0);
      const totalBytes = maidataBytes + audioBytes + bgBytes + videoBytes + extraBytes;
      return {
        id: e.id,
        title: e.title,
        artist: e.artist,
        updated: e.updated,
        maidataBytes,
        audioBytes,
        bgBytes,
        videoBytes,
        extraBytes,
        totalBytes,
      };
    })
    .sort((a, b) => b.totalBytes - a.totalBytes);
  const chartsTotalBytes = charts.reduce((s, c) => s + c.totalBytes, 0);

  const cacheBuckets: CacheBucket[] = [];
  if (typeof caches !== 'undefined') {
    try {
      const names = await caches.keys();
      for (const name of names) {
        const cache = await caches.open(name);
        const reqs = await cache.keys();
        let bytes = 0;
        for (const r of reqs) {
          const res = await cache.match(r);
          if (!res) continue;
          const cl = Number(res.headers.get('content-length'));
          if (cl > 0) bytes += cl;
          else {
            try {
              bytes += (await res.clone().blob()).size;
            } catch {
              /* opaque response */
            }
          }
        }
        cacheBuckets.push({ name, count: reqs.length, bytes });
      }
    } catch {
      /* Cache Storage unavailable */
    }
  }
  const cacheTotalBytes = cacheBuckets.reduce((s, b) => s + b.bytes, 0);

  return {
    persisted: Boolean(persisted),
    quota: est.quota ?? 0,
    usage: est.usage ?? chartsTotalBytes + cacheTotalBytes,
    charts,
    chartsTotalBytes,
    caches: cacheBuckets,
    cacheTotalBytes,
  };
}

/** Clears offline Cache Storage (skins/app shell) without touching user charts in IndexedDB. */
export async function clearOfflineCache(): Promise<void> {
  if (typeof caches === 'undefined') return;
  const names = await caches.keys();
  await Promise.all(names.map((n) => caches.delete(n)));
}
