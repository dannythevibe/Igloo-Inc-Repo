import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import * as THREE from "three";
import { lean } from "./textures";
import { products } from "./content";
import { SCREEN } from "./Workstation";

/**
 * The founder's command space, around him in the server-room clearing
 * (everything here is placed relative to him, like the workstation):
 *
 *  - CommandWall: a second tier of five curved panels over the main display,
 *    a steel frame with lit seams, and the screens' glow spilling round them.
 *  - Podium: the sculpted console he stands behind.
 *  - Dais: the raised disc he stands on, its lit inlay, the light falling on
 *    him from the halo overhead, and the ceiling rig that holds it.
 *  - DeskProps: the personal things on the desk behind him.
 *
 * Every screen is painted once into a canvas and animated in its shader, and
 * geometry is merged per material, so the whole space costs a handful of
 * draw calls and nothing is re-uploaded while you watch.
 */

const UI = '"Inter", system-ui, sans-serif';
const MONO = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
const C = {
  bg: "#070a0f",
  panel: "#0d1219",
  line: "#1c2532",
  text: "#d3dcea",
  dim: "#6b7789",
  faint: "#2c3646",
  accent: "#5aa2ff",
  cyan: "#59d6e8",
  green: "#5fe0a3",
  amber: "#f2b866",
  red: "#ff6b6b",
  violet: "#a98bff",
};

const LOGO_URL = "/assets/brand/tos-mark-white.png";
let logoImg: HTMLImageElement | null = null;
/** The white TOS mark, loaded once and shared by every canvas that draws it. */
function logo(onLoad: () => void) {
  if (!logoImg) {
    logoImg = new Image();
    logoImg.src = LOGO_URL;
  }
  if (logoImg.complete && logoImg.naturalWidth) return logoImg;
  logoImg.addEventListener("load", onLoad, { once: true });
  return null;
}

let markTex: THREE.Texture | null = null;
/** The same mark as a texture: one download and one upload, shared by every console in the room. */
function logoTexture() {
  if (!markTex) {
    markTex = new THREE.TextureLoader().load(LOGO_URL);
    markTex.colorSpace = THREE.SRGBColorSpace;
  }
  return markTex;
}

/** A small seeded random, so every load paints the same screens. */
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 9301 + 49297) % 233280) / 233280);
}

type Box = [number, number, number, number, number, number];
const boxes = (list: Box[]) =>
  mergeGeometries(list.map(([x0, x1, y0, y1, z0, z1]) => new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)))!;

/** A point on a circle round the screen's centre: a = 0 is straight behind the presenter. */
const onArc = (a: number, r: number) => [Math.sin(Math.PI + a) * r, Math.cos(Math.PI + a) * r] as const;

// ── the upper tier: five panels painted into one atlas ───────────────────────
const PW = 768;
const PH = 544;
const TICK_H = 50; // the bottom strip of every panel, where the shader runs the ticker
const NP = 5;
const UPPER = { r: SCREEN.r + 0.06, y0: SCREEN.y0 + SCREEN.h + 0.11, h: 0.56, seg: 0.355, gap: 0.03 };

function header(x: CanvasRenderingContext2D, ox: number, title: string, right: string, col = C.accent) {
  x.fillStyle = col;
  x.beginPath();
  x.arc(ox + 34, 40, 6, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = C.text;
  x.font = `600 22px ${UI}`;
  x.textAlign = "left";
  x.fillText(title, ox + 52, 41);
  x.fillStyle = C.dim;
  x.font = `500 15px ${MONO}`;
  x.textAlign = "right";
  x.fillText(right, ox + PW - 28, 41);
  x.textAlign = "left";
  x.fillStyle = C.line;
  x.fillRect(ox + 24, 68, PW - 48, 2);
}

function paintGlobe(x: CanvasRenderingContext2D, ox: number) {
  header(x, ox, "Edge network", "64 / 64 NODES", C.cyan);
  const cx = ox + 270;
  const cy = 285;
  const R = 175;
  const tilt = 0.38;
  const rot = 0.6;
  // the sphere, faintly lit from the left
  const g = x.createRadialGradient(cx - 60, cy - 70, 10, cx, cy, R);
  g.addColorStop(0, "#14304f");
  g.addColorStop(1, "#070d16");
  x.fillStyle = g;
  x.beginPath();
  x.arc(cx, cy, R, 0, Math.PI * 2);
  x.fill();
  const proj = (lat: number, lon: number) => {
    const cl = Math.cos(lat);
    const X = cl * Math.sin(lon + rot);
    const Y = Math.sin(lat);
    const Z = cl * Math.cos(lon + rot);
    const y2 = Y * Math.cos(tilt) - Z * Math.sin(tilt);
    const z2 = Y * Math.sin(tilt) + Z * Math.cos(tilt);
    return [cx + X * R, cy - y2 * R, z2] as const;
  };
  // a dotted surface: dense dots, only the near side
  const r = rng(7);
  for (let lat = -80; lat <= 80; lat += 5)
    for (let lon = -180; lon < 180; lon += 5) {
      // rough land: a few blobs of noise, so it reads as a world without naming one
      const la = (lat * Math.PI) / 180;
      const lo = (lon * Math.PI) / 180;
      const land = Math.sin(lo * 2.1 + 0.4) * Math.cos(la * 2.6) + Math.sin(lo * 3.7 - la * 1.9) * 0.6 + Math.cos(la * 4.3 + lo) * 0.4;
      if (land < 0.35) continue;
      const [px, py, z] = proj(la, lo);
      if (z < 0) continue;
      x.fillStyle = `rgba(120,180,255,${0.18 + z * 0.55})`;
      x.fillRect(px - 1.4, py - 1.4, 2.8, 2.8);
    }
  // graticule
  x.strokeStyle = "rgba(90,162,255,0.16)";
  x.lineWidth = 1;
  for (let lat = -60; lat <= 60; lat += 30) {
    x.beginPath();
    let on = false;
    for (let lon = -180; lon <= 180; lon += 4) {
      const [px, py, z] = proj((lat * Math.PI) / 180, (lon * Math.PI) / 180);
      if (z < 0) { on = false; continue; }
      on ? x.lineTo(px, py) : x.moveTo(px, py);
      on = true;
    }
    x.stroke();
  }
  x.strokeStyle = "rgba(120,190,255,0.5)";
  x.lineWidth = 2;
  x.beginPath();
  x.arc(cx, cy, R, 0, Math.PI * 2);
  x.stroke();
  // nodes and the routes between them
  const nodes: [number, number][] = [[6.5, 3.4], [51, 0], [40, -74], [1.3, 103.8], [35, 139], [-33, 18], [25, 55], [-23, -46]];
  const pts = nodes.map(([la, lo]) => proj((la * Math.PI) / 180, (lo * Math.PI) / 180));
  x.lineWidth = 1.6;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[0];
    const b = pts[i];
    if (a[2] < 0 || b[2] < 0) continue;
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2 - 50 - r() * 30;
    x.strokeStyle = i % 3 ? "rgba(89,214,232,0.7)" : "rgba(242,184,102,0.7)";
    x.beginPath();
    x.moveTo(a[0], a[1]);
    x.quadraticCurveTo(mx, my, b[0], b[1]);
    x.stroke();
  }
  pts.forEach(([px, py, z], i) => {
    if (z < 0) return;
    x.fillStyle = i === 0 ? C.amber : C.cyan;
    x.beginPath();
    x.arc(px, py, i === 0 ? 6 : 4, 0, Math.PI * 2);
    x.fill();
    x.strokeStyle = i === 0 ? "rgba(242,184,102,0.4)" : "rgba(89,214,232,0.35)";
    x.lineWidth = 2;
    x.beginPath();
    x.arc(px, py, i === 0 ? 14 : 9, 0, Math.PI * 2);
    x.stroke();
  });
  // the region list
  const regions = [["LAGOS-1", "12 ms", C.amber], ["LONDON-2", "38 ms", C.green], ["NYC-1", "71 ms", C.green], ["SGP-1", "96 ms", C.green], ["TOKYO-1", "118 ms", C.amber], ["CPT-1", "44 ms", C.green]];
  regions.forEach(([n, ms, col], i) => {
    const y = 130 + i * 52;
    x.fillStyle = C.panel;
    x.fillRect(ox + 500, y - 20, 240, 40);
    x.fillStyle = col;
    x.fillRect(ox + 500, y - 20, 3, 40);
    x.fillStyle = C.text;
    x.font = `600 15px ${MONO}`;
    x.fillText(n, ox + 516, y + 1);
    x.fillStyle = C.dim;
    x.textAlign = "right";
    x.fillText(ms, ox + 728, y + 1);
    x.textAlign = "left";
  });
}

