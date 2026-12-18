import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { prefetched } from "./prefetch";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { useFrame, useThree } from "@react-three/fiber";
import { FloorMaterial } from "./FloorMaterial";
import * as THREE from "three";
import { presenter } from "./content";
import { B, coinFlip, GATE, PASSAGE, presenterHand, SERVER, type FlipState } from "./timeline";
import { Passage } from "./Passage";
import { ServerDetails } from "./Details";
import { prog, smoothstep, story } from "./store";
import { dustGeometry, dustMaterial } from "./materials";
import { tileTexture } from "./textures";
import { TosCoin } from "./Coin";
import { Q } from "./quality";
import { Workstation } from "./Workstation";
import { CommandWall, DAIS, DAIS_FRONT, Dais, DeskProps, Podium } from "./Command";
import { CAVE_MOUTH, CaveEnd } from "./Cave";
import { holo, HoloLightning } from "./Hologram";
import { dumpRoomLight, lightmapped, useApplyRoomAO, useRoomLight, type RoomLight } from "./bakedAO";
import { ProbeCapture, useProbe, type ProbeHandle } from "./Probe";
import { activeScene } from "./timeline";

/** ?dumpserver / ?dumpcave: hand the aisle or the cavern to Blender for its light bake (tools/blender/room_light.py), unbaked. */
const DUMP = typeof window !== "undefined" && location.search.includes("dumpserver");
const DUMP_CAVE = typeof window !== "undefined" && location.search.includes("dumpcave");
/** The cavern's surfaces are baked on their own atlas ("cave:" ids). */
const isCave = (id: string) => id.startsWith("cave:");
/** How bright the aisle's baked light is shown (1 = as Blender traced it). */
const EXPOSURE = 1.3;
/** The aisle's reflection probe: mid-aisle at eye height, projected onto the aisle between the rack faces. */
const APROBE = {
  at: [0, 1.7, -11] as THREE.Vector3Tuple,
  min: [-1.18, 0, -25.4] as THREE.Vector3Tuple,
  max: [1.18, 3.2, 5.5] as THREE.Vector3Tuple,
};
/** The cavern's probe: over the walkway in front of the founder, projected onto the vault's box (world space). */
const CPROBE = {
  at: [0, 1.9, SERVER.presenterZ + 2.2] as THREE.Vector3Tuple,
  min: [-7.2, 0, SERVER.presenterZ - 10.5] as THREE.Vector3Tuple,
  max: [7.2, 6.2, SERVER.presenterZ + 5.9] as THREE.Vector3Tuple,
};
const inCave = (cam: THREE.Camera) => activeScene(story.t) === "server" && cam.position.z < SERVER.presenterZ + 6.5;
const inAisle = (cam: THREE.Camera) => activeScene(story.t) === "server" && cam.position.z < 3 && cam.position.z > -23;

/**
 * Server room: an aisle of racks with blinking status lights, ending in a
 * clearing where the founder waits, then flips the coin.
 */

const RACK = { w: 0.7, h: 2.3, d: 0.75, step: 0.74 };
const ROW_X = 1.55;
const PZ = SERVER.presenterZ;
/** How long the hologram takes to fill itself in (seconds). */
const HOLO_IN = 2.4;

type Slot = { pos: THREE.Vector3; rotY: number };

function rackSlots(): Slot[] {
  const slots: Slot[] = [];
  for (let z = 0; z > -SERVER.aisle; z -= RACK.step) {
    slots.push({ pos: new THREE.Vector3(-ROW_X, RACK.h / 2, z), rotY: Math.PI / 2 });
    slots.push({ pos: new THREE.Vector3(ROW_X, RACK.h / 2, z), rotY: -Math.PI / 2 });
  }
  // (no racks behind the presenter: the aisle opens into the cavern, see Cave.tsx)
  return slots;
}

/**
 * A rack's front, as a lit surface: the perforated black steel door, the 1U units behind it,
 * a paper label and the handle take the room's (baked) light and reflections; the status LEDs
 * and the light bar glow on their own.
 */
