/**
 * Day and night (the site's light and dark mode).
 *
 * By default it follows the visitor's own clock, so it's day or night wherever
 * they are; a toggle in the header overrides it (remembered on this device).
 * `theme.night` eases between 0 (day) and 1 (night) so a switch is a gentle
 * dusk or dawn, never a flash. The 3D scene reads `theme.night` every frame;
 * the interface follows `data-theme` on <html>.
 */

export type ThemeMode = "auto" | "day" | "night";

const KEY = "tos-theme";

/** Night by the local clock: before 6:30 in the morning or from 18:45 in the evening. */
export function clockSaysNight(d = new Date()) {
  const h = d.getHours() + d.getMinutes() / 60;
  return h < 6.5 || h >= 18.75;
}

function readMode(): ThemeMode {
  try {
    const q = new URLSearchParams(location.search).get("theme");
    if (q === "day" || q === "night") return q;
    const v = localStorage.getItem(KEY);
    if (v === "day" || v === "night") return v;
  } catch {
    /* storage unavailable */
  }
  return "auto";
}

const startMode = readMode();
const startNight = startMode === "night" || (startMode === "auto" && clockSaysNight());

export const theme = {
  mode: startMode,
  /** where it's heading */
  isNight: startNight,
  /** 0 day … 1 night, eased */
  night: startNight ? 1 : 0,
};

const listeners = new Set<() => void>();
export function subscribeTheme(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function apply() {
  document.documentElement.dataset.theme = theme.isNight ? "night" : "day";
  document.documentElement.style.colorScheme = theme.isNight ? "dark" : "light";
  listeners.forEach((f) => f());
}

export function setThemeMode(mode: ThemeMode) {
  theme.mode = mode;
  try {
    if (mode === "auto") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, mode);
  } catch {
    /* ignore */
  }
  theme.isNight = mode === "night" || (mode === "auto" && clockSaysNight());
  apply();
}

/** The header toggle: flip to the other one (and stop following the clock). */
export function toggleTheme() {
  setThemeMode(theme.isNight ? "day" : "night");
}

let started = false;
/** Ease `theme.night` towards its target and keep "auto" in step with the clock. */
export function startTheme() {
  if (started) return;
  started = true;
  apply();
  let last = performance.now();
  const tick = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const target = theme.isNight ? 1 : 0;
    // about 1.5 s from day to night
    theme.night += (target - theme.night) * (1 - Math.exp(-dt * 3));
    if (Math.abs(target - theme.night) < 0.001) theme.night = target;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  // the evening comes while the page is open
  window.setInterval(() => {
    if (theme.mode !== "auto") return;
    const n = clockSaysNight();
    if (n !== theme.isNight) {
      theme.isNight = n;
      apply();
    }
  }, 60_000);
}

// set straight away, so the loader is already in the right colours
if (typeof document !== "undefined") document.documentElement.dataset.theme = theme.isNight ? "night" : "day";
