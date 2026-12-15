import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { smoothstep, viewer } from "./store";
import { theme } from "./theme";
import { REVEAL } from "./reveal";
import { radialTexture } from "./textures";

/**
 * The life around the lab: Lagos traffic on the road out front (danfos, kekes,
 * cars), the city across the lagoon behind it (towers, a cable-stayed bridge,
 * lights coming on at night) and birds over the roof by day.
 *
 * Everything is built in code (no downloads) and lights itself (emissive
 * materials and glow sprites), so the site's fixed light rig never changes.
 */

const SUN = new THREE.Vector3(-0.55, 0.75, 0.6).normalize();
const MOON = new THREE.Vector3(0.42, 0.36, -0.83).normalize();

/** Shown only while the camera is outside. */
function useOutside(ref: React.RefObject<THREE.Object3D | null>) {
  useFrame(() => {
    if (ref.current) ref.current.visible = !viewer.inside;
  });
}

// ── shared bits ───────────────────────────────────────────────────────────────
function seeded(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, r = 0) => {
  const g = r > 0 ? new RoundedBoxGeometry(w, h, d, 3, Math.min(r, Math.min(w, h, d) / 2 - 0.001)) : new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g.index ? g.toNonIndexed() : g;
};
const merge = (parts: THREE.BufferGeometry[]) => {
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false)!;
  g.computeBoundingSphere();
  return g;
};

// ══ TRAFFIC ═══════════════════════════════════════════════════════════════════
type Kind = "danfo" | "sedan" | "suv" | "keke";
type Body = { paint: THREE.BufferGeometry; accent?: THREE.BufferGeometry; glass: THREE.BufferGeometry; trim: THREE.BufferGeometry; head: THREE.BufferGeometry; tail: THREE.BufferGeometry; wheels: [number, number, number][]; wheelR: number; len: number; wid: number };

/**
 * A side profile (x along the vehicle, y up) extruded across its width with
 * rounded edges, the bottom edge arched over each wheel.
 */
function profile(pts: [number, number][], width: number, arches: { x: number; r: number }[] = [], base = 0, bevel = 0.05) {
  const sh = new THREE.Shape();
  // the outline runs rear-bottom → up the back → over the roof → down the front → along the bottom
  sh.moveTo(pts[0][0], pts[0][1]);
  for (const [x, y] of pts.slice(1)) sh.lineTo(x, y);
  // bottom edge, front to rear, arching over the wheels
  [...arches].sort((p, q) => q.x - p.x).forEach(({ x, r }) => {
    sh.lineTo(x + r, base);
    sh.absarc(x, base, r, 0, Math.PI, false);
    sh.lineTo(x - r, base);
  });
  sh.lineTo(pts[0][0], pts[0][1]);
  const g = new THREE.ExtrudeGeometry(sh, { depth: width - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 10 });
  g.translate(0, 0, -(width - 2 * bevel) / 2);
  return g.toNonIndexed();
}