function paintThroughput(x: CanvasRenderingContext2D, ox: number) {
  header(x, ox, "Throughput", "LAST 24 H");
  x.fillStyle = C.text;
  x.font = `700 76px ${UI}`;
  x.fillText("48.2k", ox + 30, 150);
  x.fillStyle = C.dim;
  x.font = `500 20px ${UI}`;
  x.fillText("requests / second", ox + 236, 150);
  x.fillStyle = C.green;
  x.font = `600 18px ${MONO}`;
  x.fillText("▲ 12.4% vs yesterday", ox + 32, 196);
  // area chart
  const r = rng(3);
  const L = ox + 30;
  const Rr = ox + PW - 30;
  const top = 230;
  const bot = 420;
  const pts: [number, number][] = [];
  let v = 0.5;
  for (let i = 0; i <= 64; i++) {
    v = Math.min(0.95, Math.max(0.15, v + (r() - 0.46) * 0.14));
    pts.push([L + ((Rr - L) * i) / 64, bot - (bot - top) * (v * 0.8 + 0.1 * Math.sin(i / 5))]);
  }
  const g = x.createLinearGradient(0, top, 0, bot);
  g.addColorStop(0, "rgba(90,162,255,0.55)");
  g.addColorStop(1, "rgba(90,162,255,0)");
  x.fillStyle = g;
  x.beginPath();
  x.moveTo(L, bot);
  pts.forEach(([px, py]) => x.lineTo(px, py));
  x.lineTo(Rr, bot);
  x.fill();
  x.strokeStyle = C.accent;
  x.lineWidth = 3;
  x.beginPath();
  pts.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py)));
  x.stroke();
  x.strokeStyle = C.line;
  x.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = top + ((bot - top) * i) / 4;
    x.beginPath();
    x.moveTo(L, y);
    x.lineTo(Rr, y);
    x.stroke();
  }
  // p50 / p95 / errors
  [["p50", "18 ms", C.text], ["p95", "64 ms", C.text], ["errors", "0.02%", C.green], ["uptime", "99.99%", C.green]].forEach(([k, val, col], i) => {
    const xx = ox + 30 + i * 182;
    x.fillStyle = C.dim;
    x.font = `500 14px ${MONO}`;
    x.fillText(k.toUpperCase(), xx, 452);
    x.fillStyle = col;
    x.font = `600 22px ${UI}`;
    x.fillText(val, xx, 480);
  });
}

function paintCentre(x: CanvasRenderingContext2D, ox: number, mark: HTMLImageElement | null) {
  // a soft blue bloom behind the mark
  const g = x.createRadialGradient(ox + PW / 2, 210, 10, ox + PW / 2, 210, 300);
  g.addColorStop(0, "rgba(60,120,255,0.28)");
  g.addColorStop(1, "rgba(60,120,255,0)");
  x.fillStyle = g;
  x.fillRect(ox, 0, PW, PH - TICK_H);
  if (mark) x.drawImage(mark, ox + PW / 2 - 105, 48, 210, 210);
  x.textAlign = "center";
  x.fillStyle = "#f2f5fa";
  x.font = `700 58px ${UI}`;
  x.fillText("TOS Labs", ox + PW / 2, 318);
  x.fillStyle = C.accent;
  x.font = `600 17px ${MONO}`;
  x.fillText("OPERATIONS  ·  LIVE", ox + PW / 2, 360);
  x.fillStyle = C.line;
  x.fillRect(ox + 120, 392, PW - 240, 2);
  [["PRODUCTS", String(products.length)], ["REGIONS", "6"], ["BUILDS TODAY", "142"]].forEach(([k, v], i) => {
    const xx = ox + 170 + i * 214;
    x.fillStyle = C.text;
    x.font = `700 34px ${UI}`;
    x.fillText(v, xx, 440);
    x.fillStyle = C.dim;
    x.font = `500 13px ${MONO}`;
    x.fillText(k, xx, 470);
  });
  x.textAlign = "left";
}

