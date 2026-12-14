import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { Environment, useGLTF, useTexture } from "@react-three/drei";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import * as THREE from "three";
import { B } from "./timeline";
import { prog, smoothstep, story, viewer } from "./store";
import { dustGeometry, dustMaterial } from "./materials";
import { puffTexture } from "./textures";
import { REVEAL, withReveal, worldBox } from "./reveal";
import { intro, INTRO, introTime, ip } from "./intro";
import { Grass } from "./Grass";
import { Q, qCount } from "./quality";
import { GuardModel, Soldier } from "./Guard";
import { Lobby } from "./Lobby";
import { Gallery } from "./Gallery";
import { ExteriorDetails } from "./Details";

/**
 * The site, as one continuous space: the brutalist lab on its landscaped plot
 * (road, walkway, garden, guards), the glass entrance with sliding doors, and
 * behind them the lobby and the gallery wing. Opens with the outline-draw →
 * fill → ground-ripple → swoop intro.
 */

const T = (id: string, kind: "diff" | "nor" | "rough", res: "1k" | "2k" = "1k") => `/assets/textures/${id}_${kind}_${res}.webp`;
const MODEL = (id: string) => `/assets/models/${id}.glb`;
const HDRI = `/assets/hdri/kloofendal_48d_partly_cloudy_puresky_${Q.hdri}.hdr`;
const SUN = new THREE.Vector3(-0.55, 0.75, 0.6).normalize();
const RES = Q.texRes as "1k" | "2k";


// ── the building (after the reference photo) ─────────────────────────────────
// [x0, x1, y0, y1, z0, z1, kind]  c concrete · l liftable concrete · g glass · m dark metal
type Kind = "c" | "l" | "g" | "m";
type Box = [number, number, number, number, number, number, Kind];

function mullions(x0: number, x1: number, step: number): Box[] {
  const out: Box[] = [];
  for (let x = x0; x <= x1 + 0.01; x += step) if (Math.abs(x) > 2.8) out.push([x - 0.07, x + 0.07, 0, 12.6, 1.72, 2.08, "m"]);
  return out;
}

const BUILDING: Box[] = [
  // ground floor: glass storefront with the entrance in the middle
  [-36.5, -2.4, 0, 12.6, 1.8, 2.0, "g"],
  [2.4, 17.5, 0, 12.6, 1.8, 2.0, "g"],
  [-2.4, 2.4, 4.8, 12.6, 1.8, 2.0, "g"],
  [-2.7, -2.25, 0, 4.85, 1.65, 2.15, "m"],
  [2.25, 2.7, 0, 4.85, 1.65, 2.15, "m"],
  [-2.7, 2.7, 4.45, 4.85, 1.6, 2.2, "m"],
  ...mullions(-34, 16, 4),
  // ground-floor shell around the lobby
  [17.5, 18, 0, 13, -14.5, 2, "c"],
  [-36.5, 18, 0, 13, -15, -14.5, "c"],
  // pillars
  [-3.5, -1.5, 0, 15, 6, 9, "c"],
  [1.5, 4, 0, 15, 6, 9, "c"],
  [7.5, 9, 0, 15, 5, 8, "c"],
  [-34.5, -32.5, 0, 14, 4, 8, "c"],
  [-24.5, -22.5, 0, 14, 4, 8, "c"],
  [-14.5, -12.5, 0, 14, 4, 8, "c"],
  // lower-left terrace
  [-38.5, -6.5, 13, 16, -12, 12, "l"],
  [-36.5, -10.5, 16, 19, -10, 8, "g"],
  [-38.5, -8.5, 19, 20.5, -12, 9.5, "l"],
  [-38.5, -6.5, 16, 17.2, 11.6, 12, "c"],
  // lower-right cantilever with glazing
  [-4.5, 19.5, 14, 17, -10, 11, "l"],
  [-2.5, 17.5, 17, 19.5, -8, 9, "g"],
  [-4.5, 20.5, 19.5, 21, -10, 10.5, "l"],
  [-4.5, 19.5, 17, 18.2, 10.6, 11, "c"],
  // main mass
  [-36.5, -2.5, 13, 40, -14, 5, "c"],
  // the big mid-level cantilever and its supports
  [-10.5, 27.5, 26, 29.5, -10, 13, "l"],
  [1.5, 5.5, 17.5, 26, 4, 8, "c"],
  [9.5, 11.5, 21, 26, 2, 6, "c"],
  // vertical fins
  [-2.5, -1.3, 29.5, 50, -6, 4, "l"],
  [-0.1, 1.1, 29.5, 48, -6, 4, "l"],
  [2.3, 3.5, 29.5, 49, -6, 4, "l"],
  [4.7, 5.9, 29.5, 46, -6, 4, "l"],
  [-2.5, 11.5, 29.5, 46, -8, -5, "c"],
  [-2.5, 6.5, 44, 46.5, -6, 4, "g"],
  // upper-right block with overhang
  [7.5, 15.5, 38, 49, -5, 5, "l"],
  [7.5, 16.5, 37, 38, -5, 6, "l"],
  // upper-left block projecting forward
  [-30.5, -2.5, 38, 50, -8, 8, "l"],
  [-30.5, -2.5, 50, 51, 7.6, 8, "c"],
  // chimney
  [-27.5, -22.5, 50, 58, -4, 1, "c"],
  // gallery wing (hollow shell; the gallery is built inside it)
  [-114, -38.5, 0, 9.5, 5.5, 6, "c"],
  [-114, -38.5, 9.5, 12.5, 5.6, 5.9, "g"],
  [-114, -38.5, 12.5, 24, 5.5, 6, "c"],
  [-114, -38.5, 0, 24, -18.5, -18, "c"],
  [-114.5, -114, 0, 24, -18.5, 6, "c"],
  [-114.5, -38.5, 24, 24.6, -18.5, 6, "c"],
  [-114, -38.5, 0, 0.4, 6, 9, "c"],
  // the joint between lobby and wing, around the passage
  [-38.5, -36.5, 0, 13, -0.5, 6, "c"],
  [-38.5, -36.5, 0, 13, -18.5, -11.5, "c"],
  [-38.5, -36.5, 7.5, 13, -11.5, -0.5, "c"],
];

