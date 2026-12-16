import { useEffect, useMemo, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import * as THREE from "three";
import { FloorMaterial } from "./FloorMaterial";
import { SCREEN } from "./Workstation";
import { CAVE, CAVE_MOUTH, LAB_DOOR, LEDGE } from "./caveGeo";
import { Warm } from "./WarmGroup";

export { CAVE, CAVE_MOUTH, LAB_DOOR };
import { dustGeometry, dustMaterial } from "./materials";
import { qCount, tier } from "./quality";
import { flipCorners, lightmapped, type RoomLight } from "./bakedAO";
import type { ProbeHandle } from "./Probe";

/** The cavern's bake (tools/blender/room_light.py, ?dumpcave) and its reflection probe, handed down from the server room. */
type Lit = { light: RoomLight | null; probe: ProbeHandle };
/** How bright the cavern's baked light is shown, and how much of the scene's own light the rock keeps for its relief. */
const EXPOSURE = 2.0;
const ROCK_DIRECT = 0.45;
/** Baked and reflecting (when there's a bake). */
const litMat = <T extends THREE.MeshStandardMaterial>({ light, probe }: Lit, m: T, k: number, direct = 0) => (light ? probe.use(lightmapped(m, light, EXPOSURE, direct), k, 0) : m);

/**
 * The end of the server aisle opens into a cavern: the founder's command
 * space cut into the rock. Everything here is placed relative to him (the
 * group sits at the presenter's spot), like the workstation.
 *
 *  - CaveShell: the rock itself, an ellipsoid vault displaced by layered noise
 *    (built once on the CPU), open toward the aisle.
 *  - CaveFloor: polished dark stone in large panels.
 *  - Walkway: a lit steel grate leading from the aisle to his platform.
 *  - Gantry: the steel frame hung from the rock that carries the halo and the
 *    overhead light.
 *  - Towers and Ledge: cabinets either side of the screen wall; stairs up to a
 *    concrete ledge on the right.
 *  - Uplights: warm fixtures at the foot of the rock (their light comes from
 *    the shared rig: see the server branch of Lights.tsx).
 */

// ── built in a worker ────────────────────────────────────────────────────────
type GeoData = { position: Float32Array; normal: Float32Array; color: Float32Array; index: Uint32Array | null };
type CaveData = { rock: GeoData; boulders: GeoData; grain: { data: Uint8Array; size: number } };
let pending: Promise<CaveData> | null = null;
/** Ask the worker for the cavern once; everyone who needs it shares the answer. */
function caveData() {
  return (pending ??= new Promise<CaveData>((resolve) => {
    const w = new Worker(new URL("./caveWorker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e: MessageEvent<CaveData>) => {
      resolve(e.data);
      w.terminate();
    };
    w.postMessage("build");
  }));
}
function toGeometry(d: GeoData) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(d.position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(d.normal, 3));
  g.setAttribute("color", new THREE.BufferAttribute(d.color, 3));
  if (d.index) g.setIndex(new THREE.BufferAttribute(d.index, 1));
  g.computeBoundingSphere();
  return g;
}
/** The rock's detail texture: a flat placeholder until the worker sends the real one. */
const uDetailShared = { value: new THREE.DataTexture(new Uint8Array([128, 128, 255, 160]), 1, 1) as THREE.Texture };
uDetailShared.value.needsUpdate = true;
function useCave() {
  const [d, setD] = useState<{ rock: THREE.BufferGeometry; boulders: THREE.BufferGeometry } | null>(null);
  useEffect(() => {
    let live = true;
    caveData().then((c) => {
      if (!live) return;
      if (!(uDetailShared.value as THREE.DataTexture & { __real?: boolean }).__real) {
        const t = new THREE.DataTexture(c.grain.data, c.grain.size, c.grain.size, THREE.RGBAFormat);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.magFilter = THREE.LinearFilter;
        t.minFilter = THREE.LinearMipmapLinearFilter;
        t.generateMipmaps = true;
        t.anisotropy = 8;
        t.needsUpdate = true;
        (t as THREE.DataTexture & { __real?: boolean }).__real = true;
        uDetailShared.value = t;
      }
      setD({ rock: toGeometry(c.rock), boulders: toGeometry(c.boulders) });
    });
    return () => {
      live = false;
    };
  }, []);
  return d;
}

/**
 * Rock: a standard material with its detail projected in world space from
 * three sides (so it never stretches over the vault's curves), at two scales.
 * The detail darkens the hollows, lifts the crests, and leaves wet streaks
 * that run down the rock and catch the light.
 */
function rockMaterial(side: THREE.Side) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, side });
  const uDetail = uDetailShared;
  m.onBeforeCompile = (s) => {
    s.uniforms.uDetail = uDetail;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos; varying vec3 vWNrm;")
      .replace("#include <fog_vertex>", "#include <fog_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNrm = normalize(mat3(modelMatrix) * objectNormal);");
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform sampler2D uDetail; varying vec3 vWPos; varying vec3 vWNrm;
        vec3 triW(vec3 n) { vec3 b = pow(abs(n), vec3(4.0)); return b / (b.x + b.y + b.z); }
        vec4 tri(vec3 p, vec3 w) {
          return texture2D(uDetail, p.zy) * w.x + texture2D(uDetail, p.xz) * w.y + texture2D(uDetail, p.xy) * w.z;
        }
        // whiteout-blended triplanar normal, in world space
        vec3 triN(vec3 p, vec3 n, vec3 w, float k) {
          vec3 tx = texture2D(uDetail, p.zy).xyz * 2.0 - 1.0;
          vec3 ty = texture2D(uDetail, p.xz).xyz * 2.0 - 1.0;
          vec3 tz = texture2D(uDetail, p.xy).xyz * 2.0 - 1.0;
          tx.xy *= k; ty.xy *= k; tz.xy *= k;
          tx = vec3(tx.xy + n.zy, abs(tx.z) * n.x);
          ty = vec3(ty.xy + n.xz, abs(ty.z) * n.y);
          tz = vec3(tz.xy + n.xy, abs(tz.z) * n.z);
          return normalize(tx.zyx * w.x + ty.xzy * w.y + tz.xyz * w.z);
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec3 rN = normalize(vWNrm) * (gl_FrontFacing ? 1.0 : -1.0);
        vec3 rW = triW(rN);
        float hBig = (tri(vWPos * 0.32, rW).a - 0.25) / 0.75;
        float hFine = (tri(vWPos * 1.35, rW).a - 0.25) / 0.75;
        // hollows darker, crests lighter, a few paler mineral patches
        diffuseColor.rgb *= 0.62 + 0.55 * hBig + 0.35 * (hFine - 0.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.18, 1.12, 1.02), smoothstep(0.62, 0.8, hBig));`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `float roughnessFactor = roughness;
        // wet streaks: long, vertical, where water runs down the rock
        float streak = texture2D(uDetail, vec2(vWPos.x * 0.21 + vWPos.z * 0.17, vWPos.y * 0.035)).a * 1.33 - 0.33;
        roughnessFactor -= 0.55 * smoothstep(0.55, 0.75, streak) * (1.0 - abs(rN.y));`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `{
          vec3 nw = normalize(triN(vWPos * 0.32, rN, rW, 1.0) + triN(vWPos * 1.35, rN, rW, 1.2));
          normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz);
        }`,
      );
  };
  return m;
}

/** The rock vault and the boulders at its foot: shown once the worker has built them and their shaders are ready. */
export function CaveRock({ lit }: { lit: Lit }) {
  const d = useCave();
  const { light } = lit;
  const back = useMemo(() => (light ? lightmapped(rockMaterial(THREE.BackSide), light, EXPOSURE, ROCK_DIRECT) : rockMaterial(THREE.BackSide)), [light]);
  const front = useMemo(() => (light ? lightmapped(rockMaterial(THREE.FrontSide), light, EXPOSURE, ROCK_DIRECT) : rockMaterial(THREE.FrontSide)), [light]);
  // the rock arrives from its worker after the room: it takes its baked UVs itself
  const geo = useMemo(() => {
    if (!d) return null;
    const take = (g: THREE.BufferGeometry, id: string, flip: boolean) => {
      const uv = light?.uv[id];
      if (!uv) return g;
      const n = g.index ? g.toNonIndexed() : g;
      if (uv.length !== n.attributes.position.count * 2) {
        console.warn(`baked light: no matching UVs for "${id}"`);
        return g;
      }
      n.setAttribute("uv1", new THREE.Float32BufferAttribute(flip ? flipCorners(uv.slice(), 2) : uv, 2));
      return n;
    };
    return { rock: take(d.rock, "cave:rock", true), boulders: take(d.boulders, "cave:boulders", false) };
  }, [d, light]);
  if (!d || !geo) return null;
  return (
    <Warm>
      {/* the vault is seen from inside: its faces are turned round for the bake */}
      <mesh geometry={geo.rock} material={back} position={[0, 0, CAVE.cz]} userData={{ bake: "cave:rock", bakeFlip: true, baked: "cave:rock" }} />
      <mesh geometry={geo.boulders} material={front} userData={{ bake: "cave:boulders", baked: "cave:boulders" }} />
    </Warm>
  );
}

// ── boulders and rock formations at the foot of the walls ────────────────────
// ── cables: from the gantry up into the rock, and along the floor ────────────
export function Cables() {
  const geo = useMemo(() => {
    const tubes: THREE.BufferGeometry[] = [];
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const runs: [THREE.Vector3[], number][] = [];
    // bundles hanging from the gantry's sides, sagging, then up into the rock
    for (const s of [-1, 1])
      for (let k = 0; k < 4; k++) {
        const z = GANTRY.z0 + 0.4 + k * 1.2;
        runs.push([[V(s * GANTRY.x, GANTRY.y + 0.05, z), V(s * (GANTRY.x + 1.0), GANTRY.y - 0.55 - k * 0.12, z - 0.3), V(s * (GANTRY.x + 2.3), GANTRY.y + 0.4, z - 0.6), V(s * 5.9, GANTRY.y + 1.6, z - 0.8)], 0.018 + (k % 2) * 0.01]);
      }
    // feeds from the back of the desk, across the floor, to the towers and into the rock behind
    for (const s of [-1, 1])
      for (let k = 0; k < 3; k++) {
        const o = k * 0.06;
        runs.push([[V(s * (1.3 + o), 0.02, -1.6 - o), V(s * (2.2 + o), 0.02, -2.0 - o), V(s * (3.1 + o), 0.02, -1.6), V(s * (4.6 + o), 0.02, -3.4 + k * 0.2), V(s * (5.6 + o), 0.3, -5.2)], 0.022]);
      }
    for (const [pts, rad] of runs) tubes.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, rad, 7));
    return mergeGeometries(tubes)!;
  }, []);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#0c0d0f", roughness: 0.55, metalness: 0.1 }), []);
  return <mesh geometry={geo} material={mat} />;
}

// ── the air: dust in the light, and light falling from the gantry ────────────
export function CaveAir() {
  const dust = useMemo(() => {
    const box = new THREE.Vector3(12, 5, 15);
    const center = new THREE.Vector3(0, 2.5, CAVE.cz);
    return {
      geo: dustGeometry(qCount(1100), box, center, 17),
      mat: dustMaterial({ color: "#ffd9b0", size: 0.05, opacity: 0.35, box, center, wind: new THREE.Vector3(0.01, 0.03, -0.02), turbulence: 0.15, additive: true }),
    };
  }, []);
  const shafts = useMemo(() => {
    const zl = GANTRY.z1 - GANTRY.z0;
    const g = [-1, 1].map((s) => new THREE.CylinderGeometry(0.12, 0.75, GANTRY.y - 0.1, 24, 1, true).scale(1, 1, zl / 1.4).translate(s * GANTRY.x, (GANTRY.y - 0.1) / 2, (GANTRY.z0 + GANTRY.z1) / 2));
    return mergeGeometries(g)!;
  }, []);
  const shaftMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
        uniforms: { uColor: { value: new THREE.Color(0.7, 0.8, 1.0) }, uOpacity: { value: 0.05 } },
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
            float a = uOpacity * pow(vFace, 2.5) * smoothstep(0.0, 0.5, vY) * vY;
            gl_FragColor = vec4(uColor * a, 1.0);
          }`,
      }),
    [],
  );
  useFrame(({ clock }) => {
    dust.mat.uniforms.uTime.value = clock.elapsedTime;
  });
  return (
    <group>
      <points geometry={dust.geo} material={dust.mat} frustumCulled={false} />
      <mesh geometry={shafts} material={shaftMat} renderOrder={2} />
    </group>
  );
}