function paintThermals(x: CanvasRenderingContext2D, ox: number) {
  header(x, ox, "Rack thermals", "AISLE A · B", C.amber);
  const r = rng(11);
  const cols = 12;
  const rows = 6;
  const cw = 54;
  const ch = 50;
  const L = ox + 40;
  const T = 100;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      // warmer in the middle of each row, like a real hot aisle
      const v = Math.min(1, 0.25 + 0.45 * Math.exp(-((i - 5.5) ** 2) / 14) + r() * 0.35);
      const col = v > 0.82 ? C.red : v > 0.62 ? C.amber : v > 0.42 ? C.green : C.cyan;
      x.globalAlpha = 0.35 + v * 0.55;
      x.fillStyle = col;
      x.fillRect(L + i * cw, T + j * ch, cw - 6, ch - 6);
      x.globalAlpha = 1;
    }
  x.fillStyle = C.dim;
  x.font = `500 13px ${MONO}`;
  for (let j = 0; j < rows; j++) x.fillText(`R${j + 1}`, ox + 12, T + j * ch + 26);
  // the scale
  const sg = x.createLinearGradient(L, 0, L + 460, 0);
  sg.addColorStop(0, C.cyan);
  sg.addColorStop(0.4, C.green);
  sg.addColorStop(0.7, C.amber);
  sg.addColorStop(1, C.red);
  x.fillStyle = sg;
  x.fillRect(L, 420, 460, 10);
  x.fillStyle = C.dim;
  x.fillText("18°C", L, 452);
  x.fillText("34°C", L + 420, 452);
  x.fillStyle = C.text;
  x.font = `600 22px ${UI}`;
  x.fillText("avg 24.6°C", ox + 540, 430);
  x.fillStyle = C.green;
  x.font = `500 15px ${MONO}`;
  x.fillText("cooling nominal", ox + 540, 458);
}