/** All box outlines in one draw call, drawn on from the ground up. */
function useOutlines(boxes: { c: THREE.Vector3; geo: THREE.BufferGeometry }[]) {
  return useMemo(() => {
    const pos: number[] = [];
    const order: number[] = [];
    boxes.forEach((b, i) => {
      const e = new THREE.EdgesGeometry(b.geo);
      const p = e.attributes.position as THREE.BufferAttribute;
      p.applyMatrix4(new THREE.Matrix4().makeTranslation(b.c.x, b.c.y, b.c.z));
      const jitter = ((i * 0.618) % 1) * 0.18;
      for (let k = 0; k < p.count; k += 2) {
        const y = (p.getY(k) + p.getY(k + 1)) / 2;
        const o = Math.min(1, y / 60) * 0.78 + jitter;
        for (const j of [k, k + 1]) {
          pos.push(p.getX(j), p.getY(j), p.getZ(j));
          order.push(o);
        }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("aOrder", new THREE.Float32BufferAttribute(order, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uDraw: { value: 0 }, uOpacity: { value: 0 } },
      vertexShader: `attribute float aOrder; varying float vO; void main(){ vO = aOrder; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform float uDraw; uniform float uOpacity; varying float vO;
        void main(){
          if (vO > uDraw) discard;
          float head = smoothstep(0.08, 0.0, uDraw - vO);
          gl_FragColor = vec4(vec3(1.0 + head * 3.0), uOpacity * (0.55 + head * 0.45));
        }`,
    });
    return { geo: g, mat };
  }, [boxes]);
}

function Building() {
  const tex = useTiled("concrete_wall_008", RES);
  const concrete = useMemo(
    () => withReveal(new THREE.MeshStandardMaterial({ ...tex, color: "#d8d2c8", roughness: 1, normalScale: new THREE.Vector2(0.8, 0.8) }), "building"),
    [tex],
  );
  const glass = useMemo(() => withReveal(new THREE.MeshPhysicalMaterial({ color: "#2a3438", metalness: 0.1, roughness: 0.04, clearcoat: 1, transparent: true, opacity: 0.42, envMapIntensity: 1.4 }), "building"), []);
  const metal = useMemo(() => withReveal(new THREE.MeshStandardMaterial({ color: "#1d1f22", metalness: 0.8, roughness: 0.35 }), "building"), []);

  const boxes = useMemo(
    () =>
      BUILDING.map(([x0, x1, y0, y1, z0, z1, k], i) => {
        const c = new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
        const geo = worldBox(x1 - x0, y1 - y0, z1 - z0, 4, c, k === "c" || k === "l" ? 0.07 : 0);
        return { c, geo, k, seed: (i * 0.618) % 1 };
      }),
    [],
  );
  const outlines = useOutlines(boxes);
  // everything that never moves is merged into one mesh per material: a few draw calls instead of dozens
  const merged = useMemo(() => {
    const by: Record<"c" | "g" | "m", THREE.BufferGeometry[]> = { c: [], g: [], m: [] };
    boxes.forEach((b) => {
      if (b.k === "l") return;
      const g = b.geo.clone();
      g.translate(b.c.x, b.c.y, b.c.z);
      by[b.k].push(g.index ? g.toNonIndexed() : g);
    });
    return (Object.keys(by) as ("c" | "g" | "m")[]).map((k) => ({ k, geo: mergeGeometries(by[k]) ?? new THREE.BufferGeometry() }));
  }, [boxes]);
  const groups = useRef<(THREE.Group | null)[]>([]);
  const lift = useRef(boxes.map(() => ({ y: 0, v: 0, r: 0, rv: 0 })));
  const hovered = useRef(-1);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 1 / 30);
    const s = introTime();
    outlines.mat.uniforms.uDraw.value = s < 0 ? 0 : ip(INTRO.frame + 0.2, INTRO.fill + 0.2) * 1.02;
    outlines.mat.uniforms.uOpacity.value = s < 0 ? 0 : 1 - ip(INTRO.ground, INTRO.swoop + 0.3);
    const liftBeat = s === Infinity || s < 0 ? 0 : Math.sin(Math.PI * Math.min(1, Math.max(0, (s - INTRO.lift) / (INTRO.ui + 1.0 - INTRO.lift))));
    boxes.forEach((b, i) => {
      if (b.k !== "l") return;
      const g = groups.current[i];
      if (!g) return;
      const L = lift.current[i];
      const target = liftBeat * (0.8 + b.seed * 2.2) + (hovered.current === i ? 1.2 : 0);
      const rTarget = liftBeat * (b.seed - 0.5) * 0.12 + (hovered.current === i ? 0.03 : 0);
      L.v += ((target - L.y) * 60 - L.v * 9) * dt;
      L.y += L.v * dt;
      L.rv += ((rTarget - L.r) * 60 - L.rv * 9) * dt;
      L.r += L.rv * dt;
      g.position.set(b.c.x, b.c.y + L.y, b.c.z);
      g.rotation.set(L.r * 0.5, 0, L.r);
    });
  });

  return (
    <group
      onPointerMove={(e) => {
        const i = e.object.userData.box as number | undefined;
        if (i !== undefined && BUILDING[i][6] === "l" && story.t < B.heroHold) {
          e.stopPropagation();
          hovered.current = i;
        }
      }}
      onPointerOut={() => {
        hovered.current = -1;
      }}
    >
      {merged.map(({ k, geo }) => (
        <mesh key={k} geometry={geo} material={k === "g" ? glass : k === "m" ? metal : concrete} castShadow={k !== "g"} receiveShadow />
      ))}
      {boxes.map((b, i) => b.k !== "l" ? null : (
        <group
          key={i}
          ref={(g) => {
            groups.current[i] = g;
          }}
          position={b.c}
        >
          <mesh
            geometry={b.geo}
            material={b.k === "g" ? glass : b.k === "m" ? metal : concrete}
            castShadow={b.k !== "g"}
            receiveShadow
            userData={{ box: i }}
          />
        </group>
      ))}
      <lineSegments geometry={outlines.geo} material={outlines.mat} frustumCulled={false} />
    </group>
  );
}