// ── the floor ────────────────────────────────────────────────────────────────
function stoneTexture() {
  const S = 1024;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const x = c.getContext("2d")!;
  const r = (() => {
    let s = 41;
    return () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  })();
  const N = 4;
  const cell = S / N;
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const v = 30 + r() * 14;
      x.fillStyle = `rgb(${v},${v + 1},${v + 4})`;
      x.fillRect(i * cell, j * cell, cell, cell);
      // a faint mottle in each slab
      for (let k = 0; k < 70; k++) {
        const g = x.createRadialGradient(i * cell + r() * cell, j * cell + r() * cell, 0, i * cell + r() * cell, j * cell + r() * cell, 20 + r() * 60);
        g.addColorStop(0, `rgba(${r() > 0.5 ? "255,255,255" : "0,0,0"},0.05)`);
        g.addColorStop(1, "rgba(0,0,0,0)");
        x.fillStyle = g;
        x.fillRect(i * cell, j * cell, cell, cell);
      }
    }
  // seams
  x.fillStyle = "#050607";
  for (let i = 0; i <= N; i++) {
    x.fillRect(i * cell - 2, 0, 4, S);
    x.fillRect(0, i * cell - 2, S, 4);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export function CaveFloor({ lit }: { lit: Lit }) {
  const len = CAVE_MOUTH - (CAVE.cz - CAVE.rz);
  const map = useMemo(() => {
    const t = stoneTexture();
    t.repeat.set(16 / 4.8, len / 4.8);
    return t;
  }, [len]);
  // wet patches: where water has pooled the stone turns glassy and reflects the screens
  const wet = useMemo(() => {
    const S = 512;
    const c = document.createElement("canvas");
    c.width = c.height = S;
    const x = c.getContext("2d")!;
    x.fillStyle = "#b8b8b8";
    x.fillRect(0, 0, S, S);
    let s = 23;
    const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i < 26; i++) {
      const px = r() * S, py = r() * S, rad = 30 + r() * 110;
      const g = x.createRadialGradient(px, py, 0, px, py, rad);
      g.addColorStop(0, "#161616");
      g.addColorStop(0.6, "#2a2a2a");
      g.addColorStop(1, "rgba(184,184,184,0)");
      x.fillStyle = g;
      x.save();
      x.translate(px, py);
      x.scale(1, 0.35 + r() * 0.6);
      x.translate(-px, -py);
      x.fillRect(px - rad, py - rad, rad * 2, rad * 2);
      x.restore();
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(16 / 8, len / 8);
    return t;
  }, [len]);
  // with the bake: lit by it, its wet patches reflecting the cavern (one probe, every device)
  const baked = useMemo(() => litMat(lit, new THREE.MeshStandardMaterial({ map, color: "#a8aeb8", roughnessMap: wet, roughness: 0.75, metalness: 0.3 }), 1.2), [lit, map, wet]);
  if (lit.light)
    return (
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.003, CAVE_MOUTH - len / 2]} material={baked} userData={{ bake: "cave:floor" }}>
        <planeGeometry args={[16, len]} />
      </mesh>
    );
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.003, CAVE_MOUTH - len / 2]} userData={{ bake: "cave:floor" }}>
      <planeGeometry args={[16, len]} />
      {tier === "high" ? (
        <FloorMaterial map={map} color="#a8aeb8" mirror={0.5} />
      ) : (
        <meshStandardMaterial map={map} color="#a8aeb8" roughnessMap={wet} roughness={0.9} metalness={0.3} envMapIntensity={1.4} />
      )}
    </mesh>
  );
}

