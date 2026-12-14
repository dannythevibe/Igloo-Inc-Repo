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
  frame: 0.0, // frame + tiny wireframe in the distance
  wire: 0.5, // outlines draw in, plexus spreads
  fill: 1.6, // building fills solid from the top
  ground: 2.4, // ground, road and garden ripple outward
  swoop: 3.3, // camera dives into the full scene
  lift: 5.0, // panels lift, hover, settle
  ui: 5.8, // interface types in
  done: 7.2,
} as const;

export const intro = {
  /** performance.now() when the sequence started, or -1 while loading. */
  start: -1,
  skipped: false,
  /** 0..1 asset loading progress for the loader bar. */
  loaded: 0,
};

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
