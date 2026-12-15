import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * The cavern's heavy geometry: the rock vault, the boulders round its foot, and
 * the rock's detail texture, all built from noise. Pure maths (no DOM), so it
 * runs in a worker (caveWorker.ts) and never holds up the page.
 */

/** Rock vault: centre (relative to the presenter) and radii. */
export const CAVE = { cz: -1.5, rx: 7.2, ry: 6.2, rz: 9, open: 7.4 };
/** The ledge on the right, and the lab door at its far end that the stairs lead up to. */
export const LEDGE = { x0: 4.3, x1: 7.2, z0: -7.2, z1: 0.2, h: 1.35 };
export const LAB_DOOR = { x: 6.2, y: LEDGE.h, z: -3.4 };
/** The aisle meets the cavern here (relative to the presenter). */
export const CAVE_MOUTH = CAVE.cz + CAVE.open;

// ── noise ────────────────────────────────────────────────────────────────────
function hash3(x: number, y: number, z: number) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
const fade = (t: number) => t * t * (3 - 2 * t);
function noise3(x: number, y: number, z: number) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = fade(x - xi), yf = fade(y - yi), zf = fade(z - zi);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => hash3(xi + dx, yi + dy, zi + dz);
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), xf), l(c(0, 1, 0), c(1, 1, 0), xf), yf),
    l(l(c(0, 0, 1), c(1, 0, 1), xf), l(c(0, 1, 1), c(1, 1, 1), xf), yf),
    zf,
  );
}
function fbm(x: number, y: number, z: number, oct = 5) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) {
    s += a * noise3(x * f, y * f, z * f);
    f *= 2.03;
    a *= 0.5;
  }
  return s; // ~0..1
}
/** Sharp crests and cracks, for crags. */
function ridged(x: number, y: number, z: number) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < 4; i++) {
    s += a * (1 - Math.abs(noise3(x * f, y * f, z * f) * 2 - 1));
    f *= 2.1;
    a *= 0.5;
  }
  return s;
}

/**
 * A tileable rock detail map: grain and cracks as a normal map in RGB, with the
 * height itself in alpha (used for colour variation and wet streaks).
 */
export function grainData() {
  const S = 512;
  const P = 12; // the noise repeats every P cells, so the texture tiles
  const h = new Float32Array(S * S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      let v = 0, a = 0.5, crack = 0;
      for (let o = 0; o < 6; o++) {
        const f = 1 << o;
        const px = (x / S) * P * f, py = (y / S) * P * f;
        const xi = Math.floor(px), yi = Math.floor(py);
        const xf = fade(px - xi), yf = fade(py - yi);
        const m = P * f;
        const c = (dx: number, dy: number) => hash3(((xi + dx) % m + m) % m, ((yi + dy) % m + m) % m, o);
        const n = (c(0, 0) * (1 - xf) + c(1, 0) * xf) * (1 - yf) + (c(0, 1) * (1 - xf) + c(1, 1) * xf) * yf;
        v += a * n;
        // ridges of the two middle octaves become thin cracks
        if (o === 1 || o === 2) crack = Math.max(crack, Math.pow(1 - Math.abs(n * 2 - 1), 14));
        a *= 0.5;
      }
      h[y * S + x] = v - crack * 0.35;
    }
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++)
    for (let xx = 0; xx < S; xx++) {
      const at = (i: number, j: number) => h[((j + S) % S) * S + ((i + S) % S)];
      const dx = (at(xx + 1, y) - at(xx - 1, y)) * 9;
      const dy = (at(xx, y + 1) - at(xx, y - 1)) * 9;
      const n = new THREE.Vector3(-dx, -dy, 1).normalize();
      const k = (y * S + xx) * 4;
      data[k] = (n.x * 0.5 + 0.5) * 255;
      data[k + 1] = (n.y * 0.5 + 0.5) * 255;
      data[k + 2] = (n.z * 0.5 + 0.5) * 255;
      // height in alpha (kept off zero, as the shader expects)
      data[k + 3] = 64 + THREE.MathUtils.clamp(at(xx, y), 0, 1) * 191;
    }
  return { data, size: S };
}