// ── the lab door the stairs lead up to ───────────────────────────────────────
function signTexture() {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 192;
  const x = c.getContext("2d")!;
  x.fillStyle = "#06090d";
  x.fillRect(0, 0, c.width, c.height);
  x.strokeStyle = "#5aa2ff";
  x.lineWidth = 4;
  x.strokeRect(8, 8, c.width - 16, c.height - 16);
  x.textBaseline = "middle";
  x.fillStyle = "#e9f1ff";
  x.font = `700 84px "Inter", system-ui, sans-serif`;
  x.fillText("R&D LAB", 56, 82);
  x.fillStyle = "#5aa2ff";
  x.font = `600 34px ui-monospace, Menlo, Consolas, monospace`;
  x.fillText("LEVEL 02  ·  AUTHORISED ONLY", 60, 150);
  x.fillStyle = "#5fe0a3";
  x.beginPath();
  x.arc(940, 96, 20, 0, Math.PI * 2);
  x.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * A blast door in a concrete portal cut into the rock, at the far end of the
 * ledge: the stairs climb to it, so the ledge is the way into the lab.
 * Built facing the clearing (-x), at LAB_DOOR.
 */
export function LabDoor({ lit }: { lit: Lit }) {
  const geo = useMemo(() => {
    const W = 1.5; // opening
    const H = 2.4;
    const concrete: THREE.BufferGeometry[] = [
      // the poured wall the portal sits in, reaching back into the rock
      new THREE.BoxGeometry(0.5, 3.6, 3.4).translate(0.3, 1.8, 0),
      // jambs and a deep lintel stepping forward from it
      new THREE.BoxGeometry(0.34, H + 0.3, 0.32).translate(-0.05, (H + 0.3) / 2, -(W / 2 + 0.16)),
      new THREE.BoxGeometry(0.34, H + 0.3, 0.32).translate(-0.05, (H + 0.3) / 2, W / 2 + 0.16),
      new THREE.BoxGeometry(0.34, 0.42, W + 0.64).translate(-0.05, H + 0.21, 0),
    ];
    const steel: THREE.BufferGeometry[] = [];
    // two door leaves, with heavy horizontal ribs
    for (const s of [-1, 1]) {
      steel.push(new THREE.BoxGeometry(0.08, H, W / 2 - 0.01).translate(0.02, H / 2, s * (W / 4 + 0.005)));
      for (let k = 0; k < 6; k++) steel.push(new THREE.BoxGeometry(0.03, 0.06, W / 2 - 0.12).translate(-0.03, 0.3 + k * 0.38, s * (W / 4 + 0.005)));
    }
    // the access panel beside the door, and the threshold plate
    steel.push(new THREE.BoxGeometry(0.05, 0.3, 0.2).translate(-0.24, 1.25, -(W / 2 + 0.5)));
    steel.push(new THREE.BoxGeometry(0.5, 0.02, W + 0.2).translate(-0.25, 0.01, 0));
    const lit = [
      // the frame of light round the opening, the seam between the leaves
      new THREE.BoxGeometry(0.01, H, 0.02).translate(-0.04, H / 2, -W / 2 - 0.005),
      new THREE.BoxGeometry(0.01, H, 0.02).translate(-0.04, H / 2, W / 2 + 0.005),
      new THREE.BoxGeometry(0.01, 0.02, W).translate(-0.04, H, 0),
      new THREE.BoxGeometry(0.01, H - 0.1, 0.006).translate(-0.025, H / 2, 0),
      // the panel's lit keypad
      new THREE.BoxGeometry(0.01, 0.14, 0.12).translate(-0.27, 1.27, -(W / 2 + 0.5)),
    ];
    const sign = new THREE.PlaneGeometry(1.2, 0.225).rotateY(-Math.PI / 2).translate(-0.23, H + 0.21, 0);
    // a pool of light on the ledge in front of the door
    const pool = new THREE.PlaneGeometry(1.4, 2.0).rotateX(-Math.PI / 2).translate(-0.8, 0.006, 0);
    return { concrete: mergeGeometries(concrete)!, steel: mergeGeometries(steel)!, lit: mergeGeometries(lit)!, sign, pool };
  }, []);
  const m = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const x = c.getContext("2d")!;
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "#fff");
    g.addColorStop(1, "#000");
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
    return {
      concrete: litMat(lit, new THREE.MeshStandardMaterial({ map: concreteTexture(), color: "#7d8085", roughness: 0.85 }), 0.3),
      steel: litMat(lit, new THREE.MeshStandardMaterial({ color: "#2b3038", metalness: 0.9, roughness: 0.35 }), 0.9),
      lit: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 1.2, 2.8), toneMapped: false }),
      sign: new THREE.MeshBasicMaterial({ map: signTexture(), toneMapped: false, color: new THREE.Color(1.2, 1.2, 1.25) }),
      pool: new THREE.MeshBasicMaterial({ alphaMap: new THREE.CanvasTexture(c), color: new THREE.Color(0.25, 0.6, 1.4), transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false }),
    };
  }, [lit]);
  return (
    <group position={[LAB_DOOR.x, LAB_DOOR.y, LAB_DOOR.z]}>
      <mesh geometry={geo.concrete} material={m.concrete} userData={{ bake: "cave:labConcrete" }} />
      <mesh geometry={geo.steel} material={m.steel} userData={{ bake: "cave:labSteel" }} />
      <mesh geometry={geo.lit} material={m.lit} userData={{ emit: 20 }} />
      <mesh geometry={geo.sign} material={m.sign} userData={{ emit: 4 }} />
      {!lit.light && <mesh geometry={geo.pool} material={m.pool} renderOrder={1} />}
    </group>
  );
}