const RACK_PATTERN = /* glsl */ `
  uniform float uTime;
  varying vec3 vRackW;
  float rackHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void rackPattern(vec2 p, out vec3 albedo, out vec3 glow) {
    float seed = floor(vRackW.x * 2.0) * 7.0 + floor(vRackW.z * 1.3) * 3.0;
    float units = 22.0;
    float u = floor(p.y * units);
    vec2 cell = vec2(fract(p.x), fract(p.y * units));
    float kind = rackHash(vec2(u, seed));
    vec3 inner = vec3(0.05, 0.055, 0.065) + kind * 0.03;
    inner *= smoothstep(0.0, 0.06, cell.y) * smoothstep(1.0, 0.94, cell.y) * 0.6 + 0.4;
    vec2 lp = vec2(fract(p.x * 14.0), cell.y);
    float ledCol = floor(p.x * 14.0);
    float on = step(0.6, rackHash(vec2(ledCol, u + seed)));
    float blink = step(0.5, fract(uTime * (0.4 + rackHash(vec2(u, ledCol + seed)) * 3.0) + rackHash(vec2(seed, u))));
    float ledDot = smoothstep(0.26, 0.04, length(lp - vec2(0.5, 0.5)));
    float pick = rackHash(vec2(ledCol * 3.0, u));
    vec3 ledC = pick < 0.6 ? vec3(0.25, 0.6, 1.0) : pick < 0.85 ? vec3(0.3, 1.0, 0.5) : vec3(1.0, 0.6, 0.15);
    vec3 led = ledC * ledDot * on * blink * 3.2 * step(p.x, 0.32) * step(0.08, p.x);
    // the perforated door (hex holes ~11 mm), averaged out at a distance
    vec2 g = vec2(p.x * 0.66, p.y * 2.24) / 0.011;
    vec2 rr = vec2(1.0, 1.7320508);
    vec2 hh = rr * 0.5;
    vec2 ga = mod(g, rr) - hh;
    vec2 gb = mod(g - hh, rr) - hh;
    float d = length(dot(ga, ga) < dot(gb, gb) ? ga : gb);
    float aa = fwidth(d);
    float hole = 1.0 - smoothstep(0.3 - aa, 0.3 + aa, d);
    hole = mix(hole, 0.3, clamp(fwidth(g.x) * 1.6 - 0.4, 0.0, 1.0));
    vec3 steel = vec3(0.16, 0.17, 0.19);
    albedo = mix(steel, inner, hole);
    glow = led * mix(0.5, 1.0, hole);
    float fr = step(p.x, 0.04) + step(0.96, p.x) + step(p.y, 0.018) + step(0.982, p.y);
    if (fr > 0.0) albedo = vec3(0.11, 0.115, 0.13);
    float handle = step(0.86, p.x) * step(p.x, 0.9) * step(0.42, p.y) * step(p.y, 0.6);
    albedo = mix(albedo, vec3(0.62, 0.65, 0.7), handle);
    float label = step(0.12, p.x) * step(p.x, 0.5) * step(0.935, p.y) * step(p.y, 0.962);
    float text = step(0.5, rackHash(floor(vec2(p.x * 60.0, seed)))) * step(0.943, p.y) * step(p.y, 0.954);
    albedo = mix(albedo, vec3(0.8, 0.82, 0.84) - text * 0.6, label);
    float bar = step(0.56, p.x) * step(p.x, 0.9) * step(0.942, p.y) * step(p.y, 0.952);
    glow += bar * vec3(0.2, 0.55, 1.4) * (0.75 + 0.25 * sin(uTime * 1.3 + seed));
  }
`;

function rackFaceMaterial(time: { value: number }) {
  const m = new THREE.MeshStandardMaterial({ color: "#ffffff", metalness: 0.55, roughness: 0.42 });
  m.defines = { ...(m.defines ?? {}), USE_UV: "" };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vRackW;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvRackW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\n" + RACK_PATTERN)
      .replace("#include <color_fragment>", "#include <color_fragment>\nvec3 rackAlbedo; vec3 rackGlow; rackPattern(vUv, rackAlbedo, rackGlow); diffuseColor.rgb *= rackAlbedo;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += rackGlow;");
  };
  m.customProgramCacheKey = () => "tos-rack-face";
  return m;
}

function Racks({ light, probe }: { light: RoomLight | null; probe: ProbeHandle }) {
  const slots = useMemo(rackSlots, []);
  const time = useMemo(() => ({ value: 0 }), []);
  // one geometry for every rack body and one for every face: each rack has its own place in the bake
  const geo = useMemo(() => {
    const o = new THREE.Object3D();
    const bodies: THREE.BufferGeometry[] = [];
    const faces: THREE.BufferGeometry[] = [];
    slots.forEach((sl) => {
      o.position.copy(sl.pos);
      o.rotation.set(0, sl.rotY, 0);
      o.updateMatrix();
      bodies.push(new THREE.BoxGeometry(RACK.w, RACK.h, RACK.d).applyMatrix4(o.matrix));
      // the face sits on the side that looks into the aisle (+z after rotation)
      o.translateZ(RACK.d / 2 + 0.002);
      o.updateMatrix();
      faces.push(new THREE.PlaneGeometry(RACK.w - 0.04, RACK.h - 0.06).applyMatrix4(o.matrix));
    });
    return { body: mergeGeometries(bodies)!, face: mergeGeometries(faces)! };
  }, [slots]);
  const mats = useMemo(() => {
    const R = <T extends THREE.MeshStandardMaterial>(m: T, k: number) => (light ? probe.use(lightmapped(m, light, EXPOSURE), k, 0) : m);
    return {
      body: R(new THREE.MeshStandardMaterial({ color: "#232830", metalness: 0.6, roughness: 0.45 }), 0.6),
      face: R(rackFaceMaterial(time), 0.7),
    };
  }, [light, probe, time]);
  useFrame(({ clock }) => {
    time.value = clock.elapsedTime;
  });
  return (
    <>
      <mesh geometry={geo.body} material={mats.body} userData={{ bake: "rackBody" }} />
      <mesh geometry={geo.face} material={mats.face} userData={{ bake: "rackFace" }} />
    </>
  );
}

