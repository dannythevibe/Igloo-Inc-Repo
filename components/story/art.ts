import * as THREE from "three";
import { tier } from "./quality";
import { MONO, SERIF } from "./textures";

/**
 * The gallery's collection: public-domain masterpieces (images from Wikimedia
 * Commons, each marked public domain there; see public/assets/CREDITS.md),
 * resized to web sizes in public/assets/art/ (with a smaller `_lo` copy that
 * low-end devices load instead).
 */

export type Work = { slug: string; title: string; artist: string; year: string; aspect: number };

const W = (slug: string, title: string, artist: string, year: string, aspect: number): Work => ({ slug, title, artist, year, aspect });

/** The six reading paintings, in order (paintingSpot(i)); the About text is read beside them. */
export const READING: Work[] = [
  W("great_wave", "The Great Wave off Kanagawa", "Katsushika Hokusai", "c. 1831", 1.4884),
  W("wheat_cypresses", "Wheat Field with Cypresses", "Vincent van Gogh", "1889", 1.2711),
  W("kiss", "The Kiss", "Gustav Klimt", "1907–08", 0.9969),
  W("pearl_earring", "Girl with a Pearl Earring", "Johannes Vermeer", "c. 1665", 0.8443),
  W("grande_jatte", "A Sunday on La Grande Jatte", "Georges Seurat", "1884–86", 1.5023),
  W("impression_sunrise", "Impression, Sunrise", "Claude Monet", "1872", 1.289),
];

/** side 1 = the left (+z) wall as you walk in, -1 = the right wall; x along the hall. */
export type Hung = Work & { x: number; side: 1 | -1 };

/**
 * The rest of the collection along both long walls, between and around the
 * reading paintings (clear of their frames and labels).
 */
export const WALL: Hung[] = [
  // left wall (reading paintings at x = -48, -67, -86)
  { ...W("wanderer", "Wanderer above the Sea of Fog", "Caspar David Friedrich", "c. 1817", 0.7795), x: -43.5, side: 1 },
  { ...W("parasol", "Woman with a Parasol", "Claude Monet", "1875", 0.805), x: -53, side: 1 },
  { ...W("irises", "Irises", "Vincent van Gogh", "1889", 1.3088), x: -57.5, side: 1 },
  { ...W("ballet_class", "The Ballet Class", "Edgar Degas", "1871–74", 0.8707), x: -62, side: 1 },
  { ...W("red_fuji", "Fine Wind, Clear Morning", "Katsushika Hokusai", "c. 1830", 1.4988), x: -72.5, side: 1 },
  { ...W("scream", "The Scream", "Edvard Munch", "1893", 0.8055), x: -77, side: 1 },
  { ...W("rain_steam", "Rain, Steam and Speed", "J. M. W. Turner", "1844", 1.3389), x: -81.5, side: 1 },
  { ...W("cafe_terrace", "Café Terrace at Night", "Vincent van Gogh", "1888", 0.7975), x: -91.5, side: 1 },
  { ...W("venus", "The Birth of Venus", "Sandro Botticelli", "c. 1485", 1.592), x: -97.5, side: 1 },
  { ...W("flaming_june", "Flaming June", "Frederic Leighton", "1895", 0.9992), x: -104, side: 1 },
  // right wall (reading paintings at x = -57.5, -76.5, -95.5)
  { ...W("rainy_day", "Paris Street; Rainy Day", "Gustave Caillebotte", "1877", 1.3196), x: -43.5, side: -1 },
  { ...W("milkmaid", "The Milkmaid", "Johannes Vermeer", "c. 1660", 0.892), x: -48, side: -1 },
  { ...W("carnation_lily", "Carnation, Lily, Lily, Rose", "John Singer Sargent", "1885–86", 0.8852), x: -52.5, side: -1 },
  { ...W("moulin_galette", "Bal du moulin de la Galette", "Pierre-Auguste Renoir", "1876", 1.3417), x: -63, side: -1 },
  { ...W("shalott", "The Lady of Shalott", "John William Waterhouse", "1888", 1.3035), x: -68.5, side: -1 },
  { ...W("temeraire", "The Fighting Temeraire", "J. M. W. Turner", "1839", 1.346), x: -82.5, side: -1 },
  { ...W("sainte_victoire", "Mont Sainte-Victoire", "Paul Cézanne", "c. 1902–06", 1.2488), x: -88, side: -1 },
  { ...W("view_of_delft", "View of Delft", "Johannes Vermeer", "c. 1660–61", 1.2041), x: -100.5, side: -1 },
];

