import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import * as THREE from "three";
import { lean } from "./textures";

/**
 * The founder's workstation, behind him in the server-room clearing: one
 * large curved ultrawide display on a dark console, two portrait monitors on
 * arms, a backlit keyboard.
 *
 * Everything on screen is drawn ONCE into canvases (a TOS Labs studio app:
 * file tree, code editor, design canvas, node graph, metrics, terminal) and
 * animated in the shader: the terminal scrolls by UV offset, the cursor
 * blinks, a playhead sweeps the charts, a faint scanline drifts. No canvas is
 * redrawn per frame, so nothing is re-uploaded to the GPU while you watch.
 */

// the curve wraps the presenter: centred on him, behind and around
export const SCREEN = { r: 2.25, span: 1.95, y0: 0.98, h: 1.28, cz: 0.15 }; // cz: relative to the presenter

const UI_FONT = '"Inter", system-ui, sans-serif';
const CODE_FONT = 'ui-monospace, "SFMono-Regular", "JetBrains Mono", Menlo, Consolas, monospace';

// palette: a calm dark UI with one TOS accent
const C = {
  bg: "#0b0e13",
  panel: "#10141b",
  panel2: "#141a23",
  line: "#1f2733",
  text: "#c9d3e0",
  dim: "#6b7789",
  faint: "#3a4556",
  accent: "#5aa2ff",
  green: "#5fe0a3",
  amber: "#f2b866",
  pink: "#ff7ab6",
  violet: "#a98bff",
  cyan: "#59d6e8",
  red: "#ff6b6b",
};

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

// ── the main canvas ──────────────────────────────────────────────────────────
// Layout in canvas pixels (W×H). Regions the shader animates are exported as UV rects.
const W = 3456;
const H = 1024;
const TOP = 46;
const STATUS = 30;
const TREE = { x: 0, w: 260 };
const EDITOR = { x: 260, w: 980 };
const TERM = { x: 260, y: H - STATUS - 300, w: 980, h: 300 };
const DESIGN = { x: 1240, w: 1250 };
const SIDE = { x: 2490, w: W - 2490 };
const CHART = { x: SIDE.x + 24, y: 560, w: SIDE.w - 48, h: 170 };

const uvRect = (x: number, y: number, w: number, h: number) => new THREE.Vector4(x / W, 1 - (y + h) / H, (x + w) / W, 1 - y / H);

const CODE: [string, string][][] = [
  [["k", "import"], ["t", " { "], ["v", "createStudio"], ["t", ", "], ["v", "signal"], ["t", " } "], ["k", "from"], ["s", " \"@toslabs/core\""], ["t", ";"]],
  [["k", "import"], ["t", " { "], ["v", "Thaddeus"], ["t", " } "], ["k", "from"], ["s", " \"@toslabs/thaddeus\""], ["t", ";"]],
  [],
  [["c", "// one TOSL ID, every product"]],
  [["k", "export const"], ["v", " studio"], ["t", " = "], ["f", "createStudio"], ["t", "({"]],
  [["t", "  "], ["p", "name"], ["t", ": "], ["s", "\"TOS Labs\""], ["t", ","]],
  [["t", "  "], ["p", "region"], ["t", ": "], ["s", "\"lagos-1\""], ["t", ","]],
  [["t", "  "], ["p", "products"], ["t", ": ["], ["s", "\"thaddeus\""], ["t", ", "], ["s", "\"atlas\""], ["t", ", "], ["s", "\"mosaic\""], ["t", "],"]],
  [["t", "  "], ["p", "auth"], ["t", ": { "], ["p", "provider"], ["t", ": "], ["s", "\"tosl-id\""], ["t", ", "], ["p", "sso"], ["t", ": "], ["n", "true"], ["t", " },"]],
  [["t", "});"]],
  [],
  [["k", "const"], ["v", " load"], ["t", " = "], ["f", "signal"], ["t", "<"], ["y", "number"], ["t", ">("], ["n", "0"], ["t", ");"]],
  [],
  [["k", "export async function"], ["f", " deploy"], ["t", "("], ["v", "build"], ["t", ": "], ["y", "Build"], ["t", ") {"]],
  [["t", "  "], ["k", "const"], ["v", " plan"], ["t", " = "], ["k", "await"], ["v", " studio"], ["t", "."], ["f", "plan"], ["t", "("], ["v", "build"], ["t", ");"]],
  [["t", "  "], ["k", "for"], ["t", " ("], ["k", "const"], ["v", " step"], ["k", " of"], ["v", " plan"], ["t", "."], ["p", "steps"], ["t", ") {"]],
  [["t", "    "], ["v", "load"], ["t", "."], ["f", "set"], ["t", "("], ["v", "step"], ["t", "."], ["p", "progress"], ["t", ");"]],
  [["t", "    "], ["k", "await"], ["v", " step"], ["t", "."], ["f", "run"], ["t", "({ "], ["p", "edge"], ["t", ": "], ["n", "true"], ["t", ", "], ["p", "cache"], ["t", ": "], ["s", "\"warm\""], ["t", " });"]],
  [["t", "  }"]],
  [["t", "  "], ["k", "return"], ["v", " plan"], ["t", "."], ["f", "verify"], ["t", "();"]],
  [["t", "}"]],
  [],
  [["c", "// the assistant, listening for intent"]],
  [["k", "const"], ["v", " agent"], ["t", " = "], ["k", "new"], ["y", " Thaddeus"], ["t", "({ "], ["p", "memory"], ["t", ": "], ["s", "\"project\""], ["t", " });"]],
  [["v", "agent"], ["t", "."], ["f", "on"], ["t", "("], ["s", "\"intent\""], ["t", ", ("], ["v", "i"], ["t", ") => "], ["v", "studio"], ["t", "."], ["f", "route"], ["t", "("], ["v", "i"], ["t", "));"]],
];
const SYN: Record<string, string> = { k: C.violet, t: C.text, v: "#e6edf6", s: C.green, c: C.dim, f: C.cyan, p: "#9fc2ff", n: C.amber, y: C.pink };