function paintReleases(x: CanvasRenderingContext2D, ox: number) {
  header(x, ox, "Releases", "THIS WEEK", C.violet);
  const states: Record<string, [string, string]> = { Live: ["SHIPPED", C.green], Beta: ["BUILDING", C.accent], "In the lab": ["QUEUED", C.amber] };
  products.slice(0, 6).forEach((p, i) => {
    const y = 102 + i * 62;
    x.fillStyle = i % 2 ? "#0b1017" : C.panel;
    x.fillRect(ox + 24, y, PW - 48, 54);
    x.fillStyle = p.color;
    x.beginPath();
    x.arc(ox + 52, y + 27, 9, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = C.text;
    x.font = `600 21px ${UI}`;
    x.fillText(p.name, ox + 76, y + 27);
    x.fillStyle = C.dim;
    x.font = `500 14px ${MONO}`;
    x.fillText(p.category.toUpperCase(), ox + 330, y + 28);
    const [label, col] = states[p.status] ?? ["QUEUED", C.amber];
    x.font = `700 13px ${MONO}`;
    const w = x.measureText(label).width + 28;
    x.strokeStyle = col;
    x.lineWidth = 2;
    x.beginPath();
    x.roundRect(ox + PW - 48 - w, y + 13, w, 28, 14);
    x.stroke();
    x.fillStyle = col;
    x.fillText(label, ox + PW - 48 - w + 14, y + 28);
  });
}

function paintUpper(c: HTMLCanvasElement) {
  const x = c.getContext("2d")!;
  const mark = logo(() => {});
  x.fillStyle = C.bg;
  x.fillRect(0, 0, c.width, c.height);
  x.textBaseline = "middle";
  for (let i = 0; i < NP; i++) {
    const ox = i * PW;
    x.save();
    x.beginPath();
    x.rect(ox, 0, PW, PH - TICK_H);
    x.clip();
    const g = x.createLinearGradient(0, 0, 0, PH);
    g.addColorStop(0, "#0a0f17");
    g.addColorStop(1, "#06080c");
    x.fillStyle = g;
    x.fillRect(ox, 0, PW, PH);
    [paintGlobe, paintThroughput, (xx: CanvasRenderingContext2D, o: number) => paintCentre(xx, o, mark), paintThermals, paintReleases][i](x, ox);
    x.restore();
  }
}

/** One long strip of status text that runs across all five panels. */
function paintTicker() {
  const c = document.createElement("canvas");
  c.width = 4096;
  c.height = 64;
  const x = c.getContext("2d")!;
  x.fillStyle = "#04060a";
  x.fillRect(0, 0, c.width, c.height);
  x.textBaseline = "middle";
  x.font = `600 24px ${MONO}`;
  const items = [
    ["●", C.green, "ALL SYSTEMS NOMINAL"],
    ["▲", C.accent, "LAGOS-1 EDGE 12 MS"],
    ["◆", C.violet, "THADDEUS: 2,418 INTENTS ROUTED"],
    ["●", C.green, "TOSL ID: 99.99% AUTH UPTIME"],
    ["▲", C.amber, "BUILD #4182 SIGNED"],
    ...products.map((p) => ["◆", p.color, `${p.name.toUpperCase()} · ${p.status.toUpperCase()}`]),
  ];
  let px = 30;
  // repeat until the strip is full, so it wraps without a seam
  for (let k = 0; px < c.width - 40; k++) {
    const [sym, col, text] = items[k % items.length];
    x.fillStyle = col;
    x.fillText(sym, px, 33);
    x.fillStyle = "#b9c4d4";
    x.fillText(text, px + 30, 33);
    px += 30 + x.measureText(text).width + 70;
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function upperMaterial(map: THREE.Texture, tick: THREE.Texture) {
  return new THREE.ShaderMaterial({
    fog: true,
    toneMapped: false,
    side: THREE.BackSide,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uMap: { value: map }, uTick: { value: tick }, uTime: { value: 0 } },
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
      uniform sampler2D uMap; uniform sampler2D uTick; uniform float uTime;
      #include <fog_pars_fragment>
      varying vec2 vUv;
      void main() {
        float k = floor(vUv.x * ${NP}.0);
        float lu = fract(vUv.x * ${NP}.0);
        float tickV = ${TICK_H}.0 / ${PH}.0;
        vec3 col;
        if (vUv.y < tickV) {
          // the ticker: one strip running right to left across all five panels
          float gx = (k + lu) / ${NP}.0;
          col = texture2D(uTick, vec2(gx * 0.9 + uTime * 0.018, vUv.y / tickV)).rgb;
          col *= 0.9;
        } else {
          col = texture2D(uMap, vUv).rgb;
          // a slow scan band down each panel, offset per panel
          float band = fract(uTime * 0.07 + k * 0.23);
          col += vec3(0.05, 0.09, 0.16) * smoothstep(0.06, 0.0, abs(vUv.y - (1.0 - band)));
        }
        // panel falloff at the edges, pixel rows, a whisper of flicker
        col *= mix(0.78, 1.0, smoothstep(0.0, 0.08, min(lu, 1.0 - lu)));
        col *= 0.985 + 0.015 * sin(vUv.y * 1400.0);
        col *= 0.97 + 0.03 * sin(uTime * 7.0 + k * 1.7);
        gl_FragColor = vec4(col * 0.92, 1.0);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

/** A vertical gradient (alpha in the red channel), for glows and light falling. */
function fadeTexture(stops: [number, number][], w = 4, h = 256, horizontal = false) {
  const c = document.createElement("canvas");
  c.width = horizontal ? h : w;
  c.height = horizontal ? w : h;
  const x = c.getContext("2d")!;
  const g = horizontal ? x.createLinearGradient(0, 0, h, 0) : x.createLinearGradient(0, 0, 0, h);
  stops.forEach(([o, v]) => g.addColorStop(o, `rgb(${v * 255},${v * 255},${v * 255})`));
  x.fillStyle = g;
  x.fillRect(0, 0, c.width, c.height);
  return new THREE.CanvasTexture(c);
}

export function CommandWall() {
  const atlas = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = PW * NP;
    c.height = PH;
    paintUpper(c);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    lean(t);
    return { c, t };
  }, []);
  const tick = useMemo(paintTicker, []);
  const mat = useMemo(() => upperMaterial(atlas.t, tick), [atlas, tick]);
  // repaint once when the web font and the logo have both arrived (one upload)
  useEffect(() => {
    let live = true;
    const again = () => {
      if (!live) return;
      paintUpper(atlas.c);
      lean(atlas.t);
    };
    Promise.all([document.fonts?.ready, new Promise<void>((res) => (logo(res) ? res() : undefined))]).then(again);
    return () => {
      live = false;
    };
  }, [atlas]);
  useFrame(({ clock }) => {
    mat.uniforms.uTime.value = clock.elapsedTime;
  });

  const geo = useMemo(() => {
    const { r, y0, h, seg, gap } = UPPER;
    const panels: THREE.BufferGeometry[] = [];
    const shells: THREE.BufferGeometry[] = [];
    for (let k = 0; k < NP; k++) {
      // left to right as you face the wall (larger angles are further left)
      const c = Math.PI + (2 - k) * (seg + gap);
      const g = new THREE.CylinderGeometry(r, r, h, 40, 1, true, c - seg / 2, seg).translate(0, y0 + h / 2, 0);
      // seen from inside the curve, u runs the other way: flip it, then into panel k's slot of the atlas
      const uv = g.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setX(i, (k + (1 - uv.getX(i))) / NP);
      panels.push(g);
      shells.push(new THREE.CylinderGeometry(r + 0.018, r + 0.018, h + 0.04, 40, 1, true, c - seg / 2 - 0.008, seg + 0.016).translate(0, y0 + h / 2, 0));
      shells.push(new THREE.CylinderGeometry(r + 0.05, r + 0.05, h - 0.06, 40, 1, true, c - seg / 2 + 0.02, seg - 0.04).translate(0, y0 + h / 2, 0));
    }
    const span = NP * seg + (NP - 1) * gap;
    const a0 = Math.PI - span / 2 - 0.03;
    const a1 = span + 0.06;
    // the frame: a beam between the tiers, a cap above, posts at the ends, mullions between panels
    const steel: THREE.BufferGeometry[] = [
      new THREE.CylinderGeometry(r + 0.03, r + 0.03, 0.07, 120, 1, true, a0, a1).translate(0, y0 - 0.055, 0),
      new THREE.CylinderGeometry(r + 0.035, r + 0.035, 0.05, 120, 1, true, a0, a1).translate(0, y0 + h + 0.04, 0),
      new THREE.CylinderGeometry(r + 0.06, r + 0.06, 0.12, 120, 1, true, a0, a1).translate(0, y0 - 0.055, 0),
    ];
    const lit: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(r + 0.026, r + 0.026, 0.008, 120, 1, true, a0, a1).translate(0, y0 - 0.06, 0)];
    for (let k = 0; k <= NP; k++) {
      const a = Math.PI + (2.5 - k) * (seg + gap) + (k === 0 ? -gap / 2 : k === NP ? gap / 2 : 0);
      const [px, pz] = [Math.sin(a) * (r + 0.03), Math.cos(a) * (r + 0.03)];
      const post = new THREE.BoxGeometry(0.035, h + 0.08, 0.05).rotateY(a).translate(px, y0 + h / 2, pz);
      steel.push(post);
      // a lit seam down each mullion
      lit.push(new THREE.BoxGeometry(0.004, h - 0.02, 0.004).rotateY(a).translate(px * 0.988, y0 + h / 2, pz * 0.988));
    }
    // tall posts at the ends of the whole wall, floor to ceiling, and the rear truss
    const end = span / 2 + 0.12;
    for (const s of [-1, 1]) {
      const a = Math.PI + s * end;
      const [px, pz] = [Math.sin(a) * (r + 0.1), Math.cos(a) * (r + 0.1)];
      steel.push(new THREE.BoxGeometry(0.09, 3.5, 0.12).rotateY(a).translate(px, 1.75, pz));
      lit.push(new THREE.BoxGeometry(0.006, 2.9, 0.006).rotateY(a).translate(px * 0.975, 1.55, pz * 0.975));
    }
    for (const y of [0.35, 1.2, 2.05, 2.85]) steel.push(new THREE.CylinderGeometry(r + 0.32, r + 0.32, 0.05, 90, 1, true, a0 - 0.1, a1 + 0.2).translate(0, y, 0));
    // the bias glow: a band behind both tiers, brightest at the screens' edges
    const glow = [
      new THREE.CylinderGeometry(r + 0.12, r + 0.12, h + 0.3, 90, 1, true, a0 - 0.04, a1 + 0.08).translate(0, y0 + h / 2, 0),
      new THREE.CylinderGeometry(SCREEN.r + 0.14, SCREEN.r + 0.14, SCREEN.h + 0.3, 90, 1, true, Math.PI - SCREEN.span / 2 - 0.06, SCREEN.span + 0.12).translate(0, SCREEN.y0 + SCREEN.h / 2, 0),
    ];
    return { panels: mergeGeometries(panels)!, shells: mergeGeometries(shells)!, steel: mergeGeometries(steel)!, lit: mergeGeometries(lit)!, glow };
  }, []);

  const m = useMemo(() => {
    const fade = fadeTexture([[0, 0], [0.2, 1], [0.8, 1], [1, 0]]);
    return {
      shell: new THREE.MeshStandardMaterial({ color: "#0a0b0e", metalness: 0.65, roughness: 0.35, side: THREE.DoubleSide }),
      steel: new THREE.MeshStandardMaterial({ color: "#1d2128", metalness: 0.85, roughness: 0.32, side: THREE.DoubleSide }),
      lit: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 1.1, 2.6), toneMapped: false }),
      glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.45, 1.0), alphaMap: fade, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide }),
    };
  }, []);

  return (
    <group position={[0, 0, SCREEN.cz]}>
      <mesh geometry={geo.panels} material={mat} userData={{ emit: 3, emitColor: [0.55, 0.75, 1] }} />
      <mesh geometry={geo.shells} material={m.shell} />
      <mesh geometry={geo.steel} material={m.steel} />
      <mesh geometry={geo.lit} material={m.lit} userData={{ emit: 18 }} />
      {geo.glow.map((g, i) => (
        <mesh key={i} geometry={g} material={m.glow} renderOrder={1} />
      ))}
    </group>
  );
}