function Cables() {
  const curves = useMemo(() => {
    const out: THREE.TubeGeometry[] = [];
    let s = 11;
    const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i < 26; i++) {
      const side = i % 2 ? 1 : -1;
      const z0 = -r() * SERVER.aisle;
      const z1 = z0 - 1.5 - r() * 3;
      const a = new THREE.Vector3(side * (0.6 + r() * 0.6), 3.05, z0);
      const b = new THREE.Vector3(-side * (0.6 + r() * 0.6), 3.05, z1);
      const mid = a.clone().lerp(b, 0.5);
      mid.y -= 0.25 + r() * 0.6;
      out.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([a, mid, b]), 24, 0.012 + r() * 0.012, 6));
    }
    return out;
  }, []);
  return (
    <>
      {curves.map((g, i) => (
        <mesh key={i} geometry={g}>
          <meshStandardMaterial color={i % 5 === 0 ? "#2b5bd7" : "#111317"} roughness={0.6} />
        </mesh>
      ))}
    </>
  );
}

// ── aisle detail: cable runs, troughs, kick lights, floor tiles, light shafts ──
type Box = [number, number, number, number, number, number];
const boxGeo = (list: Box[]) =>
  mergeGeometries(list.map(([x0, x1, y0, y1, z0, z1]) => new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)))!;

function gradientTexture(stops: [number, string][], w = 4, h = 256) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const x = c.getContext("2d")!;
  const g = x.createLinearGradient(0, 0, 0, h);
  stops.forEach(([o, col]) => g.addColorStop(o, col));
  x.fillStyle = g;
  x.fillRect(0, 0, w, h);
  const t = new THREE.CanvasTexture(c);
  return t;
}

