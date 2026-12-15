import { clamp01, easeInOut } from "./store";

/**
 * The opening sequence, in seconds after assets finish loading (timed, not
 * scrolled), modelled on the reference: loader → wireframe building in a
 * plexus web → building fills from the top → ground ripples out → camera
 * swoops down into the full scene → panels lift and settle → UI types in.
 *
 * Scrolling is held until it finishes; any wheel/touch skips to the end.
 */
export const INTRO = {
  frame: 0.0, // frame + the empty site, seen from the drone
  wire: 0.4, // outlines trace themselves in, edge by edge
  fill: 3.4, // building fills solid from the top
  ground: 4.3, // ground, road and garden ripple outward
  swoop: 5.2, // camera dives into the full scene
  lift: 7.1, // panels lift, hover, settle
  ui: 7.9, // interface types in
  done: 9.3,
} as const;

export const intro = {
  /** performance.now() when the sequence started, or -1 while loading. */
  start: -1,
  /** The opening shot's assets are in; the intro starts once their shaders are compiled. */
  assets: false,
  skipped: false,
  /** 0..1 asset loading progress for the loader bar. */
  loaded: 0,
};

if (typeof window !== "undefined") (window as unknown as { __tosIntro: typeof intro }).__tosIntro = intro; // for the test scripts

/** Seconds into the intro (Infinity once finished or skipped). */
export function introTime() {
  // automated screenshot runs can pin the intro to a moment
  const pinned = typeof window !== "undefined" ? (window as unknown as { __tosIntroAt?: number }).__tosIntroAt : undefined;
  if (typeof pinned === "number") return pinned;
  if (intro.skipped) return Infinity;
  if (intro.start < 0) return -1;
  return (performance.now() - intro.start) / 1000;
}

export const introDone = () => introTime() >= INTRO.done;

/** Eased 0..1 progress between two intro beats. */
export function ip(a: number, b: number) {
  const s = introTime();
  if (s === Infinity) return 1;
  return easeInOut(clamp01((s - a) / (b - a)));
}