// ── the console in front of him ──────────────────────────────────────────────
// it stands on the dais; with that, its back edge hides the bottom of the founder's video
// (which ends at his hips, 0.82 m) while his hands stay in view above it
const POD = { z: 0.32, w: 0.8, frontTop: 0.95, backTop: 0.89, depthTop: 0.44, depthBot: 0.3, lean: 0.06 };
export const DAIS = { r: 1.5, h: 0.05 };
/** Distance from his spot to the front flat of the platform. */
export const DAIS_FRONT = DAIS.r * Math.cos(Math.PI / 8);

/** The touch surface on top: a coin dock, his ID, a waveform, sliders. Drawn once. */
function paintTop() {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 560;
  const x = c.getContext("2d")!;
  x.fillStyle = "#04070b";
  x.fillRect(0, 0, c.width, c.height);
  x.textBaseline = "middle";
  // the coin dock: concentric rings with ticks
  const cx = 250;
  const cy = 280;
  for (let i = 0; i < 4; i++) {
    x.strokeStyle = `rgba(90,162,255,${0.75 - i * 0.16})`;
    x.lineWidth = i === 0 ? 5 : 2;
    x.beginPath();
    x.arc(cx, cy, 90 + i * 34, 0, Math.PI * 2);
    x.stroke();
  }
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const r0 = i % 6 ? 222 : 212;
    x.strokeStyle = i % 6 ? "rgba(90,162,255,0.35)" : "rgba(160,205,255,0.8)";
    x.lineWidth = 2;
    x.beginPath();
    x.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    x.lineTo(cx + Math.cos(a) * 236, cy + Math.sin(a) * 236);
    x.stroke();
  }
  x.fillStyle = "#a9c9ff";
  x.font = `600 22px ${MONO}`;
  x.textAlign = "center";
  x.fillText("COIN DOCK", cx, cy);
  x.textAlign = "left";
  // his ID
  x.fillStyle = C.text;
  x.font = `700 34px ${UI}`;
  x.fillText("TOSL ID", 540, 80);
  x.fillStyle = C.green;
  x.font = `600 20px ${MONO}`;
  x.fillText("● VERIFIED · FOUNDER", 540, 124);
  // a waveform
  x.strokeStyle = C.cyan;
  x.lineWidth = 3;
  x.beginPath();
  for (let i = 0; i <= 400; i++) {
    const px = 540 + i;
    const py = 210 + Math.sin(i / 9) * 22 * Math.sin(i / 61) + Math.sin(i / 3.1) * 6;
    i ? x.lineTo(px, py) : x.moveTo(px, py);
  }
  x.stroke();
  // sliders
  [0.72, 0.45, 0.86].forEach((v, i) => {
    const y = 300 + i * 70;
    x.fillStyle = "#132033";
    x.fillRect(540, y - 5, 400, 10);
    x.fillStyle = [C.accent, C.violet, C.green][i];
    x.fillRect(540, y - 5, 400 * v, 10);
    x.beginPath();
    x.arc(540 + 400 * v, y, 13, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = C.dim;
    x.font = `500 16px ${MONO}`;
    x.fillText(["SCREEN", "AUDIO", "LIGHT"][i], 540, y - 26);
  });
  x.strokeStyle = "rgba(90,162,255,0.35)";
  x.lineWidth = 3;
  x.strokeRect(10, 10, c.width - 20, c.height - 20);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** "TOS LABS" set in small caps under the mark on the console's front. */
function paintNameplate() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 64;
  const x = c.getContext("2d")!;
  x.fillStyle = "#000";
  x.fillRect(0, 0, 512, 64);
  x.fillStyle = "#fff";
  x.font = `600 34px ${UI}`;
  x.textAlign = "center";
  x.textBaseline = "middle";
  if ("letterSpacing" in x) (x as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = "12px";
  x.fillText("TOS LABS", 262, 34);
  return new THREE.CanvasTexture(c);
}

export function Podium() {
  const geo = useMemo(() => {
    const { w, frontTop, backTop, depthTop, depthBot, lean } = POD;
    // the side profile (z forward toward the visitor, y up), extruded across the width
    const fz0 = depthBot / 2;
    const fz1 = depthTop / 2 + lean;
    const bz0 = -depthBot / 2;
    const bz1 = -depthTop / 2 + lean;
    const s = new THREE.Shape();
    s.moveTo(bz0, 0.06);
    s.lineTo(fz0, 0.06);
    s.lineTo(fz1, frontTop - 0.03);
    s.lineTo(bz1, backTop - 0.03);
    s.closePath();
    const body = new THREE.ExtrudeGeometry(s, { depth: w - 0.03, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 3 });
    body.rotateY(-Math.PI / 2).translate((w - 0.03) / 2, 0, 0);
    // the front face's tilt, to set things into it
    const tilt = Math.atan2(fz1 - fz0, frontTop - 0.03 - 0.06);
    const front = (y: number) => fz0 + 0.0125 + (y - 0.06) * Math.tan(tilt);
    const onFront = (g: THREE.BufferGeometry, y: number, dz = 0) => g.rotateX(tilt).translate(0, y, front(y) + dz);

    // dark inset seams across the front and down the sides, and side vents
    const seams: THREE.BufferGeometry[] = [];
    for (const y of [0.2, 0.83]) seams.push(onFront(new THREE.BoxGeometry(w - 0.02, 0.006, 0.004), y));
    for (const sx of [-1, 1]) {
      // just proud of the side face (half the extruded width plus the bevel)
      const x = sx * ((w - 0.03) / 2 + 0.0132);
      for (let i = 0; i < 9; i++) {
        const y = 0.3 + i * 0.045;
        seams.push(new THREE.BoxGeometry(0.004, 0.012, 0.16).translate(x, y, 0.02 + (y - 0.06) * Math.tan(tilt) * 0.5));
      }
    }
    // brushed trims at the front corners and a kick plate at the foot
    const trim: THREE.BufferGeometry[] = [];
    for (const sx of [-1, 1]) {
      const g = new THREE.BoxGeometry(0.018, frontTop - 0.1, 0.018);
      trim.push(onFront(g, (frontTop + 0.03) / 2, 0.002).translate(sx * (w / 2 - 0.004), 0, 0));
    }
    trim.push(new THREE.BoxGeometry(w + 0.03, 0.04, depthBot + 0.05).translate(0, 0.04, 0));
    // the plinth it stands on
    const plinth = new THREE.BoxGeometry(w + 0.16, 0.035, depthBot + 0.22).translate(0, 0.0175, 0.01);
    // glass top, following the slope
    const topA = Math.atan2(frontTop - backTop, fz1 - bz1);
    const topLen = Math.hypot(fz1 - bz1, frontTop - backTop) + 0.03;
    const top = new THREE.BoxGeometry(w + 0.05, 0.018, topLen).rotateX(-topA).translate(0, (frontTop + backTop) / 2 - 0.004, (fz1 + bz1) / 2);
    const screen = new THREE.PlaneGeometry(w - 0.08, topLen - 0.08).rotateX(-Math.PI / 2 - topA).translate(0, (frontTop + backTop) / 2 + 0.0065, (fz1 + bz1) / 2);
    // lit lines: the front lip, a vertical slot under the mark, the plinth's edge
    const lit = [
      onFront(new THREE.BoxGeometry(w - 0.04, 0.007, 0.006), frontTop - 0.04, 0.001),
      onFront(new THREE.BoxGeometry(0.01, 0.3, 0.006), 0.39, 0.0005),
      new THREE.BoxGeometry(w + 0.14, 0.006, 0.006).translate(0, 0.036, 0.01 + (depthBot + 0.22) / 2),
    ];
    const mark = onFront(new THREE.PlaneGeometry(0.15, 0.15), 0.71, 0.0015);
    const plate = onFront(new THREE.PlaneGeometry(0.24, 0.03), 0.6, 0.0015);
    // the floor wash in front of the plinth
    const wash = new THREE.PlaneGeometry(w + 0.7, 0.9).rotateX(-Math.PI / 2).translate(0, 0.004, 0.55);
    return {
      body,
      seams: mergeGeometries(seams)!,
      trim: mergeGeometries(trim)!,
      plinth,
      top,
      screen,
      lit: mergeGeometries(lit)!,
      mark,
      plate,
      wash,
    };
  }, []);

  const m = useMemo(() => {
    const markTex = logoTexture();
    const washFade = fadeTexture([[0, 1], [0.25, 0.5], [1, 0]]);
    return {
      body: new THREE.MeshStandardMaterial({ color: "#101318", metalness: 0.7, roughness: 0.3 }),
      seams: new THREE.MeshBasicMaterial({ color: "#020203" }),
      trim: new THREE.MeshStandardMaterial({ color: "#7c8593", metalness: 1, roughness: 0.24 }),
      plinth: new THREE.MeshStandardMaterial({ color: "#07080a", metalness: 0.5, roughness: 0.25 }),
      top: new THREE.MeshStandardMaterial({ color: "#030406", metalness: 0.3, roughness: 0.18 }),
      screen: new THREE.MeshBasicMaterial({ map: paintTop(), color: new THREE.Color(1.1, 1.1, 1.2), toneMapped: false, transparent: true, opacity: 0.95 }),
      lit: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 1.1, 2.6), toneMapped: false }),
      mark: new THREE.MeshBasicMaterial({ map: markTex, color: new THREE.Color(1.3, 1.5, 1.9), transparent: true, toneMapped: false, depthWrite: false }),
      plate: new THREE.MeshBasicMaterial({ alphaMap: paintNameplate(), color: new THREE.Color(0.7, 0.8, 0.95), transparent: true, depthWrite: false }),
      wash: new THREE.MeshBasicMaterial({ alphaMap: washFade, color: new THREE.Color(0.2, 0.55, 1.4), transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false }),
    };
  }, []);
  // the slot and the mark breathe, slowly
  useFrame(({ clock }) => {
    const b = 0.85 + 0.15 * Math.sin(clock.elapsedTime * 1.3);
    m.mark.color.setRGB(1.3 * b, 1.5 * b, 1.9 * b);
  });

  return (
    <group position={[0, DAIS.h, POD.z]}>
      <mesh geometry={geo.plinth} material={m.plinth} />
      <mesh geometry={geo.body} material={m.body} />
      <mesh geometry={geo.seams} material={m.seams} />
      <mesh geometry={geo.trim} material={m.trim} />
      <mesh geometry={geo.top} material={m.top} />
      <mesh geometry={geo.screen} material={m.screen} />
      <mesh geometry={geo.lit} material={m.lit} />
      <mesh geometry={geo.mark} material={m.mark} />
      <mesh geometry={geo.plate} material={m.plate} />
      <mesh geometry={geo.wash} material={m.wash} renderOrder={1} />
    </group>
  );
}