/** A perforated raised-floor tile: a steel plate full of round holes, lit faintly from below. */
function perfTileTexture() {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const x = c.getContext("2d")!;
  x.fillStyle = "#5d6470";
  x.fillRect(0, 0, S, S);
  x.fillStyle = "#0a0d12";
  for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) {
    x.beginPath();
    x.arc(12 + i * 15.5, 12 + j * 15.5, 4.2, 0, Math.PI * 2);
    x.fill();
  }
  x.strokeStyle = "#2b3038";
  x.lineWidth = 6;
  x.strokeRect(3, 3, S - 6, S - 6);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function AisleDetail({ light, probe }: { light: RoomLight | null; probe: ProbeHandle }) {
  const geo = useMemo(() => {
    const z0 = 0.3;
    const z1 = -SERVER.aisle + 0.2;
    const len = z0 - z1;
    const zc = (z0 + z1) / 2;
    const steel: Box[] = [];
    const black: THREE.BufferGeometry[] = [];
    const blue: THREE.BufferGeometry[] = [];
    const yellow: THREE.BufferGeometry[] = [];
    const kick: Box[] = [];
    const ends: Box[] = [];
    let s = 5;
    const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    for (const side of [-1, 1]) {
      const x = side * ROW_X;
      // ladder tray over the row: two rails, rungs
      steel.push([x - 0.24, x - 0.21, 2.6, 2.66, z1, z0], [x + 0.21, x + 0.24, 2.6, 2.66, z1, z0]);
      for (let z = z0; z > z1; z -= 0.3) steel.push([x - 0.21, x + 0.21, 2.6, 2.615, z - 0.015, z + 0.015]);
      // the trough on top of the racks
      steel.push([x - 0.3, x + 0.3, RACK.h, RACK.h + 0.05, z1, z0]);
      // cables laid in the tray: a bundle of runs in three colours
      for (let k = 0; k < 9; k++) {
        const ox = x - 0.17 + (k % 5) * 0.085;
        const oy = 2.64 + Math.floor(k / 5) * 0.035;
        const rad = k % 3 === 0 ? 0.017 : 0.012;
        const g = new THREE.CylinderGeometry(rad, rad, len, 8).rotateX(Math.PI / 2).translate(ox, oy, zc);
        (k % 4 === 0 ? yellow : k % 4 === 1 ? blue : black).push(g);
      }
      // drops from the tray into each rack top
      for (let z = 0; z > -SERVER.aisle; z -= RACK.step) {
        const dz = z - 0.12 + r() * 0.24;
        for (let k = 0; k < 2; k++) {
          const dx = x + (k ? 0.08 : -0.05) + r() * 0.04;
          const g = new THREE.CylinderGeometry(0.01, 0.01, 2.6 - RACK.h - 0.04, 6).translate(dx, (2.6 + RACK.h + 0.04) / 2, dz);
          (k ? blue : r() > 0.7 ? yellow : black).push(g);
        }
      }
      // a lit kick strip along the foot of the row, facing the aisle
      const fx = side * (ROW_X - RACK.d / 2 - 0.004);
      kick.push([Math.min(fx, fx - side * 0.012), Math.max(fx, fx - side * 0.012), 0.035, 0.05, z1, z0]);
      // end panels closing each row
      ends.push([x - RACK.d / 2 - 0.03, x + RACK.d / 2 + 0.03, 0, RACK.h + 0.06, z0, z0 + 0.06]);
    }
    // perforated tiles down the middle of the aisle, every third tile
    const tiles: THREE.BufferGeometry[] = [];
    for (let z = -0.9; z > -SERVER.aisle + 1; z -= 1.8) tiles.push(new THREE.PlaneGeometry(0.6, 0.6).rotateX(-Math.PI / 2).translate(0, 0.004, z));
    // soft light falling from each ceiling strip: two crossed sheets
    const shafts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 9; i++) {
      const z = -i * 3;
      shafts.push(new THREE.PlaneGeometry(0.75, 2.9).translate(0, 1.6, z));
      shafts.push(new THREE.PlaneGeometry(1.9, 2.9).rotateY(Math.PI / 2).translate(0, 1.6, z));
    }
    // the floor wash next to each kick strip
    const wash: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) wash.push(new THREE.PlaneGeometry(0.5, len).rotateX(-Math.PI / 2).rotateY(side > 0 ? Math.PI : 0).translate(side * (ROW_X - RACK.d / 2 - 0.25), 0.007, zc)); // bright edge against the racks
    return {
      steel: boxGeo(steel),
      black: mergeGeometries(black)!,
      blue: mergeGeometries(blue)!,
      yellow: mergeGeometries(yellow)!,
      kick: boxGeo(kick),
      ends: boxGeo(ends),
      tiles: mergeGeometries(tiles)!,
      shafts: mergeGeometries(shafts)!,
      wash: mergeGeometries(wash)!,
    };
  }, []);
  const m = useMemo(() => {
    const perf = perfTileTexture();
    const shaft = gradientTexture([[0, "rgba(255,255,255,0.9)"], [0.25, "rgba(255,255,255,0.35)"], [1, "rgba(255,255,255,0)"]]);
    // the wash fades from the strip out into the aisle
    const washC = document.createElement("canvas");
    washC.width = 256;
    washC.height = 4;
    const wx = washC.getContext("2d")!;
    const lg = wx.createLinearGradient(0, 0, 256, 0);
    // alphaMap reads brightness, not alpha: paint white → black
    lg.addColorStop(0, "#ffffff");
    lg.addColorStop(0.35, "#5a5a5a");
    lg.addColorStop(1, "#000000");
    wx.fillStyle = lg;
    wx.fillRect(0, 0, 256, 4);
    const washT = new THREE.CanvasTexture(washC);
    const R = <T extends THREE.MeshStandardMaterial>(mat: T, k: number) => (light ? probe.use(lightmapped(mat, light, EXPOSURE), k, 0) : mat);
    return {
      steel: R(new THREE.MeshStandardMaterial({ color: "#2a2f37", metalness: 0.85, roughness: 0.38 }), 0.8),
      black: new THREE.MeshStandardMaterial({ color: "#0d0f12", roughness: 0.55 }),
      blue: new THREE.MeshStandardMaterial({ color: "#1e4fb8", roughness: 0.45 }),
      yellow: new THREE.MeshStandardMaterial({ color: "#d9a92c", roughness: 0.5 }),
      kick: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 0.95, 2.6), toneMapped: false }),
      ends: R(new THREE.MeshStandardMaterial({ color: "#16191e", metalness: 0.7, roughness: 0.35 }), 0.8),
      tiles: R(new THREE.MeshStandardMaterial({ map: perf, metalness: 0.6, roughness: 0.35, emissive: new THREE.Color("#3f8cff"), emissiveMap: perf, emissiveIntensity: 0.0 }), 0.8),
      // a trace of light in the haze under each strip (the bake does the real lighting)
      shafts: new THREE.MeshBasicMaterial({ map: shaft, color: new THREE.Color(0.55, 0.65, 0.85), transparent: true, opacity: light ? 0.05 : 0.11, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      wash: new THREE.MeshBasicMaterial({ alphaMap: washT, color: new THREE.Color(0.25, 0.6, 1.4), transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }),
    };
  }, [light, probe]);
  return (
    <group>
      <mesh geometry={geo.steel} material={m.steel} userData={{ bake: "trays" }} />
      <mesh geometry={geo.black} material={m.black} />
      <mesh geometry={geo.blue} material={m.blue} />
      <mesh geometry={geo.yellow} material={m.yellow} />
      <mesh geometry={geo.kick} material={m.kick} userData={{ emit: 30 }} />
      <mesh geometry={geo.ends} material={m.ends} userData={{ bake: "rowEnds" }} />
      <mesh geometry={geo.tiles} material={m.tiles} userData={{ bake: "perfTiles" }} />
      {/* painted light on the floor, only until the bake is there */}
      {!light && <mesh geometry={geo.wash} material={m.wash} renderOrder={1} />}
      <mesh geometry={geo.shafts} material={m.shafts} renderOrder={2} />
    </group>
  );
}

