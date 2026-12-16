import { Suspense, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Clone, RoundedBox, useGLTF, useTexture } from "@react-three/drei";
import { Warm } from "./WarmGroup";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { insideLobby, ProbeCapture, useProbe } from "./Probe";
import { LIFT, PLAN } from "./timeline";
import { viewer } from "./store";
import { radialTexture } from "./textures";
import { DirectoryBoard, goTo } from "./Reception";
import { Person, Stroller } from "./People";
import { Repeat } from "./Repeat";
import { LobbyDetails } from "./Details";

/**
 * The lobby behind the sliding doors: a double-height hall with a polished
 * marble floor, the reception desk straight ahead (marble top, wood-slat front
 * with LED underglow, slatted feature wall with a glowing inset frame, stone
 * pillars, lamps, flowers, plants) and a lounge on the way to the gallery.
 */

const L = { x0: -36.5, x1: 17.5, z0: -14.4, z1: 1.75, h: 12.6 };
const DESK = PLAN.desk;
const DROP = 4.6; // dropped ceiling over reception

function Slats({ x0, x1, y0, y1, z, depth = 0.06, gap = 0.12, mat }: { x0: number; x1: number; y0: number; y1: number; z: number; depth?: number; gap?: number; mat: THREE.Material }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const n = Math.floor((x1 - x0) / gap);
  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    for (let i = 0; i < n; i++) {
      o.position.set(x0 + (i + 0.5) * gap, (y0 + y1) / 2, z);
      o.updateMatrix();
      ref.current?.setMatrixAt(i, o.matrix);
    }
    if (ref.current) ref.current.instanceMatrix.needsUpdate = true;
  }, [n, x0, y0, y1, z, gap]);
  return (
    <instancedMesh ref={ref} args={[undefined, mat, n]} castShadow receiveShadow>
      <boxGeometry args={[gap * 0.55, y1 - y0, depth]} />
    </instancedMesh>
  );
}

function Plant({ x, z, s = 1.4 }: { x: number; z: number; s?: number }) {
  const { scene } = useGLTF("/assets/models/shrub_03.glb");
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 0.45, 0]} castShadow>
        <cylinderGeometry args={[0.36, 0.3, 0.9, 24]} />
        <meshStandardMaterial color="#121213" roughness={0.4} metalness={0.2} />
      </mesh>
      <group position={[0, 0.88, 0]} scale={s}>
        <Clone object={scene} />
      </group>
    </group>
  );
}