// ── the dais and the light over him ──────────────────────────────────────────

/** The dais inlay: fine concentric rings, a ring of ticks, a few arcs of light. */
function paintInlay() {
  const S = 1024;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const x = c.getContext("2d")!;
  x.fillStyle = "#000";
  x.fillRect(0, 0, S, S);
  const cx = S / 2;
  const R = (S / 2) * 0.9; // inside the octagon's flats
  x.strokeStyle = "#fff";
  for (const [f, w, a] of [[0.97, 6, 1], [0.92, 1.5, 0.45], [0.74, 2.5, 0.7], [0.56, 1.5, 0.35], [0.38, 1.5, 0.25]] as const) {
    x.globalAlpha = a;
    x.lineWidth = w;
    x.beginPath();
    x.arc(cx, cx, R * f, 0, Math.PI * 2);
    x.stroke();
  }
  // ticks between the outer rings
  for (let i = 0; i < 180; i++) {
    const t = (i / 180) * Math.PI * 2;
    const r0 = R * (i % 10 ? 0.895 : 0.86);
    x.globalAlpha = i % 10 ? 0.35 : 0.8;
    x.lineWidth = i % 10 ? 1.5 : 3;
    x.beginPath();
    x.moveTo(cx + Math.cos(t) * r0, cx + Math.sin(t) * r0);
    x.lineTo(cx + Math.cos(t) * R * 0.915, cx + Math.sin(t) * R * 0.915);
    x.stroke();
  }
  // three bright arcs on the middle ring
  x.globalAlpha = 1;
  x.lineWidth = 7;
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    x.beginPath();
    x.arc(cx, cx, R * 0.74, a, a + 0.7);
    x.stroke();
  }
  x.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}

