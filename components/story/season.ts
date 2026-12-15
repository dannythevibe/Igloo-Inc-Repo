/**
 * The holiday season: snow outside and a tree in the lobby, from 1 December to
 * 6 January (by the visitor's own calendar). Visitors can switch it off with
 * the snowflake button in the header; the choice is remembered.
 *
 * Testing: ?season=winter forces it on, ?season=off forces it off.
 */

const KEY = "tos-winter";

function inSeason(d = new Date()) {
  const m = d.getMonth();
  return m === 11 || (m === 0 && d.getDate() <= 6);
}

const forced = typeof window === "undefined" ? null : new URLSearchParams(location.search).get("season");

export const season = {
  /** Is it the holiday season at all (shows the toggle)? */
  available: forced === "winter" || (forced !== "off" && inSeason()),
  /** Is the winter layer on right now? */
  on: false,
  /** 0..1, eased, for fading snow in and out. */
  amount: 0,
};

const read = () => {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
};
season.on = season.available && (forced === "winter" || read());
season.amount = season.on ? 1 : 0;

const listeners = new Set<() => void>();
export function subscribeSeason(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function toggleWinter() {
  if (!season.available) return;
  season.on = !season.on;
  try {
    localStorage.setItem(KEY, season.on ? "on" : "off");
  } catch {
    // private mode: the choice lasts for this visit
  }
  listeners.forEach((fn) => fn());
}
