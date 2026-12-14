/**
 * Shared scroll + pointer state for the lab experience.
 *
 * Scroll is measured in "units" = window.scrollY / window.innerHeight, so one
 * unit is one screen of scrolling. `t` is a smoothed copy of the raw value; the
 * whole scene (camera, coin, PC, overlays) is a pure function of `t`.
 */

type Listener = (t: number) => void;

export const lab = {
  raw: 0,
  t: 0,
  /** Pointer in normalized device coords (-1..1), null when outside the window. */
  pointer: { x: 0, y: 0, active: false },
};

const listeners = new Set<Listener>();

export function subscribe(fn: Listener) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

let started = false;
export function startLabLoop() {
  if (started) return;
  started = true;

  const read = () => {
    lab.raw = window.scrollY / Math.max(1, window.innerHeight);
  };
  read();
  lab.t = lab.raw;
  window.addEventListener("scroll", read, { passive: true });
  window.addEventListener("resize", read);

  window.addEventListener(
    "pointermove",
    (e) => {
      lab.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      lab.pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
      lab.pointer.active = true;
    },
    { passive: true },
  );
  document.documentElement.addEventListener("pointerleave", () => {
    lab.pointer.active = false;
  });

  let last = performance.now();
  const tick = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    // Frame-rate independent smoothing toward the real scroll position.
    const k = 1 - Math.exp(-dt * 7);
    lab.t += (lab.raw - lab.t) * k;
    if (Math.abs(lab.raw - lab.t) < 0.0005) lab.t = lab.raw;
    listeners.forEach((fn) => fn(lab.t));
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// ── math helpers ─────────────────────────────────────────────────────────────
export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const smoothstep = (a: number, b: number, x: number) => {
  const u = clamp01((x - a) / (b - a));
  return u * u * (3 - 2 * u);
};
export const easeInOut = (u: number) =>
  u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
export const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