// ── the walkway ──────────────────────────────────────────────────────────────
function grateTexture() {
  const W = 128;
  const H = 512;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const x = c.getContext("2d")!;
  x.fillStyle = "#fff";
  x.fillRect(0, 0, W, H);
  // long slots, two columns: alpha black = holes
  x.fillStyle = "#000";
  for (let j = 0; j < 32; j++) {
    x.fillRect(10, 6 + j * 16, 48, 9);
    x.fillRect(70, 6 + j * 16, 48, 9);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** The lit grate from the mouth of the cave to the front of his platform. */
export function Walkway({ to, lit }: { to: number; lit: Lit }) {
  const W = 1.3;
  const z0 = CAVE_MOUTH + 0.6;
  const z1 = to;
  const len = z0 - z1;
  const zc = (z0 + z1) / 2;
  const geo = useMemo(() => {
    const rails: THREE.BufferGeometry[] = [];
    const leds: THREE.BufferGeometry[] = [];
    const marks: THREE.BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      rails.push(new THREE.BoxGeometry(0.07, 0.05, len).translate(s * (W / 2 + 0.035), 0.025, zc));
      leds.push(new THREE.BoxGeometry(0.012, 0.006, len - 0.1).translate(s * (W / 2 + 0.01), 0.052, zc));
      for (let z = z1 + 0.4; z < z0 - 0.2; z += 0.7) marks.push(new THREE.BoxGeometry(0.03, 0.008, 0.08).translate(s * (W / 2 + 0.05), 0.052, z));
    }
    // cross members under the grate, seen through the slots
    for (let z = z1 + 0.25; z < z0; z += 0.5) rails.push(new THREE.BoxGeometry(W, 0.02, 0.04).translate(0, 0.012, z));
    return {
      rails: mergeGeometries(rails)!,
      leds: mergeGeometries(leds)!,
      marks: mergeGeometries(marks)!,
      grate: new THREE.PlaneGeometry(W, len).rotateX(-Math.PI / 2).translate(0, 0.04, zc),
      pit: new THREE.PlaneGeometry(W, len).rotateX(-Math.PI / 2).translate(0, 0.006, zc),
    };
  }, [len, zc, z0, z1]);
  const m = useMemo(() => {
    const g = grateTexture();
    g.repeat.set(4, len / 0.5);
    // the pit glows faintly from lights under the grate, brighter down the centre
    const pc = document.createElement("canvas");
    pc.width = 256;
    pc.height = 4;
    const px = pc.getContext("2d")!;
    const lg = px.createLinearGradient(0, 0, 256, 0);
    lg.addColorStop(0, "#020308");
    lg.addColorStop(0.5, "#1d4a9a");
    lg.addColorStop(1, "#020308");
    px.fillStyle = lg;
    px.fillRect(0, 0, 256, 4);
    const pit = new THREE.CanvasTexture(pc);
    pit.colorSpace = THREE.SRGBColorSpace;
    return {
      grate: new THREE.MeshStandardMaterial({ color: "#3a3f47", metalness: 0.9, roughness: 0.4, alphaMap: g, alphaTest: 0.5 }),
      pit: new THREE.MeshBasicMaterial({ map: pit, toneMapped: false }),
      rails: litMat(lit, new THREE.MeshStandardMaterial({ color: "#1a1d22", metalness: 0.85, roughness: 0.35 }), 0.9),
      leds: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.9, 2.6), toneMapped: false }),
      marks: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.9, 0.25), toneMapped: false }),
    };
  }, [len, lit]);
  return (
    <group>
      <mesh geometry={geo.pit} material={m.pit} userData={{ emit: 6, emitColor: [0.45, 0.7, 1] }} />
      <mesh geometry={geo.rails} material={m.rails} userData={{ bake: "cave:rails" }} />
      {/* the grate is mostly holes: it lets the pit's light through in the bake */}
      <mesh geometry={geo.grate} material={m.grate} userData={{ noOcclude: true }} />
      <mesh geometry={geo.leds} material={m.leds} userData={{ emit: 20 }} />
      <mesh geometry={geo.marks} material={m.marks} userData={{ emit: 10 }} />
    </group>
  );
}