/** Vehicles are modelled facing +x, centred on x = 0, sitting on y = 0. */
function vehicle(kind: Kind): Body {
  if (kind === "danfo") {
    // a yellow commercial minibus: flat sides, a short sloped nose, the two black bands, a window band
    const W = 1.86, r = 0.34, base = 0.42;
    const wheels: [number, number, number][] = [[1.5, r, 0.8], [1.5, r, -0.8], [-1.45, r, 0.8], [-1.45, r, -0.8]];
    const arches = [{ x: 1.5, r: r + 0.07 }, { x: -1.45, r: r + 0.07 }];
    return {
      len: 4.75, wid: W, wheelR: r,
      paint: profile([[-2.36, base], [-2.38, 1.98], [-2.24, 2.08], [1.82, 2.08], [2.28, 1.38], [2.38, 1.02], [2.37, base]], W, arches, base),
      accent: merge([box(4.66, 0.1, W + 0.012, -0.03, 0.98, 0), box(4.66, 0.1, W + 0.012, -0.03, 1.24, 0)]),
      glass: profile([[-2.16, 1.38], [-2.16, 1.86], [1.78, 1.86], [2.24, 1.36]], W + 0.02, [], 1.36, 0.02),
      trim: merge([
        box(0.14, 0.24, W + 0.04, 2.42, 0.56, 0, 0.05), box(0.14, 0.24, W + 0.04, -2.42, 0.56, 0, 0.05),
        box(0.06, 0.3, 1.0, 2.4, 0.84, 0), // grille
        box(3.4, 0.05, W - 0.3, -0.2, 2.16, 0), ...[-1.6, -0.5, 0.6].map((x) => box(0.05, 0.1, W - 0.3, x, 2.13, 0)), // roof rack
        box(0.08, 0.26, 0.06, 2.1, 1.62, W / 2 + 0.12), box(0.08, 0.26, 0.06, 2.1, 1.62, -W / 2 - 0.12),
        box(0.03, 0.13, 0.52, 2.5, 0.42, 0), box(0.03, 0.13, 0.52, -2.5, 0.42, 0),
      ]),
      head: merge([box(0.05, 0.17, 0.32, 2.4, 0.86, 0.66), box(0.05, 0.17, 0.32, 2.4, 0.86, -0.66)]),
      tail: merge([box(0.04, 0.36, 0.14, -2.39, 1.0, 0.8), box(0.04, 0.36, 0.14, -2.39, 1.0, -0.8)]),
      wheels,
    };
  }
  if (kind === "keke") {
    // a three-wheeled tricycle taxi: yellow body, black canopy, one wheel in front
    const L = 2.7, W = 1.3, r = 0.24;
    return {
      len: L, wid: W, wheelR: r,
      paint: merge([box(L - 0.4, 0.62, W, -0.2, 0.62, 0, 0.14), box(0.6, 0.9, W - 0.3, L / 2 - 0.45, 0.85, 0, 0.18)]),
      accent: merge([box(L - 0.38, 0.09, W + 0.01, -0.2, 0.72, 0)]),
      glass: merge([box(0.05, 0.5, W - 0.25, L / 2 - 0.16, 1.32, 0)]),
      trim: merge([
        box(L - 0.2, 0.08, W + 0.06, -0.08, 1.8, 0, 0.03), // canopy
        ...[[-1.15, 0.6], [-1.15, -0.6], [0.9, 0.55], [0.9, -0.55]].map(([x, z]) => box(0.05, 0.85, 0.05, x, 1.35, z)),
        box(0.06, 0.6, W - 0.04, -1.2, 1.35, 0), // back curtain
      ]),
      head: merge([box(0.05, 0.16, 0.2, L / 2 - 0.13, 1.05, 0)]),
      tail: merge([box(0.04, 0.12, 0.1, -1.36, 0.75, 0.5), box(0.04, 0.12, 0.1, -1.36, 0.75, -0.5)]),
      wheels: [[1.05, r, 0], [-0.85, r, 0.55], [-0.85, r, -0.55]],
    };
  }
  const suv = kind === "suv";
  const W = suv ? 1.92 : 1.8, r = suv ? 0.38 : 0.32, base = suv ? 0.4 : 0.34;
  const fx = suv ? 1.45 : 1.38, rx = suv ? -1.5 : -1.42;
  const arches = [{ x: fx, r: r + 0.06 }, { x: rx, r: r + 0.06 }];
  const body: [number, number][] = suv
    ? [[-2.4, base], [-2.43, 1.06], [-2.36, 1.72], [-2.18, 1.82], [0.72, 1.82], [1.46, 1.2], [2.28, 1.08], [2.44, 0.86], [2.42, base]]
    : [[-2.26, base], [-2.32, 0.78], [-2.18, 1.0], [-1.4, 1.03], [-0.78, 1.43], [0.42, 1.45], [1.26, 1.03], [2.18, 0.88], [2.33, 0.64], [2.3, base]];
  const win: [number, number][] = suv
    ? [[-2.3, 1.2], [-2.24, 1.7], [0.68, 1.72], [1.36, 1.2]]
    : [[-1.32, 1.06], [-0.74, 1.4], [0.4, 1.42], [1.18, 1.06]];
  const hy = suv ? 0.96 : 0.74, ty = suv ? 1.2 : 0.9, L = suv ? 4.88 : 4.64;
  return {
    len: L, wid: W, wheelR: r,
    paint: profile(body, W, arches, base),
    glass: profile(win, W + 0.02, [], win[0][1], 0.02),
    trim: merge([
      box(0.12, 0.2, W + 0.02, L / 2 + 0.02, base + 0.14, 0, 0.06), box(0.12, 0.2, W + 0.02, -L / 2 - 0.02, base + 0.14, 0, 0.06),
      box(0.05, 0.16, 0.9, L / 2 + 0.01, hy - 0.02, 0), // grille
      box(0.2, 0.1, 0.06, suv ? 1.3 : 1.12, win[0][1] + 0.06, W / 2 + 0.06), box(0.2, 0.1, 0.06, suv ? 1.3 : 1.12, win[0][1] + 0.06, -W / 2 - 0.06),
      box(0.03, 0.13, 0.52, L / 2 + 0.05, base + 0.3, 0), box(0.03, 0.13, 0.52, -L / 2 - 0.05, base + 0.36, 0),
      ...(suv ? [box(2.4, 0.05, 0.05, -0.8, 1.86, 0.72), box(2.4, 0.05, 0.05, -0.8, 1.86, -0.72)] : []), // roof rails
    ]),
    head: merge([box(0.05, 0.12, 0.4, L / 2 - 0.01, hy, 0.6), box(0.05, 0.12, 0.4, L / 2 - 0.01, hy, -0.6)]),
    tail: merge([box(0.05, 0.13, 0.38, -L / 2 + 0.01, ty, 0.62), box(0.05, 0.13, 0.38, -L / 2 + 0.01, ty, -0.62)]),
    wheels: [[fx, r, W / 2 - 0.13], [fx, r, -W / 2 + 0.13], [rx, r, W / 2 - 0.13], [rx, r, -W / 2 + 0.13]],
  };
}

/** Lane centres (Nigeria drives on the right: +x traffic takes the lane nearer the camera). */
const LANES = [
  { z: 42.7, dir: 1, speed: 11.5 },
  { z: 39.3, dir: -1, speed: 9.5 },
];
const SPAN = 120; // vehicles loop over x ∈ [-SPAN, SPAN]

type Car = { kind: Kind; color: string; lane: number; x0: number; wob: number };
/** Busy, as Lagos is: ten to a lane, mostly danfos, kekes and saloon cars. */
const FLEET: Car[] = (() => {
  const r = seeded(4242);
  const kinds: Kind[] = ["danfo", "sedan", "keke", "danfo", "suv", "sedan", "keke", "danfo", "sedan", "suv"];
  const paints = ["#c7cbd1", "#f1f1ee", "#121417", "#7d1c1c", "#1d2a44", "#5d6670", "#2f4f3a", "#b8b2a6"];
  const out: Car[] = [];
  for (const lane of [0, 1]) {
    for (let i = 0; i < 10; i++) {
      const kind = kinds[(i + lane * 3) % kinds.length];
      const color = kind === "danfo" ? "#f2b705" : kind === "keke" ? "#f6c21c" : paints[Math.floor(r() * paints.length)];
      out.push({ kind, color, lane, x0: -SPAN + (i + 0.2 + r() * 0.5) * ((2 * SPAN) / 10), wob: r() * 6.28 });
    }
  }
  return out;
})();