function paintMain(c: HTMLCanvasElement) {
  const x = c.getContext("2d")!;
  x.textAlign = "left";
  x.fillStyle = C.bg;
  x.fillRect(0, 0, W, H);
  x.textBaseline = "middle";

  // top bar
  x.fillStyle = "#080a0e";
  x.fillRect(0, 0, W, TOP);
  x.fillStyle = C.line;
  x.fillRect(0, TOP - 1, W, 1);
  for (const [i, col] of ["#ff5f57", "#febc2e", "#28c840"].entries()) {
    x.fillStyle = col;
    x.beginPath();
    x.arc(24 + i * 22, TOP / 2, 6.5, 0, Math.PI * 2);
    x.fill();
  }
  x.font = `600 17px ${UI_FONT}`;
  x.fillStyle = C.text;
  x.fillText("TOSL Studio", 110, TOP / 2);
  x.font = `400 16px ${UI_FONT}`;
  x.fillStyle = C.dim;
  x.fillText("toslabs / platform  ·  main", 222, TOP / 2);
  const tabs = ["studio.ts", "deploy.ts", "Thaddeus.tsx", "Home — Design", "Pipeline"];
  let tx = EDITOR.x + 300;
  tabs.forEach((t, i) => {
    x.font = `500 15px ${UI_FONT}`;
    const tw = x.measureText(t).width + 34;
    rr(x, tx, 8, tw, TOP - 16, 7);
    x.fillStyle = i === 0 ? C.panel2 : "transparent";
    x.fill();
    x.fillStyle = i === 0 ? C.text : C.dim;
    x.fillText(t, tx + 17, TOP / 2);
    tx += tw + 6;
  });
  // presence + deploy button on the right of the bar
  ["#5aa2ff", "#5fe0a3", "#f2b866"].forEach((col, i) => {
    x.fillStyle = col;
    x.beginPath();
    x.arc(W - 250 + i * 22, TOP / 2, 11, 0, Math.PI * 2);
    x.fill();
    x.strokeStyle = "#080a0e";
    x.lineWidth = 3;
    x.stroke();
  });
  rr(x, W - 170, 9, 150, TOP - 18, 8);
  x.fillStyle = C.accent;
  x.fill();
  x.font = `600 15px ${UI_FONT}`;
  x.fillStyle = "#06101f";
  x.fillText("Deploy to edge", W - 152, TOP / 2);

  // ── file tree
  x.fillStyle = C.panel;
  x.fillRect(TREE.x, TOP, TREE.w, H - TOP - STATUS);
  x.fillStyle = C.line;
  x.fillRect(TREE.w - 1, TOP, 1, H - TOP - STATUS);
  x.font = `600 12px ${UI_FONT}`;
  x.fillStyle = C.faint;
  x.fillText("EXPLORER", 20, TOP + 28);
  const files: [number, string, string?][] = [
    [0, "platform"],
    [1, "apps"],
    [2, "thaddeus", C.violet],
    [2, "atlas"],
    [2, "mosaic"],
    [1, "packages"],
    [2, "core"],
    [3, "studio.ts", C.accent],
    [3, "deploy.ts"],
    [3, "signal.ts"],
    [2, "tosl-id"],
    [3, "session.ts"],
    [3, "keys.ts"],
    [1, "design"],
    [2, "Home.fig"],
    [2, "Tokens.json"],
    [1, "infra"],
    [2, "edge.toml"],
    [2, "lagos-1.yml", C.green],
  ];
  files.forEach(([d, n, col], i) => {
    const y = TOP + 62 + i * 30;
    if (n === "studio.ts") {
      x.fillStyle = "#1a2433";
      x.fillRect(0, y - 14, TREE.w - 1, 28);
    }
    x.font = `${d < 2 ? 600 : 400} 15px ${UI_FONT}`;
    x.fillStyle = col ?? (d < 2 ? C.text : C.dim);
    x.fillText((d < 3 && !n.includes(".") ? "▾ " : "   ") + n, 16 + d * 16, y);
  });

  // ── code editor
  x.fillStyle = "#0d1118";
  x.fillRect(EDITOR.x, TOP, EDITOR.w, TERM.y - TOP);
  x.font = `400 19px ${CODE_FONT}`;
  CODE.forEach((tokens, i) => {
    const y = TOP + 34 + i * 25;
    if (y > TERM.y - 16) return;
    if (i === 16) {
      x.fillStyle = "#151d2a";
      x.fillRect(EDITOR.x, y - 12, EDITOR.w, 25);
    }
    x.fillStyle = i === 16 ? C.text : C.faint;
    x.textAlign = "right";
    x.fillText(String(i + 1), EDITOR.x + 50, y);
    x.textAlign = "left";
    let cx = EDITOR.x + 72;
    for (const [k, t] of tokens) {
      x.fillStyle = SYN[k];
      x.fillText(t, cx, y);
      cx += x.measureText(t).width;
    }
  });
  // minimap
  for (let i = 0; i < 70; i++) {
    x.fillStyle = [C.violet, C.cyan, C.green, C.faint, C.text][i % 5];
    x.globalAlpha = 0.35;
    x.fillRect(EDITOR.x + EDITOR.w - 90, TOP + 20 + i * 7, 20 + ((i * 37) % 50), 3);
  }
  x.globalAlpha = 1;

  // terminal header (its body is the scrolling texture)
  x.fillStyle = C.line;
  x.fillRect(TERM.x, TERM.y - 34, TERM.w, 1);
  x.fillStyle = "#0a0d12";
  x.fillRect(TERM.x, TERM.y - 33, TERM.w, 33 + TERM.h);
  x.font = `600 13px ${UI_FONT}`;
  ["TERMINAL", "OUTPUT", "PROBLEMS"].forEach((t, i) => {
    x.fillStyle = i === 0 ? C.text : C.faint;
    x.fillText(t, TERM.x + 20 + i * 110, TERM.y - 16);
  });
  x.fillStyle = C.accent;
  x.fillRect(TERM.x + 20, TERM.y - 3, 70, 2);

  // ── design canvas
  x.fillStyle = "#0f131a";
  x.fillRect(DESIGN.x, TOP, DESIGN.w, H - TOP - STATUS);
  x.fillStyle = C.line;
  x.fillRect(DESIGN.x, TOP, 1, H - TOP - STATUS);
  // dot grid
  x.fillStyle = "#1b2230";
  for (let gy = TOP + 20; gy < H - STATUS; gy += 24) for (let gx = DESIGN.x + 20; gx < DESIGN.x + DESIGN.w; gx += 24) x.fillRect(gx, gy, 2, 2);
  // toolbar
  rr(x, DESIGN.x + DESIGN.w / 2 - 170, TOP + 16, 340, 44, 12);
  x.fillStyle = C.panel2;
  x.fill();
  ["▢", "◯", "✎", "T", "⌗", "◈"].forEach((g, i) => {
    x.font = `500 19px ${UI_FONT}`;
    x.fillStyle = i === 0 ? C.accent : C.dim;
    x.fillText(g, DESIGN.x + DESIGN.w / 2 - 140 + i * 56, TOP + 38);
  });
  // three artboards: a phone, a desktop, a component sheet
  const board = (bx: number, by: number, bw: number, bh: number, label: string, draw: (ox: number, oy: number) => void) => {
    x.font = `500 14px ${UI_FONT}`;
    x.fillStyle = C.dim;
    x.fillText(label, bx, by - 14);
    rr(x, bx, by, bw, bh, 14);
    x.fillStyle = "#dedfdb";
    x.fill();
    draw(bx, by);
  };
  board(DESIGN.x + 60, TOP + 120, 300, 600, "Thaddeus — iOS", (ox, oy) => {
    x.fillStyle = "#111";
    x.font = `600 30px ${UI_FONT}`;
    x.fillText("Good morning.", ox + 24, oy + 70);
    x.fillStyle = "#8a8a86";
    x.font = `400 16px ${UI_FONT}`;
    x.fillText("3 things need you today", ox + 24, oy + 104);
    for (let i = 0; i < 4; i++) {
      rr(x, ox + 20, oy + 140 + i * 92, 260, 76, 12);
      x.fillStyle = i === 0 ? "#111" : "#e7e6e1";
      x.fill();
      x.fillStyle = i === 0 ? "#fff" : "#555";
      x.font = `600 15px ${UI_FONT}`;
      x.fillText(["Review the deploy", "Atlas: 2 comments", "Mosaic sync", "Plan the week"][i], ox + 38, oy + 170 + i * 92);
      x.fillStyle = i === 0 ? "#9a9a9a" : "#9a9994";
      x.font = `400 13px ${UI_FONT}`;
      x.fillText(["lagos-1 · 4 steps", "from Ada", "12 files", "Thaddeus suggests 3"][i], ox + 38, oy + 194 + i * 92);
    }
    rr(x, ox + 20, oy + 530, 260, 46, 12);
    x.fillStyle = "#5aa2ff";
    x.fill();
  });
  board(DESIGN.x + 420, TOP + 120, 560, 360, "Atlas — Desktop", (ox, oy) => {
    x.fillStyle = "#e7e6e1";
    x.fillRect(ox, oy + 14, 140, 346);
    for (let i = 0; i < 6; i++) {
      x.fillStyle = i === 1 ? "#111" : "#c9c8c2";
      x.fillRect(ox + 20, oy + 50 + i * 34, i === 1 ? 90 : 70 + ((i * 13) % 30), 10);
    }
    x.fillStyle = "#111";
    x.font = `600 24px ${UI_FONT}`;
    x.fillText("Projects", ox + 170, oy + 56);
    for (let i = 0; i < 3; i++) {
      rr(x, ox + 170 + i * 128, oy + 90, 116, 120, 10);
      x.fillStyle = ["#5aa2ff", "#ff7a3d", "#19c28a"][i];
      x.fill();
    }
    // a chart wireframe
    x.strokeStyle = "#111";
    x.lineWidth = 3;
    x.beginPath();
    for (let i = 0; i <= 12; i++) x.lineTo(ox + 170 + i * 30, oy + 320 - Math.sin(i * 0.8) * 30 - i * 5);
    x.stroke();
  });
  board(DESIGN.x + 420, TOP + 560, 560, 160, "Components", (ox, oy) => {
    ["#111", "#5aa2ff", "#e7e6e1"].forEach((col, i) => {
      rr(x, ox + 24 + i * 140, oy + 40, 120, 40, 10);
      x.fillStyle = col;
      x.fill();
    });
    for (let i = 0; i < 4; i++) {
      x.fillStyle = ["#111", "#555", "#9a9994", "#d8d7d2"][i];
      x.beginPath();
      x.arc(ox + 460 + (i % 2) * 40, oy + 50 + Math.floor(i / 2) * 40, 14, 0, Math.PI * 2);
      x.fill();
    }
    x.fillStyle = "#555";
    x.font = `400 13px ${UI_FONT}`;
    x.fillText("Button / primary · secondary · ghost", ox + 24, oy + 118);
  });
  // a selection on the desktop board, with handles and a size tag
  const sx = DESIGN.x + 590;
  const sy = TOP + 210;
  x.strokeStyle = C.accent;
  x.lineWidth = 2.5;
  x.strokeRect(sx, sy, 372, 120);
  x.fillStyle = "#fff";
  for (const [hx, hy] of [[0, 0], [372, 0], [0, 120], [372, 120], [186, 0], [186, 120]]) {
    x.fillRect(sx + hx - 6, sy + hy - 6, 12, 12);
    x.strokeRect(sx + hx - 6, sy + hy - 6, 12, 12);
  }
  rr(x, sx + 136, sy + 132, 100, 26, 6);
  x.fillStyle = C.accent;
  x.fill();
  x.fillStyle = "#06101f";
  x.font = `600 13px ${UI_FONT}`;
  x.fillText("372 × 120", sx + 151, sy + 146);
  // a collaborator's cursor
  x.fillStyle = C.pink;
  x.beginPath();
  x.moveTo(DESIGN.x + 1010, TOP + 600);
  x.lineTo(DESIGN.x + 1010, TOP + 628);
  x.lineTo(DESIGN.x + 1018, TOP + 620);
  x.lineTo(DESIGN.x + 1030, TOP + 622);
  x.closePath();
  x.fill();
  rr(x, DESIGN.x + 1026, TOP + 628, 52, 24, 6);
  x.fill();
  x.fillStyle = "#1b0610";
  x.font = `600 13px ${UI_FONT}`;
  x.fillText("Ada", DESIGN.x + 1038, TOP + 641);

  // ── right column: node graph and metrics
  x.fillStyle = C.panel;
  x.fillRect(SIDE.x, TOP, SIDE.w, H - TOP - STATUS);
  x.fillStyle = C.line;
  x.fillRect(SIDE.x, TOP, 1, H - TOP - STATUS);
  x.font = `600 13px ${UI_FONT}`;
  x.fillStyle = C.faint;
  x.fillText("PIPELINE", SIDE.x + 24, TOP + 30);
  const nodes: [number, number, string, string][] = [
    [40, 110, "Commit", C.dim],
    [250, 70, "Build", C.accent],
    [250, 170, "Test · 1,284", C.green],
    [470, 110, "Edge · lagos-1", C.cyan],
    [690, 70, "Thaddeus", C.violet],
    [690, 170, "Atlas", C.amber],
  ];
  const at = (n: number) => [SIDE.x + nodes[n][0], TOP + nodes[n][1]] as const;
  x.strokeStyle = "#2b3646";
  x.lineWidth = 2.5;
  for (const [a, b] of [[0, 1], [0, 2], [1, 3], [2, 3], [3, 4], [3, 5]]) {
    const [ax, ay] = at(a);
    const [bx, by] = at(b);
    x.beginPath();
    x.moveTo(ax + 170, ay + 22);
    x.bezierCurveTo(ax + 210, ay + 22, bx - 40, by + 22, bx, by + 22);
    x.stroke();
  }
  nodes.forEach(([nx, ny, label, col]) => {
    rr(x, SIDE.x + nx, TOP + ny, 170, 44, 10);
    x.fillStyle = C.panel2;
    x.fill();
    x.strokeStyle = col;
    x.lineWidth = 2;
    x.stroke();
    x.fillStyle = col;
    x.beginPath();
    x.arc(SIDE.x + nx + 18, TOP + ny + 22, 5, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = C.text;
    x.font = `500 15px ${UI_FONT}`;
    x.fillText(label, SIDE.x + nx + 32, TOP + ny + 22);
  });
  // stat tiles
  const stats: [string, string, string][] = [
    ["Requests / s", "48.2k", C.green],
    ["p95 latency", "41 ms", C.cyan],
    ["Active TOSL IDs", "12,906", C.accent],
    ["Error rate", "0.02%", C.amber],
  ];
  stats.forEach(([k, v, col], i) => {
    const bx = SIDE.x + 24 + i * ((SIDE.w - 48) / 4);
    const bw = (SIDE.w - 48) / 4 - 14;
    rr(x, bx, TOP + 300, bw, 140, 12);
    x.fillStyle = C.panel2;
    x.fill();
    x.fillStyle = C.dim;
    x.font = `500 14px ${UI_FONT}`;
    x.fillText(k, bx + 18, TOP + 330);
    x.fillStyle = "#eef3f9";
    x.font = `600 40px ${UI_FONT}`;
    x.fillText(v, bx + 18, TOP + 382);
    x.strokeStyle = col;
    x.lineWidth = 2.5;
    x.beginPath();
    for (let j = 0; j < 20; j++) x.lineTo(bx + 18 + j * ((bw - 36) / 19), TOP + 420 - Math.abs(Math.sin(j * 0.9 + i)) * 14 - (j % 3) * 3);
    x.stroke();
  });
  // the big chart (the shader sweeps a playhead across it)
  x.fillStyle = C.faint;
  x.font = `600 13px ${UI_FONT}`;
  x.fillText("TRAFFIC · LAST 24H", CHART.x, CHART.y - 22);
  for (let i = 0; i <= 4; i++) {
    x.fillStyle = "#18202b";
    x.fillRect(CHART.x, CHART.y + (i * CHART.h) / 4, CHART.w, 1);
  }
  const pts: [number, number][] = [];
  for (let i = 0; i <= 96; i++) {
    const v = 0.5 + 0.28 * Math.sin(i * 0.13) + 0.12 * Math.sin(i * 0.47 + 1) + 0.06 * Math.sin(i * 1.7);
    pts.push([CHART.x + (i / 96) * CHART.w, CHART.y + CHART.h * (1 - v)]);
  }
  x.fillStyle = "rgba(90,162,255,0.12)";
  x.beginPath();
  x.moveTo(CHART.x, CHART.y + CHART.h);
  pts.forEach(([px, py]) => x.lineTo(px, py));
  x.lineTo(CHART.x + CHART.w, CHART.y + CHART.h);
  x.fill();
  x.strokeStyle = C.accent;
  x.lineWidth = 3;
  x.beginPath();
  pts.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py)));
  x.stroke();
  // region bars
  ["lagos-1", "accra-1", "nairobi-1", "london-2"].forEach((r, i) => {
    const y = CHART.y + CHART.h + 50 + i * 34;
    x.fillStyle = C.dim;
    x.font = `500 14px ${UI_FONT}`;
    x.fillText(r, CHART.x, y);
    x.fillStyle = "#18202b";
    x.fillRect(CHART.x + 110, y - 5, CHART.w - 180, 10);
    x.fillStyle = [C.green, C.cyan, C.accent, C.violet][i];
    x.fillRect(CHART.x + 110, y - 5, (CHART.w - 180) * [0.82, 0.56, 0.41, 0.23][i], 10);
    x.fillStyle = C.text;
    x.fillText(["82%", "56%", "41%", "23%"][i], CHART.x + CHART.w - 52, y);
  });

  // status bar
  x.fillStyle = "#0a2a52";
  x.fillRect(0, H - STATUS, W, STATUS);
  x.font = `500 14px ${UI_FONT}`;
  x.fillStyle = "#cfe3ff";
  x.fillText("⎇ main   ✓ 1,284 tests   ⬤ lagos-1 healthy   TOSL ID · signed in", 16, H - STATUS / 2);
  x.textAlign = "right";
  x.fillText("Ln 17, Col 44   UTF-8   TypeScript", W - 16, H - STATUS / 2);
  x.textAlign = "left";

}