// ── the gantry overhead ──────────────────────────────────────────────────────
export const GANTRY = { y: 3.5, x: 3.2, z0: -2.8, z1: 2.4 };

export function Gantry({ lit }: { lit: Lit }) {
  const geo = useMemo(() => {
    const { y, x, z0, z1 } = GANTRY;
    const steel: THREE.BufferGeometry[] = [];
    const lit: THREE.BufferGeometry[] = [];
    const b = 0.14;
    const zc = (z0 + z1) / 2;
    const zl = z1 - z0;
    // the frame: two long beams, three cross beams, each with a lit strip underneath
    for (const s of [-1, 1]) {
      steel.push(new THREE.BoxGeometry(b, b, zl + b).translate(s * x, y, zc));
      lit.push(new THREE.BoxGeometry(0.03, 0.006, zl - 0.2).translate(s * x, y - b / 2 - 0.004, zc));
    }
    for (const z of [z0, zc, z1]) {
      steel.push(new THREE.BoxGeometry(2 * x, b, b).translate(0, y, z));
      lit.push(new THREE.BoxGeometry(2 * x - 0.2, 0.006, 0.03).translate(0, y - b / 2 - 0.004, z));
    }
    // diagonal bracing on top, so it reads as a truss
    for (const s of [-1, 1])
      for (let k = 0; k < 6; k++) {
        const za = z0 + (zl * k) / 6;
        const g = new THREE.BoxGeometry(0.025, 0.025, Math.hypot(zl / 6, 0.22)).rotateX(Math.atan2(0.22, zl / 6) * (k % 2 ? 1 : -1)).translate(s * x, y + b / 2 + 0.11, za + zl / 12);
        steel.push(g);
      }
    for (const s of [-1, 1]) steel.push(new THREE.BoxGeometry(b * 0.7, 0.02, zl).translate(s * x, y + b / 2 + 0.22, zc));
    // cables up into the rock at each corner
    for (const sx of [-1, 1])
      for (const z of [z0, z1]) steel.push(new THREE.CylinderGeometry(0.01, 0.01, 3.2, 6).translate(sx * (x - 0.1), y + 1.6, z));
    // drop rods down to the halo's ring (see Dais in Command.tsx)
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      steel.push(new THREE.CylinderGeometry(0.012, 0.012, y - 3.17, 8).translate(Math.cos(a) * 1.62, (y + 3.17) / 2, 0.6 + Math.sin(a) * 1.62));
    }
    return { steel: mergeGeometries(steel)!, lit: mergeGeometries(lit)! };
  }, []);
  const m = useMemo(
    () => ({
      steel: litMat(lit, new THREE.MeshStandardMaterial({ color: "#20242b", metalness: 0.85, roughness: 0.35 }), 0.9),
      lit: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 2.1, 2.6), toneMapped: false }),
    }),
    [lit],
  );
  return (
    <group>
      <mesh geometry={geo.steel} material={m.steel} userData={{ bake: "cave:gantry" }} />
      <mesh geometry={geo.lit} material={m.lit} userData={{ emit: 22 }} />
    </group>
  );
}

