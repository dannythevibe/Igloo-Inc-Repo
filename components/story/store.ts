/**
 * Shared scroll + pointer state for the TOS Labs story.
 *
 * Scroll is measured in "units": window.scrollY / window.innerHeight, so one
 * unit is one screen of scrolling. `t` is a smoothed copy of the raw value and
 * the whole scene is a function of `t`.
 *
 * A "gate" can hold the visitor at a point in the story (the conversation in
 * the server room) until they choose to continue.
 */

type Listener = (t: number) => void;

export const story = {
  raw: 0,
  t: 0,
  pointer: { x: 0, y: 0, active: false },
  /** Scroll can't pass this unit while set. */
  gate: Infinity,
  /** …nor go back above this one (the lift holds you while it takes you down). */
  floor: -Infinity,
  /** The lift is riding on its own: the visitor's scrolling is ignored until it arrives. */
  auto: false,
  /** Programmatic jumps through the lift (header links, the board) don't call it: until this time (ms). */
  noLiftUntil: 0,
  /** Painting currently opened in the hallway (index), or -1. */
  painting: -1,
  /** Product category filter in the projects section. */
  filter: "All",
  /** Set once the visitor says they're ready in the server room. */
  ready: false,
  /**
   * The stop at reception: walking up ("away"), the receptionist greeting them ("talk"),
   * choosing on the directory board ("board"), then on their way ("done").
   */
  reception: "away" as "away" | "talk" | "board" | "done",
  /** Looking around at reception: the turn (radians, + is to the left), eased towards `target`. */
  look: { yaw: 0, target: 0 },
};

const listeners = new Set<Listener>();
export function subscribe(fn: Listener) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Notify React-side listeners after imperative state changes (gate, painting). */
export function emit() {
  listeners.forEach((fn) => fn(story.t));
}

/** Where the camera is, so heavy groups can hide when they can't be seen. */
export const viewer = { inside: false, z: 999, /** up on the corridor floor (or riding up to it) */ upstairs: false, /** the frozen shadows need redrawing */ shadowDirty: false };

let started = false;
export function startStoryLoop() {
  if (started) return;
  started = true;

  const read = () => {
    const vh = Math.max(1, window.innerHeight);
    let u = window.scrollY / vh;
    if (u > story.gate) {
      u = story.gate;
      window.scrollTo(0, story.gate * vh);
    }
    if (u < story.floor) {
      u = story.floor;
      window.scrollTo(0, story.floor * vh);
    }
    story.raw = u;
  };
  read();
  story.t = story.raw;
  window.addEventListener("scroll", read, { passive: true });
  window.addEventListener("resize", read);
  window.addEventListener(
    "pointermove",
    (e) => {
      story.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      story.pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
      story.pointer.active = true;
    },
    { passive: true },
  );
  document.documentElement.addEventListener("pointerleave", () => {
    story.pointer.active = false;
  });

  let last = performance.now();
  const tick = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const k = 1 - Math.exp(-dt * 6);
    story.t += (story.raw - story.t) * k;
    if (Math.abs(story.raw - story.t) < 0.0005) story.t = story.raw;
    listeners.forEach((fn) => fn(story.t));
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

export const scrollToUnit = (u: number, smooth = true) =>
  window.scrollTo({ top: u * window.innerHeight, behavior: smooth ? "smooth" : "auto" });

// ── math helpers ─────────────────────────────────────────────────────────────
export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const smoothstep = (a: number, b: number, x: number) => {
  const u = clamp01((x - a) / (b - a));
  return u * u * (3 - 2 * u);
};
export const easeInOut = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
export const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
/** 0→1→0 bump centred on c with half-width w. */
export const bump = (t: number, c: number, w: number) => Math.exp(-((t - c) ** 2) / (2 * w * w));
/** Progress through [a, b], clamped. */
export const prog = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
