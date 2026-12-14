import * as THREE from "three";
import type { Product } from "./products";

/** Every texture in the lab is drawn in code; there are no image files to load. */

const SERIF = '"Instrument Serif", Georgia, serif';
const SANS = '"Inter Tight", Inter, system-ui, sans-serif';
const MONO = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!] as const;
}

function toTexture(c: HTMLCanvasElement, opts: { repeat?: number; srgb?: boolean } = {}) {
  const tex = new THREE.CanvasTexture(c);
  if (opts.srgb !== false) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  if (opts.repeat) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(opts.repeat, opts.repeat);
  }
  return tex;
}

/** The TOS shard glyph: polygon "6 3 18 3 22 9 12 22 2 9" in a 24 box. */
function shard(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  const pts = [
    [6, 3],
    [18, 3],
    [22, 9],
    [12, 22],
    [2, 9],
  ];
  const s = size / 24;
  ctx.beginPath();
  pts.forEach(([x, y], i) => {
    const px = cx + (x - 12) * s;
    const py = cy + (y - 12.5) * s;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.closePath();
  // facet lines
  ctx.moveTo(cx + (2 - 12) * s, cy + (9 - 12.5) * s);
  ctx.lineTo(cx + (22 - 12) * s, cy + (9 - 12.5) * s);
  ctx.moveTo(cx + (6 - 12) * s, cy + (3 - 12.5) * s);
  ctx.lineTo(cx + (10 - 12) * s, cy + (9 - 12.5) * s);
  ctx.lineTo(cx, cy + (22 - 12.5) * s);
  ctx.moveTo(cx + (18 - 12) * s, cy + (3 - 12.5) * s);
  ctx.lineTo(cx + (14 - 12) * s, cy + (9 - 12.5) * s);
  ctx.lineTo(cx, cy + (22 - 12.5) * s);
}

export function coinFaceTexture() {
  const [c, ctx] = canvas(1024, 1024);
  const g = ctx.createRadialGradient(400, 380, 40, 512, 512, 520);
  g.addColorStop(0, "#3a3a40");
  g.addColorStop(1, "#0b0b0d");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1024, 1024);

  const gold = ctx.createLinearGradient(0, 0, 1024, 1024);
  gold.addColorStop(0, "#f6e3a1");
  gold.addColorStop(0.5, "#c9a227");
  gold.addColorStop(1, "#8a6a12");

  ctx.strokeStyle = gold;
  ctx.lineWidth = 26;
  ctx.beginPath();
  ctx.arc(512, 512, 470, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(512, 512, 420, 0, Math.PI * 2);
  ctx.stroke();

  // ring lettering
  ctx.fillStyle = gold;
  ctx.font = `600 54px ${SANS}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const text = "TOS LABS · BUILD · BREAK · SHIP · ";
  const step = (Math.PI * 2) / text.length;
  for (let i = 0; i < text.length; i++) {
    const a = -Math.PI / 2 + i * step;
    ctx.save();
    ctx.translate(512 + Math.cos(a) * 365, 512 + Math.sin(a) * 365);
    ctx.rotate(a + Math.PI / 2);
    ctx.fillText(text[i], 0, 0);
    ctx.restore();
  }

  ctx.lineWidth = 14;
  ctx.lineJoin = "round";
  ctx.strokeStyle = gold;
  shard(ctx, 512, 520, 420);
  ctx.stroke();
  return toTexture(c);
}

export function coinEdgeTexture() {
  const [c, ctx] = canvas(1024, 32);
  for (let x = 0; x < 1024; x += 8) {
    ctx.fillStyle = x % 16 === 0 ? "#d9bb5a" : "#7a5c10";
    ctx.fillRect(x, 0, 8, 32);
  }
  return toTexture(c);
}

export function matTexture() {
  const [c, ctx] = canvas(1024, 640);
  ctx.fillStyle = "#1f5a46";
  ctx.fillRect(0, 0, 1024, 640);
  ctx.strokeStyle = "rgba(220,240,230,0.18)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= 1024; x += 16) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 640);
    ctx.stroke();
  }
  for (let y = 0; y <= 640; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(1024, y);
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(240,250,245,0.5)";
  ctx.lineWidth = 2;
  for (let x = 0; x <= 1024; x += 80) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 640);
    ctx.stroke();
  }
  for (let y = 0; y <= 640; y += 80) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(1024, y);
    ctx.stroke();
  }
  // 45° and 60° guides
  ctx.strokeStyle = "rgba(240,250,245,0.35)";
  ctx.beginPath();
  ctx.moveTo(40, 600);
  ctx.lineTo(600, 40);
  ctx.moveTo(40, 600);
  ctx.lineTo(40 + 560 * 0.577, 40);
  ctx.stroke();
  ctx.fillStyle = "rgba(240,250,245,0.75)";
  ctx.font = `500 18px ${MONO}`;
  for (let x = 80, n = 1; x < 1024; x += 80, n++) ctx.fillText(String(n), x + 4, 22);
  ctx.font = `600 22px ${SANS}`;
  ctx.fillText("TOS LABS · SELF-HEALING MAT · A3", 640, 612);
  return toTexture(c);
}

export function floorTexture() {
  const [c, ctx] = canvas(1024, 1024);
  ctx.fillStyle = "#121214";
  ctx.fillRect(0, 0, 1024, 1024);
  ctx.strokeStyle = "rgba(255,255,255,0.05)";
  ctx.lineWidth = 2;
  for (let i = 0; i <= 1024; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 1024);
    ctx.moveTo(0, i);
    ctx.lineTo(1024, i);
    ctx.stroke();
  }
  return toTexture(c, { repeat: 4 });
}

export function signTexture() {
  const [c, ctx] = canvas(1024, 256);
  ctx.fillStyle = "#0c0c0e";
  ctx.fillRect(0, 0, 1024, 256);
  ctx.fillStyle = "#f5f5f2";
  ctx.strokeStyle = "#f5f5f2";
  ctx.lineWidth = 6;
  shard(ctx, 150, 128, 120);
  ctx.stroke();
  ctx.font = `600 120px ${SANS}`;
  ctx.textBaseline = "middle";
  ctx.fillText("TOS Labs", 250, 136);
  return toTexture(c);
}

export function panelTexture(p: Product, index: number, total: number) {
  const W = 1600;
  const H = 1000;
  const [c, ctx] = canvas(W, H);
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, "#101012");
  g.addColorStop(1, "#1c1c20");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // accent glow
  const glow = ctx.createRadialGradient(W * 0.78, H * 0.3, 10, W * 0.78, H * 0.3, 700);
  glow.addColorStop(0, p.color + "cc");
  glow.addColorStop(1, p.color + "00");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // placeholder artwork: a big outlined shard in the accent color
  ctx.strokeStyle = p.color;
  ctx.lineWidth = 6;
  ctx.lineJoin = "round";
  shard(ctx, W * 0.78, H * 0.38, 520);
  ctx.stroke();

  ctx.fillStyle = "rgba(245,245,242,0.55)";
  ctx.font = `500 34px ${MONO}`;
  ctx.fillText(
    `${String(index + 1).padStart(2, "0")} / ${String(total).padStart(2, "0")}`,
    90,
    120,
  );

  // status pill
  ctx.font = `600 30px ${MONO}`;
  const label = p.status.toUpperCase();
  const pw = ctx.measureText(label).width + 80;
  ctx.fillStyle = "rgba(245,245,242,0.1)";
  ctx.beginPath();
  ctx.roundRect(90, 640, pw, 60, 30);
  ctx.fill();
  ctx.fillStyle = p.status === "Live" ? "#3ddc84" : p.status === "Beta" ? "#ffb020" : "#9a9aa2";
  ctx.beginPath();
  ctx.arc(120, 670, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f5f5f2";
  ctx.fillText(label, 142, 681);

  ctx.font = `400 150px ${SERIF}`;
  ctx.fillText(p.name, 84, 840);
  ctx.fillStyle = "rgba(245,245,242,0.6)";
  ctx.font = `400 40px ${SANS}`;
  ctx.fillText(p.pitch, 90, 920);
  return toTexture(c);
}

// ── PC screen ────────────────────────────────────────────────────────────────

export const ABOUT_PAGES = [
  {
    kicker: "01 / ABOUT",
    title: "Where we ship what we make.",
    body: [
      "TOS Labs is the research and release arm of The Obsidian Studios, a software studio in Nigeria.",
      "Tools, experiments and full products, each with its own home.",
    ],
  },
  {
    kicker: "02 / WHAT WE DO",
    title: "Born out of real client work.",
    body: [
      "The Obsidian Studios builds web apps, mobile apps and websites for clients. Along the way we kept building tools that make work easier, so we gave them a home.",
      "→ A standalone site for every product",
      "→ A public status for every release",
      "→ A direct feedback line on each one",
    ],
  },
  {
    kicker: "03 / HOW WE WORK",
    title: "Build. Break. Ship.",
    body: [
      "Fast iterations, adversarial testing, and delivery to real production URLs.",
      "Founded by Daniel Iwayemi · Lagos, NG",
    ],
  },
];

const BOOT_LINES = [
  "TOS-OS v1.0 · obsidian kernel",
  "mounting /lab ............ ok",
  "loading products ......... ok",
  "checking coffee .......... low",
  "starting display ......... ok",
];

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number) {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const test = line ? line + " " + w : w;
    if (ctx.measureText(test).width > maxW && line) {
      lines.push(line);
      line = w;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

export function createScreen() {
  const W = 1600;
  const H = 1000;
  const [c, ctx] = canvas(W, H);
  const tex = toTexture(c);

  const scanlines = () => {
    ctx.fillStyle = "rgba(0,0,0,0.12)";
    for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1);
    const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.7);
    v.addColorStop(0, "rgba(0,0,0,0)");
    v.addColorStop(1, "rgba(0,0,0,0.55)");
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
  };

  /**
   * boot: 0 = off, 0..1 = booting, 1 = on.
   * page: which About page to show once booted.
   */
  function draw(boot: number, page: number) {
    ctx.fillStyle = "#050507";
    ctx.fillRect(0, 0, W, H);
    if (boot <= 0) {
      tex.needsUpdate = true;
      return;
    }
    if (boot < 1) {
      // CRT-style power on: a bright line that opens vertically, then boot log
      const open = Math.min(1, boot / 0.25);
      const h = Math.max(4, H * open);
      ctx.fillStyle = `rgba(230,240,255,${0.9 - open * 0.75})`;
      ctx.fillRect(0, H / 2 - h / 2, W, h);
      if (boot > 0.25) {
        ctx.fillStyle = "#cfd6cf";
        ctx.font = `500 46px ${MONO}`;
        const shown = Math.floor(((boot - 0.25) / 0.75) * (BOOT_LINES.length + 1));
        BOOT_LINES.slice(0, shown).forEach((l, i) => ctx.fillText(l, 110, 170 + i * 80));
      }
      scanlines();
      tex.needsUpdate = true;
      return;
    }

    const P = ABOUT_PAGES[page];
    ctx.fillStyle = "#f5f5f2";
    ctx.fillRect(0, 0, W, H);

    // window chrome
    ctx.fillStyle = "#e9e8e2";
    ctx.fillRect(0, 0, W, 70);
    ["#ff5f57", "#febc2e", "#28c840"].forEach((col, i) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(50 + i * 44, 35, 13, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.fillStyle = "rgba(18,18,18,0.5)";
    ctx.font = `500 28px ${MONO}`;
    ctx.textAlign = "center";
    ctx.fillText("tos-labs — about.md", W / 2, 45);
    ctx.textAlign = "left";

    ctx.fillStyle = "rgba(18,18,18,0.5)";
    ctx.font = `600 34px ${MONO}`;
    ctx.fillText(P.kicker, 110, 190);

    ctx.fillStyle = "#121212";
    ctx.font = `400 112px ${SERIF}`;
    let y = 320;
    for (const l of wrap(ctx, P.title, W - 220)) {
      ctx.fillText(l, 104, y);
      y += 110;
    }
    y += 20;
    for (const para of P.body) {
      const bullet = para.startsWith("→");
      ctx.font = bullet ? `500 40px ${MONO}` : `400 50px ${SANS}`;
      ctx.fillStyle = bullet ? "rgba(18,18,18,0.75)" : "rgba(18,18,18,0.8)";
      for (const l of wrap(ctx, para, W - 220)) {
        ctx.fillText(l, 110, y);
        y += bullet ? 60 : 70;
      }
      y += bullet ? 4 : 26;
    }

    // page dots
    ABOUT_PAGES.forEach((_, i) => {
      ctx.fillStyle = i === page ? "#121212" : "rgba(18,18,18,0.2)";
      ctx.beginPath();
      ctx.arc(W - 200 + i * 40, H - 70, 10, 0, Math.PI * 2);
      ctx.fill();
    });
    scanlines();
    tex.needsUpdate = true;
  }

  draw(0, 0);
  return { texture: tex, draw };
}