// ── cabinets either side of the screen wall ──────────────────────────────────
function towerFace() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 512;
  const x = c.getContext("2d")!;
  x.fillStyle = "#000";
  x.fillRect(0, 0, 128, 512);
  // a column of drive bays with status lights, a vertical light bar
  for (let j = 0; j < 22; j++) {
    const y = 20 + j * 21;
    x.fillStyle = "#0f141b";
    x.fillRect(14, y, 80, 15);
    x.fillStyle = j % 7 === 3 ? "#ff5a4a" : j % 3 ? "#4fa3ff" : "#5fe0a3";
    x.fillRect(84, y + 5, 5, 5);
  }
  x.fillStyle = "#6fb4ff";
  x.fillRect(106, 20, 6, 470);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function Towers({ lit }: { lit: Lit }) {
  const geo = useMemo(() => {
    const body: THREE.BufferGeometry[] = [];
    const face: THREE.BufferGeometry[] = [];
    for (const a of [-1.5, 1.5]) {
      const r = 3.15;
      const px = Math.sin(Math.PI + a) * r;
      const pz = Math.cos(Math.PI + a) * r + SCREEN.cz;
      body.push(new THREE.BoxGeometry(0.5, 1.9, 0.6).translate(0, 0.95, 0).rotateY(a).translate(px, 0, pz));
      face.push(new THREE.PlaneGeometry(0.42, 1.76).translate(0, 0.96, 0.302).rotateY(a).translate(px, 0, pz));
    }
    return { body: mergeGeometries(body)!, face: mergeGeometries(face)! };
  }, []);
  const m = useMemo(
    () => ({
      body: litMat(lit, new THREE.MeshStandardMaterial({ color: "#0a0b0d", metalness: 0.6, roughness: 0.25 }), 0.9),
      face: new THREE.MeshBasicMaterial({ map: towerFace(), toneMapped: false, color: new THREE.Color(1.3, 1.3, 1.3) }),
    }),
    [lit],
  );
  return (
    <group>
      <mesh geometry={geo.body} material={m.body} userData={{ bake: "cave:towers" }} />
      <mesh geometry={geo.face} material={m.face} userData={{ emit: 2 }} />
    </group>
  );
}

