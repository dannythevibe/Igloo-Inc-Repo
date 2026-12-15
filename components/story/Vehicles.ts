import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Lagos traffic, modelled in code: saloon cars, SUVs, danfo minibuses and kekes.
 *
 * Bodies are lofted: a run of rounded cross-sections along the vehicle, so the
 * panels curve the way pressed steel does (a softly rounded shoulder, a cabin
 * that leans in towards the roof) instead of reading as boxes. Each vehicle
 * faces +x, is centred on x = 0 and sits on y = 0.
 */

export type Kind = "danfo" | "sedan" | "suv" | "keke";
export type Body = {
  paint: THREE.BufferGeometry;
  accent?: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  trim: THREE.BufferGeometry;
  chrome: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  tail: THREE.BufferGeometry;
  wheels: [number, number, number][];
  wheelR: number;
  len: number;
  wid: number;
};

const flat = (g: THREE.BufferGeometry) => {
  const out = g.index ? g.toNonIndexed() : g;
  if (!out.attributes.uv) out.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((out.attributes.position.count) * 2), 2));
  return out;
};
const box = (w: number, h: number, d: number, x: number, y: number, z: number, r = 0) => {
  const g = r > 0 ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, Math.min(w, h, d) / 2 - 0.001)) : new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return flat(g);
};
const merge = (parts: THREE.BufferGeometry[]) => {
  const g = mergeGeometries(parts.map(flat), false)!;
  g.computeBoundingSphere();
  return g;
};

/** One cross-section: at x, from yb to yt, half-width w (and, optionally, the half-width at the top). */
type Sec = { x: number; yb: number; yt: number; w: number; wt?: number };

/**
 * A smooth skin through the sections: each ring is a superellipse (n = how
 * square its corners are), the top narrowing to wt for the lean of a cabin.
 * Ends are capped.
 */