export function Traffic() {
  const group = useRef<THREE.Group>(null);
  useOutside(group);
  const glow = useMemo(radialTexture, []);

  const mats = useMemo(() => {
    const paints = new Map<string, THREE.MeshPhysicalMaterial>();
    const paint = (c: string) => {
      if (!paints.has(c)) paints.set(c, new THREE.MeshPhysicalMaterial({ color: c, metalness: 0.45, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06 }));
      return paints.get(c)!;
    };
    return {
      paint,
      accent: new THREE.MeshStandardMaterial({ color: "#0d0d0e", roughness: 0.5 }),
      glass: new THREE.MeshPhysicalMaterial({ color: "#1d2a33", metalness: 0.25, roughness: 0.03, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.2, reflectivity: 0.9 }),
      trim: new THREE.MeshStandardMaterial({ color: "#151618", roughness: 0.7, metalness: 0.2 }),
      head: new THREE.MeshStandardMaterial({ color: "#f4f6f8", emissive: "#fff4dc", emissiveIntensity: 0.4 }),
      tail: new THREE.MeshStandardMaterial({ color: "#5a0b0b", emissive: "#ff1a10", emissiveIntensity: 0.3 }),
      tyre: new THREE.MeshStandardMaterial({ color: "#121212", roughness: 0.92 }),
      rim: new THREE.MeshStandardMaterial({ color: "#9aa0a6", metalness: 0.9, roughness: 0.3 }),
      shadow: new THREE.MeshBasicMaterial({ map: glow, color: "#000000", transparent: true, opacity: 0.55, depthWrite: false }),
      beam: new THREE.MeshBasicMaterial({ map: glow, color: "#ffe9c4", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      red: new THREE.MeshBasicMaterial({ map: glow, color: "#ff2a1a", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      flare: new THREE.SpriteMaterial({ map: glow, color: "#fff3de", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    };
  }, [glow]);

  const bodies = useMemo(() => ({ danfo: vehicle("danfo"), sedan: vehicle("sedan"), suv: vehicle("suv"), keke: vehicle("keke") }), []);
  const flat = useMemo(() => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), []);

  // every wheel of every vehicle in two instanced draws (tyres, rims)
  const wheelList = useMemo(() => FLEET.flatMap((c, i) => bodies[c.kind].wheels.map((w) => ({ car: i, at: new THREE.Vector3(...w), r: bodies[c.kind].wheelR }))), [bodies]);
  const tyres = useRef<THREE.InstancedMesh>(null);
  const rims = useRef<THREE.InstancedMesh>(null);
  const tyreGeo = useMemo(() => new THREE.CylinderGeometry(1, 1, 0.22, 20).rotateX(Math.PI / 2), []);
  const rimGeo = useMemo(() => new THREE.CylinderGeometry(0.62, 0.62, 0.235, 12).rotateX(Math.PI / 2), []);

  const cars = useRef<(THREE.Group | null)[]>([]);
  const state = useMemo(() => FLEET.map(() => ({ x: 0, spin: 0, shown: false })), []);
  const m = useMemo(() => new THREE.Matrix4(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  const e = useMemo(() => new THREE.Euler(), []);
  const v = useMemo(() => new THREE.Vector3(), []);
  const s = useMemo(() => new THREE.Vector3(), []);
  const start = useRef(-1);

  useFrame(({ clock, camera }, dt) => {
    const t = clock.elapsedTime;
    if (start.current < 0) start.current = t;
    const n = theme.night;
    mats.head.emissiveIntensity = 0.5 + 5.5 * n;
    mats.tail.emissiveIntensity = 0.35 + 2.6 * n;
    mats.beam.opacity = 0.5 * n;
    mats.red.opacity = 0.35 * n;
    mats.flare.opacity = 0.2 + 0.75 * n;
    mats.shadow.opacity = 0.6 - 0.25 * n;

    FLEET.forEach((c, i) => {
      const g = cars.current[i];
      if (!g) return;
      const lane = LANES[c.lane];
      const speed = lane.speed * (c.kind === "keke" ? 0.82 : 1);
      // travel with a little ebb and flow, wrapped round the loop
      const d = (t - start.current) * speed + Math.sin(t * 0.21 + c.wob) * 3;
      const raw = c.x0 + lane.dir * d;
      const x = ((((raw + SPAN) % (2 * SPAN)) + 2 * SPAN) % (2 * SPAN)) - SPAN;
      const st = state[i];
      // anything that would have popped into view when the scene appeared waits until it wraps round
      if (!st.shown) st.shown = Math.abs(x - camera.position.x) > 75 || (t - start.current > 0.2 && Math.abs(st.x - x) > 100);
      st.spin += (speed * dt) / bodies[c.kind].wheelR;
      st.x = x;
      g.visible = st.shown;
      g.position.set(x, 0.02 + Math.sin(t * 9 + c.wob) * 0.008, lane.z);
      g.rotation.y = lane.dir > 0 ? 0 : Math.PI;
    });

    const ty = tyres.current;
    const ri = rims.current;
    if (ty && ri) {
      wheelList.forEach((w, k) => {
        const g = cars.current[w.car];
        const st = state[w.car];
        if (!g || !st.shown) {
          m.makeScale(0, 0, 0);
        } else {
          v.copy(w.at).applyEuler(e.set(0, g.rotation.y, 0)).add(g.position);
          q.setFromEuler(e.set(0, g.rotation.y, -st.spin));
          s.set(w.r, w.r, 1);
          m.compose(v, q, s);
        }
        ty.setMatrixAt(k, m);
        ri.setMatrixAt(k, m);
      });
      ty.instanceMatrix.needsUpdate = true;
      ri.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group ref={group}>
      {FLEET.map((c, i) => {
        const b = bodies[c.kind];
        return (
          <group key={i} ref={(el) => void (cars.current[i] = el)}>
            <mesh geometry={b.paint} material={mats.paint(c.color)} castShadow={false} />
            {b.accent && <mesh geometry={b.accent} material={c.kind === "keke" ? mats.paint("#1f8a3a") : mats.accent} />}
            <mesh geometry={b.glass} material={mats.glass} />
            <mesh geometry={b.trim} material={mats.trim} />
            <mesh geometry={b.head} material={mats.head} />
            <mesh geometry={b.tail} material={mats.tail} />
            {/* soft contact shadow (the scene's shadows are frozen after the intro) */}
            <mesh geometry={flat} material={mats.shadow} position={[0, 0.045, 0]} scale={[b.len * 1.25, 1, b.wid * 1.6]} renderOrder={1} />
            {/* by night: headlight pools on the road ahead, a red wash behind, flares on the lamps */}
            <mesh geometry={flat} material={mats.beam} position={[b.len / 2 + 5, 0.05, 0]} scale={[11, 1, 4.2]} renderOrder={2} />
            <mesh geometry={flat} material={mats.red} position={[-b.len / 2 - 1.2, 0.05, 0]} scale={[3, 1, 2.4]} renderOrder={2} />
            {(c.kind === "keke" ? [0] : [0.6, -0.6]).map((z) => (
              <sprite key={z} material={mats.flare} position={[b.len / 2 + 0.1, c.kind === "danfo" ? 0.82 : c.kind === "keke" ? 1.05 : 0.9, z]} scale={0.9} />
            ))}
          </group>
        );
      })}
      <instancedMesh ref={tyres} args={[tyreGeo, mats.tyre, wheelList.length]} frustumCulled={false} />
      <instancedMesh ref={rims} args={[rimGeo, mats.rim, wheelList.length]} frustumCulled={false} />
    </group>
  );
}

// ══ THE CITY ACROSS THE LAGOON ════════════════════════════════════════════════
/** Water from the shore behind the lab out to the far bank. */
export const LAGOON = { y: -0.35, z0: -215, z1: -585, farBank: -585 };

const appear = () => smoothstep(260, 820, REVEAL.uGroundR.value);


const TOWER_VERT = /* glsl */ `
  attribute float aSeed;
  varying vec3 vW; varying vec3 vN; varying float vSeed; varying float vH;
  void main(){
    vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vW = w.xyz;
    vN = normalize(mat3(modelMatrix * instanceMatrix) * normal);
    vSeed = aSeed;
    vH = length(instanceMatrix[1].xyz);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const TOWER_FRAG = /* glsl */ `
  uniform float uNight; uniform float uAppear; uniform vec3 uHaze; uniform vec3 uSun; uniform float uHazeK; uniform float uTime;
  varying vec3 vW; varying vec3 vN; varying float vSeed; varying float vH;
  float h21(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  void main(){
    vec3 n = normalize(vN);
    bool roof = n.y > 0.5;
    // facade grid: 3.6 m floors, 2.6 m bays, measured along whichever way this face runs
    float along = abs(n.x) > 0.5 ? vW.z : vW.x;
    vec2 cell = vec2(floor(along / 2.6), floor(vW.y / 3.6));
    vec2 f = vec2(fract(along / 2.6), fract(vW.y / 3.6));
    float glassy = step(0.55, vSeed);                 // glass towers vs. concrete blocks
    float win = step(0.16, f.x) * step(f.x, 0.84) * step(0.22, f.y) * step(f.y, 0.86);
    win = mix(win, step(0.1, f.y) * step(f.y, 0.92), glassy);
    // too far to resolve single windows: fade the grid to its average instead of sparkling
    float aa = clamp(1.6 - 2.2 * max(fwidth(along / 2.6), fwidth(vW.y / 3.6)), 0.0, 1.0);
    win = mix(mix(0.45, 0.82, glassy), win, aa);
    vec3 concrete = mix(vec3(0.5, 0.48, 0.44), vec3(0.74, 0.7, 0.62), fract(vSeed * 7.3));
    vec3 glass = mix(vec3(0.16, 0.24, 0.31), vec3(0.42, 0.55, 0.66), smoothstep(0.0, vH, vW.y)); // sky in the upper floors
    vec3 base = mix(concrete, mix(concrete * 0.5, glass, win), max(win, glassy));
    float lit = 0.45 + 0.55 * max(dot(n, uSun), 0.0);
    vec3 col = roof ? concrete * 0.8 : base * lit;
    // by night: the facade darkens and some windows come on (warm homes, cool offices)
    float on = step(0.74, h21(cell + vSeed * 91.0)) * (roof ? 0.0 : 1.0);
    on = mix(0.26, on, aa) * win;
    vec3 lamp = mix(vec3(1.0, 0.72, 0.42), vec3(0.75, 0.86, 1.0), step(0.5, h21(cell.yx + vSeed)));
    col = mix(col, col * 0.1 + vec3(0.012, 0.016, 0.03), uNight);
    // distance haze (the city sits far out in the warm air)
    col = mix(col, uHaze, uHazeK);
    col += lamp * on * uNight * 1.05;
    // a lit crown on the glass towers
    col += vec3(0.7, 0.85, 1.0) * glassy * smoothstep(vH - 2.5, vH - 0.5, vW.y) * uNight * 1.4;
    gl_FragColor = vec4(col, uAppear);
    #include <colorspace_fragment>
  }`;

function useHaze() {
  const { scene } = useThree();
  return () => (scene.fog as THREE.Fog | null)?.color ?? new THREE.Color("#cfd2d4");
}

export function Skyline() {
  const group = useRef<THREE.Group>(null);
  useOutside(group);
  const haze = useHaze();

  const towers = useMemo(() => {
    const r = seeded(20251);
    const list: { x: number; z: number; w: number; d: number; h: number; seed: number }[] = [];
    // a dense centre (the island), thinning out to low-rise on either side.
    // Each block is a wide, low podium; the taller ones carry a slim tower on top.
    for (let i = 0; i < 170; i++) {
      const x = (r() - 0.5) * 1900;
      const core = Math.exp(-Math.pow((x - 160) / 240, 2)) + 0.6 * Math.exp(-Math.pow((x + 420) / 170, 2));
      const z = LAGOON.farBank - 14 - r() * 110;
      const podium = 7 + r() * 10;
      list.push({ x, z, w: 22 + r() * 26, d: 18 + r() * 20, h: podium, seed: r() * 0.5 });
      const tall = core * (30 + r() * r() * 150) + (r() < 0.18 ? 12 + r() * 25 : 0);
      if (tall > 14) {
        const w = 9 + r() * 12;
        list.push({ x: x + (r() - 0.5) * 8, z: z + (r() - 0.5) * 6, w, d: w * (0.7 + r() * 0.6), h: podium + tall, seed: 0.3 + r() * 0.7 });
        // a few get a slimmer upper stage
        if (tall > 70 && r() < 0.5) list.push({ x: x + (r() - 0.5) * 3, z: z, w: w * 0.62, d: w * 0.55, h: podium + tall + 10 + r() * 22, seed: 0.6 + r() * 0.4 });
      }
    }
    return list;
  }, []);

  const mesh = useMemo(() => {
    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    geo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(new Float32Array(towers.map((t) => t.seed)), 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uNight: { value: 0 }, uAppear: { value: 0 }, uHaze: { value: new THREE.Color() }, uSun: { value: SUN.clone() }, uHazeK: { value: 0.5 }, uTime: { value: 0 } },
      vertexShader: TOWER_VERT,
      fragmentShader: TOWER_FRAG,
      transparent: true,
      fog: false,
    });
    const im = new THREE.InstancedMesh(geo, mat, towers.length);
    const mm = new THREE.Matrix4();
    towers.forEach((t, i) => im.setMatrixAt(i, mm.compose(new THREE.Vector3(t.x, LAGOON.y, t.z), new THREE.Quaternion(), new THREE.Vector3(t.w, t.h, t.d))));
    im.frustumCulled = false;
    return im;
  }, [towers]);

  // red aviation lights on the tallest towers
  const beacons = useMemo(() => {
    const tall = [...towers].sort((a, b) => b.h - a.h).slice(0, 18);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(tall.flatMap((t) => [t.x, LAGOON.y + t.h + 1.2, t.z]), 3));
    const mat = new THREE.PointsMaterial({ color: "#ff3322", size: 3.2, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false });
    return new THREE.Points(g, mat);
  }, [towers]);

  // the far bank the city stands on
  const bank = useMemo(() => {
    const g = new THREE.PlaneGeometry(4000, 260).rotateX(-Math.PI / 2);
    g.translate(0, LAGOON.y + 0.3, LAGOON.farBank - 130);
    return g;
  }, []);
  const bankMat = useMemo(() => new THREE.MeshBasicMaterial({ color: "#6f6a60", transparent: true, fog: false }), []);

  useFrame(({ clock }) => {
    const n = theme.night;
    const a = appear();
    const u = (mesh.material as THREE.ShaderMaterial).uniforms;
    u.uNight.value = n;
    u.uAppear.value = a;
    u.uTime.value = clock.elapsedTime;
    u.uHaze.value.copy(haze());
    u.uHazeK.value = 0.34 - 0.1 * n;
    (beacons.material as THREE.PointsMaterial).opacity = a * (0.25 + 0.75 * n) * (Math.sin(clock.elapsedTime * 3.1) > 0.2 ? 1 : 0.15);
    bankMat.color.copy(haze()).lerp(new THREE.Color("#4a463f"), 0.35 * (1 - n));
    bankMat.opacity = a;
  });

  return (
    <group ref={group}>
      <mesh geometry={bank} material={bankMat} />
      <primitive object={mesh} />
      <primitive object={beacons} />
      <Bridge />
    </group>
  );
}

/** A cable-stayed bridge over the lagoon, off to the left, its deck lights strung along it at night. */
function Bridge() {
  const haze = useHaze();
  const { deck, pylon, cables, lamps } = useMemo(() => {
    const x0 = -760, x1 = -170, z = -360, y = LAGOON.y + 9;
    const px = -470;
    const deck = merge([
      box(x1 - x0, 1.6, 14, (x0 + x1) / 2, y, z),
      ...Array.from({ length: 12 }, (_, i) => x0 + 25 + i * ((x1 - x0 - 50) / 11)).filter((x) => Math.abs(x - px) > 30).map((x) => box(3, y - LAGOON.y, 5, x, (y + LAGOON.y) / 2, z)),
    ]);
    // one tall A-shaped pylon
    const top = y + 72;
    const pylon = merge([
      box(3.4, top - LAGOON.y, 3.4, px, (top + LAGOON.y) / 2, z - 6),
      box(3.4, top - LAGOON.y, 3.4, px, (top + LAGOON.y) / 2, z + 6),
      box(3, 3, 15, px, top - 4, z),
      box(3, 2.4, 15, px, y + 3, z),
    ]);
    const pts: number[] = [];
    for (let i = 1; i <= 11; i++) {
      for (const side of [-1, 1]) {
        const dx = side * i * 21;
        for (const zz of [-6, 6]) pts.push(px, top - 6 - i * 3.6, z + zz, px + dx, y + 0.8, z + zz);
      }
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    const lg = new THREE.BufferGeometry();
    const lp: number[] = [];
    for (let x = x0 + 4; x < x1; x += 9) lp.push(x, y + 2.2, z - 7.4, x, y + 2.2, z + 7.4);
    lg.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3));
    return { deck, pylon, cables: cg, lamps: lg };
  }, []);
  const mats = useMemo(
    () => ({
      solid: new THREE.MeshBasicMaterial({ color: "#8d8a82", transparent: true, fog: false }),
      cable: new THREE.LineBasicMaterial({ color: "#d9dde2", transparent: true, fog: false }),
      lamp: new THREE.PointsMaterial({ color: "#ffd9a0", size: 2.2, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false }),
    }),
    [],
  );
  useFrame(() => {
    const n = theme.night;
    const a = appear();
    const h = haze();
    mats.solid.color.set("#8a877f").lerp(h, 0.55).lerp(new THREE.Color("#0c0f16"), 0.85 * n);
    mats.cable.color.set("#e8ecf0").lerp(h, 0.45 * (1 - n)).lerp(new THREE.Color("#cfe0ff"), n);
    mats.solid.opacity = a;
    mats.cable.opacity = a * (0.55 + 0.35 * n);
    mats.lamp.opacity = a * n;
  });
  return (
    <group>
      <mesh geometry={deck} material={mats.solid} />
      <mesh geometry={pylon} material={mats.solid} />
      <lineSegments geometry={cables} material={mats.cable} />
      <points geometry={lamps} material={mats.lamp} />
    </group>
  );
}

// ── the water ────────────────────────────────────────────────────────────────
const WATER_FRAG = /* glsl */ `
  uniform float uTime; uniform float uNight; uniform float uAppear; uniform vec3 uHaze; uniform vec3 uSun; uniform vec3 uMoon;
  uniform float uFogNear; uniform float uFogFar;
  varying vec3 vW;
  float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
  vec2 waves(vec2 p){
    float t = uTime;
    vec2 g = vec2(0.0);
    g += vec2(cos(p.x*0.09 + t*0.7), sin(p.y*0.13 + t*0.5)) * 0.06;
    g += (vec2(noise(p*0.35 + t*0.3), noise(p*0.35 - t*0.27 + 17.0)) - 0.5) * 0.18;
    g += (vec2(noise(p*1.7 - t*0.8), noise(p*1.6 + t*0.9 + 5.0)) - 0.5) * 0.08;
    return g;
  }
  void main(){
    vec3 v = normalize(cameraPosition - vW);
    vec2 g = waves(vW.xz);
    vec3 n = normalize(vec3(g.x, 1.0, g.y));
    float fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
    vec3 r = reflect(-v, n);
    // reflected sky: horizon haze to a deeper blue above; dark by night
    vec3 skyDay = mix(uHaze, vec3(0.42, 0.58, 0.78), smoothstep(0.0, 0.35, r.y));
    vec3 skyNight = mix(uHaze * 0.9, vec3(0.01, 0.02, 0.05), smoothstep(0.0, 0.4, r.y));
    vec3 sky = mix(skyDay, skyNight, uNight);
    vec3 deep = mix(vec3(0.1, 0.22, 0.26), vec3(0.01, 0.02, 0.035), uNight);
    vec3 col = mix(deep, sky, fres);
    // glints of the sun by day and the moon by night
    vec3 l = normalize(mix(uSun, uMoon, uNight));
    col += pow(max(dot(r, l), 0.0), 380.0) * mix(vec3(3.0, 2.8, 2.4), vec3(1.2, 1.3, 1.6), uNight);
    // the city's lights trailing across the water at night
    float lane = floor(vW.x / 9.0);
    float strip = step(0.55, h21(vec2(lane, 3.0))) * smoothstep(0.5, 0.0, abs(fract(vW.x / 9.0) - 0.5) - 0.18);
    float shimmer = smoothstep(0.55, 0.9, noise(vec2(vW.x * 0.25, vW.z * 1.4 + uTime * 1.6)));
    float near = smoothstep(-260.0, -560.0, vW.z);
    vec3 warm = mix(vec3(1.0, 0.7, 0.4), vec3(0.75, 0.85, 1.0), h21(vec2(lane, 9.0)));
    col += warm * strip * shimmer * near * uNight * 1.3;
    // fog, as the scene's own
    float d = length(cameraPosition - vW);
    col = mix(col, uHaze, smoothstep(uFogNear, uFogFar, d) * 0.85);
    // a soft edge where the water meets the sand
    float shore = smoothstep(-205.0, -228.0, vW.z);
    gl_FragColor = vec4(col, uAppear * shore);
    #include <colorspace_fragment>
  }`;

export function Lagoon() {
  const ref = useRef<THREE.Mesh>(null);
  useOutside(ref);
  const { scene } = useThree();
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(4200, LAGOON.z0 - LAGOON.z1, 1, 1).rotateX(-Math.PI / 2);
    g.translate(0, LAGOON.y, (LAGOON.z0 + LAGOON.z1) / 2);
    return g;
  }, []);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 }, uNight: { value: 0 }, uAppear: { value: 0 }, uHaze: { value: new THREE.Color() },
          uSun: { value: SUN.clone() }, uMoon: { value: MOON.clone() }, uFogNear: { value: 180 }, uFogFar: { value: 900 },
        },
        vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: WATER_FRAG,
        transparent: true,
        depthWrite: true,
        fog: false,
      }),
    [],
  );
  useFrame(({ clock }) => {
    const u = mat.uniforms;
    const fog = scene.fog as THREE.Fog | null;
    u.uTime.value = clock.elapsedTime;
    u.uNight.value = theme.night;
    u.uAppear.value = appear();
    if (fog) {
      u.uHaze.value.copy(fog.color);
      u.uFogNear.value = fog.near;
      u.uFogFar.value = fog.far;
    }
  });
  return <mesh ref={ref} geometry={geo} material={mat} renderOrder={-1} />;
}

// ══ BIRDS ═════════════════════════════════════════════════════════════════════
/** A loose flock wheeling over the roof by day (they roost at night). */
export function Birds() {
  const ref = useRef<THREE.InstancedMesh>(null);
  useOutside(ref);
  const N = 26;
  const { geo, mat } = useMemo(() => {
    // a body and two swept wings; the wings flap in the vertex shader
    const g = new THREE.BufferGeometry();
    const p = [
      0, 0, 0.32, -0.42, 0, -0.05, 0, 0.02, -0.18,
      0, 0, 0.32, 0, 0.02, -0.18, 0.42, 0, -0.05,
      -0.42, 0, -0.05, -0.9, 0, -0.28, 0, 0.02, -0.18,
      0.42, 0, -0.05, 0, 0.02, -0.18, 0.9, 0, -0.28,
    ];
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    g.computeVertexNormals();
    const m = new THREE.MeshBasicMaterial({ color: "#2a2724", side: THREE.DoubleSide, transparent: true });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = { value: 0 };
      m.userData.shader = sh;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uTime;")
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
           float ph = float(gl_InstanceID) * 1.7;
           transformed.y += abs(position.x) * sin(uTime * 9.0 + ph) * 0.75;`,
        );
    };
    return { geo: g, mat: m };
  }, []);
  const birds = useMemo(() => {
    const r = seeded(77);
    return Array.from({ length: N }, () => ({ r: 18 + r() * 30, h: 34 + r() * 26, sp: 0.12 + r() * 0.1, ph: r() * 6.28, wob: r() * 6.28, s: 0.7 + r() * 0.5 }));
  }, []);
  const m = useMemo(() => new THREE.Matrix4(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  const e = useMemo(() => new THREE.Euler(), []);
  const pos = useMemo(() => new THREE.Vector3(), []);
  const scl = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ clock }) => {
    const im = ref.current;
    if (!im) return;
    const t = clock.elapsedTime;
    const day = 1 - smoothstep(0.35, 0.7, theme.night);
    const sh = mat.userData.shader as { uniforms: { uTime: { value: number } } } | undefined;
    if (sh) sh.uniforms.uTime.value = t;
    mat.opacity = day * appear();
    im.visible = day > 0.01 && !viewer.inside;
    birds.forEach((b, i) => {
      const a = b.ph + t * b.sp;
      pos.set(-14 + Math.cos(a) * b.r, b.h + Math.sin(t * 0.5 + b.wob) * 3, -12 + Math.sin(a) * b.r * 0.7);
      // face along the circle, banking into the turn
      q.setFromEuler(e.set(0, Math.atan2(-Math.sin(a), 0.7 * Math.cos(a)), -0.35));
      scl.setScalar(b.s);
      im.setMatrixAt(i, m.compose(pos, q, scl));
    });
    im.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={ref} args={[geo, mat, N]} frustumCulled={false} />;
}

// ══ ROADSIDE ══════════════════════════════════════════════════════════════════
function signTexture(lines: [string, string][], bg: string) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.forEach(([text, color], i) => {
    ctx.fillStyle = color;
    ctx.font = i === 0 ? "bold 58px Inter, Arial, sans-serif" : "600 30px Inter, Arial, sans-serif";
    ctx.fillText(text, 256, i === 0 ? 50 : 102);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A big striped market umbrella (alternate panels in two colours). */
function umbrella(a: string, b: string) {
  const g = new THREE.ConeGeometry(1.55, 0.55, 12, 1, true).toNonIndexed();
  const ca = new THREE.Color(a), cb = new THREE.Color(b);
  const col: number[] = [];
  const n = g.attributes.position.count;
  for (let i = 0; i < n; i++) {
    const c = Math.floor(i / 6) % 2 ? ca : cb;
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * The pavement on the camera's side of the road: umbrella stalls, a POS and
 * recharge-card kiosk, and a suya spot whose grill glows by night.
 */
export function Roadside() {
  const group = useRef<THREE.Group>(null);
  useOutside(group);
  const glow = useMemo(radialTexture, []);
  const Z = 49.6;
  const parts = useMemo(() => {
    const r = seeded(909);
    const stalls = [
      { x: -47, a: "#e23b2e", b: "#f4efe4" },
      { x: -41.5, a: "#1f6fd1", b: "#f2c230" },
      { x: 21, a: "#2e9a4a", b: "#f4efe4" },
      { x: 37, a: "#f08a1c", b: "#1f6fd1" },
    ].map((s) => ({ ...s, y: 2.45 + r() * 0.15, rot: r() * 6 }));
    const goods: THREE.BufferGeometry[] = [];
    const tables: THREE.BufferGeometry[] = [];
    stalls.forEach((s) => {
      tables.push(box(1.6, 0.06, 0.8, s.x, 0.85, Z), box(0.05, 0.85, 0.05, s.x - 0.75, 0.42, Z - 0.35), box(0.05, 0.85, 0.05, s.x + 0.75, 0.42, Z - 0.35), box(0.05, 0.85, 0.05, s.x - 0.75, 0.42, Z + 0.35), box(0.05, 0.85, 0.05, s.x + 0.75, 0.42, Z + 0.35));
      tables.push(box(0.05, s.y, 0.05, s.x, s.y / 2, Z));
      for (let k = 0; k < 7; k++) goods.push(box(0.18 + r() * 0.16, 0.12 + r() * 0.2, 0.16 + r() * 0.14, s.x - 0.6 + k * 0.2, 0.95 + r() * 0.04, Z + (r() - 0.5) * 0.4));
    });
    // two cool boxes and a stack of crates by the stalls
    goods.push(box(0.7, 0.45, 0.45, -44.2, 0.23, Z + 0.6), box(0.7, 0.45, 0.45, 23.6, 0.23, Z + 0.5));
    for (let k = 0; k < 3; k++) goods.push(box(0.55, 0.32, 0.4, 34.6, 0.16 + k * 0.33, Z + 0.2));
    // goods get a spread of colours through a vertex colour each
    const gc: number[] = [];
    const palette = ["#d7263d", "#f4a259", "#1b998b", "#f1e9da", "#2e294e", "#f9c80e", "#e8e1d2", "#3a86ff"];
    goods.forEach((g, i) => {
      const c = new THREE.Color(palette[i % palette.length]);
      for (let v = 0; v < g.attributes.position.count; v++) gc.push(c.r, c.g, c.b);
    });
    const goodsGeo = merge(goods);
    goodsGeo.setAttribute("color", new THREE.Float32BufferAttribute(gc, 3));
    return { stalls, goodsGeo, tableGeo: merge(tables) };
  }, []);

  const kioskSign = useMemo(() => signTexture([["POS · RECHARGE", "#ffffff"], ["Transfers · Airtime · Data", "#ffe27a"]], "#0f5fb5"), []);
  const suyaSign = useMemo(() => signTexture([["MAI SUYA", "#ffffff"], ["Spot of the street", "#ffd27a"]], "#9b1c1c"), []);
  const mats = useMemo(
    () => ({
      canopy: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }),
      metal: new THREE.MeshStandardMaterial({ color: "#3a3c40", metalness: 0.6, roughness: 0.5 }),
      goods: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }),
      kiosk: new THREE.MeshStandardMaterial({ color: "#1767c4", roughness: 0.6 }),
      white: new THREE.MeshStandardMaterial({ color: "#efece6", roughness: 0.8 }),
      dark: new THREE.MeshStandardMaterial({ color: "#16181b", roughness: 0.7 }),
      kioskSign: new THREE.MeshStandardMaterial({ map: kioskSign, emissive: "#ffffff", emissiveMap: kioskSign, emissiveIntensity: 0.15 }),
      suyaSign: new THREE.MeshStandardMaterial({ map: suyaSign, emissive: "#ffffff", emissiveMap: suyaSign, emissiveIntensity: 0.15 }),
      embers: new THREE.MeshStandardMaterial({ color: "#2a0d05", emissive: "#ff5a14", emissiveIntensity: 1.2 }),
      bulb: new THREE.MeshBasicMaterial({ color: "#fff1cc", toneMapped: false }),
      halo: new THREE.SpriteMaterial({ map: glow, color: "#ffc47a", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      pool: new THREE.MeshBasicMaterial({ map: glow, color: "#ffb766", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      smoke: new THREE.SpriteMaterial({ map: glow, color: "#d9d4cc", transparent: true, opacity: 0.12, depthWrite: false }),
    }),
    [glow, kioskSign, suyaSign],
  );
  const umbrellas = useMemo(() => parts.stalls.map((s) => umbrella(s.a, s.b)), [parts]);
  const smoke = useRef<(THREE.Sprite | null)[]>([]);
  const embersRef = useRef<THREE.Mesh>(null);
  const flat = useMemo(() => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), []);
  const KX = -33, SX = 29; // kiosk, suya grill

  useFrame(({ clock }) => {
    const n = theme.night;
    const t = clock.elapsedTime;
    mats.kioskSign.emissiveIntensity = 0.15 + 1.1 * n;
    mats.suyaSign.emissiveIntensity = 0.15 + 1.1 * n;
    mats.embers.emissiveIntensity = 1.0 + 2.2 * n + Math.sin(t * 7.3) * 0.25 + Math.sin(t * 13.1) * 0.15;
    mats.halo.opacity = 0.75 * n;
    mats.pool.opacity = 0.5 * n;
    smoke.current.forEach((sp, i) => {
      if (!sp) return;
      const k = (t * 0.32 + i / 5) % 1;
      sp.position.set(SX + Math.sin(t * 0.7 + i) * 0.25 + k * 0.6, 1.15 + k * 3.2, Z + 0.1);
      sp.scale.setScalar(0.5 + k * 2.4);
      sp.material.opacity = (1 - k) * 0.16;
    });
  });

  return (
    <group ref={group}>
      {parts.stalls.map((s, i) => (
        <mesh key={i} geometry={umbrellas[i]} material={mats.canopy} position={[s.x, s.y, Z]} rotation={[0, s.rot, 0]} />
      ))}
      <mesh geometry={parts.tableGeo} material={mats.metal} />
      <mesh geometry={parts.goodsGeo} material={mats.goods} />

      {/* the kiosk: a little blue booth with its counter open to the pavement */}
      <group position={[KX, 0, Z + 0.2]}>
        <mesh material={mats.kiosk} position={[0, 1.15, 0.3]}><boxGeometry args={[2.4, 2.3, 1.2]} /></mesh>
        <mesh material={mats.dark} position={[0, 1.35, -0.31]}><boxGeometry args={[2.0, 0.9, 0.04]} /></mesh>
        <mesh material={mats.white} position={[0, 0.88, -0.42]}><boxGeometry args={[2.3, 0.06, 0.32]} /></mesh>
        <mesh material={mats.kiosk} position={[0, 2.4, -0.25]} rotation={[0.25, 0, 0]}><boxGeometry args={[2.7, 0.06, 0.9]} /></mesh>
        <mesh material={mats.kioskSign} position={[0, 2.68, -0.33]}><planeGeometry args={[2.4, 0.6]} /></mesh>
        <mesh material={mats.bulb} position={[0, 2.25, -0.5]}><sphereGeometry args={[0.06, 8, 6]} /></mesh>
        <sprite material={mats.halo} position={[0, 2.2, -0.55]} scale={2.6} />
        <mesh geometry={flat} material={mats.pool} position={[0, 0.06, -1.2]} scale={[5, 1, 3.5]} />
      </group>

      {/* the suya spot: a drum grill with glowing coals, smoke drifting up, its sign on a stand */}
      <group>
        <mesh material={mats.dark} position={[SX, 0.5, Z]}><cylinderGeometry args={[0.45, 0.4, 1.0, 16]} /></mesh>
        <mesh ref={embersRef} material={mats.embers} position={[SX, 1.02, Z]}><boxGeometry args={[1.1, 0.05, 0.7]} /></mesh>
        <mesh material={mats.metal} position={[SX, 1.06, Z]}><boxGeometry args={[1.15, 0.02, 0.75]} /></mesh>
        <mesh material={mats.suyaSign} position={[SX + 1.4, 1.65, Z - 0.1]}><planeGeometry args={[1.9, 0.48]} /></mesh>
        <mesh material={mats.metal} position={[SX + 1.4, 0.7, Z - 0.12]}><boxGeometry args={[0.05, 1.4, 0.05]} /></mesh>
        <mesh material={mats.bulb} position={[SX, 2.1, Z]}><sphereGeometry args={[0.06, 8, 6]} /></mesh>
        <mesh material={mats.metal} position={[SX, 1.62, Z]}><boxGeometry args={[0.03, 1.0, 0.03]} /></mesh>
        <sprite material={mats.halo} position={[SX, 1.2, Z - 0.2]} scale={3.2} />
        <mesh geometry={flat} material={mats.pool} position={[SX, 0.06, Z - 0.6]} scale={[5.5, 1, 4]} />
        {Array.from({ length: 5 }, (_, i) => (
          <sprite key={i} ref={(el) => void (smoke.current[i] = el)} material={mats.smoke.clone()} />
        ))}
      </group>
    </group>
  );
}