/** Framed sliding glass doors with pull handles and the name above them. */
function Entrance() {
  const left = useRef<THREE.Group>(null);
  const right = useRef<THREE.Group>(null);
  const glass = useMemo(() => withReveal(new THREE.MeshPhysicalMaterial({ color: "#3a4a52", metalness: 0, roughness: 0.03, transparent: true, opacity: 0.35, clearcoat: 1 }), "building"), []);
  const frame = useMemo(() => withReveal(new THREE.MeshStandardMaterial({ color: "#15171a", metalness: 0.85, roughness: 0.3 }), "building"), []);
  const steel = useMemo(() => withReveal(new THREE.MeshStandardMaterial({ color: "#c9ccd1", metalness: 1, roughness: 0.18 }), "building"), []);
  const sign = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 160;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "rgba(0,0,0,0)";
    ctx.fillRect(0, 0, 1024, 160);
    ctx.fillStyle = "#f3efe6";
    ctx.font = '600 92px "Inter Tight", Inter, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("TOS  LABS", 512, 84);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);

  useFrame(({ camera }) => {
    // doors open as the visitor walks up the path; they stay open inside
    const open = story.t > B.heroHold ? smoothstep(20, 8, camera.position.z) : 0;
    if (left.current) left.current.position.x = -1.1 - open * 2.25;
    if (right.current) right.current.position.x = 1.1 + open * 2.25;
  });

  const leaf = (ref: React.RefObject<THREE.Group | null>, side: 1 | -1) => (
    <group ref={ref}>
      {/* frame */}
      <mesh position={[0, 2.2, 0]} material={frame}>
        <boxGeometry args={[2.2, 4.4, 0.06]} />
      </mesh>
      <mesh position={[0, 2.2, 0.035]} material={glass}>
        <boxGeometry args={[2.04, 4.24, 0.02]} />
      </mesh>
      {/* vertical pull handle */}
      <mesh position={[-side * 0.85, 1.2, 0.12]} material={steel}>
        <cylinderGeometry args={[0.018, 0.018, 1.3, 10]} />
      </mesh>
      {[0.6, 1.8].map((y) => (
        <mesh key={y} position={[-side * 0.85, y, 0.08]} rotation={[Math.PI / 2, 0, 0]} material={steel}>
          <cylinderGeometry args={[0.012, 0.012, 0.08, 8]} />
        </mesh>
      ))}
    </group>
  );

  return (
    <group position={[0, 0, 1.9]}>
      {leaf(left, -1)}
      {leaf(right, 1)}
      {/* name in brushed letters on the transom */}
      <mesh position={[0, 5.6, 0.12]}>
        <planeGeometry args={[4.2, 0.66]} />
        <meshBasicMaterial map={sign} transparent />
      </mesh>
      {/* threshold + entrance mat */}
      <mesh position={[0, 0.02, 0.8]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[4.6, 1.6]} />
        <meshStandardMaterial color="#1a1a1b" roughness={1} />
      </mesh>
    </group>
  );
}

// ── ground, road, walkway, garden ────────────────────────────────────────────
const SITE = { road: [37, 45] as const, walkW: 2.6, lawnZ: [11.5, 34] as const, half: 46 };

function groundHeight(x: number, z: number) {
  const inSite = Math.max(Math.abs(x + 30) / 100, z > 0 ? (z - 55) / 25 + 1 : -z / 40);
  const site = smoothstep(1, 1.6, inSite);
  let h = 0.35 * Math.sin(x * 0.05 + z * 0.03) + 0.2 * Math.sin(x * 0.13 - z * 0.08);
  h += smoothstep(140, 380, Math.hypot(x, z)) * (6 * Math.sin(x * 0.017 + 1.3) * Math.sin(z * 0.02) + 6);
  return h * site;
}

