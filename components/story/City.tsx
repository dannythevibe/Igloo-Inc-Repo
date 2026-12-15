import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { smoothstep, viewer } from "./store";
import { theme } from "./theme";
import { REVEAL } from "./reveal";

/**
 * The neighbourhood around the lab: Lagos storey buildings on both sides of
 * the plot. Painted render in the city's colours, windows with burglar-proof
 * bars, shops on the ground floor with hand-painted signs, floor ledges and
 * balconies, AC units, black water tanks on stands and zinc roofs on the low
 * ones, compound walls with gates, and the electricity poles with their
 * sagging wires along the road.
 *
 * All of it is generated once and merged by material: the whole district is
 * about ten draw calls.
 */

const UP = 3.2; // storey height
const GF = 3.6; // ground-floor height (shops)
const BAY = 3.0; // window bay width

function seeded(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

// ── painted textures ─────────────────────────────────────────────────────────
function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!] as const;
}
function tex(c: HTMLCanvasElement, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** One bay of an upper floor: rendered wall, a window with its frame, sill and burglar-proof bars. And its lit-window mask. */
function upperBay() {
  const W = 256, H = 272;
  const [c, x] = canvas(W, H);
  x.fillStyle = "#f2eee6";
  x.fillRect(0, 0, W, H);
  // render texture: faint blotches and a rain streak under the sill
  for (let i = 0; i < 260; i++) {
    x.fillStyle = `rgba(90,80,60,${Math.random() * 0.05})`;
    x.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 10, 2 + Math.random() * 10);
  }
  const wx = 58, wy = 70, ww = 140, wh = 120;
  const g = x.createLinearGradient(0, wy + wh, 0, H);
  g.addColorStop(0, "rgba(70,60,45,0.28)");
  g.addColorStop(1, "rgba(70,60,45,0)");
  x.fillStyle = g;
  x.fillRect(wx + 10, wy + wh, ww - 20, H - wy - wh);
  // the reveal (shadowed recess), frame, glass
  x.fillStyle = "#8a847a";
  x.fillRect(wx - 6, wy - 6, ww + 12, wh + 12);
  x.fillStyle = "#3a3d40";
  x.fillRect(wx, wy, ww, wh);
  const gl = x.createLinearGradient(wx, wy, wx + ww, wy + wh);
  gl.addColorStop(0, "#5d7486");
  gl.addColorStop(0.5, "#2a3a46");
  gl.addColorStop(1, "#45586a");
  x.fillStyle = gl;
  x.fillRect(wx + 5, wy + 5, ww - 10, wh - 10);
  // casement split
  x.fillStyle = "#3a3d40";
  x.fillRect(wx + ww / 2 - 3, wy, 6, wh);
  // burglar-proof bars: verticals with a scroll band
  x.strokeStyle = "#1c1d1f";
  x.lineWidth = 4;
  for (let i = 1; i < 7; i++) {
    const bx = wx + (i * ww) / 7;
    x.beginPath();
    x.moveTo(bx, wy - 2);
    x.lineTo(bx, wy + wh + 2);
    x.stroke();
  }
  x.lineWidth = 3;
  for (const by of [wy + 26, wy + wh - 26]) {
    x.beginPath();
    x.moveTo(wx - 4, by);
    x.lineTo(wx + ww + 4, by);
    x.stroke();
  }
  // sill
  x.fillStyle = "#d9d3c8";
  x.fillRect(wx - 12, wy + wh + 4, ww + 24, 10);
  x.fillStyle = "rgba(0,0,0,0.25)";
  x.fillRect(wx - 12, wy + wh + 14, ww + 24, 4);

  // the mask: where light shows when the room is lit
  const [m, mx] = canvas(W, H);
  mx.fillStyle = "#000";
  mx.fillRect(0, 0, W, H);
  mx.fillStyle = "#ffd9a6";
  mx.fillRect(wx + 5, wy + 5, ww - 10, wh - 10);
  mx.fillStyle = "#000";
  mx.fillRect(wx + ww / 2 - 3, wy, 6, wh);
  mx.lineWidth = 4;
  mx.strokeStyle = "#000";
  for (let i = 1; i < 7; i++) {
    const bx = wx + (i * ww) / 7;
    mx.beginPath();
    mx.moveTo(bx, wy);
    mx.lineTo(bx, wy + wh);
    mx.stroke();
  }
  return { map: tex(c), lit: tex(m) };
}

