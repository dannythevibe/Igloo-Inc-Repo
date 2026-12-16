import { Suspense, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Repeat } from "./Repeat";
import { GalleryDetails } from "./Details";
import { Person } from "./People";
import { ProbeCapture, useProbe } from "./Probe";
import { dustGeometry, dustMaterial } from "./materials";
import { radialTexture, shaftTexture } from "./textures";
import { qCount } from "./quality";
import { useFrame } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import { Warm } from "./WarmGroup";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { paintings } from "./content";
import { PAINT, paintingHold, paintingSpot, paintingWallZ, PLAN } from "./timeline";
import { sunStripesTexture } from "./textures";
import { artUrl, fit, labelAtlas, NICHE_WORKS, prepArt, READING, readingPlaque, WALL, type Work } from "./art";
import { Q } from "./quality";
import { scrollToUnit, viewer } from "./store";
import { theme } from "./theme";
import { dumpRoom, useApplyRoomAO, useRoomAO } from "./bakedAO";

/** ?dumpgallery: hand the hall's triangles to tools/blender/room_ao.py instead of loading the bake. */
const DUMP = typeof window !== "undefined" && location.search.includes("dumpgallery");

/**
 * The gallery wing: a long, tall concrete hall. Smooth board-marked walls, a
 * folded angular ceiling rising to a skylight, a strip of clerestory glass
 * along the top of the left wall, sunlight striping the floor, a polished
 * floor, low benches, and a lit niche of small works closing the far end.
 * The About section hangs here as framed paintings.
 */

const G = PLAN.gallery;
const LEFT_TOP = 9; // left wall height, clerestory glass above
const RIGHT_TOP = 11;
const CLERE_TOP = LEFT_TOP + 2.5; // where the ceiling meets the top of the clerestory
const BAYS = 4;
const BAY_RIDGE = 15.5; // the ceiling's height where two bays meet, on the axis

type V = THREE.Vector3;
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * The ceiling, after the reference: in each bay, big flat board-formed concrete
 * planes fold up from the wall tops to a deep, skewed skylight shaft. Built as
 * flat-shaded triangles with planar UVs so the concrete texture runs across
 * each facet. Returns the facets, the shaft walls, the glazing, the glazing
 * bars, and spots for pin downlights on the big facets.
 */
function facetedCeiling() {
  const tris: V[][] = [];
  const well: V[][] = [];
  const glass: V[][] = [];
  const bars: [V, V][] = [];
  const pins: { p: V; n: V }[] = [];
  let seed = 11;
  const r = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280) - 0.5;
  const L = G.x1 - G.x0;
  for (let b = 0; b < BAYS; b++) {
    const xa = G.x1 - (b * L) / BAYS;
    const xb = G.x1 - ((b + 1) * L) / BAYS;
    const bw = xa - xb;
    const xm = (xa + xb) / 2;
    // the outer ring, in order: along the left wall, across the bay end, back along the right wall
    const ring = [
      v(xa, CLERE_TOP, G.z1),
      v(xm + r() * 3, CLERE_TOP, G.z1),
      v(xb, CLERE_TOP, G.z1),
      v(xb, BAY_RIDGE, G.axisZ),
      v(xb, RIGHT_TOP, G.z0),
      v(xm + r() * 3, RIGHT_TOP, G.z0),
      v(xa, RIGHT_TOP, G.z0),
      v(xa, BAY_RIDGE, G.axisZ),
    ];
    // the skylight opening: a skewed quad, a little different in every bay
    const inner = [
      v(xa - bw * (0.22 + r() * 0.06), 19.0 + r() * 0.8, G.axisZ + 3.3 + r() * 0.8),
      v(xb + bw * (0.24 + r() * 0.06), 19.6 + r() * 0.8, G.axisZ + 2.6 + r() * 0.8),
      v(xb + bw * (0.3 + r() * 0.06), 19.2 + r() * 0.6, G.axisZ - 3.4 + r() * 0.8),
      v(xa - bw * (0.28 + r() * 0.06), 18.7 + r() * 0.6, G.axisZ - 2.9 + r() * 0.8),
    ];
    // which corner of the opening each ring segment folds up to
    const corner = [0, 1, 1, 2, 2, 3, 3, 0];
    for (let i = 0; i < 8; i++) {
      const a = ring[i];
      const c = ring[(i + 1) % 8];
      tris.push([a, c, inner[corner[i]]]);
      const next = corner[(i + 1) % 8];
      if (next !== corner[i]) tris.push([c, inner[next], inner[corner[i]]]);
    }
    // the deep shaft up to the glazing, which slopes up towards the left
    const top = inner.map((p, i) => p.clone().add(v(0, i < 2 ? 3.4 : 2.4, 0)));
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      well.push([inner[i], inner[j], top[j]], [inner[i], top[j], top[i]]);
    }
    glass.push([top[0], top[1], top[2]], [top[0], top[2], top[3]]);
    // glazing bars: the frame, three long bars and one cross bar
    for (let i = 0; i < 4; i++) bars.push([top[i], top[(i + 1) % 4]]);
    for (const u of [0.25, 0.5, 0.75]) bars.push([top[0].clone().lerp(top[3], u), top[1].clone().lerp(top[2], u)]);
    bars.push([top[0].clone().lerp(top[1], 0.5), top[3].clone().lerp(top[2], 0.5)]);
  }
  // pin downlights on the larger facets
  for (const [a, b, c] of tris) {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    const area = n.length() / 2;
    n.normalize();
    if (n.y > 0) n.negate(); // face down into the room
    if (area < 18) continue;
    const spots = area > 60 ? [[0.5, 0.25, 0.25], [0.25, 0.5, 0.25], [0.25, 0.25, 0.5]] : [[1 / 3, 1 / 3, 1 / 3]];
    for (const [wa, wb, wc] of spots) {
      const p = a.clone().multiplyScalar(wa).addScaledVector(b, wb).addScaledVector(c, wc);
      if (p.y > 17.5) continue;
      pins.push({ p, n });
    }
  }
  return { tris, well, glass, bars, pins };
}