/** The clearing: a halo of light over the presenter, a dark plinth ring, and the workstation behind. */
function Clearing() {
  const m = useMemo(
    () => ({
      halo: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 2.0, 2.8), toneMapped: false }),
      housing: new THREE.MeshStandardMaterial({ color: "#0c0e11", metalness: 0.7, roughness: 0.4 }),
    }),
    [],
  );
  return (
    <group position={[0, 0, PZ]}>
      <mesh position={[0, 3.12, 0.6]} rotation={[Math.PI / 2, 0, 0]} material={m.housing}>
        <torusGeometry args={[1.25, 0.05, 10, 96]} />
      </mesh>
      <mesh position={[0, 3.075, 0.6]} rotation={[Math.PI / 2, 0, 0]} material={m.halo} userData={{ emit: 25 }}>
        <torusGeometry args={[1.25, 0.018, 8, 96]} />
      </mesh>
      <Workstation />
      <CommandWall />
      <DeskProps />
      <Dais />
    </group>
  );
}

/** Stand-in for the founder until the background-removed video is supplied. */
function PlaceholderFigure({ armUp }: { armUp: React.MutableRefObject<number> }) {
  const body = useRef<THREE.Group>(null);
  const arm = useRef<THREE.Group>(null);
  const suit = "#14161b";
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (body.current) body.current.scale.y = 1 + Math.sin(t * 1.4) * 0.006;
    if (arm.current) arm.current.rotation.x = -armUp.current * 1.9;
  });
  return (
    <group ref={body}>
      {[-0.1, 0.1].map((x) => (
        <mesh key={x} position={[x, 0.46, 0]}>
          <cylinderGeometry args={[0.085, 0.075, 0.9, 16]} />
          <meshStandardMaterial color={suit} roughness={0.7} />
        </mesh>
      ))}
      {[-0.1, 0.1].map((x) => (
        <mesh key={`s${x}`} position={[x, 0.03, 0.05]}>
          <boxGeometry args={[0.11, 0.06, 0.28]} />
          <meshStandardMaterial color="#060607" roughness={0.3} />
        </mesh>
      ))}
      <mesh position={[0, 1.22, 0]}>
        <cylinderGeometry args={[0.25, 0.19, 0.66, 24]} />
        <meshStandardMaterial color={suit} roughness={0.65} />
      </mesh>
      <mesh position={[0, 1.4, 0.2]} rotation={[0.25, 0, 0]}>
        <planeGeometry args={[0.12, 0.24]} />
        <meshStandardMaterial color="#e9e7e2" side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 1.58, 0]}>
        <cylinderGeometry args={[0.05, 0.055, 0.1, 12]} />
        <meshStandardMaterial color="#3a2a22" />
      </mesh>
      <mesh position={[0, 1.71, 0.01]} scale={[0.9, 1.1, 0.95]}>
        <sphereGeometry args={[0.11, 24, 18]} />
        <meshStandardMaterial color="#3a2a22" roughness={0.6} />
      </mesh>
      {/* left arm */}
      <mesh position={[-0.3, 1.18, 0]} rotation={[0, 0, 0.08]}>
        <capsuleGeometry args={[0.06, 0.55, 4, 12]} />
        <meshStandardMaterial color={suit} roughness={0.65} />
      </mesh>
      {/* right arm pivots at the shoulder for the flip */}
      <group ref={arm} position={[0.3, 1.48, 0]}>
        <mesh position={[0, -0.3, 0]} rotation={[0, 0, -0.08]}>
          <capsuleGeometry args={[0.06, 0.55, 4, 12]} />
          <meshStandardMaterial color={suit} roughness={0.65} />
        </mesh>
      </group>
    </group>
  );
}