function Lamp({ x }: { x: number }) {
  return (
    <group position={[x, 1.16, DESK.z - 0.1]}>
      <mesh position={[0, 0.03, 0]}>
        <cylinderGeometry args={[0.09, 0.11, 0.06, 20]} />
        <meshStandardMaterial color="#a88a52" metalness={1} roughness={0.25} />
      </mesh>
      <mesh position={[0, 0.25, 0]}>
        <cylinderGeometry args={[0.018, 0.018, 0.4, 10]} />
        <meshStandardMaterial color="#a88a52" metalness={1} roughness={0.25} />
      </mesh>
      <mesh position={[0, 0.52, 0]}>
        <cylinderGeometry args={[0.13, 0.19, 0.26, 24, 1, true]} />
        <meshStandardMaterial color="#fff3df" emissive="#ffd9a0" emissiveIntensity={1.6} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

function Flowers({ x }: { x: number }) {
  const blooms = useMemo(() => {
    let s = 5;
    const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    return Array.from({ length: 14 }, () => [(r() - 0.5) * 0.3, 0.42 + r() * 0.2, (r() - 0.5) * 0.25] as [number, number, number]);
  }, []);
  return (
    <group position={[x, 1.16, DESK.z - 0.15]}>
      <mesh position={[0, 0.13, 0]}>
        <cylinderGeometry args={[0.07, 0.06, 0.26, 20]} />
        <meshPhysicalMaterial color="#dfe9e4" transmission={0} roughness={0.05} transparent opacity={0.5} />
      </mesh>
      {blooms.map((p, i) => (
        <mesh key={i} position={p}>
          <sphereGeometry args={[0.045, 10, 8]} />
          <meshStandardMaterial color={i % 4 === 0 ? "#cfe0a8" : "#f7f4ee"} roughness={0.7} />
        </mesh>
      ))}
      {blooms.slice(0, 8).map((p, i) => (
        <mesh key={`l${i}`} position={[p[0] * 1.3, 0.36, p[2] * 1.3]} rotation={[p[0] * 3, 0, p[2] * 3]}>
          <boxGeometry args={[0.03, 0.18, 0.005]} />
          <meshStandardMaterial color="#4f6a35" />
        </mesh>
      ))}
    </group>
  );
}

function Sofa({ position, rotation = 0, color = "#cbc4b8" }: { position: [number, number, number]; rotation?: number; color?: string }) {
  const fabric = useMemo(() => new THREE.MeshStandardMaterial({ color, roughness: 0.95 }), [color]);
  return (
    <group position={position} rotation={[0, rotation, 0]}>
      <RoundedBox args={[2.6, 0.3, 0.95]} radius={0.08} position={[0, 0.19, 0]} material={fabric} castShadow receiveShadow />
      <RoundedBox args={[2.6, 0.55, 0.22]} radius={0.08} position={[0, 0.65, -0.38]} material={fabric} castShadow />
      {[-1, 1].map((s) => (
        <RoundedBox key={s} args={[0.22, 0.32, 0.95]} radius={0.06} position={[s * 1.25, 0.56, 0]} material={fabric} castShadow />
      ))}
      {[-0.62, 0.62].map((x) => (
        <RoundedBox key={x} args={[1.18, 0.14, 0.7]} radius={0.06} position={[x, 0.4, 0.08]} material={fabric} />
      ))}
    </group>
  );
}


/** Where the lobby's reflection probe sits, and the room it's projected onto. */
const PROBE = { at: [0, 1.8, -5] as THREE.Vector3Tuple, min: [L.x0, 0, L.z0] as THREE.Vector3Tuple, max: [L.x1, L.h, L.z1] as THREE.Vector3Tuple };

/**
 * Polished stone in large format tiles: fine joints every 1.2 m, a slight
 * shift in tone from slab to slab, and the floor darkening where it meets the
 * walls and the desk (contact shadow the lights alone don't give).
 */
function stoneFloor<T extends THREE.MeshStandardMaterial>(mat: T): T {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vFloorW;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvFloorW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vFloorW;
        float fHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float boxDist(vec2 p, vec2 c, vec2 h){ vec2 d = abs(p - c) - h; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }`)
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        {
          vec2 p = vFloorW.xz;
          vec2 cell = floor(p / 1.2);
          vec2 f = fract(p / 1.2);
          float aa = fwidth(p.x / 1.2) * 1.5;
          float joint = 1.0 - smoothstep(0.0, 0.006 + aa, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
          diffuseColor.rgb *= mix(0.94, 1.05, fHash(cell));
          diffuseColor.rgb *= 1.0 - 0.45 * joint;
          roughnessFactor = mix(roughnessFactor, 0.6, joint);
          // contact: the room's walls, the desk, the two stone pillars
          float dw = min(min(p.x - ${L.x0.toFixed(2)}, ${L.x1.toFixed(2)} - p.x), p.y - ${L.z0.toFixed(2)});
          float dd = boxDist(p, vec2(${DESK.x.toFixed(2)}, ${DESK.z.toFixed(2)}), vec2(4.1, 0.55));
          float dp = min(boxDist(p, vec2(-9.8, ${(L.z0 + 0.7).toFixed(2)}), vec2(0.8, 0.7)), boxDist(p, vec2(9.8, ${(L.z0 + 0.7).toFixed(2)}), vec2(0.8, 0.7)));
          float contact = min(dw, min(dd, dp));
          diffuseColor.rgb *= mix(0.55, 1.0, smoothstep(0.0, 1.1, contact));
        }`,
      );
  };
  mat.customProgramCacheKey = () => "tos-lobby-floor";
  return mat;
}

