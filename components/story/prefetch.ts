import manifest from "virtual:asset-manifest";
import { LEAN, Q, tier } from "./quality";

/**
 * Before the visitor is let in, every file the whole story uses on this device is downloaded:
 * models, textures, baked light, paintings, the presenter's video. The loader can't finish
 * until the last byte is in (see Loader in Overlays.tsx), however long that takes.
 *
 * The files land in the browser's cache, not in graphics memory: each room still goes onto
 * the GPU only as you reach it (see Stream.tsx), straight from the cache, so a phone never
 * holds the whole site at once (iOS Safari closes a page that uses too much memory).
 *
 * Which copy a device uses follows the same rules as the code that loads it:
 * phones take the `-1k` baked light and `_512` ground textures, the lowest tier the `_lo`
 * paintings, and the sky and wall textures follow Q.hdri / Q.texRes.
 */

const has = new Set(manifest.map(([p]) => p));

function wanted(p: string) {
  // ground and wall textures: name_{512,1k,2k}.webp
  const tex = p.match(/^\/assets\/textures\/(.+)_(512|1k|2k)\.webp$/);
  if (tex) return LEAN ? tex[2] === "512" : tex[2] === "1k" || tex[2] === Q.texRes;
  // the sky
  const sky = p.match(/^\/assets\/hdri\/.+_(1k|2k)\.hdr$/);
  if (sky) return sky[1] === Q.hdri;
  // paintings: name.webp, or name_lo.webp on the lowest tier
  if (p.startsWith("/assets/art/")) return p.endsWith("_lo.webp") === (tier === "low");
  // baked light and AO: name.webp, with a half-size name-1k.webp for phones
  if (p.endsWith("-1k.webp")) return LEAN;
  if (p.endsWith(".webp") && has.has(p.replace(/\.webp$/, "-1k.webp"))) return !LEAN;
  // draco: three uses the WebAssembly decoder where it can
  if (p.startsWith("/draco/")) return typeof WebAssembly === "object" ? !p.endsWith("draco_decoder.js") : p.endsWith("draco_decoder.js");
  return true;
}

const files = manifest.filter(([p]) => wanted(p));

export const prefetch = {
  total: files.reduce((s, [, n]) => s + n, 0),
  loaded: 0,
  done: false,
  /** the presenter's video, kept whole so it plays from memory (video elements fetch in ranges) */
  blobs: new Map<string, string>(),
};

/** First the opening shot's files, then the rest in story order (folder order is close enough). */
const FIRST = /^\/assets\/(hdri|textures|lab|models|people|vehicles|props)\//;
const queue = [...files.filter(([p]) => FIRST.test(p)), ...files.filter(([p]) => !FIRST.test(p))];

async function get(path: string, size: number) {
  let got = 0;
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(path, { credentials: "same-origin" });
      if (!res.ok || !res.body) throw new Error(`${res.status}`);
      const keep = path.endsWith(".mp4");
      const parts: Uint8Array[] = [];
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (keep) parts.push(value);
        // progress counts the file's real size, even if the server compressed it on the way
        const step = Math.min(value.byteLength, size - got);
        got += step;
        prefetch.loaded += step;
      }
      prefetch.loaded += size - got; // whatever compression saved
      got = size;
      if (keep) prefetch.blobs.set(path, URL.createObjectURL(new Blob(parts as BlobPart[], { type: "video/mp4" })));
      return;
    } catch {
      // a dropped connection: start this file again (the loader waits), backing off up to 5 s
      prefetch.loaded -= got;
      got = 0;
      await new Promise((r) => setTimeout(r, Math.min(5000, 500 * 2 ** attempt)));
    }
  }
}

let started: Promise<void> | null = null;
/** Start downloading everything (once). Resolves when every file is in. */
export function startPrefetch() {
  started ??= (async () => {
    let i = 0;
    const worker = async () => {
      while (i < queue.length) {
        const [p, n] = queue[i++];
        await get(p, n);
      }
    };
    // six at a time, like a browser's own limit per site, so the page's code still gets through
    await Promise.all(Array.from({ length: 6 }, worker));
    prefetch.loaded = prefetch.total;
    prefetch.done = true;
  })();
  return started;
}

/** The URL to play a prefetched video from (a blob in memory), or the original. */
export const prefetched = (url: string) => prefetch.blobs.get(url) ?? url;

if (typeof window !== "undefined") (window as unknown as { __tosPrefetch: typeof prefetch }).__tosPrefetch = prefetch; // for the test scripts