/** Flat-shaded triangles with planar UVs (metres / tile). */
function triangles(list: V[][], tile = 6) {
  const pos: number[] = [];
  const uv: number[] = [];
  const n = new THREE.Vector3();
  for (const [a, b, c] of list) {
    n.subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
    const ax = Math.abs(n.x);
    const ay = Math.abs(n.y);
    const az = Math.abs(n.z);
    for (const p of [a, b, c]) {
      pos.push(p.x, p.y, p.z);
      if (ay >= ax && ay >= az) uv.push(p.x / tile, p.z / tile);
      else if (az >= ax) uv.push(p.x / tile, p.y / tile);
      else uv.push(p.z / tile, p.y / tile);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/** A square bar from a to b, as part of a merged geometry. */
function bar(a: V, b: V, t: number) {
  const len = a.distanceTo(b);
  const g = new THREE.BoxGeometry(t, t, len);
  const m = new THREE.Matrix4().lookAt(a, b, Math.abs(b.y - a.y) > 0.99 * len ? v(1, 0, 0) : v(0, 1, 0));
  m.setPosition(a.clone().add(b).multiplyScalar(0.5));
  g.applyMatrix4(m);
  return g;
}

/** Benches down the middle of the hall (x positions; each 5 m x 1.6 m). */
const BENCHES = [-58, -82, -101];
const NICHE_DEPTH = 1.2;

/** The gallery's reflection probe: one capture from the middle of the hall, projected onto the hall's box. */
const PROBE = {
  at: [(G.x0 + G.x1) / 2, 3.2, G.axisZ] as THREE.Vector3Tuple,
  min: [G.x0 + NICHE_DEPTH, 0, G.z0] as THREE.Vector3Tuple,
  max: [G.x1, 19, G.z1] as THREE.Vector3Tuple,
};
const inGallery = (cam: THREE.Camera) => viewer.inside && !viewer.upstairs && cam.position.x < G.x1 - 2;

const f2 = (n: number) => n.toFixed(2);
const NOISE_GLSL = /* glsl */ `
  float gHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float gNoise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(gHash(i), gHash(i + vec2(1, 0)), f.x), mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), f.x), f.y);
  }
  float gBox(vec2 p, vec2 c, vec2 h){ vec2 d = abs(p - c) - h; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
`;

/** World position into the fragment shader, for the patches below. */
function worldVarying(sh: { vertexShader: string; fragmentShader: string }) {
  sh.vertexShader = sh.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vGalW;")
    .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvGalW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
  sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vGalW;\n" + NOISE_GLSL);
}

/**
 * Polished, power-trowelled concrete: cloudy trowel marks and aggregate in two
 * scales of noise, saw-cut control joints every 3 m, the gloss breaking up a
 * little where the trowel went over it. (Contact shadow comes from the Blender
 * bake, see bakedAO.ts.)
 */
function concreteFloor<T extends THREE.MeshStandardMaterial>(mat: T): T {
  mat.onBeforeCompile = (sh) => {
    worldVarying(sh);
    sh.fragmentShader = sh.fragmentShader.replace(
      "#include <roughnessmap_fragment>",
      `#include <roughnessmap_fragment>
      {
        vec2 p = vGalW.xz;
        float cloud = gNoise(p * 0.35) * 0.6 + gNoise(p * 1.3) * 0.4;
        float grit = gNoise(p * 38.0);
        diffuseColor.rgb *= mix(0.86, 1.1, cloud) * mix(0.96, 1.03, grit);
        roughnessFactor = clamp(roughnessFactor + (gNoise(p * 0.8 + 7.0) - 0.5) * 0.14 + (grit - 0.5) * 0.04, 0.05, 1.0);
        // saw cuts: a 3 m grid laid out from the portal and the hall's axis
        vec2 g = (p - vec2(${f2(G.x1)}, ${f2(G.axisZ)})) / 3.0;
        vec2 f = abs(fract(g + 0.5) - 0.5);
        vec2 aa = fwidth(g) * 1.2;
        vec2 cuts = 1.0 - smoothstep(vec2(0.0008), vec2(0.0022) + aa, f);
        // fade lines that are thinner than a pixel instead of letting them alias
        cuts *= 1.0 - smoothstep(0.003, 0.009, max(aa.x, aa.y));
        float cut = max(cuts.x, cuts.y);
        diffuseColor.rgb *= 1.0 - 0.32 * cut;
      }`,
    );
  };
  mat.customProgramCacheKey = () => "tos-gallery-floor";
  return mat;
}

/** Concrete walls: slow tonal drift across the pours (occlusion is baked, see bakedAO.ts). */
function concreteWall<T extends THREE.MeshStandardMaterial>(mat: T, key: string): T {
  mat.onBeforeCompile = (sh) => {
    worldVarying(sh);
    sh.fragmentShader = sh.fragmentShader.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
      {
        float pour = mix(0.93, 1.05, gNoise(vec2(vGalW.x + vGalW.z, vGalW.y) * 0.22));
        diffuseColor.rgb *= pour;
      }`,
    );
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

/**
 * The outline of an end wall in its own plane (u across the hall from the
 * axis, v up), following the ceiling's profile, with an opening cut out.
 */
function endWall(uLeft: number, uRight: number, hLeft: number, hRight: number, hole?: { w: number; h: number; u?: number }) {
  const s = new THREE.Shape();
  s.moveTo(uLeft, 0);
  s.lineTo(uRight, 0);
  s.lineTo(uRight, hRight);
  s.lineTo(0, BAY_RIDGE);
  s.lineTo(uLeft, hLeft);
  s.closePath();
  if (hole) {
    const hu = hole.u ?? 0;
    const p = new THREE.Path();
    p.moveTo(hu - hole.w / 2, 0.001);
    p.lineTo(hu - hole.w / 2, hole.h);
    p.lineTo(hu + hole.w / 2, hole.h);
    p.lineTo(hu + hole.w / 2, 0.001);
    p.closePath();
    s.holes.push(p);
  }
  const g = new THREE.ShapeGeometry(s);
  // planar UVs in metres for the concrete
  const pos = g.attributes.position as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 6, pos.getY(i) / 6);
  return g;
}

type B6 = [number, number, number, number, number, number];
function boxes(list: B6[]) {
  return (
    mergeGeometries(
      list.map(([x0, x1, y0, y1, z0, z1]) => {
        const g = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
        g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
        return g;
      }),
    ) ?? new THREE.BufferGeometry()
  );
}

/**
 * A carved gilt moulding (u: in from the outer edge, as a fraction of the
 * frame's width; t: up from the back, as a fraction of its depth): outer
 * wall, a rounded top bead, a cove, a raised inner bead and a stepped sight
 * edge dropping to the canvas.
 */
const MOULDING: [number, number][] = [
  [0, 0], [0, 0.4], [0.06, 0.65], [0.13, 0.85], [0.2, 0.975], [0.29, 1], [0.38, 0.95], [0.44, 0.85],
  [0.53, 0.75], [0.65, 0.725], [0.74, 0.8], [0.82, 0.875], [0.91, 0.85], [0.97, 0.75], [1, 0.675],
];

/**
 * The moulding swept round a W x H rectangle, f wide, from z = back to z = top,
 * centred on the origin. Mitred at the corners (each side is its own strip, so
 * the mitres stay crisp while the profile shades smoothly).
 */
function frameGeometry(W: number, H: number, f: number, back: number, top: number) {
  const sides: THREE.BufferGeometry[] = [];
  // corners of the rectangle at inset d, in order round the frame
  const loop = (d: number) => [
    [-W / 2 + d, -H / 2 + d], [W / 2 - d, -H / 2 + d], [W / 2 - d, H / 2 - d], [-W / 2 + d, H / 2 - d],
  ];
  for (let k = 0; k < 4; k++) {
    const pos: number[] = [];
    const idx: number[] = [];
    MOULDING.forEach(([u, t], i) => {
      const L = loop(u * f);
      const a = L[k];
      const b = L[(k + 1) % 4];
      const z = back + t * (top - back);
      pos.push(a[0], a[1], z, b[0], b[1], z);
      if (i > 0) {
        const o = (i - 1) * 2;
        idx.push(o, o + 1, o + 3, o, o + 3, o + 2);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    sides.push(g);
  }
  // the back, closing it against the wall
  const backG = new THREE.PlaneGeometry(W, H).rotateY(Math.PI).translate(0, 0, back).toNonIndexed();
  backG.deleteAttribute("uv");
  return mergeGeometries([...sides.map((g) => g.toNonIndexed()), backG]) ?? new THREE.BufferGeometry();
}

/** A canvas, lazily loaded (each work loads on its own, so the frames never wait on the whole collection). */
function Canvas({ slug, w, h, z, glow }: { slug: string; w: number; h: number; z: number; glow: number }) {
  const t = useTexture(artUrl(slug));
  useMemo(() => prepArt(t), [t]);
  return (
    <mesh position={[0, 0, z]}>
      <planeGeometry args={[w, h]} />
      <meshStandardMaterial map={t} roughness={0.55} emissiveMap={t} emissive="#ffffff" emissiveIntensity={glow} envMapIntensity={0.25} />
    </mesh>
  );
}

type FrameMats = { gilt: THREE.MeshStandardMaterial; liner: THREE.MeshStandardMaterial };

function PaintingFrame({ index, frame }: { index: number; frame: FrameMats }) {
  const p = paintings[index];
  const work = READING[index];
  const { x, side } = paintingSpot(index);
  const wz = paintingWallZ(side);
  // the frame follows the work's own shape, within the painting budget
  const { w, h } = fit(work.aspect, PAINT.w * 1.3, PAINT.h);
  const label = useMemo(() => readingPlaque(p.kicker, p.title, work), [p, work]);
  const moulding = useMemo(() => frameGeometry(w + 0.34, h + 0.34, 0.15, -0.1, 0.1), [w, h]);
  const [hover, setHover] = useState(false);
  const face = side > 0 ? Math.PI : 0; // left wall faces -z, right wall faces +z
  const out = -side * 0.12;
  return (
    <group position={[x, PAINT.y, wz + out]} rotation={[0, face, 0]}>
      <group
        onPointerOver={(e) => {
          e.stopPropagation();
          setHover(true);
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          setHover(false);
          document.body.style.cursor = "";
        }}
        onClick={(e) => {
          e.stopPropagation();
          scrollToUnit(paintingHold(index));
        }}
      >
        {/* carved gilt frame */}
        <mesh geometry={moulding} material={frame.gilt} castShadow />
        <mesh position={[0, 0, 0.01]} material={frame.liner}>
          <boxGeometry args={[w + 0.1, h + 0.1, 0.04]} />
        </mesh>
        <Suspense fallback={null}>
          <Warm light>
            <Canvas slug={work.slug} w={w} h={h} z={0.035} glow={hover ? 0.32 : 0.16} />
          </Warm>
        </Suspense>
      </group>
      {/* wall label */}
      <mesh position={[w / 2 + 0.75, -1.55, 0.0]}>
        <planeGeometry args={[0.72, 0.36]} />
        <meshStandardMaterial map={label} roughness={0.8} emissiveMap={label} emissive="#ffffff" emissiveIntensity={0.12} />
      </mesh>
    </group>
  );
}

/** Where a work hangs: centre, facing, size, and its label beneath. */
type Placed = { work: Work; pos: THREE.Vector3; rotY: number; w: number; h: number };

function placeCollection(): Placed[] {
  const out: Placed[] = [];
  for (const wk of WALL) {
    const { w, h } = fit(wk.aspect, 2.6, 2.4);
    const wz = paintingWallZ(wk.side);
    out.push({ work: wk, pos: new THREE.Vector3(wk.x, 2.95, wz - wk.side * 0.1), rotY: wk.side > 0 ? Math.PI : 0, w, h });
  }
  // the niche's back wall, facing back down the hall
  const n = NICHE_WORKS.length;
  NICHE_WORKS.forEach((wk, i) => {
    const { w, h } = fit(wk.aspect, 1.45, 1.35);
    // spread across the back wall (clear of its lit panel, so nothing z-fights)
    const z = G.axisZ + (i - (n - 1) / 2) * 1.95;
    out.push({ work: wk, pos: new THREE.Vector3(G.x0 + 0.1, 2.2, z), rotY: Math.PI / 2, w, h });
  });
  return out;
}

/**
 * The rest of the collection. Frames, liners, wall labels and light pools are
 * each merged into one mesh; only the canvases are separate (one texture each,
 * loading on their own).
 */
function Collection({ frame }: { frame: FrameMats }) {
  const placed = useMemo(placeCollection, []);
  const atlas = useMemo(() => labelAtlas(placed.map((p) => p.work)), [placed]);
  const pool = useMemo(radialTexture, []);
  const geo = useMemo(() => {
    const frames: THREE.BufferGeometry[] = [];
    const liners: THREE.BufferGeometry[] = [];
    const labels: THREE.BufferGeometry[] = [];
    const pools: THREE.BufferGeometry[] = [];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    placed.forEach((p, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.rotY);
      m.compose(p.pos, q, one);
      const small = p.w < 1.6;
      const f = small ? 0.12 : 0.17;
      frames.push(frameGeometry(p.w + f * 2, p.h + f * 2, f - 0.02, -0.08, 0.085).applyMatrix4(m));
      liners.push(new THREE.BoxGeometry(p.w + 0.06, p.h + 0.06, 0.03).translate(0, 0, 0.012).applyMatrix4(m));
      // label under the bottom-right corner, its UVs pointing at this work's slot in the atlas
      const lw = 0.5;
      const lh = lw * (112 / 256);
      const lg = new THREE.PlaneGeometry(lw, lh).translate(p.w / 2 - lw / 2, -p.h / 2 - f - 0.22, -0.02);
      const col = i % atlas.cols;
      const row = Math.floor(i / atlas.cols);
      const uv = lg.attributes.uv as THREE.BufferAttribute;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, (col + uv.getX(k)) / atlas.cols, 1 - (row + 1 - uv.getY(k)) / atlas.rows);
      labels.push(lg.applyMatrix4(m));
      // a soft pool of lamplight washing the work
      pools.push(new THREE.PlaneGeometry(p.w + 2.6, p.h + 2.8).translate(0, 0.35, -0.065).applyMatrix4(m));
    });
    const merge = (l: THREE.BufferGeometry[]) => mergeGeometries(l) ?? new THREE.BufferGeometry();
    return { frames: merge(frames), liners: merge(liners), labels: merge(labels), pools: merge(pools) };
  }, [placed, atlas]);
  const mats = useMemo(
    () => ({
      label: new THREE.MeshStandardMaterial({ map: atlas.texture, roughness: 0.8, emissiveMap: atlas.texture, emissive: "#ffffff", emissiveIntensity: 0.12 }),
      pool: new THREE.MeshBasicMaterial({ map: pool, color: new THREE.Color(0.3, 0.24, 0.16), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    }),
    [atlas, pool],
  );
  const { gilt, liner } = frame;
  return (
    <group>
      <mesh geometry={geo.pools} material={mats.pool} />
      <mesh geometry={geo.frames} material={gilt} castShadow />
      <mesh geometry={geo.liners} material={liner} />
      <mesh geometry={geo.labels} material={mats.label} />
      {placed.map((p) => (
        <group key={p.work.slug} position={p.pos} rotation={[0, p.rotY, 0]}>
          <Suspense fallback={null}>
            <Warm light>
              <Canvas slug={p.work.slug} w={p.w} h={p.h} z={0.03} glow={0.14} />
            </Warm>
          </Suspense>
        </group>
      ))}
    </group>
  );
}

/**
 * The light in the reference photo: shafts of sun slanting down from the
 * skylight and clerestory with dust hanging in them, and a warm pool of
 * lamplight washing each painting.
 */
function GalleryLight() {
  const shaft = useMemo(shaftTexture, []);
  const pool = useMemo(radialTexture, []);
  const dust = useMemo(() => {
    const box = new THREE.Vector3(G.x1 - G.x0, 12, G.z1 - G.z0);
    const center = new THREE.Vector3((G.x0 + G.x1) / 2, 6, G.axisZ);
    return { geo: dustGeometry(qCount(2200), box, center, 21), mat: dustMaterial({ color: "#fff1d6", size: 0.06, opacity: 0.55, box, center, wind: new THREE.Vector3(0.03, -0.01, 0.02), turbulence: 0.25, additive: true }) };
  }, []);
  useFrame(({ clock }) => {
    dust.mat.uniforms.uTime.value = clock.elapsedTime;
    // shafts of sun by day; at night only a faint cool trace of moonlight
    const n = theme.night;
    beamMat.color.setRGB(0.55 * (1 - n) + 0.05 * n, 0.47 * (1 - n) + 0.06 * n, 0.36 * (1 - n) + 0.09 * n);
  });
  const beamMat = useMemo(
    () => new THREE.MeshBasicMaterial({ map: shaft, color: new THREE.Color(0.55, 0.47, 0.36), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }),
    [shaft],
  );
  const poolMat = useMemo(
    () => new THREE.MeshBasicMaterial({ map: pool, color: new THREE.Color(0.42, 0.33, 0.22), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    [pool],
  );
  const beams = useMemo(() => {
    const out: { pos: [number, number, number]; rot: [number, number, number]; size: [number, number] }[] = [];
    // from the skylight, slanting toward the right-hand wall
    for (let x = G.x1 - 8; x > G.x0 + 6; x -= 11) out.push({ pos: [x, 10, G.axisZ - 2.5], rot: [0.55, 0, 0], size: [3.2, 20] });
    // from the clerestory, falling across the floor
    for (let x = G.x1 - 4; x > G.x0 + 4; x -= 7.5) out.push({ pos: [x, 6.5, G.z1 - 3], rot: [-0.62, 0, 0], size: [2.2, 13] });
    return out;
  }, []);
  return (
    <group>
      {beams.map((b, i) => (
        <mesh key={i} position={b.pos} rotation={b.rot} material={beamMat}>
          <planeGeometry args={b.size} />
        </mesh>
      ))}
      {paintings.map((_, i) => {
        const { x, side } = paintingSpot(i);
        const wz = paintingWallZ(side) - side * 0.05;
        return (
          <mesh key={i} position={[x, PAINT.y + 0.6, wz]} rotation={[0, side > 0 ? Math.PI : 0, 0]} material={poolMat}>
            <planeGeometry args={[5.5, 6]} />
          </mesh>
        );
      })}
      <points geometry={dust.geo} material={dust.mat} frustumCulled={false} />
    </group>
  );
}

export function Gallery() {
  const wallTex = useTexture({
    map: `/assets/textures/concrete_wall_008_diff_${Q.texRes}.webp`,
    normalMap: `/assets/textures/concrete_wall_008_nor_${Q.texRes}.webp`,
  });
  // occlusion baked in Blender from the hall's real geometry (tools/blender/room_ao.py),
  // loaded with the wall textures so the materials compile once, with it
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const ao = DUMP ? null : useRoomAO("gallery", "gallery");
  // the hall's own reflections (Probe.tsx), captured as the visitor walks in
  const probe = useProbe(PROBE.at, PROBE.min, PROBE.max, 256);
  const mats = useMemo(() => {
    const mk = (rx: number, ry: number, color = "#e8e4dc", ns = 0.3) => {
      const map = wallTex.map.clone();
      const normalMap = wallTex.normalMap.clone();
      for (const t of [map, normalMap]) {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(rx, ry);
        t.needsUpdate = true;
      }
      map.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshStandardMaterial({ map, normalMap, normalScale: new THREE.Vector2(ns, ns), color, roughness: 0.92, envMapIntensity: 0.45, side: THREE.DoubleSide });
    };
    const len = G.x1 - G.x0;
    return {
      longWall: concreteWall(mk(len / 6, 2), "tos-gallery-wall-long"),
      endWall: concreteWall(mk(1, 1), "tos-gallery-wall-end"),
      floor: probe.use(concreteFloor(new THREE.MeshStandardMaterial({ color: "#6d6862", roughness: 0.11, metalness: 0 })), 1.1),
      gilt: probe.use(new THREE.MeshStandardMaterial({ color: "#d2a54c", metalness: 0.92, roughness: 0.27 }), 1.8),
      liner: probe.use(new THREE.MeshStandardMaterial({ color: "#3b2c16", metalness: 0.6, roughness: 0.5 }), 0.6),
      // facets and shaft use world-metre UVs (repeat 1): a warmer, rougher board-formed concrete
      ceiling: mk(1, 1, "#ddd6ca", 0.6),
      bench: probe.use(new THREE.MeshStandardMaterial({ color: "#232224", roughness: 0.26, metalness: 0.05 }), 0.8),
      benchBase: new THREE.MeshStandardMaterial({ color: "#141416", roughness: 0.6 }),
      sky: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.6, 2.9), side: THREE.DoubleSide }),
      down: new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.7, 3.2), side: THREE.DoubleSide }),
      led: new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.4, 2.4) }),
      niche: new THREE.MeshStandardMaterial({ color: "#cdbfa6", roughness: 0.9, emissive: "#ffc98a", emissiveIntensity: 0.14 }),
      nicheGlow: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 2.8, 2.0) }),
      mullion: new THREE.MeshStandardMaterial({ color: "#1c1d1f", metalness: 0.7, roughness: 0.4 }),
      mullionInst: new THREE.MeshStandardMaterial({ color: "#1c1d1f", metalness: 0.7, roughness: 0.4 }),
      groove: new THREE.MeshStandardMaterial({ color: "#9a9286", roughness: 1, transparent: true, opacity: 0.55 }),
      tie: new THREE.MeshStandardMaterial({ color: "#8a8276", roughness: 1 }),
      bronze: probe.use(new THREE.MeshStandardMaterial({ color: "#6e5536", metalness: 0.9, roughness: 0.32 }), 1.0),
      portalGlass: probe.use(new THREE.MeshPhysicalMaterial({ color: "#3d4a50", metalness: 0, roughness: 0.05, transparent: true, opacity: 0.28, clearcoat: 1 }), 1.2),
      steel: probe.use(new THREE.MeshStandardMaterial({ color: "#b9bec6", metalness: 1, roughness: 0.18 }), 1.0),
      stone: probe.use(new THREE.MeshStandardMaterial({ color: "#3b3a38", roughness: 0.4 }), 0.6),
    };
  }, [wallTex, probe]);
  useMemo(() => {
    if (!ao) return;
    for (const m of [mats.longWall, mats.endWall, mats.ceiling, mats.floor, mats.niche, mats.bench, mats.benchBase]) {
      m.aoMap = ao.tex;
      m.aoMapIntensity = 1;
    }
  }, [ao, mats]);
  const frame = useMemo(() => ({ gilt: mats.gilt, liner: mats.liner }), [mats]);

  const len = G.x1 - G.x0;
  const cx = (G.x0 + G.x1) / 2;
  const width = G.z1 - G.z0;
  const NICHE = { w: 8.4, h: 4.6, depth: NICHE_DEPTH, wallH: 7.6 };
  const PORTAL = { w: 11, h: 7.5 };

  const geo = useMemo(() => {
    const c = facetedCeiling();
    const pin = new THREE.CircleGeometry(0.06, 12);
    const pinRing = new THREE.RingGeometry(0.06, 0.11, 16);
    const pinsLit: THREE.BufferGeometry[] = [];
    const pinsCan: THREE.BufferGeometry[] = [];
    const q = new THREE.Quaternion();
    for (const { p, n } of c.pins) {
      q.setFromUnitVectors(v(0, 0, 1), n);
      const at = p.clone().addScaledVector(n, 0.015);
      pinsLit.push(pin.clone().applyQuaternion(q).translate(at.x, at.y, at.z));
      pinsCan.push(pinRing.clone().applyQuaternion(q).translate(at.x, at.y, at.z));
    }
    // clerestory frame: sill, head and a transom along the whole band
    const clere = boxes([
      [G.x0, G.x1, LEFT_TOP - 0.12, LEFT_TOP + 0.05, G.z1 - 0.2, G.z1 + 0.35],
      [G.x0, G.x1, CLERE_TOP - 0.1, CLERE_TOP + 0.05, G.z1 - 0.05, G.z1 + 0.35],
      [G.x0, G.x1, LEFT_TOP + 1.65, LEFT_TOP + 1.72, G.z1 + 0.15, G.z1 + 0.25],
    ]);
    // board-formed walls: panel joints (vertical and horizontal) and tie holes
    const joints: B6[] = [];
    for (let x = G.x1 - 2.4; x > G.x0; x -= 2.4) {
      joints.push([x - 0.007, x + 0.007, 0.08, LEFT_TOP - 0.12, G.z1 - 0.012, G.z1 - 0.002]);
      joints.push([x - 0.007, x + 0.007, 0.08, RIGHT_TOP, G.z0 + 0.002, G.z0 + 0.012]);
    }
    for (let y = 1.8; y < RIGHT_TOP; y += 1.8) {
      if (y < LEFT_TOP - 0.2) joints.push([G.x0, G.x1, y - 0.006, y + 0.006, G.z1 - 0.012, G.z1 - 0.002]);
      joints.push([G.x0, G.x1, y - 0.006, y + 0.006, G.z0 + 0.002, G.z0 + 0.012]);
    }
    const ties: [number, number, number][] = [];
    const tiesR: [number, number, number][] = [];
    for (let x = G.x1 - 0.6; x > G.x0; x -= 1.2)
      for (let y = 0.9; y < RIGHT_TOP; y += 1.8) {
        if (y < LEFT_TOP - 0.3) ties.push([x, y, G.z1 - 0.004]);
        tiesR.push([x, y, G.z0 + 0.004]);
      }
    // portal from the lobby: bronze casing with deep reveals, a header with a light slot,
    // a stone threshold, and two tall glass doors parked open against the reveals
    const px = G.x1;
    const pz0 = G.axisZ - PORTAL.w / 2;
    const pz1 = G.axisZ + PORTAL.w / 2;
    const portal = boxes([
      [px - 0.35, px, 0, PORTAL.h + 0.3, pz0 - 0.3, pz0],
      [px - 0.35, px, 0, PORTAL.h + 0.3, pz1, pz1 + 0.3],
      [px - 0.35, px, PORTAL.h, PORTAL.h + 0.3, pz0 - 0.3, pz1 + 0.3],
    ]);
    const portalSlot = boxes([[px - 0.3, px - 0.12, PORTAL.h - 0.01, PORTAL.h + 0.001, pz0 + 0.2, pz1 - 0.2]]);
    const threshold = boxes([[px - 0.45, px + 0.05, 0, 0.014, pz0, pz1]]);
    const leaves: B6[] = [];
    const leafGlass: B6[] = [];
    const pulls: THREE.BufferGeometry[] = [];
    for (const z of [pz0 + 0.08, pz1 - 0.08]) {
      // each leaf: 2.6 m wide, stands perpendicular to the wall, swung open into the gallery
      const x0 = px - 0.4 - 2.6;
      const x1 = px - 0.4;
      leaves.push([x0, x0 + 0.08, 0, PORTAL.h - 0.1, z - 0.04, z + 0.04], [x1 - 0.08, x1, 0, PORTAL.h - 0.1, z - 0.04, z + 0.04]);
      leaves.push([x0, x1, PORTAL.h - 0.18, PORTAL.h - 0.1, z - 0.04, z + 0.04], [x0, x1, 0, 0.22, z - 0.04, z + 0.04]);
      leafGlass.push([x0 + 0.08, x1 - 0.08, 0.22, PORTAL.h - 0.18, z - 0.01, z + 0.01]);
      for (const s of [-1, 1]) {
        const p = new THREE.CylinderGeometry(0.02, 0.02, 1.8, 10);
        p.translate(x0 + 0.25, 1.1, z + s * 0.1);
        pulls.push(p);
      }
    }
    // the far end: a deep wall block with a lit niche; the passage door sits at its back
    const nx = G.x0 + NICHE.depth;
    const nz0 = G.axisZ - NICHE.w / 2;
    const nz1 = G.axisZ + NICHE.w / 2;
    const block = boxes([
      [G.x0, nx, 0, NICHE.wallH, G.z0, nz0],
      [G.x0, nx, 0, NICHE.wallH, nz1, G.z1],
      [G.x0, nx, NICHE.h, NICHE.wallH, nz0, nz1],
    ]);
    const nicheGlow = boxes([[nx - 0.5, nx - 0.15, NICHE.h - 0.03, NICHE.h - 0.006, nz0 + 0.15, nz1 - 0.15]]);
    // the niche's own surfaces, warmly lit: back (solid: the gallery ends here), sides and soffit
    const nicheLit = boxes([
      [G.x0, G.x0 + 0.02, 0, NICHE.h, nz0, nz1],
      [G.x0, nx, 0, NICHE.h, nz0, nz0 + 0.01],
      [G.x0, nx, 0, NICHE.h, nz1 - 0.01, nz1],
      [G.x0, nx, NICHE.h - 0.005, NICHE.h, nz0, nz1],
    ]);
    return {
      ceiling: triangles(c.tris),
      well: triangles(c.well, 3),
      glass: triangles(c.glass, 6),
      bars: mergeGeometries(c.bars.map(([a, b]) => bar(a, b, 0.09))) ?? new THREE.BufferGeometry(),
      pinsLit: mergeGeometries(pinsLit) ?? new THREE.BufferGeometry(),
      pinsCan: mergeGeometries(pinsCan) ?? new THREE.BufferGeometry(),
      clere,
      joints: boxes(joints),
      ties,
      tiesR,
      tie: new THREE.CircleGeometry(0.035, 10),
      mullion: new THREE.BoxGeometry(0.08, 2.5, 0.08),
      portal,
      portalSlot,
      threshold,
      leaves: boxes(leaves),
      leafGlass: boxes(leafGlass),
      pulls: mergeGeometries(pulls) ?? new THREE.BufferGeometry(),
      block,
      nicheGlow,
      nicheLit,
      // end walls following the ceiling profile; u runs across the hall from the axis
      farWall: endWall(-(G.z1 - G.axisZ), G.axisZ - G.z0, CLERE_TOP, RIGHT_TOP),
      nearWall: endWall(G.z0 - G.axisZ, G.z1 - G.axisZ, RIGHT_TOP, CLERE_TOP, { w: PORTAL.w, h: PORTAL.h }),
      bench: boxes([
        [-2.5, 2.5, 0.36, 0.48, -0.8, 0.8],
      ]),
      benchBase: boxes([[-2.3, 2.3, 0, 0.36, -0.62, 0.62]]),
    };
  }, [NICHE.depth, NICHE.w, NICHE.h, NICHE.wallH, PORTAL.w, PORTAL.h]);
  const stripes = useMemo(sunStripesTexture, []);
  const sun = useMemo(
    () => ({
      floor: new THREE.MeshBasicMaterial({ map: stripes, color: new THREE.Color(0.32, 0.26, 0.17), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      wall: new THREE.MeshBasicMaterial({ map: stripes, color: new THREE.Color(0.45, 0.37, 0.25), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    }),
    [stripes],
  );

  const group = useRef<THREE.Group>(null);
  useApplyRoomAO(group, ao ?? { uv: {} });
  useLayoutEffect(() => {
    if (!DUMP) return;
    (window as unknown as { __dumpGallery: () => unknown }).__dumpGallery = () => group.current && dumpRoom(group.current);
  }, []);
  const lastNight = useRef(-1);
  useFrame(() => {
    // not drawn from upstairs: the corridor floor sits right above it
    if (group.current) group.current.visible = viewer.inside && !viewer.upstairs;
    // after dark the glass goes to a deep night blue and the sun leaves the room
    const n = theme.night;
    if (Math.abs(n - lastNight.current) < 0.002) return;
    lastNight.current = n;
    const d = 1 - n;
    mats.sky.color.setRGB(2.4 * d + 0.035 * n, 2.6 * d + 0.05 * n, 2.9 * d + 0.1 * n);
    sun.floor.color.setRGB(0.32 * d, 0.26 * d, 0.17 * d);
    sun.wall.color.setRGB(0.45 * d, 0.37 * d, 0.25 * d);
    sun.floor.visible = sun.wall.visible = d > 0.01;
  });
  // one shader per material: a material shared by meshes that do and don't receive
  // shadows makes three switch shaders back and forth on every frame
  useLayoutEffect(() => {
    group.current?.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !(o as THREE.InstancedMesh).isInstancedMesh) o.receiveShadow = true;
    });
  });

  return (
    <group ref={group}>
      {/* floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cx, 0.011, G.axisZ]} material={mats.floor} receiveShadow userData={{ bake: "floor" }}>
        <planeGeometry args={[len, width]} />
      </mesh>
      <ProbeCapture probe={probe} center={PROBE.at} when={inGallery} />
      {/* left wall (clerestory glass above it), right wall */}
      <mesh position={[cx, LEFT_TOP / 2, G.z1]} rotation={[0, Math.PI, 0]} material={mats.longWall} receiveShadow castShadow userData={{ bake: "wallL" }}>
        <planeGeometry args={[len, LEFT_TOP]} />
      </mesh>
      <mesh position={[cx, RIGHT_TOP / 2, G.z0]} material={mats.longWall} receiveShadow castShadow userData={{ bake: "wallR" }}>
        <planeGeometry args={[len, RIGHT_TOP]} />
      </mesh>
      <mesh geometry={geo.joints} material={mats.groove} />
      <Repeat count={geo.ties.length} at={(i) => geo.ties[i]} rotY={Math.PI} geometry={geo.tie} material={mats.tie} />
      <Repeat count={geo.tiesR.length} at={(i) => geo.tiesR[i]} geometry={geo.tie} material={mats.tie} />
      {/* clerestory: bright sky through a band of glass with mullions */}
      <mesh position={[cx, LEFT_TOP + 1.25, G.z1 + 0.3]} rotation={[0, Math.PI, 0]} material={mats.sky} userData={{ noOcclude: true }}>
        <planeGeometry args={[len, 2.5]} />
      </mesh>
      <Repeat count={Math.floor(len / 3.2)} at={(i) => [G.x1 - 1.6 - i * 3.2, LEFT_TOP + 1.25, G.z1 + 0.2]} geometry={geo.mullion} material={mats.mullionInst} />
      <mesh geometry={geo.clere} material={mats.mullion} />
      {/* faceted concrete ceiling folding up to a deep skylight in every bay */}
      <mesh geometry={geo.ceiling} material={mats.ceiling} receiveShadow userData={{ bake: "ceiling" }} />
      <mesh geometry={geo.well} material={mats.ceiling} userData={{ bake: "well" }} />
      <mesh geometry={geo.glass} material={mats.sky} userData={{ noOcclude: true }} />
      <mesh geometry={geo.bars} material={mats.mullion} />
      <mesh geometry={geo.pinsCan} material={mats.mullion} />
      <mesh geometry={geo.pinsLit} material={mats.down} userData={{ noOcclude: true }} />

      {/* the near end: the wall onto the lobby with its framed portal and open glass doors */}
      <mesh geometry={geo.nearWall} position={[G.x1, 0, G.axisZ]} rotation={[0, -Math.PI / 2, 0]} material={mats.endWall} userData={{ bake: "nearWall" }} />
      <mesh geometry={geo.portal} material={mats.bronze} castShadow />
      <mesh geometry={geo.portalSlot} material={mats.nicheGlow} />
      <mesh geometry={geo.threshold} material={mats.stone} />
      <mesh geometry={geo.leaves} material={mats.bronze} />
      <mesh geometry={geo.leafGlass} material={mats.portalGlass} />
      <mesh geometry={geo.pulls} material={mats.steel} />

      {/* the far end: a solid wall with a deep, warmly lit niche of small works (see Collection) */}
      <mesh geometry={geo.farWall} position={[G.x0, 0, G.axisZ]} rotation={[0, Math.PI / 2, 0]} material={mats.endWall} userData={{ bake: "farWall" }} />
      <mesh geometry={geo.nicheLit} material={mats.niche} userData={{ bake: "niche" }} />
      <mesh geometry={geo.block} material={mats.endWall} castShadow receiveShadow userData={{ bake: "block" }} />
      <mesh geometry={geo.nicheGlow} material={mats.nicheGlow} />

      {/* sunlight falling through the clerestory onto the floor and the right wall */}
      <mesh rotation={[-Math.PI / 2, 0, 0.35]} position={[cx + 10, 0.02, G.axisZ + 2]} material={sun.floor}>
        <planeGeometry args={[len * 0.7, 9]} />
      </mesh>
      <mesh position={[cx - 6, 4.2, G.z0 + 0.03]} rotation={[0, 0, 0.5]} material={sun.wall}>
        <planeGeometry args={[len * 0.55, 6]} />
      </mesh>
      {/* LED line along the base of the right wall */}
      <mesh position={[cx, 0.03, G.z0 + 0.06]} material={mats.led}>
        <boxGeometry args={[len, 0.03, 0.03]} />
      </mesh>

      {/* low dark stone benches down the middle: a slab floating on a shadowed base */}
      {BENCHES.map((x) => (
        <group key={x} position={[x, 0, G.axisZ]}>
          <mesh geometry={geo.bench} material={mats.bench} castShadow receiveShadow userData={{ bake: `bench${x}` }} />
          <mesh geometry={geo.benchBase} material={mats.benchBase} userData={{ bake: `benchBase${x}` }} />
        </group>
      ))}

      {paintings.map((_, i) => (
        <PaintingFrame key={i} index={i} frame={frame} />
      ))}
      <Collection frame={frame} />
      <GalleryDetails />
      {/* visitors looking at the work, standing clear of the reading view */}
      <Suspense fallback={null}>
        <Warm>
        <group position={[-64.2, 0, -13.2]} rotation={[0, -2.36, 0]}>
          <Person avatar="male_adult_03" motion="m_idle_neutral_01" phase={0.3} />
        </group>
        <group position={[-83.3, 0, 1.0]} rotation={[0, -0.71, 0]}>
          <Person avatar="male_adult_14" motion="m_gestic_talk_neutral_01" phase={0.6} />
        </group>
        {/* in front of the Irises, between two of the reading stops */}
        <group position={[-57.6, 0, 1.7]} rotation={[0, 0.12, 0]}>
          <Person avatar="female_adult_15" motion="f_idle_neutral_01" phase={0.15} height={1.64} />
        </group>
        {/* a couple at the Cézanne, one talking about the work */}
        <group position={[-88.6, 0, -13.5]} rotation={[0, Math.PI - 0.25, 0]}>
          <Person avatar="female_adult_09" motion="f_idle_neutral_01" phase={0.7} height={1.68} />
        </group>
        <group position={[-87.3, 0, -13.1]} rotation={[0, Math.PI + 0.55, 0]}>
          <Person avatar="male_adult_08" motion="m_gestic_talk_neutral_01" phase={0.35} />
        </group>
        </Warm>
      </Suspense>
      <GalleryLight />

    </group>
  );
}
