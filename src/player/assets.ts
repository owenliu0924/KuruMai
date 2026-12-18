import { loadSfx } from '../audio/engine';
import { browserPlatform, Skin, type Platform } from '../render/skin';
import { SKIN_FILES } from '../render/skinFiles';

/**
 * Where skins/, sfx/ and fonts/ live. In dev they are served from the site root
 * by Vite; in the library build they sit next to mai-chart.js.
 */
export function defaultAssetsBase(): string {
  const g = globalThis as { KURUMAI_ASSETS?: string; MAICANVAS_ASSETS?: string };
  if (g.KURUMAI_ASSETS) return g.KURUMAI_ASSETS;
  if (g.MAICANVAS_ASSETS) return g.MAICANVAS_ASSETS;
  try {
    // library build: chunks sit next to skins/, sfx/ and fonts/
    if (import.meta.env?.MODE === 'lib') return new URL(/* @vite-ignore */ './', import.meta.url).href;
    // site build: this chunk sits in assets/, next to skins/, sfx/ and fonts/. Going by the
    // script's own address works however the page itself is served (an iframe, srcdoc, a <base> tag).
    if (import.meta.env?.PROD) return new URL(/* @vite-ignore */ '../', import.meta.url).href;
    // dev server: public/ is served at the site base
    return new URL(import.meta.env?.BASE_URL ?? '/', document.baseURI).href;
  } catch {
    try {
      return new URL('./', document.baseURI).href;
    } catch {
      return '/';
    }
  }
}

const join = (base: string, p: string) => (base.endsWith('/') ? base : base + '/') + p;

/** Anything drawImage accepts that knows its own size. */
export type Img = CanvasImageSource & { width: number; height: number };

const sfx = new WeakMap<BaseAudioContext, Map<string, Promise<Map<string, AudioBuffer>>>>();
export function loadSfxFor(ctx: BaseAudioContext, base: string): Promise<Map<string, AudioBuffer>> {
  let m = sfx.get(ctx);
  if (!m) sfx.set(ctx, (m = new Map()));
  let p = m.get(base);
  if (!p) m.set(base, (p = loadSfx(ctx, join(base, 'sfx/'))));
  return p;
}

let font: Promise<void> | null = null;
/**
 * Loads the package fonts the UI uses: Inter for text and Share Tech Mono for times
 * and code. (The stage loads its own copies under its own family names.)
 */
export function loadUiFonts(base: string): Promise<void> {
  if (!font) {
    font = (async () => {
      if (typeof FontFace === 'undefined' || typeof document === 'undefined') return;
      const faces: [string, string, FontFaceDescriptors?][] = [
        ['MaiInter', 'fonts/Inter.ttf', { weight: '100 900' }],
        ['ShareTechMono', 'fonts/ShareTechMono-Regular.ttf'],
      ];
      await Promise.all(
        faces.map(async ([family, path, desc]) => {
          try {
            document.fonts.add(await loadFontFace(family, join(base, path), desc));
          } catch {
            /* fall back to system fonts */
          }
        }),
      );
    })();
  }
  return font;
}

/**
 * Loads a font by fetching its bytes first. Pages with a strict font-src (sandboxed
 * hosts) may refuse url() fonts even from their own files, but they allow fetch.
 */
export async function loadFontFace(family: string, url: string, desc?: FontFaceDescriptors): Promise<FontFace> {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    return await new FontFace(family, await res.arrayBuffer(), desc).load();
  } catch {
    return new FontFace(family, `url(${JSON.stringify(url)})`, desc).load();
  }
}