function useTiled(id: string, res: "1k" | "2k" = "1k") {
  const t = useTexture({ map: T(id, "diff", res), normalMap: T(id, "nor", res), roughnessMap: T(id, "rough", res) });
  useLayoutEffect(() => {
    t.map.colorSpace = THREE.SRGBColorSpace;
    Object.values(t).forEach((x) => {
      x.wrapS = x.wrapT = THREE.RepeatWrapping;
      x.anisotropy = 8;
      x.needsUpdate = true;
    });
  }, [t]);
  return t;
}

/** Clone a texture set with its own repeat (texture repeat is per texture object). */
export function repeated(t: Record<string, THREE.Texture>, rx: number, ry: number) {
  const out: Record<string, THREE.Texture> = {};
  for (const [k, v] of Object.entries(t)) {
    const c = v.clone();
    c.wrapS = c.wrapT = THREE.RepeatWrapping;
    c.repeat.set(rx, ry);
    c.needsUpdate = true;
    out[k] = c;
  }
  return out as { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture };
}

function Ground() {
  const base = useTiled("coast_sand_01");
  const sand = useMemo(() => repeated(base, 160, 160), [base]);
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(1000, 1000, 180, 180);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setY(i, groundHeight(p.getX(i), p.getZ(i)) - 0.02);
    g.computeVertexNormals();
    return g;
  }, []);
  const mat = useMemo(() => withReveal(new THREE.MeshStandardMaterial({ ...sand, color: "#e3cfad", roughness: 1 }), "ground"), [sand]);
  return <mesh geometry={geo} material={mat} receiveShadow />;
}

function Plane({ w, d, x, z, y, mat }: { w: number; d: number; x: number; z: number; y: number; mat: THREE.Material }) {
  return (
    <mesh position={[x, y, z]} rotation={[-Math.PI / 2, 0, 0]} material={mat} receiveShadow>
      <planeGeometry args={[w, d]} />
    </mesh>
  );
}

function Site() {
  const asphalt = useTiled("asphalt_02");
  const pavers = useTiled("concrete_pavers_02");
  const lawn = useTiled("aerial_grass_rock");
  const kerbTex = useTiled("concrete_wall_008", RES);
  const [r0, r1] = SITE.road;
  const roadW = 260;
  const walkZ0 = 10.5;
  const walkZ1 = r0 - 2.6;

  const mats = useMemo(() => {
    const std = (t: ReturnType<typeof repeated>, color: string, rough = 1) => withReveal(new THREE.MeshStandardMaterial({ ...t, color, roughness: rough }), "ground");
    return {
      road: std(repeated(asphalt, roadW / 5, (r1 - r0) / 5), "#8d8d8d"),
      walk: std(repeated(pavers, SITE.walkW, (walkZ1 - walkZ0) / 2), "#ddd8ce"),
      sidewalk: std(repeated(pavers, roadW / 2, 1.3), "#ddd8ce"),
      court: std(repeated(pavers, 40, 4.5), "#ddd8ce"),
      grassBed: std(repeated(lawn, 6, 4), "#6f8a3c"),
      kerb: std(repeated(kerbTex, 1, 1), "#cfcac0"),
      paint: withReveal(new THREE.MeshStandardMaterial({ color: "#f2efe6", roughness: 0.7 }), "ground"),
    };
  }, [asphalt, pavers, lawn, kerbTex, r0, r1, walkZ1]);

  const dashes = useMemo(() => Array.from({ length: 26 }, (_, i) => -roadW / 2 + 5 + i * 10), []);

  return (
    <group>
      {/* a short stretch of road */}
      <Plane w={roadW} d={r1 - r0} x={0} z={(r0 + r1) / 2} y={0.02} mat={mats.road} />
      {dashes.map((x) => (
        <Plane key={x} w={3} d={0.15} x={x} z={(r0 + r1) / 2} y={0.035} mat={mats.paint} />
      ))}
      <Plane w={roadW} d={0.12} x={0} z={r0 + 0.4} y={0.035} mat={mats.paint} />
      <Plane w={roadW} d={0.12} x={0} z={r1 - 0.4} y={0.035} mat={mats.paint} />
      <Plane w={roadW} d={2.6} x={0} z={r0 - 1.3} y={0.16} mat={mats.sidewalk} />
      <Plane w={roadW} d={2.6} x={0} z={r1 + 1.3} y={0.16} mat={mats.sidewalk} />
      {[r0, r1].map((z) => (
        <mesh key={z} position={[0, 0.08, z]} material={mats.kerb} receiveShadow>
          <boxGeometry args={[roadW, 0.16, 0.25]} />
        </mesh>
      ))}
      {/* forecourt under the portico, and the walkway out to the street */}
      <Plane w={SITE.half * 2 + 40} d={walkZ0 - 2} x={-20} z={(walkZ0 + 2) / 2} y={0.04} mat={mats.court} />
      <Plane w={SITE.walkW * 2} d={walkZ1 - walkZ0} x={0} z={(walkZ0 + walkZ1) / 2} y={0.05} mat={mats.walk} />
      {/* lawns with concrete edging */}
      {[-1, 1].map((side) => {
        const x0 = side * (SITE.walkW + 0.3);
        const x1 = side * SITE.half;
        const cx = (x0 + x1) / 2;
        const w = Math.abs(x1 - x0);
        const zc = (SITE.lawnZ[0] + SITE.lawnZ[1]) / 2;
        const d = SITE.lawnZ[1] - SITE.lawnZ[0];
        return (
          <group key={side}>
            <Plane w={w} d={d} x={cx} z={zc} y={0.03} mat={mats.grassBed} />
            <mesh position={[side * (SITE.walkW + 0.15), 0.18, zc]} material={mats.kerb} castShadow receiveShadow>
              <boxGeometry args={[0.3, 0.36, d]} />
            </mesh>
            <mesh position={[cx, 0.18, SITE.lawnZ[1]]} material={mats.kerb} castShadow receiveShadow>
              <boxGeometry args={[w, 0.36, 0.3]} />
            </mesh>
            <mesh position={[cx, 0.18, SITE.lawnZ[0]]} material={mats.kerb} castShadow receiveShadow>
              <boxGeometry args={[w, 0.36, 0.3]} />
            </mesh>
          </group>
        );
      })}
      <ExteriorOnly>
        <Grass
          sunDir={SUN}
          count={qCount(30000, "grass")}
          areas={[
            { x0: -SITE.half + 0.4, x1: -(SITE.walkW + 0.7), z0: SITE.lawnZ[0] + 0.4, z1: SITE.lawnZ[1] - 0.4 },
            { x0: SITE.walkW + 0.7, x1: SITE.half - 0.4, z0: SITE.lawnZ[0] + 0.4, z1: SITE.lawnZ[1] - 0.4 },
          ]}
        />
      </ExteriorOnly>
      <Bollards z0={SITE.lawnZ[0] + 1} z1={SITE.lawnZ[1] - 1} />
      <StreetLamps z={r0 - 2.2} />
    </group>
  );
}