export function Dais() {
  const geo = useMemo(() => {
    const { r, h } = DAIS;
    // halo housing sits at z 0.6 over the clearing (see Clearing in ServerRoom)
    const cans: THREE.BufferGeometry[] = [];
    const lenses: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const [px, pz] = [Math.cos(a) * 1.62, 0.6 + Math.sin(a) * 1.62];
      cans.push(new THREE.CylinderGeometry(0.05, 0.06, 0.12, 16).translate(px, 3.1, pz));
      lenses.push(new THREE.CircleGeometry(0.038, 16).rotateX(Math.PI / 2).translate(px, 3.039, pz));
    }
    // the ring truss the cans hang from (its drop rods come down from the gantry: see Cave.tsx)
    cans.push(new THREE.TorusGeometry(1.62, 0.025, 8, 96).rotateX(Math.PI / 2).translate(0, 3.17, 0.6));
    // an octagonal platform, a flat edge square to the visitor
    const oct = (rad: number, hh: number, open = true) => new THREE.CylinderGeometry(rad, rad, hh, 8, 1, open, Math.PI / 8);
    // light posts standing at its two front corners
    const posts: THREE.BufferGeometry[] = [];
    for (const a of [Math.PI / 8, -Math.PI / 8]) posts.push(new THREE.BoxGeometry(0.05, 0.62, 0.05).translate(Math.sin(a) * (r + 0.12), h + 0.31, Math.cos(a) * (r + 0.12)));
    return {
      top: oct(r, 0.002, false).translate(0, h, 0),
      side: oct(r, h).translate(0, h / 2, 0),
      edge: oct(r + 0.004, 0.008).translate(0, h - 0.006, 0),
      step: oct(r + 0.05, 0.01).translate(0, 0.006, 0),
      posts: mergeGeometries(posts)!,
      cone: new THREE.CylinderGeometry(1.12, 1.5, 3.05, 64, 1, true).translate(0, 1.56, 0.6),
      cans: mergeGeometries(cans)!,
      lenses: mergeGeometries(lenses)!,
    };
  }, []);
  const m = useMemo(() => {
    const inlay = paintInlay();
    // light falling from the halo: brightest at the top, and it fades where the cone is seen
    // edge-on, so it reads as soft light rather than the walls of a glass tube
    const cone = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
      uniforms: { uColor: { value: new THREE.Color(0.55, 0.7, 1.0) }, uOpacity: { value: 0.06 } },
      vertexShader: /* glsl */ `
        varying float vFace; varying float vY;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vec3 n = normalize(mat3(modelMatrix) * normal);
          vFace = abs(dot(n, normalize(cameraPosition - wp.xyz)));
          vY = uv.y;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uOpacity;
        varying float vFace; varying float vY;
        void main() {
          float a = uOpacity * pow(vFace, 2.5) * smoothstep(0.0, 0.35, vY) * (0.35 + 0.65 * vY);
          gl_FragColor = vec4(uColor * a, 1.0);
        }`,
    });
    return {
      cone,
      top: new THREE.MeshStandardMaterial({ color: "#07090c", metalness: 0.55, roughness: 0.22, emissive: new THREE.Color(0.2, 0.5, 1.4), emissiveMap: inlay, emissiveIntensity: 0.55 }),
      side: new THREE.MeshStandardMaterial({ color: "#0b0d11", metalness: 0.8, roughness: 0.3 }),
      lit: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 1.2, 3.0), toneMapped: false }),
      cans: new THREE.MeshStandardMaterial({ color: "#15181d", metalness: 0.85, roughness: 0.35 }),
      lenses: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.5, 2.8), toneMapped: false }),
    };
  }, []);
  // the inlay's light pulses gently outward
  useFrame(({ clock }) => {
    m.top.emissiveIntensity = 0.48 + 0.1 * Math.sin(clock.elapsedTime * 0.9);
  });
  return (
    <group>
      <mesh geometry={geo.top} material={m.top} />
      <mesh geometry={geo.side} material={m.side} />
      <mesh geometry={geo.edge} material={m.lit} />
      <mesh geometry={geo.step} material={m.lit} />
      <mesh geometry={geo.posts} material={m.lenses} />
      <mesh geometry={geo.cans} material={m.cans} />
      <mesh geometry={geo.lenses} material={m.lenses} />
      <mesh geometry={geo.cone} material={m.cone} renderOrder={2} />
    </group>
  );
}