/** One bay of a ground-floor shop: a rolling shutter or an open front, under a band where the signs go. */
function shopBay() {
  const W = 256, H = 308;
  const [c, x] = canvas(W, H * 2);
  // two variants stacked: the shader picks one per bay
  for (let v = 0; v < 2; v++) {
    const oy = v * H;
    x.fillStyle = "#e9e4da";
    x.fillRect(0, oy, W, H);
    x.fillStyle = "#cfc8bb";
    x.fillRect(0, oy + H - 18, W, 18); // plinth
    const sx = 18, sy = oy + 70, sw = W - 36, sh = H - 96;
    if (v === 0) {
      // rolling shutter
      x.fillStyle = "#8d9196";
      x.fillRect(sx, sy, sw, sh);
      for (let yy = sy; yy < sy + sh; yy += 7) {
        x.fillStyle = "rgba(255,255,255,0.18)";
        x.fillRect(sx, yy, sw, 2);
        x.fillStyle = "rgba(0,0,0,0.18)";
        x.fillRect(sx, yy + 3, sw, 2);
      }
      x.fillStyle = "#5a5e63";
      x.fillRect(sx, sy, sw, 12);
    } else {
      // open shop: dark interior, shelves of goods
      x.fillStyle = "#1e1c1a";
      x.fillRect(sx, sy, sw, sh);
      const cols = ["#d7263d", "#f4a259", "#1b998b", "#f1e9da", "#3a86ff", "#f9c80e"];
      for (let r = 0; r < 4; r++) {
        x.fillStyle = "#4a3b2c";
        x.fillRect(sx + 6, sy + 30 + r * 46, sw - 12, 5);
        for (let k = 0; k < 14; k++) {
          x.fillStyle = cols[(k + r * 3) % cols.length];
          x.fillRect(sx + 10 + k * 15, sy + 30 + r * 46 - 22, 11, 22);
        }
      }
    }
    x.fillStyle = "#8a847a";
    x.fillRect(sx - 4, sy - 4, 4, sh + 4);
    x.fillRect(sx + sw, sy - 4, 4, sh + 4);
  }
  const [m, mx] = canvas(W, H * 2);
  mx.fillStyle = "#000";
  mx.fillRect(0, 0, W, H * 2);
  mx.fillStyle = "#ffcf8c";
  mx.fillRect(18, H + 70, W - 36, H - 96); // only the open shop glows
  const t = tex(c), l = tex(m);
  return { map: t, lit: l };
}