/** Hides its children once the camera is inside the building. */
function ExteriorOnly({ children }: { children: React.ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    if (ref.current) ref.current.visible = !viewer.inside;
  });
  return <group ref={ref}>{children}</group>;
}

function Bollards({ z0, z1 }: { z0: number; z1: number }) {
  const zs = useMemo(() => {
    const out: number[] = [];
    for (let z = z0; z <= z1; z += 4) out.push(z);
    return out;
  }, [z0, z1]);
  const body = useMemo(() => new THREE.MeshStandardMaterial({ color: "#2a2a2c", metalness: 0.6, roughness: 0.4 }), []);
  return (
    <group>
      {zs.flatMap((z) =>
        [-1, 1].map((s) => (
          <group key={`${z}${s}`} position={[s * (SITE.walkW + 0.6), 0, z]}>
            <mesh position={[0, 0.45, 0]} material={body}>
              <boxGeometry args={[0.18, 0.9, 0.18]} />
            </mesh>
            <mesh position={[-s * 0.092, 0.78, 0]}>
              <boxGeometry args={[0.01, 0.14, 0.12]} />
              <meshBasicMaterial color={[4, 3.3, 2.2]} />
            </mesh>
          </group>
        )),
      )}
    </group>
  );
}

function StreetLamps({ z }: { z: number }) {
  const xs = [-55, -25, 25, 55];
  const pole = useMemo(() => new THREE.MeshStandardMaterial({ color: "#3a3a3d", metalness: 0.7, roughness: 0.35 }), []);
  return (
    <group>
      {xs.map((x) => (
        <group key={x} position={[x, 0, z]}>
          <mesh position={[0, 4.5, 0]} material={pole} castShadow>
            <cylinderGeometry args={[0.08, 0.12, 9, 10]} />
          </mesh>
          <mesh position={[0, 8.95, 1.1]} material={pole}>
            <boxGeometry args={[0.35, 0.12, 2.4]} />
          </mesh>
          <mesh position={[0, 8.87, 2.0]} rotation={[Math.PI / 2, 0, 0]}>
            <planeGeometry args={[0.28, 0.7]} />
            <meshBasicMaterial color={[3, 2.8, 2.4]} side={THREE.DoubleSide} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

// ── vegetation + rocks (photo-scanned, CC0 from Poly Haven) ──────────────────
type Placement = { id: string; p: [number, number, number]; s: number; r: number };

function placements(): Placement[] {
  const out: Placement[] = [];
  let seed = 41;
  const r = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  for (const [x, z] of [
    [-34, 18],
    [-20, 28],
    [-40, 30],
    [24, 17],
    [38, 27],
    [16, 30],
  ])
    out.push({ id: "quiver_tree_02", p: [x, 0, z], s: 1.6 + r() * 0.6, r: r() * 6 });
  for (let z = 13; z < 33; z += 3.2)
    for (const side of [-1, 1]) {
      const ids = ["shrub_02", "shrub_03", "shrub_04"];
      out.push({ id: ids[Math.floor(r() * 3)], p: [side * (SITE.walkW + 1.7 + r() * 0.5), 0, z + r()], s: 0.9 + r() * 0.4, r: r() * 6 });
    }
  for (let x = -40; x <= 40; x += 5) if (Math.abs(x) > 6) out.push({ id: "fern_02", p: [x + r(), 0, SITE.lawnZ[0] + 0.9 + r() * 0.4], s: 1.3 + r() * 0.5, r: r() * 6 });
  for (const [x, z, s] of [
    [-12, 22, 0.9],
    [-30, 13.5, 1.1],
    [11, 24, 1.0],
    [33, 32, 0.8],
  ])
    out.push({ id: "namaqualand_boulder_03", p: [x, 0, z], s, r: r() * 6 });
  // greenery spilling over the terrace planters
  for (let x = -36.5; x <= -10.5; x += 2.2) out.push({ id: "shrub_03", p: [x + r() * 0.6, 16.55, 11.1], s: 0.75 + r() * 0.3, r: r() * 6 });
  for (let x = -2.5; x <= 18.5; x += 2.4) out.push({ id: "shrub_02", p: [x + r() * 0.6, 21.45, 9.75], s: 0.6 + r() * 0.25, r: r() * 6 });
  return out;
}

function scatterRocks(): Placement[] {
  const out: Placement[] = [];
  let seed = 77;
  const r = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  const ids = ["rock_07", "rock_09", "stone_01"];
  for (let i = 0; i < qCount(30); i++) {
    const x = (r() - 0.5) * 260;
    const z = r() > 0.5 ? 55 + r() * 70 : -40 - r() * 90;
    if (x < -125 && z < 10) continue;
    out.push({ id: ids[i % 3], p: [x, groundHeight(x, z), z], s: 0.6 + r() * r() * 2.5, r: r() * 6 });
  }
  return out;
}

/**
 * Every copy of a model drawn in one call per model part (instancing), growing
 * in as the ground ripple reaches it during the intro.
 */
function InstancedModel({ id, list }: { id: string; list: Placement[] }) {
  const { scene } = useGLTF(MODEL(id));
  const tall = id === "quiver_tree_02" || id.includes("boulder");
  const parts = useMemo(() => {
    const out: { geo: THREE.BufferGeometry; mat: THREE.Material | THREE.Material[]; local: THREE.Matrix4 }[] = [];
    scene.updateMatrixWorld(true);
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) out.push({ geo: m.geometry, mat: m.material, local: m.matrixWorld.clone() });
    });
    return out;
  }, [scene]);
  const refs = useRef<(THREE.InstancedMesh | null)[]>([]);
  const settled = useRef(false);
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3(), e: new THREE.Euler() }), []);
  const dists = useMemo(() => list.map((pl) => Math.hypot(pl.p[0], pl.p[2])), [list]);

  useFrame(() => {
    const R = REVEAL.uGroundR.value;
    if (settled.current && R > 1000) return; // static after the intro: no per-frame work
    let all = true;
    list.forEach((pl, i) => {
      const k = Math.max(0.001, smoothstep(dists[i] - 2, dists[i] + 8, R));
      if (k < 1) all = false;
      tmp.p.set(...pl.p);
      tmp.q.setFromEuler(tmp.e.set(0, pl.r, 0));
      tmp.s.setScalar(pl.s * k);
      tmp.m.compose(tmp.p, tmp.q, tmp.s);
      parts.forEach((part, j) => {
        const mesh = refs.current[j];
        if (!mesh) return;
        mesh.setMatrixAt(i, new THREE.Matrix4().multiplyMatrices(tmp.m, part.local));
      });
    });
    refs.current.forEach((m) => {
      if (m) {
        m.instanceMatrix.needsUpdate = true;
        m.computeBoundingSphere();
      }
    });
    if (all && R > 1000) settled.current = true;
  });

  return (
    <>
      {parts.map((part, j) => (
        <instancedMesh
          key={j}
          ref={(m) => {
            refs.current[j] = m;
          }}
          args={[part.geo, part.mat, list.length]}
          castShadow={tall}
          receiveShadow
        />
      ))}
    </>
  );
}