/** Decodes an image from a Blob or URL into something drawImage accepts. */
export async function loadImage(src: Blob | string): Promise<ImageBitmap | HTMLImageElement> {
  // URLs go through fetch so pages that only allow blob: images still work
  if (typeof src === 'string' && !src.startsWith('blob:') && !src.startsWith('data:')) {
    try {
      const res = await fetch(src);
      if (res.ok) src = await res.blob();
    } catch {
      /* fall through to <img> */
    }
  }
  if (typeof src !== 'string' && typeof createImageBitmap === 'function') return createImageBitmap(src);
  const url = typeof src === 'string' ? src : URL.createObjectURL(src);
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    if (typeof src !== 'string') setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/** Resolves after `ms` milliseconds. */
export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** fetch that gives up after `ms`, so one stuck request cannot hold up loading. */
export async function fetchWithTimeout(url: string, ms: number): Promise<Response> {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      ctl?.abort();
      reject(new Error(`Timed out after ${ms} ms: ${url}`));
    }, ms);
  });
  try {
    return await Promise.race([fetch(url, ctl ? { signal: ctl.signal } : undefined), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Decodes a skin image blob into an <img> (the renderer reads naturalWidth on some sprites),
 * falling back to createImageBitmap, and gives up after `ms`.
 */
export function decodeSkinBlob(blob: Blob, key: string, ms: number): Promise<HTMLImageElement | ImageBitmap> {
  const viaImg = new Promise<HTMLImageElement>((resolve, reject) => {
    if (typeof Image === 'undefined' || typeof URL?.createObjectURL !== 'function') return reject(new Error('no Image'));
    const img = new Image();
    const url = URL.createObjectURL(blob);
    img.onload = () => resolve(img);
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Could not decode ${key}`));
    };
    img.src = url;
  });
  const decoded = viaImg.catch((e) => {
    if (typeof createImageBitmap === 'function') return createImageBitmap(blob);
    throw e;
  });
  return Promise.race([decoded, sleep(ms).then(() => Promise.reject(new Error(`Decoding ${key} took over ${ms} ms`)))]);
}

const skins = new Map<string, Promise<Skin>>();

/**
 * Loads the note skin (skin/ under `base`): every file in SKIN_FILES, fetched with a timeout
 * so one stuck request cannot hold up loading. Missing sprites are drawn as nothing.
 */
/** Note sprite folders that the Deluxe skin replaces; everything else is shared. */
const DELUXE_DIRS = /^(Tap|Star|Hold|Slide)Skins\//;

export function loadSkin(
  base: string,
  opts: { name?: 'default' | 'deluxe'; timeoutMs?: number; onProgress?: (done: number, total: number, key: string) => void } = {},
): Promise<Skin> {
  if (opts.name === 'deluxe') {
    const key = join(base, 'skin-deluxe/');
    let d = skins.get(key);
    if (!d) {
      const files = SKIN_FILES.filter((f) => DELUXE_DIRS.test(f));
      d = Promise.all([loadSkin(base, { ...opts, name: 'default' }), loadFiles(key, files, opts.timeoutMs ?? 15000)]).then(([shared, over]) => shared.overlay(over));
      d.catch(() => skins.delete(key));
      skins.set(key, d);
    }
    return d;
  }
  const root = join(base, 'skin/');
  let p = skins.get(root);
  if (!p) {
    const ms = opts.timeoutMs ?? 15000;
    let done = 0;
    const platform: Platform = {
      createCanvas: browserPlatform.createCanvas,
      async loadImage(url) {
        try {
          const res = await fetchWithTimeout(url, ms);
          if (!res.ok) throw new Error(`${res.status} ${url}`);
          return await decodeSkinBlob(await res.blob(), url, ms);
        } finally {
          opts.onProgress?.(++done, SKIN_FILES.length, url.slice(root.length));
        }
      },
    };
    p = Skin.load(platform, root, SKIN_FILES);
    p.catch(() => skins.delete(root));
    skins.set(root, p);
  }
  return p;
}

function loadFiles(root: string, files: readonly string[], ms: number): Promise<Skin> {
  const platform: Platform = {
    createCanvas: browserPlatform.createCanvas,
    async loadImage(url) {
      const res = await fetchWithTimeout(url, ms);
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      return decodeSkinBlob(await res.blob(), url, ms);
    },
  };
  return Skin.load(platform, root, files);
}

/** Forgets loaded skins, so the next loadSkin fetches again (after a failed load). */
export function clearSkinCache() {
  skins.clear();
}
