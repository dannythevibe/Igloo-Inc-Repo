/**
 * Device quality tiers. Phones and low-power devices get the same story with
 * lighter settings: lower resolution, cheaper reflections, fewer particles and
 * grass blades, simplified glass and lighter post-processing.
 *
 * Override with ?quality=low|medium|high for testing.
 */
export type Tier = "low" | "medium" | "high";

function detect(): Tier {
  if (typeof window === "undefined") return "high";
  const forced = new URLSearchParams(location.search).get("quality");
  if (forced === "low" || forced === "medium" || forced === "high") return forced;
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const small = Math.min(window.screen.width, window.screen.height) < 820;
  const cores = navigator.hardwareConcurrency || 4;
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  if ((coarse && small) || cores <= 4 || mem <= 4) return "low";
  if (coarse || cores <= 8 || mem <= 8) return "medium";
  return "high";
}

export const tier: Tier = detect();
export const isTouch = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

const TABLE = {
  low: { dpr: 1.15, shadowMap: 1024, reflections: false, glass: false, ao: false, particles: 0.3, grass: 0.25, multisample: 0, bloom: true, texRes: "1k", hdri: "1k", clouds: 0.5 },
  medium: { dpr: 1.35, shadowMap: 1024, reflections: false, glass: false, ao: false, particles: 0.6, grass: 0.5, multisample: 0, bloom: true, texRes: "1k", hdri: "1k", clouds: 0.75 },
  high: { dpr: 1.6, shadowMap: 2048, reflections: true, glass: true, ao: true, particles: 1, grass: 0.8, multisample: 2, bloom: true, texRes: "2k", hdri: "1k", clouds: 1 },
} as const;

export const Q = TABLE[tier];
/** Scale a particle/instance count for the current tier. */
export const qCount = (n: number, kind: "particles" | "grass" = "particles") => Math.max(1, Math.round(n * Q[kind]));