function Vegetation() {
  const groups = useMemo(() => {
    const by = new Map<string, Placement[]>();
    for (const pl of [...placements(), ...scatterRocks()]) {
      if (!by.has(pl.id)) by.set(pl.id, []);
      by.get(pl.id)!.push(pl);
    }
    return [...by.entries()];
  }, []);
  return (
    <ExteriorOnly>
      {groups.map(([id, list]) => (
        <InstancedModel key={id} id={id} list={list} />
      ))}
    </ExteriorOnly>
  );
}

// ── people: guards on the paving, passers-by in the distance ────────────────
function Walker({ path, speed, phase, still, outfit = "guard", facing = 0 }: { path: [number, number][]; speed: number; phase: number; still?: boolean; outfit?: "guard" | "suit"; facing?: number }) {
  const ref = useRef<THREE.Group>(null);
  const curve = useMemo(() => (path.length > 1 ? new THREE.CatmullRomCurve3(path.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, "centripetal") : null), [path]);
  const len = useMemo(() => curve?.getLength() ?? 1, [curve]);
  const p = useMemo(() => new THREE.Vector3(), []);
  const tan = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ clock }) => {
    const g = ref.current;
    if (!g) return;
    const k = smoothstep(4, 14, REVEAL.uGroundR.value - Math.hypot(path[0][0], path[0][1]));
    g.scale.setScalar(Math.max(0.001, k));
    if (still || !curve) {
      g.position.set(path[0][0], 0.04, path[0][1]);
      g.rotation.y = facing;
      return;
    }
    const u = ((clock.elapsedTime * speed) / len + phase) % 1;
    curve.getPointAt(u, p);
    curve.getTangentAt(u, tan);
    g.position.set(p.x, 0.16, p.z);
    g.rotation.y = Math.atan2(tan.x, tan.z);
  });
  return (
    <group ref={ref}>
      {outfit === "guard" ? <Soldier walking={!still} speed={speed} /> : <GuardModel walk={still ? 0 : 1} stance={still ? 1 : 0} pace={speed / 1.4} outfit={outfit} />}
    </group>
  );
}