// ── on the desk behind him ───────────────────────────────────────────────────
const DESK_Y = 0.815; // the desk top (see the console in Workstation.tsx)

export function DeskProps() {
  const geo = useMemo(() => {
    const ceramic: THREE.BufferGeometry[] = [];
    const metal: THREE.BufferGeometry[] = [];
    const black: THREE.BufferGeometry[] = [];
    const leaf: THREE.BufferGeometry[] = [];
    const glass: THREE.BufferGeometry[] = [];
    const place = (g: THREE.BufferGeometry, a: number, r: number, y = 0, turn = 0) => {
      const [x, z] = onArc(a, r);
      return g.rotateY(turn + a).translate(x, DESK_Y + y, z);
    };
    // a mug, with its handle turned to the side
    ceramic.push(place(new THREE.CylinderGeometry(0.042, 0.038, 0.1, 24), 0.55, 1.72, 0.05));
    ceramic.push(place(new THREE.TorusGeometry(0.028, 0.008, 8, 16, Math.PI).rotateZ(-Math.PI / 2).translate(0.045, 0, 0), 0.55, 1.72, 0.05));
    black.push(place(new THREE.CircleGeometry(0.036, 20).rotateX(-Math.PI / 2), 0.55, 1.72, 0.092));
    // a headphone stand with headphones hung on it
    metal.push(place(new THREE.CylinderGeometry(0.06, 0.07, 0.012, 24), -0.85, 1.9, 0.006));
    metal.push(place(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 10), -0.85, 1.9, 0.15));
    metal.push(place(new THREE.BoxGeometry(0.09, 0.012, 0.03), -0.85, 1.9, 0.3));
    black.push(place(new THREE.TorusGeometry(0.085, 0.014, 10, 32, Math.PI).translate(0, -0.075, 0), -0.85, 1.9, 0.3, Math.PI / 2));
    for (const s of [-1, 1]) black.push(place(new THREE.CylinderGeometry(0.045, 0.045, 0.035, 24).rotateZ(Math.PI / 2).translate(s * 0.085, -0.1, 0), -0.85, 1.9, 0.3, Math.PI / 2));
    // a tablet on a little stand, screen toward him
    metal.push(place(new THREE.BoxGeometry(0.12, 0.012, 0.09), 0.88, 1.92, 0.006));
    black.push(place(new THREE.BoxGeometry(0.24, 0.17, 0.008).rotateX(-0.35).translate(0, 0.1, 0), 0.88, 1.92));
    glass.push(place(new THREE.PlaneGeometry(0.225, 0.155).rotateX(-0.35).translate(0, 0.1, 0.0045), 0.88, 1.92));
    // a small potted plant
    ceramic.push(place(new THREE.CylinderGeometry(0.05, 0.04, 0.09, 20), 1.0, 1.75, 0.045));
    const r = rng(19);
    for (let i = 0; i < 9; i++) {
      const g = new THREE.SphereGeometry(0.03 + r() * 0.015, 8, 6).scale(0.6, 1.5, 0.3).rotateZ((r() - 0.5) * 1.2).rotateY(r() * Math.PI * 2).translate((r() - 0.5) * 0.04, 0.12 + r() * 0.05, (r() - 0.5) * 0.04);
      leaf.push(place(g, 1.0, 1.75));
    }
    return { ceramic: mergeGeometries(ceramic)!, metal: mergeGeometries(metal)!, black: mergeGeometries(black)!, leaf: mergeGeometries(leaf)!, glass: mergeGeometries(glass)! };
  }, []);
  const m = useMemo(
    () => ({
      ceramic: new THREE.MeshStandardMaterial({ color: "#d9d6d0", roughness: 0.5 }),
      metal: new THREE.MeshStandardMaterial({ color: "#8a929e", metalness: 1, roughness: 0.3 }),
      black: new THREE.MeshStandardMaterial({ color: "#0b0c0e", roughness: 0.5, metalness: 0.2 }),
      leaf: new THREE.MeshStandardMaterial({ color: "#2f6b3e", roughness: 0.65 }),
      glass: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.45, 0.9), toneMapped: false }),
    }),
    [],
  );
  return (
    <group position={[0, 0, SCREEN.cz]}>
      <mesh geometry={geo.ceramic} material={m.ceramic} />
      <mesh geometry={geo.metal} material={m.metal} />
      <mesh geometry={geo.black} material={m.black} />
      <mesh geometry={geo.leaf} material={m.leaf} />
      <mesh geometry={geo.glass} material={m.glass} />
    </group>
  );
}