// ── stairs up to a concrete ledge on the right ───────────────────────────────
function concreteTexture() {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const x = c.getContext("2d")!;
  x.fillStyle = "#4b4c4e";
  x.fillRect(0, 0, S, S);
  let s = 7;
  const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 1600; i++) {
    const v = 60 + r() * 30;
    x.fillStyle = `rgba(${v},${v},${v + 2},0.25)`;
    x.fillRect(r() * S, r() * S, 1 + r() * 3, 1 + r() * 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return t;
}

export function Ledge({ lit }: { lit: Lit }) {
  const L = LEDGE;
  const geo = useMemo(() => {
    const slab: THREE.BufferGeometry[] = [new THREE.BoxGeometry(L.x1 - L.x0, L.h, L.z1 - L.z0).translate((L.x0 + L.x1) / 2, L.h / 2, (L.z0 + L.z1) / 2)];
    const lit: THREE.BufferGeometry[] = [];
    const steel: THREE.BufferGeometry[] = [];
    // stairs: down from the ledge toward the visitor, along its front
    const steps = 8;
    const run = 0.32;
    const sw = 1.2;
    for (let i = 0; i < steps; i++) {
      const top = L.h * (1 - i / steps);
      const z = L.z1 + run * (i + 0.5);
      slab.push(new THREE.BoxGeometry(sw, top, run).translate(L.x0 + sw / 2, top / 2, z));
      lit.push(new THREE.BoxGeometry(sw - 0.1, 0.006, 0.012).translate(L.x0 + sw / 2, top - 0.02, z + run / 2 + 0.002));
    }
    // a lit reveal along the ledge's face and recessed light slots in it
    lit.push(new THREE.BoxGeometry(0.006, 0.01, L.z1 - L.z0 - 0.2).translate(L.x0 - 0.003, L.h - 0.06, (L.z0 + L.z1) / 2));
    for (let k = 0; k < 5; k++) lit.push(new THREE.BoxGeometry(0.006, 0.7, 0.05).translate(L.x0 - 0.003, 0.55, L.z0 + 0.9 + k * 1.3));
    // a glass balustrade on steel posts along the edge
    for (let z = L.z0 + 0.3; z <= L.z1; z += 1.2) steel.push(new THREE.BoxGeometry(0.04, 1.0, 0.04).translate(L.x0 + 0.06, L.h + 0.5, z));
    steel.push(new THREE.BoxGeometry(0.05, 0.04, L.z1 - L.z0).translate(L.x0 + 0.06, L.h + 1.0, (L.z0 + L.z1) / 2));
    const glass = new THREE.PlaneGeometry(L.z1 - L.z0, 0.95).rotateY(Math.PI / 2).translate(L.x0 + 0.06, L.h + 0.5, (L.z0 + L.z1) / 2);
    return { slab: mergeGeometries(slab)!, lit: mergeGeometries(lit)!, steel: mergeGeometries(steel)!, glass };
  }, []);
  const m = useMemo(
    () => ({
      slab: litMat(lit, new THREE.MeshStandardMaterial({ map: concreteTexture(), color: "#8a8d92", roughness: 0.8, metalness: 0.05 }), 0.3),
      lit: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 1.2, 2.6), toneMapped: false }),
      steel: litMat(lit, new THREE.MeshStandardMaterial({ color: "#2a2e35", metalness: 0.9, roughness: 0.3 }), 0.9),
      glass: new THREE.MeshStandardMaterial({ color: "#9fb8d6", metalness: 0.2, roughness: 0.05, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }),
    }),
    [lit],
  );
  return (
    <group>
      <mesh geometry={geo.slab} material={m.slab} userData={{ bake: "cave:ledge" }} />
      <mesh geometry={geo.lit} material={m.lit} userData={{ emit: 20 }} />
      <mesh geometry={geo.steel} material={m.steel} userData={{ bake: "cave:ledgeSteel" }} />
      <mesh geometry={geo.glass} material={m.glass} renderOrder={1} />
    </group>
  );
}