export function rockGeometry() {
  const { rx, ry, rz, open } = CAVE;
  const g = new THREE.SphereGeometry(1, 300, 180);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const base = new THREE.Color("#5b5750");
  const dark = new THREE.Color("#121110");
  const warm = new THREE.Color("#6e6253");
  const cool = new THREE.Color("#3f4447");
  const c = new THREE.Color();
  // the lab door at the top of the stairs, in the rock's own space
  const door = new THREE.Vector3(LAB_DOOR.x, LAB_DOOR.y + 1.2, LAB_DOOR.z - CAVE.cz);
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    n.set(p.x / rx, p.y / ry, p.z / rz).normalize();
    p.set(p.x * rx, p.y * ry, p.z * rz);
    // big bulges, crags, fine fractures, and horizontal strata like layered sedimentary rock
    const big = fbm(p.x * 0.16 + 3, p.y * 0.2, p.z * 0.16) - 0.5;
    const crag = ridged(p.x * 0.55, p.y * 0.7, p.z * 0.55) - 0.55;
    const fine = ridged(p.x * 1.9 + 7, p.y * 2.3, p.z * 1.9) - 0.55;
    const strata = Math.sin(p.y * 2.3 + fbm(p.x * 0.3, p.y * 0.3, p.z * 0.3) * 6) * 0.09;
    // calmer near the floor (so it meets the floor cleanly) and at the mouth
    const nearFloor = THREE.MathUtils.smoothstep(p.y, -0.2, 1.2);
    const nearMouth = 1 - THREE.MathUtils.smoothstep(p.z, open - 2.2, open);
    let d = (big * 2.4 + crag * 1.2 + fine * 0.28 + strata) * (0.35 + 0.65 * nearFloor) * (0.25 + 0.75 * nearMouth);
    // cut back where things stand against the rock: round the lab door, and over the ledge
    d = THREE.MathUtils.lerp(d, Math.min(d, -0.7), THREE.MathUtils.smoothstep(p.distanceTo(door), 3.0, 1.8));
    if (p.x > 3.8 && p.y < 3.2 && p.z > -6.2 && p.z < 2.2) d = Math.min(d, 0.05);
    // positive d pushes rock into the cave
    p.addScaledVector(n, -d);
    pos.setXYZ(i, p.x, p.y, p.z);
    // colour: darker in the hollows, lighter on the crests, warm and cool veins of mineral
    const shade = THREE.MathUtils.clamp(0.5 + d * 0.9 + fine * 0.3, 0, 1);
    const vein = fbm(p.x * 0.4, p.y * 0.4, p.z * 0.4 + 9);
    c.copy(dark).lerp(base, shade).lerp(warm, THREE.MathUtils.clamp(vein - 0.5, 0, 1) * 0.9).lerp(cool, THREE.MathUtils.clamp(0.42 - vein, 0, 1) * 1.2);
    // soot and damp darken the rock near the floor
    c.multiplyScalar(0.7 + 0.3 * THREE.MathUtils.smoothstep(p.y, 0, 1.4));
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(cols, 3));
  // drop what's under the floor and the end that opens onto the aisle
  const idx = g.index!.array;
  const keep: number[] = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], cc = idx[t + 2];
    const y = (pos.getY(a) + pos.getY(b) + pos.getY(cc)) / 3;
    const z = (pos.getZ(a) + pos.getZ(b) + pos.getZ(cc)) / 3;
    if (y > -0.6 && z < open) keep.push(a, b, cc);
  }
  g.setIndex(keep);
  g.computeVertexNormals();
  return g;
}


/** One rock: an icosphere pushed about by noise, flattened where it sits on the floor. */
function boulder(seed: number, sx: number, sy: number, sz: number) {
  // detail 3 (~3.8k points a rock): the fine detail comes from the rock shader, not the mesh
  const g = new THREE.IcosahedronGeometry(1, 3);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3();
  const base = new THREE.Color("#57534c");
  const dark = new THREE.Color("#141311");
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    const k = 1 + (fbm(p.x * 1.3 + seed, p.y * 1.3, p.z * 1.3) - 0.5) * 0.9 + (ridged(p.x * 3 + seed, p.y * 3, p.z * 3) - 0.55) * 0.25;
    p.multiplyScalar(k);
    p.set(p.x * sx, Math.max(p.y * sy, -0.05), p.z * sz);
    pos.setXYZ(i, p.x, p.y, p.z);
    c.copy(dark).lerp(base, THREE.MathUtils.clamp((k - 0.7) * 1.6, 0, 1));
    cols.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(cols, 3));
  g.computeVertexNormals();
  return g;
}


/** Where the rock meets the floor: boulders round the base, a couple of tall formations. */
export function bouldersGeometry() {
  const list: THREE.BufferGeometry[] = [];
  const r = (() => {
    let s = 71;
    return () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  })();
  const { rx, rz, cz } = CAVE;
  for (let i = 0; i < 26; i++) {
    // round the walls, skipping the mouth, the ledge and the walkway
    const a = -2.75 + (i / 25) * 5.5 + (r() - 0.5) * 0.12;
    const x = Math.sin(a) * rx * 0.84;
    const z = cz - Math.cos(a) * rz * 0.84;
    if (x > 3.6 && z > -7.6 && z < 3.4) continue;
    const s = 0.35 + r() * 0.75;
    const tall = i % 9 === 4;
    const g = boulder(i * 3.7, s * (tall ? 0.7 : 1.3), s * (tall ? 3.2 : 0.8), s * (tall ? 0.7 : 1.1));
    list.push(g.rotateY(r() * Math.PI * 2).translate(x, 0, z));
  }
  return mergeGeometries(list)!;
}