type PresenterTrack = { fps: number; frames: number; width: number; height: number; bottom: number; hand: [number, number][] };

/**
 * The founder: a background-removed video (top half colour, bottom half alpha
 * matte, no sound) standing in the clearing. The video frames him from the hips
 * up, so he stands behind a console that hides the edge. His left palm was
 * tracked frame by frame; the coin follows it until the toss.
 */
function PresenterVideo({ src, track, visible }: { src: string; track: string; visible: boolean }) {
  const [data, setData] = useState<PresenterTrack | null>(null);
  useEffect(() => {
    let live = true;
    fetch(track)
      .then((r) => r.json())
      .then((d: PresenterTrack) => live && setData(d))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [track]);
  const video = useMemo(() => {
    const v = document.createElement("video");
    // played from the copy the loader already downloaded (see prefetch.ts)
    v.src = prefetched(src);
    v.loop = true;
    v.muted = true;
    v.defaultMuted = true;
    v.playsInline = true;
    v.preload = "auto";
    v.crossOrigin = "anonymous";
    v.setAttribute("muted", "");
    v.setAttribute("playsinline", "");
    return v;
  }, [src]);
  // only plays while the server room is on screen
  useEffect(() => {
    if (visible) video.play().catch(() => {});
    else video.pause();
  }, [video, visible]);
  useEffect(() => () => {
    video.pause();
    video.removeAttribute("src");
    video.load();
  }, [video]);
  const mat = useMemo(() => {
    const tex = new THREE.VideoTexture(video);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    // A hologram: blue, scanned, flickering, glowing at its edges. It writes no depth and
    // drops empty pixels outright, so nothing behind it is cut out in a rectangle (which
    // showed as a dark box round him), and it fades into the dark with the room's fog.
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: true,
      toneMapped: false,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), map: { value: tex }, uTime: { value: 0 }, uReveal: { value: 0 }, uTexel: { value: new THREE.Vector2(1 / 540, 1 / 1728) } },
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
        uniform sampler2D map; uniform float uTime; uniform float uReveal; uniform vec2 uTexel;
        #include <fog_pars_fragment>
        varying vec2 vUv;
        float hash(float n) { return fract(sin(n) * 43758.5453); }
        float matte(vec2 uv) { return texture2D(map, vec2(uv.x, uv.y * 0.5)).r; }
        void main() {
          vec2 uv = vUv;
          // now and then a thin band of the image slips sideways
          float tick = floor(uTime * 14.0);
          float row = floor(uv.y * 48.0);
          float glitch = step(0.965, hash(tick * 1.7 + row * 13.1)) * step(0.6, hash(tick * 0.31));
          uv.x += (hash(tick + row) - 0.5) * 0.035 * glitch;

          float a = smoothstep(0.08, 0.92, matte(uv));
          if (a < 0.01) discard;
          // materialising: drawn in from the floor up behind a bright, ragged scan line
          float front = uReveal * 1.25 - 0.12 + (hash(floor(vUv.x * 70.0) + tick * 3.1) - 0.5) * 0.04;
          if (vUv.y > front) discard;
          float scanFront = smoothstep(0.06, 0.0, front - vUv.y) * (1.0 - step(0.999, uReveal));
          vec3 src = texture2D(map, vec2(uv.x, 0.5 + uv.y * 0.5)).rgb;
          float lum = dot(src, vec3(0.299, 0.587, 0.114));

          // the outline: where the matte falls away within a few pixels
          vec2 d = uTexel * 5.0;
          float around = min(min(matte(uv + vec2(d.x, 0.0)), matte(uv - vec2(d.x, 0.0))), min(matte(uv + vec2(0.0, d.y)), matte(uv - vec2(0.0, d.y))));
          float edge = clamp(a - smoothstep(0.08, 0.92, around), 0.0, 1.0);

          // blue light: his own tones (so his face still reads), pushed into a cold ramp
          vec3 deep = vec3(0.02, 0.16, 0.45);
          vec3 mid = vec3(0.25, 0.62, 1.15);
          vec3 hot = vec3(0.85, 0.97, 1.25);
          vec3 col = mix(deep, mid, smoothstep(0.0, 0.45, lum));
          col = mix(col, hot, smoothstep(0.45, 0.95, lum));
          col = mix(col, src * vec3(0.7, 0.88, 1.15), 0.22);

          // fine scanlines drifting down, a brighter band sweeping up through him
          float scan = 0.78 + 0.22 * sin(vUv.y * 900.0 + uTime * 9.0);
          col *= scan;
          float sweep = smoothstep(0.035, 0.0, abs(fract(vUv.y * 0.6 - uTime * 0.22) - 0.5));
          col += vec3(0.35, 0.7, 1.4) * sweep * 0.55;
          // the rim of light round his outline
          col += vec3(0.45, 0.85, 1.8) * edge * 1.6;
          col += vec3(0.6, 1.0, 2.2) * scanFront * 2.0;

          // flicker, with the odd dip like an unstable projection
          float flick = 0.93 + 0.07 * sin(uTime * 41.0) * sin(uTime * 17.0);
          flick *= 1.0 - 0.35 * step(0.985, hash(floor(uTime * 20.0)));
          float alpha = a * (0.86 - 0.12 * (1.0 - scan)) * flick + edge * 0.4;
          gl_FragColor = vec4(col * flick, clamp(alpha, 0.0, 1.0));
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
  }, [video]);

  // the coin rests in his left palm: follow the tracked frame the video is showing
  useFrame(({ clock }) => {
    mat.uniforms.uTime.value = clock.elapsedTime;
    // he appears once the visitor reaches the end of the aisle: on arrival the hologram fills
    // itself in from the floor up over a couple of seconds (on a clock, not the scroll), and it
    // plays again if they walk back down the aisle and return
    const now = clock.elapsedTime;
    if (story.t > GATE - 0.6) {
      if (holo.start < 0) holo.start = now;
    } else if (story.t < GATE - 1.0) holo.start = -1;
    holo.reveal = holo.start < 0 ? 0 : Math.min(1, (now - holo.start) / HOLO_IN);
    mat.uniforms.uReveal.value = holo.reveal;
    if (!data || !visible) return;
    const f = Math.floor(video.currentTime * data.fps) % data.frames;
    const h = data.hand[f];
    if (h) presenterHand.set(h[0], h[1] + DAIS.h, PZ + 0.08);
  });

  if (!data) return null;
  return (
    // he stands on the platform, drawn after the room's glows so he sits in front of them
    <group>
      <mesh position={[0, DAIS.h + data.bottom + data.height / 2, 0]} material={mat} renderOrder={5} userData={{ noOcclude: true }}>
        <planeGeometry args={[data.width, data.height]} />
      </mesh>
      <HoloLightning visible={visible} />
    </group>
  );
}