/** Small works in the lit niche at the far end, left to right as you face it. */
export const NICHE_WORKS: Work[] = [
  W("almond_blossom", "Almond Blossom", "Vincent van Gogh", "1890", 1.2661),
  W("sunflowers", "Sunflowers", "Vincent van Gogh", "1888", 0.7867),
  W("adele", "Portrait of Adele Bloch-Bauer I", "Gustav Klimt", "1907", 0.9992),
  W("water_lilies", "Water Lilies", "Claude Monet", "1906", 1.0407),
];

/** The image to load for a work (a smaller one on low-end devices). */
export const artUrl = (slug: string) => `/assets/art/${slug}${tier === "low" ? "_lo" : ""}.webp`;

/** Fit a work's aspect inside a box (max width, max height). */
export function fit(aspect: number, maxW: number, maxH: number) {
  let h = maxH;
  let w = h * aspect;
  if (w > maxW) {
    w = maxW;
    h = w / aspect;
  }
  return { w, h };
}

/** Prepare a loaded artwork texture. */
export function prepArt(t: THREE.Texture) {
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Wall labels for a set of works, drawn into one atlas (so they're a single draw call). */
export function labelAtlas(works: Work[]) {
  const cols = 4;
  const cw = 256;
  const ch = 112;
  const rows = Math.ceil(works.length / cols);
  const c = document.createElement("canvas");
  c.width = cols * cw;
  c.height = rows * ch;
  const ctx = c.getContext("2d")!;
  works.forEach((w, i) => {
    const x = (i % cols) * cw;
    const y = Math.floor(i / cols) * ch;
    ctx.fillStyle = "#f3efe8";
    ctx.fillRect(x, y, cw, ch);
    ctx.fillStyle = "#1b1712";
    ctx.font = `400 30px ${SERIF}`;
    let title = w.title;
    while (ctx.measureText(title).width > cw - 28 && title.length > 4) title = title.slice(0, -2) + "…";
    ctx.fillText(title, x + 14, y + 44);
    ctx.font = `500 15px ${MONO}`;
    ctx.globalAlpha = 0.65;
    ctx.fillText(`${w.artist.toUpperCase()}`.slice(0, 26), x + 14, y + 74);
    ctx.fillText(w.year, x + 14, y + 96);
    ctx.globalAlpha = 1;
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return { texture: t, cols, rows };
}

/** A small plaque for a reading painting: its About heading, and the work it hangs. */
export function readingPlaque(kicker: string, heading: string, w: Work) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#f3efe8";
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = "#1b1712";
  ctx.font = `600 20px ${MONO}`;
  ctx.fillText(kicker, 28, 46);
  ctx.font = `400 44px ${SERIF}`;
  let h = heading;
  while (ctx.measureText(h).width > 456 && h.length > 4) h = h.slice(0, -2) + "…";
  ctx.fillText(h, 26, 104);
  ctx.font = `400 26px ${SERIF}`;
  ctx.globalAlpha = 0.85;
  let t = `${w.title}`;
  while (ctx.measureText(t).width > 456 && t.length > 4) t = t.slice(0, -2) + "…";
  ctx.fillText(t, 28, 162);
  ctx.font = `500 16px ${MONO}`;
  ctx.globalAlpha = 0.6;
  ctx.fillText(`${w.artist.toUpperCase()} · ${w.year}`, 28, 196);
  ctx.fillText("TOS LABS · PERMANENT COLLECTION", 28, 232);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