export function Lobby() {
  // the marble is pre-baked (see marbleTexture in textures.ts): painting it in code on
  // arrival cost seconds of main-thread time right as the lobby came in
  const marble = useTexture({ floor: "/assets/lobby/marble-floor.jpg", stone: "/assets/lobby/marble-stone.jpg", top: "/assets/lobby/marble-top.jpg" });
  const { floorTex, stoneTex, topTex } = useMemo(() => {
    const prep = (t: THREE.Texture, rx: number, ry: number) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rx, ry);
      return t;
    };
    return { floorTex: prep(marble.floor, 9, 3.5), stoneTex: prep(marble.stone, 0.6, 1.4), topTex: prep(marble.top, 1, 1) };
  }, [marble]);

  // the room's own reflections (Probe.tsx): captured when the visitor walks in, box-projected on the room
  const probe = useProbe(PROBE.at, PROBE.min, PROBE.max);
  const m = useMemo(
    () => ({
      floor: probe.use(stoneFloor(new THREE.MeshStandardMaterial({ map: floorTex, color: "#9d968b", roughness: 0.1, metalness: 0.0 })), 1.15),
      wall: new THREE.MeshStandardMaterial({ color: "#bdb6aa", roughness: 0.9, envMapIntensity: 0.15 }),
      ceiling: new THREE.MeshStandardMaterial({ color: "#c9c3b8", roughness: 0.95, envMapIntensity: 0.15, side: THREE.DoubleSide }),
      stone: probe.use(new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.28 }), 0.8),
      wood: probe.use(new THREE.MeshStandardMaterial({ color: "#5a3a26", roughness: 0.5 }), 0.45),
      woodDark: probe.use(new THREE.MeshStandardMaterial({ color: "#3d271a", roughness: 0.55 }), 0.35),
      top: probe.use(new THREE.MeshStandardMaterial({ map: topTex, roughness: 0.08 }), 1.0),
      black: probe.use(new THREE.MeshStandardMaterial({ color: "#0d0d0e", roughness: 0.12, metalness: 0.3 }), 1.0),
      glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(4.5, 3.2, 1.8) }),
      down: new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.7, 3.2) }),
      rug: new THREE.MeshStandardMaterial({ color: "#8a8174", roughness: 1 }),
      pool: new THREE.MeshBasicMaterial({ map: radialTexture(), color: new THREE.Color(0.32, 0.25, 0.16), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
      table: probe.use(new THREE.MeshStandardMaterial({ color: "#2b2a28", roughness: 0.2, metalness: 0.2 }), 0.9),
    }),
    [floorTex, stoneTex, topTex, probe],
  );

  const downlights = useMemo(() => {
    const out: [number, number, number][] = [];
    for (let x = -7.5; x <= 7.5; x += 2.5) for (const z of [-12.6, -9.8, -7.2]) out.push([x, DROP - 0.01, z]);
    for (let x = -32; x <= 14; x += 4) for (const z of [-3, -8]) if (x < -10 || x > 10) out.push([x, L.h - 0.02, z]);
    return out;
  }, []);

  const downGeo = useMemo(() => new THREE.CircleGeometry(0.09, 16), []);
  const beams = useMemo(() => {
    const parts: THREE.BufferGeometry[] = [];
    for (let x = L.x0 + 4.5; x < L.x1 - 1; x += 4.5) parts.push(new THREE.BoxGeometry(0.55, 0.7, L.z1 - L.z0).translate(x, L.h - 0.35, (L.z0 + L.z1) / 2));
    parts.push(new THREE.BoxGeometry(L.x1 - L.x0, 0.7, 0.55).translate((L.x0 + L.x1) / 2, L.h - 0.35, -5.5));
    return mergeGeometries(parts.map((g) => g.toNonIndexed()))!;
  }, []);
  const poolGeo = useMemo(() => new THREE.PlaneGeometry(2.4, 2.4), []);
  const poolSpots = useMemo(() => downlights.filter((p) => p[1] < 5).map((p) => [p[0], 0.02, p[2]] as [number, number, number]), [downlights]);
  const lobby = useRef<THREE.Group>(null);
  useFrame(({ camera }) => {
    // only worth drawing when it could be seen (inside, or through the glass from close by)
    if (lobby.current) lobby.current.visible = camera.position.z < 60 && !viewer.upstairs;
  });

  const deskW = 8;
  return (
    <group ref={lobby}>
      {/* floor, ceiling, walls */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[(L.x0 + L.x1) / 2, 0.01, (L.z0 + L.z1) / 2]} material={m.floor} receiveShadow>
        <planeGeometry args={[L.x1 - L.x0, L.z1 - L.z0]} />
      </mesh>
      <ProbeCapture probe={probe} center={PROBE.at} when={insideLobby} />
      {/* pools of light on the marble under the reception downlights, and a wash on the slat wall */}
      <Repeat count={poolSpots.length} at={(i) => poolSpots[i]} rotX={-Math.PI / 2} geometry={poolGeo} material={m.pool} />
      <mesh position={[0, 2.3, L.z0 + 0.32]} material={m.pool}>
        <planeGeometry args={[19, 5]} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[(L.x0 + L.x1) / 2, L.h, (L.z0 + L.z1) / 2]} material={m.ceiling} castShadow>
        <planeGeometry args={[L.x1 - L.x0, L.z1 - L.z0]} />
      </mesh>
      <mesh position={[(L.x0 + L.x1) / 2, L.h / 2, L.z0]} material={m.wall} receiveShadow>
        <planeGeometry args={[L.x1 - L.x0, L.h]} />
      </mesh>
      {/* right-hand wall, with the openings for the two lifts */}
      {(() => {
        const half = LIFT.doorW / 2;
        const ops = [LIFT.z, LIFT.z + 3.4].map((c) => [c - half, c + half]).sort((a, b) => a[0] - b[0]);
        const cuts = [L.z0, ...ops.flat(), L.z1];
        const parts: { z0: number; z1: number; y0: number }[] = [];
        for (let i = 0; i < cuts.length - 1; i++) parts.push({ z0: cuts[i], z1: cuts[i + 1], y0: i % 2 === 1 ? LIFT.doorH : 0 });
        return parts.map((p, i) => (
          <mesh key={i} position={[L.x1, (p.y0 + L.h) / 2, (p.z0 + p.z1) / 2]} rotation={[0, -Math.PI / 2, 0]} material={m.wall} receiveShadow>
            <planeGeometry args={[p.z1 - p.z0, L.h - p.y0]} />
          </mesh>
        ));
      })()}
      {/* left wall with the wide opening into the gallery */}
      {(() => {
        const g = PLAN.gallery;
        const o0 = g.axisZ - 5.5;
        const o1 = g.axisZ + 5.5;
        return (
          <group>
            <mesh position={[L.x0, L.h / 2, (L.z0 + o0) / 2]} rotation={[0, Math.PI / 2, 0]} material={m.wall}>
              <planeGeometry args={[o0 - L.z0, L.h]} />
            </mesh>
            <mesh position={[L.x0, L.h / 2, (o1 + L.z1) / 2]} rotation={[0, Math.PI / 2, 0]} material={m.wall}>
              <planeGeometry args={[L.z1 - o1, L.h]} />
            </mesh>
            <mesh position={[L.x0, (7.5 + L.h) / 2, g.axisZ]} rotation={[0, Math.PI / 2, 0]} material={m.wall}>
              <planeGeometry args={[o1 - o0, L.h - 7.5]} />
            </mesh>
            {/* the short passage through the wall thickness */}
            {[o0, o1].map((z) => (
              <mesh key={z} position={[(L.x0 + g.x1) / 2, 3.75, z]} rotation={[0, z === o0 ? 0 : Math.PI, 0]} material={m.wall}>
                <planeGeometry args={[L.x0 - g.x1, 7.5]} />
              </mesh>
            ))}
            <mesh position={[(L.x0 + g.x1) / 2, 7.5, g.axisZ]} rotation={[Math.PI / 2, 0, 0]} material={m.ceiling}>
              <planeGeometry args={[L.x0 - g.x1, o1 - o0]} />
            </mesh>
            <mesh position={[(L.x0 + g.x1) / 2, 0.01, g.axisZ]} rotation={[-Math.PI / 2, 0, 0]} material={m.floor}>
              <planeGeometry args={[L.x0 - g.x1, o1 - o0]} />
            </mesh>
          </group>
        );
      })()}

      {/* reception: dropped ceiling with downlights */}
      <mesh position={[0, DROP, -10]} rotation={[Math.PI / 2, 0, 0]} material={m.ceiling}>
        <planeGeometry args={[22, 9]} />
      </mesh>
      <mesh position={[0, DROP + 0.25, -5.5]} material={m.ceiling}>
        <boxGeometry args={[22, 0.5, 0.06]} />
      </mesh>
      <Repeat count={downlights.length} at={(i) => downlights[i]} rotX={Math.PI / 2} geometry={downGeo} material={m.down} />
      {/* a warm cove line along the dropped ceiling's edge */}
      <mesh position={[0, DROP - 0.01, -5.47]} material={m.glow}>
        <boxGeometry args={[22, 0.025, 0.03]} />
      </mesh>
      {/* the atrium's structure: deep concrete beams across the high ceiling, one draw */}
      <mesh geometry={beams} material={m.ceiling} castShadow />

      {/* feature wall: wood slats with a glowing inset frame */}
      <mesh position={[0, DROP / 2, L.z0 + 0.06]} material={m.woodDark}>
        <boxGeometry args={[18, DROP, 0.1]} />
      </mesh>
      <Slats x0={-9} x1={9} y0={0} y1={DROP} z={L.z0 + 0.15} mat={m.wood} />
      <mesh position={[0, 2.45, L.z0 + 0.2]} material={m.woodDark}>
        <boxGeometry args={[9.4, 3.1, 0.04]} />
      </mesh>
      <Slats x0={-4.6} x1={4.6} y0={0.9} y1={4.0} z={L.z0 + 0.26} depth={0.05} gap={0.1} mat={m.wood} />
      {[
        [0, 4.02, 9.4, 0.05],
        [0, 0.88, 9.4, 0.05],
        [-4.72, 2.45, 0.05, 3.2],
        [4.72, 2.45, 0.05, 3.2],
      ].map(([x, y, w, h], i) => (
        <mesh key={i} position={[x, y, L.z0 + 0.24]} material={m.glow}>
          <boxGeometry args={[w, h, 0.04]} />
        </mesh>
      ))}
      {/* stone pillars either side */}
      {[-9.8, 9.8].map((x) => (
        <mesh key={x} position={[x, DROP / 2, L.z0 + 0.7]} material={m.stone} castShadow receiveShadow>
          <boxGeometry args={[1.6, DROP, 1.4]} />
        </mesh>
      ))}

      {/* the desk */}
      <group position={[DESK.x, 0, DESK.z]}>
        <mesh position={[0, 0.06, 0.05]} material={m.woodDark}>
          <boxGeometry args={[deskW + 0.1, 0.12, 1.0]} />
        </mesh>
        <mesh position={[0, 0.58, 0]} material={m.woodDark} castShadow>
          <boxGeometry args={[deskW, 1.02, 0.9]} />
        </mesh>
        <Slats x0={-deskW / 2 + 0.1} x1={deskW / 2 - 0.1} y0={0.16} y1={1.02} z={0.47} depth={0.04} gap={0.09} mat={m.wood} />
        <mesh position={[0, 1.12, 0.06]} material={m.top} castShadow receiveShadow>
          <boxGeometry args={[deskW + 0.35, 0.09, 1.2]} />
        </mesh>
        {/* LED underglow under the top and at the base */}
        <mesh position={[0, 1.05, 0.52]} material={m.glow}>
          <boxGeometry args={[deskW, 0.02, 0.02]} />
        </mesh>
        <mesh position={[0, 0.13, 0.52]} material={m.glow}>
          <boxGeometry args={[deskW, 0.015, 0.02]} />
        </mesh>
        {/* monitor */}
        <mesh position={[0.2, 1.42, -0.2]} material={m.black}>
          <boxGeometry args={[0.75, 0.46, 0.04]} />
        </mesh>
        <mesh position={[0.2, 1.2, -0.22]} material={m.black}>
          <boxGeometry args={[0.06, 0.12, 0.06]} />
        </mesh>
      </group>
      <Lamp x={-2.9} />
      <Lamp x={2.9} />
      <Flowers x={-1.3} />
      {/* LED line set into the floor in front of the desk */}
      <mesh position={[0, 0.015, DESK.z + 2.4]} rotation={[-Math.PI / 2, 0, 0]} material={m.glow}>
        <planeGeometry args={[6.5, 0.05]} />
      </mesh>
      {/* the receptionist, and a few visitors */}
      {/* the directory board beside the desk: the visitor chooses where to go on it */}
      <DirectoryBoard onChoose={goTo} />
      <Suspense fallback={null}>
        <Warm>
        <group position={[1.3, 0, DESK.z - 1.0]}>
          <Person avatar="female_adult_15" motion="f_idle_neutral_01" height={1.68} badge={{ name: "Amara", role: "Reception" }} />
        </group>
        {/* perched on the front of the sofa's left cushion, feet on the floor */}
        <group position={[-24.62, 0, -6.93]}>
          <Person avatar="female_adult_09" motion="f_sit_chair_idle_neutral_01" height={1.66} seat={0.42} />
        </group>
        <group position={[10.5, 0, -1.8]} rotation={[0, -2.2, 0]}>
          <Person avatar="male_adult_08" motion="m_cell_phone_talk_01" />
        </group>
        {/* security by the lifts */}
        <group position={[15.6, 0, -1.2]} rotation={[0, -Math.PI / 2 - 0.25, 0]}>
          <Person avatar="male_adult_14" motion="m_idle_neutral_01" badge={{ name: "Tunde", role: "Security" }} />
        </group>
        {/* people crossing the lobby: in from the doors towards the gallery, and over to the lifts */}
        <Stroller avatar="female_adult_09" motion="f_walk_neutral_01" path={[[-3, -0.6], [-17, -1.4], [-31, -1.0], [-17, -0.4]]} speed={1.1} phase={0.2} height={1.66} />
        <Stroller avatar="male_adult_03" motion="m_walk_neutral_01" path={[[4, -1.0], [13.5, -3.6], [6, -4.2], [2.5, -2.0]]} speed={1.15} phase={0.55} />
        </Warm>
      </Suspense>
      <Plant x={-11.4} z={L.z0 + 1.2} />
      <Plant x={11.4} z={L.z0 + 1.2} />

      {/* lounge on the way to the gallery */}
      <mesh position={[-24, 0.012, -5]} rotation={[-Math.PI / 2, 0, 0]} material={m.rug} receiveShadow>
        <planeGeometry args={[9, 6]} />
      </mesh>
      <Sofa position={[-24, 0, -7.4]} />
      <Sofa position={[-24, 0, -2.6]} rotation={Math.PI} color="#bdb5a8" />
      <mesh position={[-24, 0.22, -5]} material={m.table} castShadow>
        <boxGeometry args={[2.2, 0.44, 1.1]} />
      </mesh>
      {[-28.6, -19.4].map((x) => (
        <RoundedBox key={x} args={[0.95, 0.75, 0.95]} radius={0.12} position={[x, 0.38, -5]} castShadow>
          <meshStandardMaterial color="#6d5a47" roughness={0.9} />
        </RoundedBox>
      ))}
      <Plant x={-31.5} z={-11.5} s={1.6} />
      <Plant x={-17} z={-11.8} s={1.2} />

      <LobbyDetails />
      {/* lighting comes from the shared rig (Lights.tsx) */}
    </group>
  );
}