export function ServerRoom({ visible }: { visible: boolean }) {
  return (
    <Suspense fallback={null}>
      <ServerRoomInner visible={visible} />
    </Suspense>
  );
}

function ServerRoomInner({ visible }: { visible: boolean }) {
  const light = DUMP ? null : useRoomLight("server", "aisle");
  const probe = useProbe(APROBE.at, APROBE.min, APROBE.max, 256);
  const caveLight = DUMP_CAVE ? null : useRoomLight("server", "cave");
  const caveProbe = useProbe(CPROBE.at, CPROBE.min, CPROBE.max, 256);
  const tile = useMemo(() => {
    const t = tileTexture();
    t.repeat.set(2, 24);
    return t;
  }, []);
  const coin = useRef<THREE.Group>(null);
  const armUp = useRef(0);
  const haze = useMemo(() => {
    const box = new THREE.Vector3(8, 4, 40);
    const center = new THREE.Vector3(0, 2, -16);
    return { geo: dustGeometry(1400, box, center, 9), mat: dustMaterial({ color: "#8fb6ff", size: 0.07, opacity: 0.45, box, center, wind: new THREE.Vector3(0.02, 0.05, 0.04), turbulence: 0.2, additive: true }) };
  }, []);

  const { scene } = useThree();
  const flip = useMemo<FlipState>(() => ({ pos: new THREE.Vector3(), rotX: 0, rotY: 0, scale: 0.09, dark: 0 }), []);
  const room = useRef<THREE.Group>(null);
  useApplyRoomAO(room, light ?? { uv: {} });
  useApplyRoomAO(room, caveLight ?? { uv: {} });
  useEffect(() => {
    const w = window as unknown as { __dumpServer: () => unknown; __dumpCave: () => unknown };
    if (DUMP) w.__dumpServer = () => room.current && dumpRoomLight(room.current, (id) => !isCave(id));
    if (DUMP_CAVE) w.__dumpCave = () => room.current && dumpRoomLight(room.current, isCave);
  }, []);
  // the aisle's own surfaces: lit by the bake, reflecting the aisle
  const shell = useMemo(() => {
    const R = <T extends THREE.MeshStandardMaterial>(m: T, k: number) => (light ? probe.use(lightmapped(m, light, EXPOSURE), k, 0) : m);
    return {
      floor: R(new THREE.MeshStandardMaterial({ map: tile, color: "#8a94a3", roughness: 0.2, metalness: 0.35 }), 1.0),
      ceiling: R(new THREE.MeshStandardMaterial({ color: "#07090c", side: THREE.DoubleSide }), 0.2),
      tray: R(new THREE.MeshStandardMaterial({ color: "#1a1e24", metalness: 0.8, roughness: 0.4 }), 0.6),
    };
  }, [light, probe, tile]);
  const baseBg = useMemo(() => new THREE.Color("#0a0f17"), []);
  const vaultBg = useMemo(() => new THREE.Color("#040607"), []);

  useFrame(({ clock }) => {
    haze.mat.uniforms.uTime.value = clock.elapsedTime;
    const t = story.t;
    // arm comes up just before the release, then settles
    armUp.current = smoothstep(GATE - 0.05, GATE + 0.15, t) * (1 - smoothstep(GATE + 0.4, GATE + 1.0, t) * 0.6);
    const c = coin.current;
    if (c) {
      // with the founder's video the coin waits in his palm; the stand-in only shows it once thrown
      c.visible = presenter.src ? holo.reveal > 0.85 || t > GATE : t > GATE + 0.1;
      coinFlip(t, flip);
      c.position.copy(flip.pos);
      c.rotation.set(flip.rotX, flip.rotY, 0);
      c.scale.setScalar(flip.scale);
    }
    haze.mat.uniforms.uOpacity.value = 0.45 * (1 - flip.dark);
    // the room falls away into the coin scene's darkness, leaving only the coin
    if (visible) {
      const d = flip.dark;
      if (scene.background instanceof THREE.Color) scene.background.lerpColors(baseBg, vaultBg, d);
      if (scene.fog instanceof THREE.Fog) {
        scene.fog.color.lerpColors(baseBg, vaultBg, d);
        scene.fog.near = THREE.MathUtils.lerp(10, 1.35, d);
        scene.fog.far = THREE.MathUtils.lerp(55, 2.2, d);
      }
      if (room.current) room.current.visible = d < 0.995;
    }
  });

  return (
    <group visible={visible}>
      <group ref={room}>
      {/* lighting comes from the shared rig (Lights.tsx) */}

      {/* floor */}
      {/* (it ends at the cavern, which has its own stone floor) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, (6 + PZ + CAVE_MOUTH - 0.3) / 2]} material={light ? shell.floor : undefined} userData={{ bake: "floor" }}>
        <planeGeometry args={[12, 6 - (PZ + CAVE_MOUTH - 0.3)]} />
        {!light && <FloorMaterial map={tile} color="#8a94a3" />}
      </mesh>
      {/* ceiling + light strip */}
      {/* the ceiling stops where the aisle opens into the cavern */}
      <mesh position={[0, 3.2, (6 + PZ + CAVE_MOUTH - 1) / 2]} rotation={[Math.PI / 2, 0, 0]} material={shell.ceiling} userData={{ bake: "ceiling" }}>
        <planeGeometry args={[12, 6 - (PZ + CAVE_MOUTH - 1)]} />
      </mesh>
      {Array.from({ length: 9 }, (_, i) => (
        <mesh key={i} position={[0, 3.15, -i * 3]} userData={{ emit: 14 }}>
          <boxGeometry args={[0.6, 0.03, 2.2]} />
          <meshBasicMaterial color={[3.2, 3.6, 4.6]} />
        </mesh>
      ))}
      {/* cable trays */}
      {[-1.0, 1.0].map((x) => (
        <mesh key={x} position={[x, 3.0, -12]} material={shell.tray} userData={{ bake: `ceilTray${x}` }}>
          <boxGeometry args={[0.35, 0.06, 26]} />
        </mesh>
      ))}

      <group position={[0, 0, PASSAGE.doorZ + PASSAGE.len]}>
        <Passage open={() => smoothstep(B.serverStart + 0.02, B.serverStart + 0.35, story.t)} />
      </group>
      <ProbeCapture probe={probe} center={APROBE.at} when={inAisle} />
      <ProbeCapture probe={caveProbe} center={CPROBE.at} when={inCave} />
      <Racks light={light} probe={probe} />
      <ServerDetails />
      <Cables />
      <AisleDetail light={light} probe={probe} />

      {/* the clearing (its dais, wall and console: see Clearing and Command.tsx) */}
      <group position={[0, 0, PZ]}>
        {presenter.src ? (
          <>
            <PresenterVideo src={presenter.src} track={presenter.track} visible={visible} />
            <Podium />
          </>
        ) : (
          <PlaceholderFigure armUp={armUp} />
        )}
      </group>
      <Clearing />
      <group position={[0, 0, PZ]}>
        <CaveEnd platformFront={DAIS_FRONT + 0.06} light={caveLight} probe={caveProbe} />
      </group>

      </group>
      <TosCoin ref={coin} scale={0.09} visible={false} glass={visible && Q.glass} />

      <points geometry={haze.geo} material={haze.mat} frustumCulled={false} />
    </group>
  );
}
