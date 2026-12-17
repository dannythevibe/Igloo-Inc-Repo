import * as THREE from "three";
import type { Painting, Product } from "./content";
import { LEAN } from "./quality";

/**
 * On phones (LEAN), a big canvas texture is uploaded at half size: a quarter of the memory.
 * Call it again after repainting the source canvas.
 */
export function lean<T extends THREE.Texture>(t: T): T {
  t.needsUpdate = true;
  const src = (t.userData.leanSrc ?? t.image) as HTMLCanvasElement;
  if (!LEAN || src.width * src.height < 1.2e6) return t;
  let c = t.userData.lean as HTMLCanvasElement | undefined;
  if (!c) {
    c = document.createElement("canvas");
    c.width = src.width >> 1;
    c.height = src.height >> 1;
    t.userData.lean = c;
    t.userData.leanSrc = src;
    t.image = c;
  }
  c.getContext("2d")!.drawImage(src, 0, 0, c.width, c.height);
  return t;
}

/** Every texture is drawn in code: no image downloads, no third-party art. */

export const SERIF = '"Inter", system-ui, sans-serif';
export const SANS = '"Inter", system-ui, sans-serif';
export const MONO = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';

function canvas(w: number, h = w) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d", { willReadFrequently: false })!] as const;
}

function tex(c: HTMLCanvasElement, repeat?: [number, number], srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}

