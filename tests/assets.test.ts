// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { decodeSkinBlob, fetchWithTimeout } from '../src/player/assets';

describe('asset loading never hangs', () => {
  it('gives up on a request that never answers', async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (() => new Promise(() => {})) as typeof fetch;
    try {
      await expect(fetchWithTimeout('skins/x.png', 30)).rejects.toThrow(/Timed out/);
    } finally {
      globalThis.fetch = real;
    }
  });

  it('gives up on an image that never decodes', async () => {
    // happy-dom never fires load or error for a blob image, which is exactly a stuck decode
    const bm = globalThis.createImageBitmap;
    (globalThis as { createImageBitmap?: unknown }).createImageBitmap = undefined;
    try {
      await expect(decodeSkinBlob(new Blob(['x'], { type: 'image/png' }), 'tap', 30)).rejects.toThrow(/tap/);
    } finally {
      (globalThis as { createImageBitmap?: unknown }).createImageBitmap = bm;
    }
  });
});