const SIGNS: [string, string, string, string][] = [
  ["MAMA T PROVISIONS", "Beverages · Provisions · Toiletries", "#c8102e", "#ffffff"],
  ["GOD'S GRACE PHARMACY", "Drugs · Cosmetics · Baby care", "#0b7a3e", "#ffffff"],
  ["BLESSED HANDS SALON", "Hair · Nails · Makeup", "#7a2b8f", "#ffe9ff"],
  ["ADE & SONS ELECTRICALS", "Cables · Bulbs · Sockets · Fans", "#1d4fa0", "#fff3a0"],
  ["FAVOUR SUPERMARKET", "Everything you need", "#f2b705", "#1a1a1a"],
  ["OLUWASEUN VENTURES", "Building materials · Paints", "#e85d04", "#ffffff"],
  ["IFE BUSINESS CENTRE", "Printing · Photocopy · Typing", "#203040", "#7fe0ff"],
  ["CHOP LIFE KITCHEN", "Amala · Ewedu · Pepper soup", "#5a2a0a", "#ffd27a"],
];
function signAtlas() {
  const W = 1024, H = 128;
  const [c, x] = canvas(W, H * SIGNS.length);
  SIGNS.forEach(([name, sub, bg, fg], i) => {
    const y = i * H;
    x.fillStyle = bg;
    x.fillRect(0, y, W, H);
    x.fillStyle = "rgba(255,255,255,0.12)";
    x.fillRect(0, y, W, 8);
    x.fillStyle = "rgba(0,0,0,0.25)";
    x.fillRect(0, y + H - 8, W, 8);
    x.fillStyle = fg;
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.font = "900 60px Inter, Arial, sans-serif";
    x.fillText(name, W / 2, y + 50);
    x.font = "600 28px Inter, Arial, sans-serif";
    x.fillText(sub, W / 2, y + 100);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Corrugated roofing sheet, a little rusty. */
function zincTexture() {
  const [c, x] = canvas(128, 128);
  for (let i = 0; i < 128; i++) {
    const k = 0.5 + 0.5 * Math.sin((i / 128) * Math.PI * 2 * 8);
    const v = Math.round(120 + 70 * k);
    x.fillStyle = `rgb(${v},${v - 4},${v - 10})`;
    x.fillRect(i, 0, 1, 128);
  }
  for (let i = 0; i < 90; i++) {
    x.fillStyle = `rgba(${120 + Math.random() * 40},${60 + Math.random() * 20},20,${Math.random() * 0.35})`;
    x.fillRect(Math.random() * 128, Math.random() * 128, 4 + Math.random() * 20, 3 + Math.random() * 30);
  }
  return tex(c);
}

// ── geometry ─────────────────────────────────────────────────────────────────
type G = THREE.BufferGeometry;

/** The four walls of a block, UVs in bays × storeys (so the textures tile one window per bay), a colour per vertex. */
function walls(x: number, z: number, w: number, d: number, y0: number, h: number, tileW: number, tileH: number, color: THREE.Color, uOff: number) {
  const P: number[] = [], N: number[] = [], U: number[] = [], C: number[] = [];
  const face = (ax: number, az: number, bx: number, bz: number, nx: number, nz: number) => {
    const len = Math.hypot(bx - ax, bz - az);
    // whole bays only, so windows never get cut at a corner
    const bays = Math.max(1, Math.round(len / tileW));
    const u1 = bays, v1 = h / tileH;
    const quad = [
      [ax, y0, az, 0, 0], [bx, y0, bz, u1, 0], [bx, y0 + h, bz, u1, v1],
      [ax, y0, az, 0, 0], [bx, y0 + h, bz, u1, v1], [ax, y0 + h, az, 0, v1],
    ];
    for (const [px, py, pz, u, v] of quad) {
      P.push(px, py, pz);
      N.push(nx, 0, nz);
      U.push(u + uOff, v);
      C.push(color.r, color.g, color.b);
    }
  };
  const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
  face(x0, z1, x1, z1, 0, 1); // front (to the road)
  face(x1, z1, x1, z0, 1, 0);
  face(x1, z0, x0, z0, 0, -1);
  face(x0, z0, x0, z1, -1, 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2));
  g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3));
  return g;
}