// ── value noise ──────────────────────────────────────────────────────────────
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tileable fbm noise field, values 0..1. */
function fbm(size: number, seed: number, octaves = 5, base = 4) {
  const out = new Float32Array(size * size);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const cells = base << o;
    const r = rng(seed + o * 101);
    const grid = new Float32Array(cells * cells).map(() => r());
    const s = size / cells;
    for (let y = 0; y < size; y++) {
      const gy = y / s;
      const y0 = Math.floor(gy) % cells;
      const y1 = (y0 + 1) % cells;
      let fy = gy - Math.floor(gy);
      fy = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < size; x++) {
        const gx = x / s;
        const x0 = Math.floor(gx) % cells;
        const x1 = (x0 + 1) % cells;
        let fx = gx - Math.floor(gx);
        fx = fx * fx * (3 - 2 * fx);
        const a = grid[y0 * cells + x0];
        const b = grid[y0 * cells + x1];
        const c = grid[y1 * cells + x0];
        const d = grid[y1 * cells + x1];
        out[y * size + x] += amp * ((a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy);
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

function paintField(
  ctx: CanvasRenderingContext2D,
  size: number,
  field: Float32Array,
  color: (v: number, i: number) => [number, number, number],
) {
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const [r, g, b] = color(field[i], i);
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

// ── desert ───────────────────────────────────────────────────────────────────
export function concreteTexture() {
  const S = 1024;
  const [c, ctx] = canvas(S);
  const f = fbm(S, 11, 6, 3);
  const r = rng(5);
  paintField(ctx, S, f, (v) => {
    const speck = (r() - 0.5) * 22;
    const l = 150 + (v - 0.5) * 70 + speck;
    return [l + 6, l + 2, l - 6];
  });
  // board-formed concrete: faint horizontal pour lines and form-tie holes
  ctx.globalAlpha = 0.16;
  ctx.strokeStyle = "#5a554c";
  for (let y = 0; y < S; y += 128) {
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(S, y + 0.5);
    ctx.stroke();
  }
  ctx.fillStyle = "#4a463f";
  for (let y = 64; y < S; y += 128) for (let x = 64; x < S; x += 256) {
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  // rain streaks
  ctx.globalAlpha = 0.07;
  for (let i = 0; i < 60; i++) {
    const x = r() * S;
    const w = 4 + r() * 30;
    const g = ctx.createLinearGradient(0, 0, 0, S);
    g.addColorStop(0, "rgba(60,55,48,0.9)");
    g.addColorStop(1, "rgba(60,55,48,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x, r() * S * 0.5, w, S * (0.3 + r() * 0.6));
  }
  // hairline cracks
  ctx.globalAlpha = 0.35;
  ctx.strokeStyle = "#3d3933";
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 9; i++) {
    let x = r() * S;
    let y = r() * S;
    ctx.beginPath();
    ctx.moveTo(x, y);
    let a = r() * Math.PI * 2;
    for (let s = 0; s < 40; s++) {
      a += (r() - 0.5) * 0.9;
      x += Math.cos(a) * 9;
      y += Math.sin(a) * 9;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return tex(c, [1, 1]);
}

export function sandTexture() {
  const S = 1024;
  const [c, ctx] = canvas(S);
  const f = fbm(S, 23, 6, 4);
  const r = rng(9);
  paintField(ctx, S, f, (v, i) => {
    const x = i % S;
    const y = (i / S) | 0;
    const ripple = Math.sin((y + Math.sin(x * 0.02) * 18 + v * 40) * 0.16) * 6;
    const grain = (r() - 0.5) * 26;
    const l = (v - 0.5) * 60 + ripple + grain;
    return [196 + l, 160 + l * 0.9, 116 + l * 0.75];
  });
  return tex(c, [40, 40]);
}

/** Soft billowing puff used for dust clouds. */
export function puffTexture() {
  const S = 256;
  const [c, ctx] = canvas(S);
  const f = fbm(S, 41, 5, 3);
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const dx = x / S - 0.5;
      const dy = y / S - 0.5;
      const d = Math.sqrt(dx * dx + dy * dy) * 2;
      const fall = Math.max(0, 1 - d);
      const a = Math.max(0, fall * fall * (0.35 + f[i] * 1.2) - 0.08);
      img.data[i * 4] = 255;
      img.data[i * 4 + 1] = 255;
      img.data[i * 4 + 2] = 255;
      img.data[i * 4 + 3] = Math.min(255, a * 255);
    }
  ctx.putImageData(img, 0, 0);
  return tex(c, undefined, false);
}

// ── hallway ──────────────────────────────────────────────────────────────────
export function tileTexture() {
  const S = 1024;
  const [c, ctx] = canvas(S);
  const f = fbm(S, 7, 4, 4);
  paintField(ctx, S, f, (v) => {
    const l = 92 + (v - 0.5) * 18;
    return [l + 8, l + 4, l - 4];
  });
  ctx.strokeStyle = "rgba(20,16,12,0.65)";
  ctx.lineWidth = 3;
  for (let i = 0; i <= S; i += S / 4) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, S);
    ctx.moveTo(0, i);
    ctx.lineTo(S, i);
    ctx.stroke();
  }
  return tex(c, [3, 30]);
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number) {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > maxW && line) {
      lines.push(line);
      line = w;
    } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

/** A framed abstract painting with its title worked into the composition. */
export function paintingTexture(p: Painting, index: number) {
  const W = 1024;
  const H = 1280;
  const [c, ctx] = canvas(W, H);
  const [dark, accent, light] = p.palette;
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, W, H);

  // artwork area
  const ax = 70;
  const ay = 70;
  const aw = W - 140;
  const ah = 820;
  ctx.save();
  ctx.beginPath();
  ctx.rect(ax, ay, aw, ah);
  ctx.clip();
  ctx.fillStyle = dark;
  ctx.fillRect(ax, ay, aw, ah);
  const r = rng(100 + index * 17);
  // layered brush fields
  for (let i = 0; i < 26; i++) {
    const x = ax + r() * aw;
    const y = ay + r() * ah;
    const rad = 80 + r() * 320;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    const col = i % 3 === 0 ? accent : i % 3 === 1 ? light : dark;
    g.addColorStop(0, col + (i % 3 === 1 ? "33" : "aa"));
    g.addColorStop(1, col + "00");
    ctx.fillStyle = g;
    ctx.fillRect(ax, ay, aw, ah);
  }
  // architectural strokes: a nod to the building outside
  ctx.strokeStyle = light + "cc";
  ctx.lineWidth = 3;
  for (let i = 0; i < 7; i++) {
    const x = ax + 60 + r() * (aw - 220);
    const y = ay + 80 + r() * (ah - 260);
    ctx.strokeRect(x, y, 80 + r() * 260, 40 + r() * 200);
  }
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  ctx.arc(ax + aw * (0.25 + r() * 0.5), ay + ah * (0.2 + r() * 0.4), 60 + r() * 70, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  // canvas grain
  for (let i = 0; i < 9000; i++) {
    ctx.fillStyle = r() > 0.5 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.07)";
    ctx.fillRect(ax + r() * aw, ay + r() * ah, 2, 2);
  }
  ctx.restore();

  // caption
  ctx.fillStyle = dark;
  ctx.font = `600 30px ${MONO}`;
  ctx.fillText(p.kicker, ax, 965);
  ctx.font = `400 88px ${SERIF}`;
  let y = 1060;
  for (const l of wrap(ctx, p.title, aw)) {
    ctx.fillText(l, ax - 4, y);
    y += 84;
  }
  ctx.font = `500 26px ${MONO}`;
  ctx.globalAlpha = 0.55;
  ctx.fillText("CLICK TO READ", ax, H - 60);
  ctx.globalAlpha = 1;
  return tex(c);
}

// ── vault / projects ─────────────────────────────────────────────────────────
/** Frosted card art: watery colour fields behind a monospace title. */
export function cardTexture(p: Product, index: number, total: number) {
  const W = 1600;
  const H = 1000;
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = "#0c0d10";
  ctx.fillRect(0, 0, W, H);
  const r = rng(500 + index * 31);
  for (let i = 0; i < 40; i++) {
    const x = r() * W;
    const y = r() * H;
    const rad = 60 + r() * 380;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    const col = i % 4 === 0 ? "#ffffff" : p.color;
    g.addColorStop(0, col + (i % 4 === 0 ? "22" : "77"));
    g.addColorStop(1, col + "00");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  // horizontal smear lines, like a paused video frame
  for (let i = 0; i < 120; i++) {
    ctx.fillStyle = `rgba(255,255,255,${0.02 + r() * 0.05})`;
    ctx.fillRect(r() * W * 0.5, r() * H, W * (0.2 + r() * 0.6), 1 + r() * 3);
  }
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(245,245,242,0.95)";
  ctx.font = `500 128px ${MONO}`;
  const words = p.name.toUpperCase().split(" ");
  const lines = words.length > 1 ? [words.slice(0, Math.ceil(words.length / 2)).join(" "), words.slice(Math.ceil(words.length / 2)).join(" ")] : words;
  lines.forEach((l, i) => ctx.fillText(l, W / 2, H / 2 + (i - (lines.length - 1) / 2) * 130 + 40));
  ctx.font = `500 30px ${MONO}`;
  ctx.fillStyle = "rgba(245,245,242,0.6)";
  ctx.fillText(`${String(index + 1).padStart(2, "0")} / ${String(total).padStart(2, "0")}  ·  ${p.category.toUpperCase()}  ·  ${p.status.toUpperCase()}`, W / 2, H - 90);
  return lean(tex(c));
}

/** Green code screens for the final room. */
export function greenScreenTexture(seed: number) {
  const W = 512;
  const H = 320;
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = "#020805";
  ctx.fillRect(0, 0, W, H);
  const r = rng(seed);
  ctx.font = `500 14px ${MONO}`;
  for (let y = 18; y < H; y += 18) {
    let line = "";
    const n = 8 + Math.floor(r() * 50);
    for (let i = 0; i < n; i++) line += r() > 0.85 ? " " : "01{}<>/=+tos"[Math.floor(r() * 12)];
    ctx.fillStyle = `rgba(80,255,150,${0.35 + r() * 0.6})`;
    ctx.fillText(line, 12 + r() * 30, y);
  }
  return tex(c, [1, 1]);
}

// ── lobby + gallery ──────────────────────────────────────────────────────────
/** Polished marble with soft grey veins. */
export function marbleTexture(base = "#e9e5de", vein = "rgba(120,115,108,0.35)", seed = 3) {
  const S = 1024;
  const [c, ctx] = canvas(S);
  const f = fbm(S, seed, 5, 3);
  paintField(ctx, S, f, (v) => {
    const b = parseInt(base.slice(1), 16);
    const k = (v - 0.5) * 18;
    return [((b >> 16) & 255) + k, ((b >> 8) & 255) + k, (b & 255) + k];
  });
  const r = rng(seed * 7);
  ctx.strokeStyle = vein;
  for (let i = 0; i < 14; i++) {
    ctx.lineWidth = 0.6 + r() * 2.2;
    let x = r() * S;
    let y = r() * S;
    ctx.beginPath();
    ctx.moveTo(x, y);
    let a = r() * Math.PI * 2;
    for (let s = 0; s < 70; s++) {
      a += (r() - 0.5) * 0.5;
      x += Math.cos(a) * 14;
      y += Math.sin(a) * 14;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return tex(c, [1, 1]);
}

/** Dark, painterly figurative canvases for the gallery (no text). */
export function artTexture(p: Painting, index: number) {
  const W = 768;
  const H = 976;
  const [c, ctx] = canvas(W, H);
  const [dark, accent, light] = p.palette;
  ctx.fillStyle = dark;
  ctx.fillRect(0, 0, W, H);
  const r = rng(300 + index * 13);
  // layered washes
  for (let i = 0; i < 40; i++) {
    const x = r() * W;
    const y = r() * H;
    const rad = 60 + r() * 360;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    const col = i % 4 === 0 ? light : accent;
    g.addColorStop(0, col + (i % 4 === 0 ? "22" : "55"));
    g.addColorStop(1, col + "00");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  // each canvas gets its own subject, loosely painted
  ctx.fillStyle = light + "d0";
  const figure = (cx: number, top: number, scale: number, seated = false) => {
    ctx.beginPath();
    ctx.ellipse(cx, top, 30 * scale, 38 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx - 36 * scale, top + 60 * scale);
    const bottom = top + (seated ? 330 : 560) * scale;
    ctx.quadraticCurveTo(cx - 110 * scale, top + 300 * scale, cx - (seated ? 190 : 140) * scale, bottom);
    ctx.lineTo(cx + (seated ? 190 : 140) * scale, bottom);
    ctx.quadraticCurveTo(cx + 110 * scale, top + 300 * scale, cx + 36 * scale, top + 60 * scale);
    ctx.closePath();
    ctx.fill();
  };
  const kind = index % 6;
  if (kind === 0) figure(W * 0.5, H * 0.24, 1);
  else if (kind === 1) {
    figure(W * 0.45, H * 0.36, 1, true);
    ctx.fillRect(W * 0.2, H * 0.71, W * 0.6, 18);
  } else if (kind === 2) {
    figure(W * 0.36, H * 0.26, 0.9);
    ctx.fillStyle = accent + "e0";
    figure(W * 0.66, H * 0.3, 0.8);
  } else if (kind === 3) {
    ctx.beginPath();
    ctx.ellipse(W * 0.5, H * 0.42, 150, 190, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = dark + "cc";
    ctx.fillRect(W * 0.4, H * 0.4, 30, 14);
    ctx.fillRect(W * 0.55, H * 0.4, 30, 14);
  } else if (kind === 4) {
    ctx.beginPath();
    ctx.moveTo(0, H * 0.66);
    for (let x = 0; x <= W; x += 24) ctx.lineTo(x, H * 0.62 - Math.sin(x * 0.012) * 70 - r() * 18);
    ctx.lineTo(W, H);
    ctx.lineTo(0, H);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(W * 0.7, H * 0.28, 60, 0, Math.PI * 2);
    ctx.fill();
  } else {
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = (i % 2 ? accent : light) + "b0";
      ctx.fillRect(W * (0.12 + r() * 0.5), H * (0.1 + r() * 0.6), W * (0.15 + r() * 0.3), H * (0.08 + r() * 0.25));
    }
  }
  // brush strokes over everything
  for (let i = 0; i < 700; i++) {
    const x = r() * W;
    const y = r() * H;
    ctx.strokeStyle = (r() > 0.5 ? accent : dark) + (r() > 0.7 ? "aa" : "44");
    ctx.lineWidth = 1 + r() * 6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (r() - 0.5) * 40, y + (r() - 0.5) * 40);
    ctx.stroke();
  }
  for (let i = 0; i < 6000; i++) {
    ctx.fillStyle = r() > 0.5 ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.08)";
    ctx.fillRect(r() * W, r() * H, 2, 2);
  }
  return tex(c);
}

/** Museum wall label: kicker + title. */
export function labelTexture(p: Painting) {
  const [c, ctx] = canvas(512, 256);
  ctx.fillStyle = "#f3efe8";
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = "#1b1712";
  ctx.font = `600 22px ${MONO}`;
  ctx.fillText(p.kicker, 28, 52);
  ctx.font = `400 48px ${SERIF}`;
  wrap(ctx, p.title, 456).slice(0, 2).forEach((l, i) => ctx.fillText(l, 26, 120 + i * 50));
  ctx.font = `500 18px ${MONO}`;
  ctx.globalAlpha = 0.6;
  ctx.fillText("TOS LABS · PERMANENT COLLECTION", 28, 228);
  return tex(c);
}

/** Soft slanted bands of sunlight, used additively on floor and walls. */
export function sunStripesTexture() {
  const [c, ctx] = canvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  for (let i = 0; i < 6; i++) {
    const x = 40 + i * 80;
    const g = ctx.createLinearGradient(x, 0, x + 50, 0);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.5, "rgba(255,255,255,0.9)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 50, 512);
  }
  const fade = ctx.createLinearGradient(0, 0, 0, 512);
  fade.addColorStop(0, "rgba(0,0,0,1)");
  fade.addColorStop(0.2, "rgba(0,0,0,0)");
  fade.addColorStop(0.8, "rgba(0,0,0,0)");
  fade.addColorStop(1, "rgba(0,0,0,1)");
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 512, 512);
  return tex(c, undefined, false);
}

/** Soft round falloff: light pools, glows. White on transparent, used additively. */
export function radialTexture() {
  const [c, ctx] = canvas(256);
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.35, "rgba(255,255,255,0.45)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return tex(c, undefined, false);
}

/** A beam of light: bright at the source, fading along its length and at its sides. */
export function shaftTexture() {
  const [c, ctx] = canvas(128, 512);
  const along = ctx.createLinearGradient(0, 0, 0, 512);
  along.addColorStop(0, "rgba(255,255,255,0.9)");
  along.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = along;
  ctx.fillRect(0, 0, 128, 512);
  const side = ctx.createLinearGradient(0, 0, 128, 0);
  side.addColorStop(0, "rgba(0,0,0,1)");
  side.addColorStop(0.3, "rgba(0,0,0,0)");
  side.addColorStop(0.7, "rgba(0,0,0,0)");
  side.addColorStop(1, "rgba(0,0,0,1)");
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = side;
  ctx.fillRect(0, 0, 128, 512);
  return tex(c, undefined, false);
}