function loft(secs: Sec[], n = 5, segs = 28) {
  const pos: number[] = [];
  const ring = (s: Sec) => {
    const out: THREE.Vector3[] = [];
    const cy = (s.yb + s.yt) / 2, hh = (s.yt - s.yb) / 2;
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const c = Math.cos(a), sn = Math.sin(a);
      const ex = 2 / n;
      const zz = Math.sign(c) * Math.pow(Math.abs(c), ex);
      const yy = Math.sign(sn) * Math.pow(Math.abs(sn), ex);
      const up = THREE.MathUtils.smoothstep(yy, -0.3, 1);
      const w = THREE.MathUtils.lerp(s.w, s.wt ?? s.w, up);
      out.push(new THREE.Vector3(s.x, cy + yy * hh, zz * w));
    }
    return out;
  };
  const rings = secs.map(ring);
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  for (let r = 0; r < rings.length - 1; r++) {
    const A = rings[r], B = rings[r + 1];
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      tri(A[i], B[i], B[j]);
      tri(A[i], B[j], A[j]);
    }
  }
  // caps
  for (const [R, flip] of [[rings[0], true], [rings[rings.length - 1], false]] as const) {
    const c = R.reduce((m, p) => m.add(p), new THREE.Vector3()).divideScalar(R.length);
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      if (flip) tri(c, R[j], R[i]);
      else tri(c, R[i], R[j]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  // smooth normals across the skin (merge by position first)
  const idx = mergeVertices(g);
  idx.computeVertexNormals();
  return flat(idx);
}

function mergeVertices(g: THREE.BufferGeometry) {
  // tiny local version: weld identical positions so normals come out smooth
  const p = g.attributes.position.array as Float32Array;
  const map = new Map<string, number>();
  const verts: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < p.length; i += 3) {
    const k = `${p[i].toFixed(4)},${p[i + 1].toFixed(4)},${p[i + 2].toFixed(4)}`;
    let id = map.get(k);
    if (id === undefined) {
      id = verts.length / 3;
      map.set(k, id);
      verts.push(p[i], p[i + 1], p[i + 2]);
    }
    index.push(id);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  out.setIndex(index);
  return out;
}

/** The dark opening of a wheel arch, on both flanks. */
function arches(wheels: [number, number, number][], r: number, side: number) {
  const out: THREE.BufferGeometry[] = [];
  const seen = new Set<number>();
  for (const [x, y] of wheels) {
    if (seen.has(x)) continue;
    seen.add(x);
    for (const s of [1, -1]) {
      const g = new THREE.CircleGeometry(r + 0.07, 20, 0, Math.PI);
      if (s < 0) g.rotateY(Math.PI);
      g.translate(x, y, s * side);
      out.push(g);
    }
  }
  return out;
}

/** A windscreen: a quad leaning from (x0, y0) up to (x1, y1), half-widths w0 → w1, nudged outward. */
function screen(x0: number, y0: number, w0: number, x1: number, y1: number, w1: number) {
  const g = new THREE.BufferGeometry();
  const P = [x0, y0, -w0, x0, y0, w0, x1, y1, w1, x0, y0, -w0, x1, y1, w1, x1, y1, -w1];
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.computeVertexNormals();
  return flat(g);
}

export function vehicle(kind: Kind): Body {
  if (kind === "keke") return keke();
  if (kind === "danfo") return danfo();
  return kind === "suv" ? suv() : sedan();
}

function sedan(): Body {
  const r = 0.32, W = 0.9;
  const wheels: [number, number, number][] = [[1.38, r, W - 0.09], [1.38, r, -W + 0.09], [-1.4, r, W - 0.09], [-1.4, r, -W + 0.09]];
  const body: Sec[] = [
    { x: -2.33, yb: 0.42, yt: 0.74, w: 0.78 },
    { x: -2.28, yb: 0.34, yt: 0.86, w: 0.86 },
    { x: -2.12, yb: 0.3, yt: 0.96, w: 0.89 },
    { x: -1.6, yb: 0.29, yt: 1.0, w: W },
    { x: -0.6, yb: 0.28, yt: 0.99, w: W },
    { x: 0.6, yb: 0.28, yt: 0.97, w: W },
    { x: 1.5, yb: 0.29, yt: 0.92, w: 0.895 },
    { x: 2.0, yb: 0.3, yt: 0.84, w: 0.885 },
    { x: 2.24, yb: 0.33, yt: 0.74, w: 0.86 },
    { x: 2.33, yb: 0.4, yt: 0.62, w: 0.78 },
  ];
  // the glasshouse: rear screen, roof, windscreen, leaning in towards the top
  const cabin: Sec[] = [
    { x: -1.5, yb: 0.96, yt: 0.99, w: 0.82, wt: 0.8 },
    { x: -1.15, yb: 0.96, yt: 1.24, w: 0.82, wt: 0.7 },
    { x: -0.7, yb: 0.96, yt: 1.41, w: 0.82, wt: 0.66 },
    { x: 0.1, yb: 0.95, yt: 1.45, w: 0.82, wt: 0.66 },
    { x: 0.55, yb: 0.95, yt: 1.38, w: 0.82, wt: 0.67 },
    { x: 0.95, yb: 0.94, yt: 1.18, w: 0.83, wt: 0.72 },
    { x: 1.32, yb: 0.92, yt: 0.95, w: 0.84, wt: 0.82 },
  ];
  const roof: Sec[] = cabin.slice(2, 5).map((s) => ({ x: s.x, yb: s.yt - 0.035, yt: s.yt + 0.012, w: (s.wt ?? s.w) + 0.01 }));
  return {
    len: 4.66, wid: W * 2, wheelR: r,
    paint: merge([loft(body, 5), loft(roof, 4, 20)]),
    glass: loft(cabin, 4, 24),
    trim: merge([
      ...arches(wheels, r, W + 0.004),
      box(0.18, 0.16, 1.72, 2.29, 0.38, 0, 0.05), box(0.18, 0.16, 1.72, -2.29, 0.4, 0, 0.05), // bumpers' lower lips
      box(0.04, 0.13, 0.86, 2.31, 0.55, 0, 0.03), // grille
      box(0.05, 0.42, 0.04, -0.2, 1.17, 0.73), box(0.05, 0.42, 0.04, -0.2, 1.17, -0.73), // B-pillars
      box(0.03, 0.12, 0.5, 2.36, 0.4, 0), box(0.03, 0.12, 0.5, -2.36, 0.62, 0), // plates
      box(2.9, 0.04, 0.02, 0.05, 0.4, W - 0.005), box(2.9, 0.04, 0.02, 0.05, 0.4, -W + 0.005), // sills
    ]),
    chrome: merge([
      box(0.22, 0.09, 0.06, 1.0, 1.02, W + 0.03, 0.02), box(0.22, 0.09, 0.06, 1.0, 1.02, -W - 0.03, 0.02), // mirrors
      box(0.14, 0.025, 0.02, 0.35, 0.86, W + 0.002), box(0.14, 0.025, 0.02, 0.35, 0.86, -W - 0.002), // door handles
      box(0.14, 0.025, 0.02, -0.75, 0.86, W + 0.002), box(0.14, 0.025, 0.02, -0.75, 0.86, -W - 0.002),
    ]),
    head: merge([box(0.12, 0.09, 0.36, 2.26, 0.72, 0.6, 0.03), box(0.12, 0.09, 0.36, 2.26, 0.72, -0.6, 0.03)]),
    tail: merge([box(0.08, 0.1, 0.42, -2.28, 0.86, 0.56, 0.03), box(0.08, 0.1, 0.42, -2.28, 0.86, -0.56, 0.03)]),
    wheels,
  };
}

function suv(): Body {
  const r = 0.38, W = 0.96;
  const wheels: [number, number, number][] = [[1.45, r, W - 0.1], [1.45, r, -W + 0.1], [-1.5, r, W - 0.1], [-1.5, r, -W + 0.1]];
  const body: Sec[] = [
    { x: -2.42, yb: 0.46, yt: 1.02, w: 0.86 },
    { x: -2.36, yb: 0.38, yt: 1.14, w: 0.93 },
    { x: -1.8, yb: 0.36, yt: 1.18, w: W },
    { x: 0.5, yb: 0.36, yt: 1.16, w: W },
    { x: 1.6, yb: 0.37, yt: 1.12, w: 0.95 },
    { x: 2.2, yb: 0.38, yt: 1.04, w: 0.93 },
    { x: 2.42, yb: 0.44, yt: 0.88, w: 0.86 },
  ];
  const cabin: Sec[] = [
    { x: -2.34, yb: 1.12, yt: 1.7, w: 0.88, wt: 0.8 },
    { x: -2.1, yb: 1.12, yt: 1.82, w: 0.89, wt: 0.8 },
    { x: 0.5, yb: 1.12, yt: 1.84, w: 0.89, wt: 0.8 },
    { x: 0.95, yb: 1.11, yt: 1.62, w: 0.9, wt: 0.82 },
    { x: 1.42, yb: 1.1, yt: 1.14, w: 0.92, wt: 0.9 },
  ];
  const roof: Sec[] = [cabin[1], cabin[2]].map((s) => ({ x: s.x, yb: s.yt - 0.04, yt: s.yt + 0.015, w: (s.wt ?? s.w) + 0.01 }));
  return {
    len: 4.9, wid: W * 2, wheelR: r,
    paint: merge([loft(body, 6), loft(roof, 5, 20)]),
    glass: loft(cabin, 6, 24),
    trim: merge([
      ...arches(wheels, r, W + 0.004),
      box(0.18, 0.22, 1.84, 2.4, 0.46, 0, 0.06), box(0.18, 0.22, 1.84, -2.4, 0.48, 0, 0.06),
      box(0.05, 0.22, 1.0, 2.43, 0.78, 0, 0.03),
      box(0.05, 0.6, 0.04, -0.55, 1.46, 0.84), box(0.05, 0.6, 0.04, -0.55, 1.46, -0.84),
      box(0.03, 0.13, 0.52, 2.46, 0.5, 0), box(0.03, 0.13, 0.52, -2.46, 0.78, 0),
      box(3.2, 0.06, 0.03, 0, 0.44, W), box(3.2, 0.06, 0.03, 0, 0.44, -W),
    ]),
    chrome: merge([
      box(2.4, 0.04, 0.05, -0.8, 1.88, 0.66), box(2.4, 0.04, 0.05, -0.8, 1.88, -0.66), // roof rails
      box(0.24, 0.12, 0.07, 1.15, 1.2, W + 0.04, 0.02), box(0.24, 0.12, 0.07, 1.15, 1.2, -W - 0.04, 0.02),
    ]),
    head: merge([box(0.1, 0.11, 0.42, 2.38, 0.98, 0.6, 0.03), box(0.1, 0.11, 0.42, 2.38, 0.98, -0.6, 0.03)]),
    tail: merge([box(0.08, 0.3, 0.12, -2.4, 1.3, 0.82, 0.03), box(0.08, 0.3, 0.12, -2.4, 1.3, -0.82, 0.03)]),
    wheels,
  };
}

function danfo(): Body {
  // a commercial minibus: tall slab sides with softened corners, a short sloping nose, a window band,
  // the black bands of a Lagos danfo, and a roof rack
  const r = 0.34, W = 0.93;
  const wheels: [number, number, number][] = [[1.5, r, W - 0.09], [1.5, r, -W + 0.09], [-1.45, r, W - 0.09], [-1.45, r, -W + 0.09]];
  const body: Sec[] = [
    { x: -2.38, yb: 0.46, yt: 1.96, w: 0.88 },
    { x: -2.32, yb: 0.42, yt: 2.06, w: 0.92 },
    { x: -2.0, yb: 0.42, yt: 2.09, w: W },
    { x: 1.6, yb: 0.42, yt: 2.09, w: W },
    { x: 1.84, yb: 0.42, yt: 2.04, w: W },
    { x: 2.08, yb: 0.42, yt: 1.74, w: 0.925 },
    { x: 2.26, yb: 0.43, yt: 1.38, w: 0.915 },
    { x: 2.36, yb: 0.45, yt: 1.08, w: 0.9 },
    { x: 2.4, yb: 0.5, yt: 0.86, w: 0.86 },
  ];
  const band = (yb: number, yt: number, x0: number, x1: number, dw: number): Sec[] => [x0, (x0 + x1) / 2, x1].map((x) => ({ x, yb, yt, w: W + dw }));
  // the body is open between the waist (1.38) and the roof (1.86): windows all round
  const lower = body.map((s) => ({ ...s, yt: Math.min(s.yt, 1.4) }));
  const roof: Sec[] = [
    { x: -2.33, yb: 1.84, yt: 1.97, w: 0.9 },
    { x: -2.26, yb: 1.84, yt: 2.07, w: 0.925 },
    { x: -1.9, yb: 1.84, yt: 2.09, w: W },
    { x: 1.6, yb: 1.84, yt: 2.09, w: W },
    { x: 1.86, yb: 1.86, yt: 2.04, w: W },
  ];
  const pillar = (x: number, h = 0.48) => [box(0.09, h, 0.05, x, 1.62, W - 0.02), box(0.09, h, 0.05, x, 1.62, -W + 0.02)];
  // the cab: side windows of the front doors, leaning back with the windscreen
  const cab: Sec[] = [
    { x: 1.7, yb: 1.38, yt: 1.86, w: W - 0.01 },
    { x: 1.88, yb: 1.38, yt: 1.98, w: W - 0.01 },
    { x: 2.06, yb: 1.38, yt: 1.74, w: W - 0.015 },
    { x: 2.25, yb: 1.38, yt: 1.42, w: W - 0.02 },
  ];
  return {
    len: 4.8, wid: W * 2, wheelR: r,
    paint: merge([
      loft(lower, 9, 32),
      loft(roof, 9, 28),
      ...pillar(-2.24), ...pillar(-1.25), ...pillar(-0.3), ...pillar(0.65), ...pillar(1.7),
      box(0.06, 0.48, 1.8, -2.32, 1.62, 0), // the back, with its window cut in (glass covers it)
    ]),
    accent: merge([loft(band(0.93, 1.03, -2.33, 2.0, 0.006), 12, 24), loft(band(1.19, 1.29, -2.33, 2.0, 0.006), 12, 24)]),
    glass: merge([loft(band(1.4, 1.84, -2.28, 1.72, -0.012), 14, 24), loft(cab, 6, 24)]),
    trim: merge([
      ...arches(wheels, r, W + 0.004),
      box(0.16, 0.24, 1.9, 2.42, 0.56, 0, 0.05), box(0.16, 0.24, 1.9, -2.42, 0.56, 0, 0.05),
      box(0.05, 0.28, 1.0, 2.405, 0.86, 0),
      box(0.03, 0.13, 0.52, 2.5, 0.52, 0), box(0.03, 0.13, 0.52, -2.5, 0.56, 0),
      // roof rack
      box(3.4, 0.04, 0.04, -0.25, 2.24, 0.7), box(3.4, 0.04, 0.04, -0.25, 2.24, -0.7),
      ...[-1.8, -1.0, -0.2, 0.6, 1.3].map((x) => box(0.04, 0.04, 1.44, x, 2.24, 0)),
      ...[-1.8, 1.3].flatMap((x) => [box(0.04, 0.14, 0.04, x, 2.16, 0.7), box(0.04, 0.14, 0.04, x, 2.16, -0.7)]),
      // sliding door's runner and pillars between the side windows
      box(1.4, 0.03, 0.02, 0.2, 1.4, W + 0.01),
    ]),
    chrome: merge([box(0.06, 0.3, 0.08, 2.15, 1.6, W + 0.14, 0.02), box(0.06, 0.3, 0.08, 2.15, 1.6, -W - 0.14, 0.02), box(0.3, 0.03, 0.03, 2.04, 1.58, W + 0.06), box(0.3, 0.03, 0.03, 2.04, 1.58, -W - 0.06)]),
    head: merge([box(0.06, 0.17, 0.3, 2.4, 0.9, 0.66, 0.03), box(0.06, 0.17, 0.3, 2.4, 0.9, -0.66, 0.03)]),
    tail: merge([box(0.05, 0.36, 0.14, -2.39, 1.02, 0.78, 0.02), box(0.05, 0.36, 0.14, -2.39, 1.02, -0.78, 0.02)]),
    wheels,
  };
}

function keke(): Body {
  // a three-wheeled tricycle taxi: rounded tub, black canopy on posts, one wheel in front
  const r = 0.24, W = 0.62;
  const tub: Sec[] = [
    { x: -1.32, yb: 0.36, yt: 0.86, w: 0.56 },
    { x: -1.2, yb: 0.3, yt: 0.98, w: W },
    { x: 0.2, yb: 0.3, yt: 0.96, w: W },
    { x: 0.62, yb: 0.32, yt: 1.02, w: 0.52 },
  ];
  const nose: Sec[] = [
    { x: 0.6, yb: 0.36, yt: 1.38, w: 0.5, wt: 0.42 },
    { x: 1.0, yb: 0.42, yt: 1.3, w: 0.42, wt: 0.36 },
    { x: 1.22, yb: 0.5, yt: 1.12, w: 0.28 },
  ];
  return {
    len: 2.7, wid: W * 2, wheelR: r,
    paint: merge([loft(tub, 4), loft(nose, 3, 20)]),
    accent: loft([{ x: -1.25, yb: 0.66, yt: 0.74, w: W + 0.006 }, { x: 0.25, yb: 0.66, yt: 0.74, w: W + 0.006 }], 12, 20),
    glass: screen(1.0, 1.32, 0.38, 0.86, 1.78, 0.4),
    trim: merge([
      box(2.5, 0.07, 1.36, -0.12, 1.82, 0, 0.03), // canopy
      ...[[-1.15, 0.6], [-1.15, -0.6], [0.88, 0.5], [0.88, -0.5]].map(([x, z]) => box(0.04, 0.86, 0.04, x, 1.38, z)),
      box(0.05, 0.6, 1.2, -1.22, 1.38, 0), // back curtain
      box(0.6, 0.06, 0.06, 0.95, 1.1, 0), // handlebar
    ]),
    chrome: box(0.12, 0.05, 0.05, 1.02, 1.42, 0.42),
    head: box(0.05, 0.14, 0.2, 1.24, 0.92, 0, 0.03),
    tail: merge([box(0.04, 0.12, 0.1, -1.34, 0.76, 0.48), box(0.04, 0.12, 0.1, -1.34, 0.76, -0.48)]),
    wheels: [[1.05, r, 0], [-0.85, r, 0.66], [-0.85, r, -0.66]],
  };
}