function People() {
  return (
    <ExteriorOnly>
      {/* posted either side of the entrance, on the forecourt */}
      <Walker path={[[-4.4, 4.6]]} speed={0} phase={0} still facing={0.1} />
      <Walker path={[[4.4, 4.6]]} speed={0} phase={0} still facing={-0.1} />
      {/* a short patrol along the forecourt paving, and one on the sidewalk */}
      <Walker path={[[-12, 10], [12, 10], [12, 10.4], [-12, 10.4]]} speed={0.85} phase={0.2} />
      <Walker path={[[-16, 35.4], [16, 35.4], [16, 35.9], [-16, 35.9]]} speed={0.9} phase={0.6} />
      {/* passers-by on the far sidewalk, small and hazy, to give the place life */}
      <Walker path={[[-110, 46.6], [110, 46.6], [110, 47.2], [-110, 47.2]]} speed={1.2} phase={0.1} outfit="suit" />
      <Walker path={[[-110, 47.4], [110, 47.4], [110, 47.9], [-110, 47.9]]} speed={1.1} phase={0.55} outfit="suit" />
      <Walker path={[[-110, 46.9], [110, 46.9], [110, 47.5], [-110, 47.5]]} speed={1.3} phase={0.8} outfit="suit" />
    </ExteriorOnly>
  );
}

// ── sky, clouds, air ─────────────────────────────────────────────────────────
function Sky({ active }: { active: boolean }) {
  const hdr = useLoader(HDRLoader, HDRI);
  const mat = useMemo(() => {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    return new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { map: { value: hdr }, uMix: { value: 0 }, uFlat: { value: new THREE.Color("#c4c3bf") } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
      fragmentShader: `uniform sampler2D map; uniform float uMix; uniform vec3 uFlat; varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir);
          vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.14159265 + 0.5);
          vec3 sky = texture2D(map, uv).rgb * 0.85;
          gl_FragColor = vec4(mix(uFlat, sky, uMix), 1.0);
          #include <colorspace_fragment>
        }`,
    });
  }, [hdr]);
  useFrame(() => {
    mat.uniforms.uMix.value = ip(INTRO.swoop - 0.4, INTRO.swoop + 1.2);
  });
  return (
    <>
      {active && <Environment map={hdr} environmentIntensity={0.9} />}
      <mesh material={mat} scale={1500} frustumCulled={false}>
        <sphereGeometry args={[1, 48, 24]} />
      </mesh>
    </>
  );
}

/** Drifting banks of soft cloud in front of the photographed sky, for depth and motion. */
function SkyClouds() {
  const tex = useMemo(puffTexture, []);
  const group = useRef<THREE.Group>(null);
  const banks = useMemo(() => {
    let s = 13;
    const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    return Array.from({ length: Math.round(18 * Q.clouds) }, () => ({
      p: new THREE.Vector3((r() - 0.5) * 900, 70 + r() * 110, -250 - r() * 350),
      s: 90 + r() * 160,
      o: 0.25 + r() * 0.3,
      v: 1 + r() * 2,
      rot: r() * 6,
    }));
  }, []);
  useFrame(({ clock }) => {
    const g = group.current;
    if (!g) return;
    const on = ip(INTRO.swoop - 0.2, INTRO.swoop + 1.4);
    g.visible = !viewer.inside && on > 0.01;
    g.children.forEach((c, i) => {
      const b = banks[i];
      c.position.x = ((b.p.x + clock.elapsedTime * b.v + 450) % 900) - 450;
      ((c as THREE.Sprite).material as THREE.SpriteMaterial).opacity = b.o * on;
    });
  });
  return (
    <group ref={group}>
      {banks.map((b, i) => (
        <sprite key={i} position={b.p} scale={[b.s, b.s * 0.42, 1]}>
          <spriteMaterial map={tex} color="#fbf8f2" transparent depthWrite={false} fog={false} rotation={b.rot * 0.05} />
        </sprite>
      ))}
    </group>
  );
}

/** A web of lines and points around the building, drawn on with the outlines. */
function Plexus() {
  const { geo, points, mat, pmat } = useMemo(() => {
    let s = 9;
    const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < qCount(150); i++) pts.push(new THREE.Vector3((r() - 0.5) * 260 - 20, r() * 90, (r() - 0.5) * 200));
    const pos: number[] = [];
    const order: number[] = [];
    pts.forEach((a, i) => {
      let n = 0;
      for (let j = i + 1; j < pts.length && n < 3; j++)
        if (a.distanceTo(pts[j]) < 34) {
          const o = r();
          pos.push(a.x, a.y, a.z, pts[j].x, pts[j].y, pts[j].z);
          order.push(o, o);
          n++;
        }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("aOrder", new THREE.Float32BufferAttribute(order, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uDraw: { value: 0 }, uOpacity: { value: 0 } },
      vertexShader: `attribute float aOrder; varying float vO; void main(){ vO = aOrder; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform float uDraw; uniform float uOpacity; varying float vO; void main(){ if (vO > uDraw) discard; gl_FragColor = vec4(vec3(1.0), uOpacity); }`,
    });
    return {
      geo: g,
      points: new THREE.BufferGeometry().setFromPoints(pts),
      mat,
      pmat: new THREE.PointsMaterial({ color: "#ffffff", size: 1.2, transparent: true, opacity: 0, depthWrite: false }),
    };
  }, []);
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const o = ip(INTRO.wire, INTRO.fill) * (1 - ip(INTRO.swoop, INTRO.swoop + 1.0));
    mat.uniforms.uDraw.value = ip(INTRO.wire, INTRO.ground);
    mat.uniforms.uOpacity.value = o * (0.32 + Math.sin(clock.elapsedTime * 7) * 0.04);
    pmat.opacity = o * 0.8;
    if (ref.current) ref.current.visible = o > 0.005;
  });
  return (
    <group ref={ref}>
      <lineSegments geometry={geo} material={mat} frustumCulled={false} />
      <points geometry={points} material={pmat} />
    </group>
  );
}