function drawMain() {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  paintMain(c);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  lean(t);
  return {
    tex: t,
    /** paint again (once web fonts have arrived) */
    redraw: () => {
      paintMain(c);
      lean(t);
    },
  };
}

// ── the terminal: one tall strip, scrolled in the shader ─────────────────────
const TW = 1024;
const TH = 2048;
function drawTerminal() {
  const c = document.createElement("canvas");
  c.width = TW;
  c.height = TH;
  const x = c.getContext("2d")!;
  x.fillStyle = "#0a0d12";
  x.fillRect(0, 0, TW, TH);
  x.font = `400 17px ${CODE_FONT}`;
  x.textBaseline = "middle";
  const lines: [string, string][] = [];
  const steps = ["resolve deps", "compile core", "bundle studio", "typecheck", "lint", "test core", "test tosl-id", "build thaddeus", "build atlas", "optimise assets", "sign artefacts", "push edge"];
  let n = 0;
  while (lines.length < 96) {
    const s = steps[n % steps.length];
    const ms = 40 + ((n * 37) % 900);
    lines.push([C.dim, `$ tosl run ${s}`]);
    lines.push([n % 7 === 3 ? C.amber : C.green, `  ${n % 7 === 3 ? "⚠" : "✓"} ${s} ${n % 7 === 3 ? "1 warning" : "done"} in ${ms}ms`]);
    if (n % 3 === 0) lines.push([C.text, `  ↳ lagos-1 edge ${(n * 13) % 64}/64 nodes · cache hit ${80 + (n % 19)}%`]);
    if (n % 5 === 0) lines.push([C.cyan, `  thaddeus: intent "${["ship it", "summarise", "plan week", "fix flaky test"][n % 4]}" → routed`]);
    n++;
  }
  // exactly 96 lines over 2048 px, so the strip tiles seamlessly when it wraps
  lines.length = 96;
  const lh = TH / 96;
  lines.forEach(([col, text], i) => {
    x.fillStyle = col;
    x.fillText(text, 20, i * lh + lh / 2);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return lean(t);
}

// ── side monitors: portrait dashboards ───────────────────────────────────────
function drawSide(kind: 0 | 1) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 900;
  const x = c.getContext("2d")!;
  x.fillStyle = C.bg;
  x.fillRect(0, 0, 512, 900);
  x.textBaseline = "middle";
  x.font = `600 22px ${UI_FONT}`;
  x.fillStyle = C.text;
  x.fillText(kind ? "Thaddeus · live" : "Racks · aisle A", 28, 46);
  if (kind === 0) {
    for (let i = 0; i < 18; i++) {
      const y = 100 + i * 42;
      x.fillStyle = C.dim;
      x.font = `500 15px ${CODE_FONT}`;
      x.fillText(`A-${String(i + 1).padStart(2, "0")}`, 28, y);
      x.fillStyle = "#18202b";
      x.fillRect(100, y - 6, 300, 12);
      const v = 0.3 + ((i * 47) % 60) / 100;
      x.fillStyle = v > 0.8 ? C.amber : C.green;
      x.fillRect(100, y - 6, 300 * v, 12);
      x.fillStyle = C.text;
      x.fillText(`${Math.round(v * 100)}%`, 420, y);
    }
  } else {
    const msgs = ["Deploy plan ready: 4 steps.", "Atlas has 2 new comments.", "Flaky test isolated in core.", "Summarised standup for Ada.", "Mosaic sync complete."];
    msgs.forEach((m, i) => {
      const y = 110 + i * 150;
      rr(x, 28, y, 456, 120, 14);
      x.fillStyle = i % 2 ? C.panel2 : "#132036";
      x.fill();
      x.fillStyle = i % 2 ? C.text : "#cfe3ff";
      x.font = `500 19px ${UI_FONT}`;
      x.fillText(m, 50, y + 42);
      x.fillStyle = C.dim;
      x.font = `400 15px ${UI_FONT}`;
      x.fillText(`${2 + i * 3} min ago`, 50, y + 82);
    });
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The display shader: the UI, the scrolling terminal, a blinking cursor, a sweeping playhead. */
function screenMaterial(main: THREE.Texture, term: THREE.Texture) {
  return new THREE.ShaderMaterial({
    fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uMain: { value: main },
      uTerm: { value: term },
      uTime: { value: 0 },
      uBright: { value: 0.9 },
      uTermRect: { value: uvRect(TERM.x, TERM.y, TERM.w, TERM.h) },
      uChartRect: { value: uvRect(CHART.x, CHART.y, CHART.w, CHART.h) },
      uCursor: { value: uvRect(EDITOR.x + 72 + 612, TOP + 34 + 16 * 25 - 11, 3, 22) },
    },
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMain; uniform sampler2D uTerm;
      uniform float uTime; uniform float uBright;
      uniform vec4 uTermRect; uniform vec4 uChartRect; uniform vec4 uCursor;
      #include <fog_pars_fragment>
      varying vec2 vUv;
      bool inside(vec2 p, vec4 r) { return p.x > r.x && p.x < r.z && p.y > r.y && p.y < r.w; }
      void main() {
        // seen from inside the curve, u runs the other way
        vec2 uv = vec2(1.0 - vUv.x, vUv.y);
        vec3 col = texture2D(uMain, uv).rgb;
        if (inside(uv, uTermRect)) {
          vec2 t = (uv - uTermRect.xy) / (uTermRect.zw - uTermRect.xy);
          // 300 px of the 2048 px strip, moving up one line every ~0.45 s
          float lines = 96.0;
          float stp = floor(uTime / 0.45);
          float v = t.y * (300.0 / 2048.0) - stp / lines;
          col = texture2D(uTerm, vec2(t.x, fract(v))).rgb;
          // the live prompt line with a blinking block
          if (t.y < 0.075 && t.x > 0.02 && t.x < 0.032) col += vec3(0.75) * step(0.5, fract(uTime * 1.1));
        }
        if (inside(uv, uCursor)) col += vec3(0.8) * step(0.5, fract(uTime * 1.1));
        if (inside(uv, uChartRect)) {
          float x = (uv.x - uChartRect.x) / (uChartRect.z - uChartRect.x);
          float head = fract(uTime * 0.06);
          col += vec3(0.25, 0.5, 1.0) * 0.5 * smoothstep(0.004, 0.0, abs(x - head));
          col += vec3(0.1, 0.2, 0.45) * 0.25 * smoothstep(0.12, 0.0, head - x) * step(x, head);
        }
        // a faint refresh band and panel glass
        col *= 0.985 + 0.015 * sin(uv.y * 1800.0);
        col += vec3(0.03, 0.05, 0.09) * smoothstep(0.08, 0.0, abs(fract(uv.y * 0.5 - uTime * 0.05) - 0.5) - 0.4);
        // brighter in the middle, like a real panel's falloff at its edges
        col *= mix(0.82, 1.0, smoothstep(0.0, 0.25, min(uv.x, 1.0 - uv.x)));
        gl_FragColor = vec4(col * uBright, 1.0);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    toneMapped: false,
    side: THREE.BackSide,
  });
}

export function Workstation() {
  const main = useMemo(drawMain, []);
  const term = useMemo(drawTerminal, []);
  const sides = useMemo(() => [drawSide(0), drawSide(1)], []);
  const mat = useMemo(() => screenMaterial(main.tex, term), [main, term]);
  // web fonts may arrive after the first draw: draw once more when they do (one upload, at load)
  useEffect(() => {
    let live = true;
    document.fonts?.ready.then(() => {
      if (!live) return;
      main.redraw();
    });
    return () => {
      live = false;
    };
  }, [main]);
  useFrame(({ clock }) => {
    mat.uniforms.uTime.value = clock.elapsedTime;
  });

  const geo = useMemo(() => {
    const { r, span, y0, h } = SCREEN;
    const t0 = Math.PI - span / 2;
    // the panel itself (inside face shows), and its shell and bezel behind
    const panel = new THREE.CylinderGeometry(r, r, h, 160, 1, true, t0, span).translate(0, y0 + h / 2, 0);
    const shell = mergeGeometries([
      new THREE.CylinderGeometry(r + 0.012, r + 0.012, h + 0.05, 160, 1, true, t0 - 0.012, span + 0.024).translate(0, y0 + h / 2, 0),
      new THREE.CylinderGeometry(r + 0.06, r + 0.06, h - 0.04, 120, 1, true, t0 + 0.02, span - 0.04).translate(0, y0 + h / 2, 0),
      // the chin, a thin lip at the bottom edge
      new THREE.CylinderGeometry(r + 0.03, r + 0.03, 0.035, 160, 1, true, t0 - 0.012, span + 0.024).translate(0, y0 - 0.0, 0),
    ])!;
    // stand: two arms down to the console, a spine behind
    const stand = mergeGeometries(
      [-0.55, 0.55].flatMap((a) => {
        const sx = Math.sin(Math.PI + a) * (r + 0.13);
        const sz = Math.cos(Math.PI + a) * (r + 0.13);
        return [new THREE.BoxGeometry(0.06, 0.32, 0.06).translate(sx, 0.86, sz), new THREE.BoxGeometry(0.2, 0.03, 0.18).translate(sx, 0.735, sz)];
      }),
    )!;
    // the console: a curved desk top (annulus sector) and a front fascia
    const deskR0 = 1.55;
    const deskR1 = 2.45;
    const ds = span + 0.25;
    const top = new THREE.Shape();
    top.absarc(0, 0, deskR1, Math.PI / 2 - ds / 2, Math.PI / 2 + ds / 2, false);
    top.absarc(0, 0, deskR0, Math.PI / 2 + ds / 2, Math.PI / 2 - ds / 2, true);
    const desk = new THREE.ExtrudeGeometry(top, { depth: 0.045, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2, curveSegments: 96 });
    desk.rotateX(-Math.PI / 2); // lie flat: the shape's +y becomes -z (behind the presenter), its depth +y
    desk.translate(0, 0.76, 0);
    const fascia = new THREE.CylinderGeometry(deskR0 + 0.02, deskR0 + 0.02, 0.7, 120, 1, true, Math.PI - ds / 2, ds).translate(0, 0.37, 0);
    const led = new THREE.CylinderGeometry(deskR0 + 0.03, deskR0 + 0.03, 0.012, 120, 1, true, Math.PI - ds / 2, ds).translate(0, 0.7, 0);
    // portrait monitors on arms at either end
    const sideAt = (a: number) => ({ x: Math.sin(Math.PI + a) * 1.95, z: Math.cos(Math.PI + a) * 1.95, rot: a });
    const sideFrames: THREE.BufferGeometry[] = [];
    const sideScreens: THREE.BufferGeometry[] = [];
    [-1.18, 1.18].forEach((a, i) => {
      const p = sideAt(a);
      const m = new THREE.Matrix4().makeTranslation(p.x, 0, p.z).multiply(new THREE.Matrix4().makeRotationY(p.rot));
      sideFrames.push(new THREE.BoxGeometry(0.4, 0.68, 0.025).translate(0, 1.32, -0.015).applyMatrix4(m));
      sideFrames.push(new THREE.BoxGeometry(0.04, 0.5, 0.04).translate(0, 1.0, -0.06).applyMatrix4(m));
      sideFrames.push(new THREE.BoxGeometry(0.22, 0.02, 0.16).translate(0, 0.79, -0.06).applyMatrix4(m));
      const s = new THREE.PlaneGeometry(0.37, 0.65).translate(0, 1.32, 0.0).applyMatrix4(m);
      // which texture: stamp the half of the atlas in uv (left = racks, right = thaddeus)
      const uv = s.attributes.uv as THREE.BufferAttribute;
      for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * 0.5 + i * 0.5);
      sideScreens.push(s);
    });
    // keyboard and trackpad, set to the presenter's left on the desk
    const kb = sideAt(-0.42);
    const km = new THREE.Matrix4().makeTranslation(kb.x * 0.86, 0, kb.z * 0.86).multiply(new THREE.Matrix4().makeRotationY(kb.rot));
    const keys = mergeGeometries([new THREE.BoxGeometry(0.44, 0.016, 0.14).translate(0, 0.79, 0), new THREE.BoxGeometry(0.13, 0.008, 0.11).translate(0.33, 0.786, 0)])!.applyMatrix4(km);
    return { panel, shell, stand, desk, fascia, led, sideFrames: mergeGeometries(sideFrames)!, sideScreens: mergeGeometries(sideScreens)!, keys };
  }, []);

  // one atlas for both portrait monitors
  const sideAtlas = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 900;
    const x = c.getContext("2d")!;
    x.drawImage(sides[0].image as HTMLCanvasElement, 0, 0);
    x.drawImage(sides[1].image as HTMLCanvasElement, 512, 0);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [sides]);

  const m = useMemo(
    () => ({
      shell: new THREE.MeshStandardMaterial({ color: "#0c0d10", metalness: 0.6, roughness: 0.35, side: THREE.DoubleSide }),
      stand: new THREE.MeshStandardMaterial({ color: "#2a2d33", metalness: 0.9, roughness: 0.3 }),
      desk: new THREE.MeshStandardMaterial({ color: "#121418", metalness: 0.35, roughness: 0.32 }),
      fascia: new THREE.MeshStandardMaterial({ color: "#0d0f12", metalness: 0.5, roughness: 0.5, side: THREE.DoubleSide }),
      led: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 1.1, 2.6), side: THREE.DoubleSide, toneMapped: false }),
      side: new THREE.MeshBasicMaterial({ map: sideAtlas, color: new THREE.Color(1.15, 1.15, 1.15), toneMapped: false }),
      keys: new THREE.MeshStandardMaterial({ color: "#1b1e23", metalness: 0.4, roughness: 0.45, emissive: new THREE.Color("#1a3a66"), emissiveIntensity: 0.35 }),
    }),
    [sideAtlas],
  );

  return (
    <group position={[0, 0, SCREEN.cz]}>
      <mesh geometry={geo.panel} material={mat} userData={{ emit: 4, emitColor: [0.6, 0.75, 1] }} />
      <mesh geometry={geo.shell} material={m.shell} />
      <mesh geometry={geo.stand} material={m.stand} />
      <mesh geometry={geo.desk} material={m.desk} />
      <mesh geometry={geo.fascia} material={m.fascia} />
      <mesh geometry={geo.led} material={m.led} userData={{ emit: 18 }} />
      <mesh geometry={geo.sideFrames} material={m.shell} />
      <mesh geometry={geo.sideScreens} material={m.side} userData={{ emit: 3, emitColor: [0.6, 0.75, 1] }} />
      <mesh geometry={geo.keys} material={m.keys} />
    </group>
  );
}
