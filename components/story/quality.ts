/**
 * Device quality tiers. Phones and low-power devices get the same story with
 * lighter settings: lower resolution, cheaper reflections, fewer particles and
 * grass blades, simplified glass and lighter post-processing.
 *
 * Override with ?quality=low|medium|high for testing.
 */
export type Tier = "low" | "medium" | "high";

/** Integrated laptop graphics and older phone GPUs: plenty for the story, if it's drawn leaner. */
function weakGpu() {
  try {
    const g = document.createElement("canvas").getContext("webgl2");
    const ext = g?.getExtension("WEBGL_debug_renderer_info");
    const name = g && ext ? String(g.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "";
    g?.getExtension("WEBGL_lose_context")?.loseContext();
    return /Intel|UHD|Iris|HD Graphics|Mali-[GT][1-7]|Adreno \(TM\) [1-6]|PowerVR|SwiftShader|llvmpipe/i.test(name);
  } catch {
    return false;
  }
}

function detect(): Tier {
  if (typeof window === "undefined") return "high";
  const forced = new URLSearchParams(location.search).get("quality");
  if (forced === "low" || forced === "medium" || forced === "high") return forced;
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const small = Math.min(window.screen.width, window.screen.height) < 820;
  const cores = navigator.hardwareConcurrency || 4;
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  if ((coarse && small) || cores <= 4 || mem <= 4 || weakGpu()) return "low";
  if (coarse || cores <= 8 || mem <= 8) return "medium";
  return "high";
}

export const tier: Tier = detect();
export const isTouch = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
/**
 * Phones and tablets: the same rooms in a quarter of the memory where it counts (baked light,
 * big painted screens, reflection captures). iOS Safari closes a page that uses too much,
 * which leaves it blank. (?lean forces it, for testing.)
 */
export const LEAN = isTouch || (typeof window !== "undefined" && new URLSearchParams(location.search).has("lean"));

const TABLE = {
  low: { pixels: 0.8e6, dpr: 1, shadowMap: 2048, reflections: false, glass: false, ao: false, particles: 0.3, grass: 0.25, multisample: 0, bloom: true, texRes: "1k", hdri: "1k", clouds: 0.5 },
  medium: { pixels: 2.2e6, dpr: 1.35, shadowMap: 2048, reflections: false, glass: false, ao: true, particles: 0.6, grass: 0.5, multisample: 0, bloom: true, texRes: "1k", hdri: "1k", clouds: 0.75 },
  // no MSAA on any tier (SMAA smooths the edges instead): a multisampled frame can't be resolved while the
  // coin's glass rim renders the scene into its own buffer, and from the server room on the screen came out
  // grey or black (GL_INVALID_OPERATION: glBlitFramebuffer, depth/stencil format combination not allowed)
  high: { pixels: 4.5e6, dpr: 1.6, shadowMap: 4096, reflections: true, glass: true, ao: true, particles: 1, grass: 0.8, multisample: 0, bloom: true, texRes: "2k", hdri: "1k", clouds: 1 },
} as const;

type Settings = (typeof TABLE)[Tier];
/**
 * Phones: half-size ground and wall textures and shadow map (on a phone screen they look the
 * same), and the memory that frees spent on sharpness: up to 2× resolution on a 3× screen,
 * where 1× looked soft. (The site still steps resolution down if frames drop.)
 */
export const Q: Settings = LEAN ? ({ ...TABLE[tier], texRes: "512", shadowMap: 1024, dpr: 2, pixels: 1.6e6 } as unknown as Settings) : TABLE[tier];
/** Depth of field and mirror floors are reserved for high-end devices. */
export const HIGH = tier === "high";
/** Scale a particle/instance count for the current tier. */
export const qCount = (n: number, kind: "particles" | "grass" = "particles") => Math.max(1, Math.round(n * Q[kind]));

/** Testing only: ?off=ao,bloom,post,shadows,grass,people,… switches features off to find what costs frames. */
export const OFF = new Set(typeof window === "undefined" ? [] : (new URLSearchParams(location.search).get("off") || "").split(",").filter(Boolean));
if (typeof window !== "undefined") (window as unknown as { __tosTier: string }).__tosTier = tier;

/**
 * The canvas resolution: as sharp as the device allows, but never more pixels
 * than its GPU can shade at a steady frame rate (the pixel budget per tier).
 * The interface is HTML on top, so text stays crisp whatever this is.
 */
export function budgetDpr() {
  if (typeof window === "undefined") return Q.dpr;
  const css = Math.max(1, window.innerWidth * window.innerHeight);
  const fit = Math.sqrt(Q.pixels / css);
  return +Math.max(0.6, Math.min(Q.dpr, window.devicePixelRatio || 1, fit)).toFixed(2);
}