/** Where the warm uplights stand (relative to the presenter); Lights.tsx puts real light at the first two. */
export const UPLIGHTS: [number, number, number][] = [
  [-5.3, 0.35, -1.2],
  [4.2, 0.35, -8.2],
  [-4.6, 0.35, -7.4],
  [-5.9, 0.35, 3.0],
];

/** The fixtures themselves: small floor cans with a hot lens, and a soft pool of light on the floor. */
export function Uplights({ lit }: { lit: Lit }) {
  const geo = useMemo(() => {
    const cans: THREE.BufferGeometry[] = [];
    const lens: THREE.BufferGeometry[] = [];
    const pools: THREE.BufferGeometry[] = [];
    for (const [x, , z] of UPLIGHTS) {
      cans.push(new THREE.CylinderGeometry(0.09, 0.11, 0.12, 16).translate(x, 0.06, z));
      lens.push(new THREE.CircleGeometry(0.075, 16).rotateX(-Math.PI / 2).translate(x, 0.122, z));
      pools.push(new THREE.PlaneGeometry(2.2, 2.2).rotateX(-Math.PI / 2).translate(x, 0.008, z));
    }
    return { cans: mergeGeometries(cans)!, lens: mergeGeometries(lens)!, pools: mergeGeometries(pools)! };
  }, []);
  const m = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const x = c.getContext("2d")!;
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "#fff");
    g.addColorStop(0.3, "#555");
    g.addColorStop(1, "#000");
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
    return {
      cans: new THREE.MeshStandardMaterial({ color: "#16181c", metalness: 0.8, roughness: 0.4 }),
      lens: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.2, 1.2), toneMapped: false }),
      pools: new THREE.MeshBasicMaterial({ alphaMap: new THREE.CanvasTexture(c), color: new THREE.Color(1.0, 0.62, 0.3), transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }),
    };
  }, []);
  return (
    <group>
      <mesh geometry={geo.cans} material={m.cans} />
      {/* a small, very bright lens: the light that grazes up the rock */}
      <mesh geometry={geo.lens} material={m.lens} userData={{ emit: 8000 }} />
      {!lit.light && <mesh geometry={geo.pools} material={m.pools} renderOrder={1} />}
    </group>
  );
}

/** The whole cavern end, placed at the presenter's spot. */
export function CaveEnd({ platformFront, light, probe }: { platformFront: number; light: RoomLight | null; probe: ProbeHandle }) {
  const lit = useMemo(() => ({ light, probe }), [light, probe]);
  return (
    <group>
      <CaveRock lit={lit} />
      <CaveFloor lit={lit} />
      <Cables />
      <LabDoor lit={lit} />
      <CaveAir />
      <Walkway to={platformFront} lit={lit} />
      <Gantry lit={lit} />
      <Towers lit={lit} />
      <Ledge lit={lit} />
      <Uplights lit={lit} />
    </group>
  );
}