function Air() {
  const motes = useMemo(() => {
    const box = new THREE.Vector3(140, 28, 120);
    const center = new THREE.Vector3(-10, 12, 25);
    return { geo: dustGeometry(qCount(1800), box, center, 3), mat: dustMaterial({ color: "#f2e4c8", size: 0.45, opacity: 0.35, box, center, wind: new THREE.Vector3(2.4, 0.2, 0.4), turbulence: 1.1 }) };
  }, []);
  // sand drifting across the open ground behind the site
  const drift = useMemo(() => {
    const box = new THREE.Vector3(260, 1.8, 100);
    const center = new THREE.Vector3(-20, 0.7, -110);
    return { geo: dustGeometry(qCount(3000), box, center, 7), mat: dustMaterial({ color: "#d9be93", size: 0.35, opacity: 0.6, box, center, wind: new THREE.Vector3(9, 0.1, 1.2), turbulence: 0.3 }) };
  }, []);
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const on = ip(INTRO.swoop, INTRO.swoop + 1.5);
    for (const m of [motes.mat, drift.mat]) m.uniforms.uTime.value = clock.elapsedTime;
    motes.mat.uniforms.uOpacity.value = 0.35 * on * (1 + prog(story.t, B.heroHold, B.doors) * 0.6);
    drift.mat.uniforms.uOpacity.value = 0.6 * on;
    if (ref.current) ref.current.visible = !viewer.inside;
  });
  return (
    <group ref={ref}>
      <points geometry={motes.geo} material={motes.mat} frustumCulled={false} />
      <points geometry={drift.geo} material={drift.mat} frustumCulled={false} />
    </group>
  );
}

function Mountains() {
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(1600, 90, 200, 16);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const v = (p.getY(i) + 45) / 90;
      const ridge = 34 + 22 * Math.sin(x * 0.009) + 11 * Math.sin(x * 0.031 + 1) + 5 * Math.sin(x * 0.09);
      p.setY(i, v * ridge);
    }
    g.computeVertexNormals();
    return g;
  }, []);
  const mat = useMemo(() => withReveal(new THREE.MeshStandardMaterial({ color: "#a89580", roughness: 1 }), "ground"), []);
  return <mesh geometry={geo} material={mat} position={[0, -2, -560]} />;
}

// ── intro driver, camera tracking, frozen shadows ────────────────────────────
function Director() {
  const { gl, camera } = useThree();
  useEffect(() => {
    // everything inside this Suspense boundary has loaded: start the show
    if (intro.start < 0) intro.start = performance.now();
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    return () => {
      gl.shadowMap.autoUpdate = true;
    };
  }, [gl]);
  const lastLift = useRef(0);
  useFrame(() => {
    const s = introTime();
    const top = 60;
    viewer.z = camera.position.z;
    viewer.inside = camera.position.z < 1.4 && story.t > B.heroHold;
    if (s < 0) {
      REVEAL.uRevealY.value = 999;
      REVEAL.uGroundR.value = 0;
      return;
    }
    const filling = ip(INTRO.fill, INTRO.ground + 0.2);
    REVEAL.uRevealY.value = s === Infinity ? -10 : s < INTRO.fill ? 999 : top - (top + 2) * filling;
    REVEAL.uWhite.value = 1 - ip(INTRO.ground, INTRO.swoop + 0.6);
    REVEAL.uGroundR.value = s === Infinity ? 5000 : 2 + 900 * Math.pow(ip(INTRO.ground, INTRO.swoop + 1.6), 2.2);
    // shadows are static after the intro: only redraw them while things are moving
    const moving = s < INTRO.done + 1.5 || story.t < B.heroHold;
    const now = performance.now();
    if (moving && now - lastLift.current > (s < INTRO.done + 1.5 ? 0 : 250)) {
      gl.shadowMap.needsUpdate = true;
      lastLift.current = now;
    }
  });
  return null;
}

export function Desert({ visible }: { visible: boolean }) {
  return (
    <group visible={visible}>
      <Suspense fallback={null}>
        <Sky active={visible} />
        <Building />
        <Entrance />
        <ExteriorDetails />
        <Lobby />
        <Gallery />
        <Ground />
        <Site />
        <Vegetation />
        <People />
        <SkyClouds />
        <Mountains />
        <Air />
        <Plexus />
        <Director />
      </Suspense>
    </group>
  );
}