const prep = (g: G, color?: THREE.Color) => {
  const o = g.index ? g.toNonIndexed() : g;
  if (!o.attributes.uv) o.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(o.attributes.position.count * 2), 2));
  const c = color ?? new THREE.Color(1, 1, 1);
  o.setAttribute("color", new THREE.Float32BufferAttribute(new Array(o.attributes.position.count).fill(0).flatMap(() => [c.r, c.g, c.b]), 3));
  return o;
};
const boxAt = (w: number, h: number, d: number, x: number, y: number, z: number, color?: THREE.Color) => prep(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
const cyl = (r: number, h: number, x: number, y: number, z: number, color?: THREE.Color, seg = 14) => prep(new THREE.CylinderGeometry(r, r, h, seg).translate(x, y, z), color);

const PAINTS = ["#f1ead8", "#f3d9b8", "#cfe0e8", "#d9ead2", "#f4e6a6", "#e9c3a8", "#ffffff", "#e6dfd2", "#bcd3e6", "#f0cfc4"];

type Lot = { x: number; z: number; w: number; d: number; floors: number; rot: number };

/** Lay out the storey buildings: a row facing the road on each side of the plot, and rows behind. */
function lots(): Lot[] {
  const r = seeded(31337);
  const out: Lot[] = [];
  const row = (x0: number, x1: number, zFront: number, floorsMin: number, floorsMax: number, depth: [number, number]) => {
    let x = x0;
    const dir = Math.sign(x1 - x0);
    while ((x1 - x) * dir > 8) {
      const w = 11 + r() * 12;
      const d = depth[0] + r() * (depth[1] - depth[0]);
      const gap = 3 + r() * 5;
      const cx = x + (dir * w) / 2;
      out.push({ x: cx, z: zFront - d / 2 - r() * 2, w, d, floors: floorsMin + Math.floor(r() * (floorsMax - floorsMin + 1)), rot: 0 });
      x += dir * (w + gap);
    }
  };
  // right of the plot, facing the road
  row(60, 270, 26, 2, 4, [10, 15]);
  row(66, 280, 4, 3, 5, [11, 16]);
  row(62, 290, -22, 3, 6, [12, 18]);
  // left of the gallery wing
  row(-150, -340, 26, 2, 4, [10, 15]);
  row(-146, -350, 4, 3, 5, [11, 16]);
  row(-140, -360, -24, 3, 6, [12, 18]);
  return out;
}

export function StoreyBuildings() {
  const group = useRef<THREE.Group>(null);

  const built = useMemo(() => {
    const r = seeded(808);
    const upper = upperBay(), shop = shopBay(), zinc = zincTexture(), signs = signAtlas();
    const G: Record<"upper" | "shop" | "concrete" | "metal" | "tank" | "zinc" | "sign" | "dark", G[]> = { upper: [], shop: [], concrete: [], metal: [], tank: [], zinc: [], sign: [], dark: [] };
    const concrete = new THREE.Color("#b9b2a6");
    const white = new THREE.Color("#ffffff");
    const steel = new THREE.Color("#55595e");

    lots().forEach((L, i) => {
      const paint = new THREE.Color(PAINTS[Math.floor(r() * PAINTS.length)]);
      const H = GF + (L.floors - 1) * UP;
      const uOff = Math.floor(r() * 50) * 2;
      // shops on the ground floor, rooms above
      G.shop.push(walls(L.x, L.z, L.w, L.d, 0, GF, BAY, GF, paint.clone().lerp(white, 0.4), uOff));
      G.upper.push(walls(L.x, L.z, L.w, L.d, GF, H - GF, BAY, UP, paint, uOff));
      // floor ledges, all round, catching the light
      for (let f = 0; f < L.floors; f++) {
        const y = f === 0 ? GF : GF + f * UP;
        G.concrete.push(boxAt(L.w + 0.3, 0.16, L.d + 0.3, L.x, y, L.z, concrete));
      }
      // roof slab and parapet
      G.concrete.push(boxAt(L.w + 0.3, 0.22, L.d + 0.3, L.x, H + 0.11, L.z, concrete));
      const pw = 0.2, ph = 0.9;
      G.concrete.push(
        boxAt(L.w + 0.3, ph, pw, L.x, H + 0.22 + ph / 2, L.z + L.d / 2 + 0.05, paint),
        boxAt(L.w + 0.3, ph, pw, L.x, H + 0.22 + ph / 2, L.z - L.d / 2 - 0.05, paint),
        boxAt(pw, ph, L.d + 0.3, L.x + L.w / 2 + 0.05, H + 0.22 + ph / 2, L.z, paint),
        boxAt(pw, ph, L.d + 0.3, L.x - L.w / 2 - 0.05, H + 0.22 + ph / 2, L.z, paint),
      );
      // a zinc roof on some of the low ones (pitched over the slab)
      if (L.floors <= 3 && r() < 0.45) {
        const rise = 1.6;
        const half = L.d / 2 + 0.4;
        const slope = Math.atan2(rise, half);
        const len = Math.hypot(half, rise);
        for (const s of [1, -1]) {
          const g = new THREE.PlaneGeometry(L.w + 0.8, len, 1, 1);
          g.rotateX(-Math.PI / 2 + s * slope);
          g.translate(0, H + 0.3 + rise / 2, (s * half) / 2);
          // UVs: ribs run down the slope
          const uv = g.attributes.uv as THREE.BufferAttribute;
          for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * ((L.w + 0.8) / 0.9), uv.getY(k) * 3);
          g.translate(L.x, 0, L.z);
          G.zinc.push(prep(g));
        }
        // gable ends
        const tri = new THREE.BufferGeometry();
        const P: number[] = [];
        for (const sx of [-1, 1]) {
          const x = L.x + (sx * (L.w + 0.3)) / 2;
          P.push(x, H + 0.3, L.z - half, x, H + 0.3, L.z + half, x, H + 0.3 + rise, L.z);
          P.push(x, H + 0.3, L.z + half, x, H + 0.3, L.z - half, x, H + 0.3 + rise, L.z);
        }
        tri.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
        tri.computeVertexNormals();
        G.concrete.push(prep(tri, paint));
      } else {
        // flat roof: black water tanks on a steel stand, a stair hut, maybe a dish
        const tanks = 1 + Math.floor(r() * 3);
        for (let k = 0; k < tanks; k++) {
          const tx = L.x - L.w / 2 + 2 + r() * (L.w - 4), tz = L.z - L.d / 2 + 2 + r() * (L.d - 4);
          const standH = 1.2 + r() * 1.4;
          for (const [ox, oz] of [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]]) G.metal.push(boxAt(0.08, standH, 0.08, tx + ox, H + 0.22 + standH / 2, tz + oz, steel));
          G.metal.push(boxAt(1.7, 0.08, 1.7, tx, H + 0.22 + standH, tz, steel));
          G.tank.push(cyl(0.78, 1.5, tx, H + 0.22 + standH + 0.79, tz, undefined, 16));
          G.tank.push(cyl(0.3, 0.12, tx, H + 0.22 + standH + 1.6, tz, undefined, 10));
        }
        if (r() < 0.6) G.concrete.push(boxAt(3, 2.6, 3.2, L.x + L.w / 2 - 2.5, H + 1.5, L.z - L.d / 2 + 2.4, paint));
        if (r() < 0.4) {
          const dish = new THREE.SphereGeometry(0.55, 12, 6, 0, Math.PI * 2, 0, 0.9).rotateX(-1.1).translate(L.x - L.w / 2 + 1.5, H + 1.6, L.z + L.d / 2 - 1.2);
          G.metal.push(prep(dish, new THREE.Color("#d8d8d4")));
        }
      }
      // balconies on some fronts, with railings
      if (r() < 0.5 && L.floors > 1) {
        for (let f = 1; f < L.floors; f++) {
          const y = GF + (f - 1) * UP;
          const bw = Math.min(L.w - 2, 5 + r() * 3);
          const zf = L.z + L.d / 2;
          G.concrete.push(boxAt(bw, 0.18, 1.3, L.x, y + 0.09, zf + 0.65, concrete));
          G.metal.push(boxAt(bw, 0.05, 0.05, L.x, y + 1.05, zf + 1.28, steel));
          for (let k = 0; k <= Math.floor(bw / 0.3); k++) G.metal.push(boxAt(0.03, 0.9, 0.03, L.x - bw / 2 + k * 0.3, y + 0.6, zf + 1.28, steel));
        }
      }
      // AC units on the facade
      for (let f = 1; f < L.floors; f++) {
        if (r() < 0.55) {
          const ax = L.x - L.w / 2 + BAY * (0.5 + Math.floor(r() * Math.max(1, Math.round(L.w / BAY))));
          G.metal.push(boxAt(0.8, 0.55, 0.32, ax + 0.9, GF + (f - 1) * UP + 0.7, L.z + L.d / 2 + 0.16, new THREE.Color("#e8e8e4")));
        }
      }
      // a shop sign over the ground floor
      const sw = Math.min(L.w * 0.85, 10), sh = sw / 8;
      const k = i % SIGNS.length;
      const sg = new THREE.PlaneGeometry(sw, sh);
      const uv = sg.attributes.uv as THREE.BufferAttribute;
      for (let j = 0; j < uv.count; j++) uv.setY(j, (SIGNS.length - 1 - k + uv.getY(j)) / SIGNS.length);
      sg.translate(L.x, GF - 0.25 - sh / 2 + 0.05, L.z + L.d / 2 + 0.06);
      G.sign.push(prep(sg));
      // the compound wall in front, with a dark steel gate
      const zf = L.z + L.d / 2 + 2.6 + r() * 1.5;
      if (zf < 33) {
        const gateW = 3.4;
        const seg = (L.w + 2 - gateW) / 2;
        G.concrete.push(
          boxAt(seg, 2.0, 0.22, L.x - gateW / 2 - seg / 2, 1.0, zf, paint),
          boxAt(seg, 2.0, 0.22, L.x + gateW / 2 + seg / 2, 1.0, zf, paint),
          boxAt(0.22, 2.0, zf - (L.z + L.d / 2), L.x - (L.w + 2) / 2, 1.0, (zf + L.z + L.d / 2) / 2, paint),
          boxAt(0.22, 2.0, zf - (L.z + L.d / 2), L.x + (L.w + 2) / 2, 1.0, (zf + L.z + L.d / 2) / 2, paint),
        );
        G.dark.push(boxAt(gateW, 2.1, 0.08, L.x, 1.05, zf));
      }
    });

    // electricity poles and sagging wires along the road, outside the lab's plot
    const wires: number[] = [];
    const poleXs: number[] = [];
    for (let x = -330; x <= 300; x += 34) if (x < -60 || x > 60) poleXs.push(x);
    const pz = 33.6;
    poleXs.forEach((x) => {
      G.concrete.push(boxAt(0.28, 10, 0.28, x, 5, pz, new THREE.Color("#a7a196")));
      G.metal.push(boxAt(0.12, 0.14, 2.4, x, 9.3, pz, steel));
      G.metal.push(boxAt(0.5, 0.35, 0.4, x + 0.3, 7.6, pz, new THREE.Color("#6b6e70"))); // transformer box on some
    });
    for (let i = 0; i < poleXs.length - 1; i++) {
      const a = poleXs[i], b = poleXs[i + 1];
      if (b - a > 40) continue; // no wire across the lab's frontage
      for (const oz of [-1.0, 0, 1.0]) {
        const N = 10;
        for (let k = 0; k < N; k++) {
          const t0 = k / N, t1 = (k + 1) / N;
          const sag = (t: number) => 9.4 - 0.9 * 4 * t * (1 - t);
          wires.push(a + (b - a) * t0, sag(t0), pz + oz, a + (b - a) * t1, sag(t1), pz + oz);
        }
      }
    }

    const mats = {
      upper: new THREE.MeshStandardMaterial({ map: upper.map, emissiveMap: upper.lit, emissive: "#ffffff", emissiveIntensity: 0, vertexColors: true, roughness: 0.9 }),
      shop: new THREE.MeshStandardMaterial({ map: shop.map, emissiveMap: shop.lit, emissive: "#ffffff", emissiveIntensity: 0, vertexColors: true, roughness: 0.9 }),
      concrete: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }),
      metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.5 }),
      tank: new THREE.MeshStandardMaterial({ color: "#18191a", roughness: 0.45 }),
      zinc: new THREE.MeshStandardMaterial({ map: zinc, vertexColors: true, roughness: 0.6, metalness: 0.55, side: THREE.DoubleSide }),
      sign: new THREE.MeshStandardMaterial({ map: signs, emissiveMap: signs, emissive: "#ffffff", emissiveIntensity: 0.1, vertexColors: true, roughness: 0.6 }),
      dark: new THREE.MeshStandardMaterial({ vertexColors: true, color: "#2b2d30", roughness: 0.5, metalness: 0.6 }),
      wire: new THREE.LineBasicMaterial({ color: "#141414", transparent: true, opacity: 0.85 }),
    };
    // windows light up room by room at night: a hash of the bay picks which (and the shop variant)
    const lit = (m: THREE.MeshStandardMaterial, rows: number, key: string) => {
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uNight = { value: 0 };
        m.userData.shader = sh;
        sh.fragmentShader = sh.fragmentShader
          .replace("#include <common>", "#include <common>\nuniform float uNight;\nfloat bayHash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }")
          .replace(
            "#include <map_fragment>",
            rows > 1
              ? `#ifdef USE_MAP
                  float pickV = step(0.55, bayHash(floor(vMapUv) + 7.0));
                  vec2 suv = vec2(fract(vMapUv.x), (fract(vMapUv.y) + pickV) / 2.0);
                  vec4 sampledDiffuseColor = texture2D(map, suv);
                  diffuseColor *= sampledDiffuseColor;
                #endif`
              : "#include <map_fragment>",
          )
          .replace(
            "#include <emissivemap_fragment>",
            rows > 1
              ? `vec4 emissiveColor = texture2D(emissiveMap, vec2(fract(vMapUv.x), (fract(vMapUv.y) + pickV) / 2.0));
                 totalEmissiveRadiance *= emissiveColor.rgb * uNight * 1.6;`
              : `vec4 emissiveColor = texture2D(emissiveMap, vEmissiveMapUv);
                 float on = step(0.58, bayHash(floor(vEmissiveMapUv)));
                 vec3 tint = mix(vec3(1.0, 0.82, 0.6), vec3(0.8, 0.9, 1.0), step(0.75, bayHash(floor(vEmissiveMapUv) + 3.1)));
                 totalEmissiveRadiance *= emissiveColor.rgb * on * tint * uNight * 1.5;`,
          );
      };
      m.customProgramCacheKey = () => key;
      m.emissiveIntensity = 1;
    };
    lit(mats.upper, 1, "tos-storey-upper");
    lit(mats.shop, 2, "tos-storey-shop");

    const meshes = (Object.keys(G) as (keyof typeof G)[])
      .filter((k) => G[k].length)
      .map((k) => {
        const geo = mergeGeometries(G[k].map((g) => (g.index ? g.toNonIndexed() : g)), false)!;
        geo.computeBoundingSphere();
        const mesh = new THREE.Mesh(geo, mats[k]);
        mesh.receiveShadow = true;
        return mesh;
      });
    const wg = new THREE.BufferGeometry();
    wg.setAttribute("position", new THREE.Float32BufferAttribute(wires, 3));
    const wireLines = new THREE.LineSegments(wg, mats.wire);
    return { meshes, wireLines, mats };
  }, []);

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    g.visible = !viewer.inside;
    const n = theme.night;
    for (const m of [built.mats.upper, built.mats.shop]) {
      const sh = m.userData.shader as { uniforms: { uNight: { value: number } } } | undefined;
      if (sh) sh.uniforms.uNight.value = n;
    }
    built.mats.sign.emissiveIntensity = 0.08 + 0.9 * n;
    // the neighbourhood rises with the ground ripple in the intro
    const k = smoothstep(60, 260, REVEAL.uGroundR.value);
    g.scale.set(1, Math.max(0.001, k), 1);
  });

  return (
    <group ref={group}>
      {built.meshes.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
      <primitive object={built.wireLines} />
    </group>
  );
}
