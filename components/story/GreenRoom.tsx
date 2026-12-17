import { Suspense, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { activeScene, B, GREEN_START, STORY_END } from "./timeline";
import { easeInOut, prog, story } from "./store";
import { dustGeometry, dustMaterial } from "./materials";
import { greenScreenTexture } from "./textures";
import { TosCoin } from "./Coin";
import { Q } from "./quality";
import { dumpRoomLight, lightmapped, useApplyRoomAO, useRoomLight } from "./bakedAO";
import { ProbeCapture, useProbe } from "./Probe";

/**
 * The green terminal room, where the footer lives: a tall concrete hall lit by
 * three video walls of scrolling code, each panel bolted to a steel frame over
 * an equipment plinth. The coin is lowered on its cable through a round opening
 * in the ceiling onto a black stone dais. Lit by Cycles (tools/blender/room_light.py)
 * from the screens themselves and the ring light round the opening.
 *
 * ?dumpgreen hands the room to Blender for that bake, unbaked.
 */
const DUMP = typeof window !== "undefined" && location.search.includes("dumpgreen");

/** The hall (local to the room's group, which sits at B.greenY). */
const H = { x: 8.7, z0: -8.7, z1: 10, h: 12, hole: 5, holeZ: 1, shaft: 8 };
/** Screens stand this far out from the wall surfaces. */
const SCREEN_D = 0.7;
const EXPOSURE = 1.5;
const GY = B.greenY;
const PROBE = {
  at: [0, GY + 2.5, 1.5] as THREE.Vector3Tuple,
  min: [-H.x, GY, H.z0] as THREE.Vector3Tuple,
  max: [H.x, GY + H.h, H.z1] as THREE.Vector3Tuple,
};
const inRoom = (cam: THREE.Camera) => activeScene(story.t) === "green" && cam.position.y < GY + 9;

const CORD_TOP = 30;
/** The coin's radius here (the coin model is radius 1, plus its rim). */
const COIN_R = 0.7;
/** The ferrule and ring between the cable's end and the coin's rim. */
const BAIL = 0.16;
/** Screen layout: 5 columns × 3 rows per wall, on 2.9 m centres. */
const PITCH = 2.9;
const ROWS = [1.4, 3.3, 5.2];
const WALLS: { rot: number; ox: number; oz: number }[] = [
  { rot: 0, ox: 0, oz: H.z0 + SCREEN_D },
  { rot: Math.PI / 2, ox: -H.x + SCREEN_D, oz: 0 },
  { rot: -Math.PI / 2, ox: H.x - SCREEN_D, oz: 0 },
];

/** A braided steel cable: diagonal strands, wrapping round (one texture repeat ≈ one twist). */
function braidTexture() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const x = c.getContext("2d")!;
  x.fillStyle = "#5c636b";
  x.fillRect(0, 0, 64, 64);
  for (let k = -2; k < 6; k++) {
    const g = x.createLinearGradient(0, 0, 16, 0);
    g.addColorStop(0, "#2a2f35");
    g.addColorStop(0.5, "#e8edf2");
    g.addColorStop(1, "#2a2f35");
    x.fillStyle = g;
    x.save();
    x.translate(k * 16, 0);
    x.transform(1, 0, -0.5, 1, 0, 0);
    x.fillRect(0, 0, 14, 64);
    x.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Perforated steel: the vented fronts of the equipment plinths. */
function ventTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const x = c.getContext("2d")!;
  x.fillStyle = "#8a8f94";
  x.fillRect(0, 0, 128, 128);
  x.fillStyle = "#0b0c0d";
  for (let j = 0; j < 8; j++)
    for (let i = 0; i < 8; i++) {
      x.beginPath();
      x.arc(8 + i * 16 + (j % 2) * 8, 8 + j * 16, 4.2, 0, Math.PI * 2);
      x.fill();
    }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** A box in a wall's own frame (a along the wall, y up, d out into the room), placed in the room. */
function wallBox(w: { rot: number; ox: number; oz: number }, sx: number, sy: number, sz: number, a: number, y: number, d: number) {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  g.rotateY(w.rot);
  const c = Math.cos(w.rot);
  const s = Math.sin(w.rot);
  g.translate(w.ox + a * c + d * s, y, w.oz - a * s + d * c);
  return g;
}

function hallGeometry() {
  const plane = (w: number, h: number, rx: number, ry: number, p: [number, number, number]) => {
    const g = new THREE.PlaneGeometry(w, h);
    g.rotateX(rx);
    g.rotateY(ry);
    g.translate(...p);
    return g;
  };
  const depth = H.z1 - H.z0;
  const midZ = (H.z0 + H.z1) / 2;
  const ceilShape = new THREE.Shape();
  ceilShape.moveTo(-H.x, H.z0);
  ceilShape.lineTo(H.x, H.z0);
  ceilShape.lineTo(H.x, H.z1);
  ceilShape.lineTo(-H.x, H.z1);
  ceilShape.closePath();
  const hole = new THREE.Path();
  hole.absarc(0, H.holeZ, H.hole, 0, Math.PI * 2, true);
  ceilShape.holes.push(hole);
  const ceiling = new THREE.ShapeGeometry(ceilShape, 48);
  // the shape is drawn in (x, z): lay it flat, facing down
  ceiling.rotateX(Math.PI / 2);
  ceiling.translate(0, H.h, 0);
  const shaft = new THREE.CylinderGeometry(H.hole, H.hole, H.shaft, 64, 1, true);
  shaft.translate(0, H.h + H.shaft / 2, H.holeZ);
  // the frames the screens hang on, the beam along their tops and the plinths beneath
  const rig: THREE.BufferGeometry[] = [];
  const vents: THREE.BufferGeometry[] = [];
  const bezels: THREE.BufferGeometry[] = [];
  const kicks: THREE.BufferGeometry[] = [];
  for (const w of WALLS) {
    for (let k = -3; k <= 2; k++) rig.push(wallBox(w, 0.07, 5.75, 0.07, (k + 0.5) * PITCH, 0.45 + 5.75 / 2, -0.13));
    rig.push(wallBox(w, 5 * PITCH + 0.2, 0.1, 0.16, 0, 6.15, -0.12));
    rig.push(wallBox(w, 5 * PITCH + 0.2, 0.04, 0.6, 0, 0.47, -0.12));
    vents.push(wallBox(w, 5 * PITCH + 0.2, 0.42, 0.56, 0, 0.23, -0.12));
    kicks.push(wallBox(w, 5 * PITCH + 0.1, 0.025, 0.02, 0, 0.02, 0.17));
    for (let col = -2; col <= 2; col++) for (const y of ROWS) bezels.push(wallBox(w, 2.8, 1.8, 0.08, col * PITCH, y, -0.045));
  }
  const dais = new THREE.CylinderGeometry(1.7, 1.78, 0.32, 72);
  dais.translate(0, 0.16, 0);
  return {
    floor: plane(2 * H.x, depth, -Math.PI / 2, 0, [0, 0, midZ]),
    back: plane(2 * H.x, H.h, 0, 0, [0, H.h / 2, H.z0]),
    front: plane(2 * H.x, H.h, 0, Math.PI, [0, H.h / 2, H.z1]),
    left: plane(depth, H.h, 0, Math.PI / 2, [-H.x, H.h / 2, midZ]),
    right: plane(depth, H.h, 0, -Math.PI / 2, [H.x, H.h / 2, midZ]),
    ceiling,
    shaft,
    rig: mergeGeometries(rig)!,
    vents: mergeGeometries(vents)!,
    bezels: mergeGeometries(bezels)!,
    kicks: mergeGeometries(kicks)!,
    dais,
  };
}

export function GreenRoom({ visible }: { visible: boolean }) {
  return (
    <Suspense fallback={null}>
      <GreenRoomInner visible={visible} />
    </Suspense>
  );
}

function GreenRoomInner({ visible }: { visible: boolean }) {
  const light = DUMP ? null : useRoomLight("green", "hall");
  const probe = useProbe(PROBE.at, PROBE.min, PROBE.max, 256);
  const concrete = useTexture({
    map: `/assets/textures/concrete_wall_008_diff_${Q.texRes}.webp`,
    normalMap: `/assets/textures/concrete_wall_008_nor_${Q.texRes}.webp`,
    roughnessMap: `/assets/textures/concrete_wall_008_rough_${Q.texRes}.webp`,
  });
  const room = useRef<THREE.Group>(null);
  useApplyRoomAO(room, light ?? { uv: {} });
  useEffect(() => {
    if (DUMP) (window as unknown as { __dumpGreen: () => unknown }).__dumpGreen = () => room.current && dumpRoomLight(room.current);
  }, []);

  const geo = useMemo(hallGeometry, []);
  const mats = useMemo(() => {
    const tiled = (rx: number, ry: number) => {
      const out = {} as { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture };
      for (const k of ["map", "normalMap", "roughnessMap"] as const) {
        const t = concrete[k].clone();
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(rx, ry);
        t.anisotropy = 8;
        if (k === "map") t.colorSpace = THREE.SRGBColorSpace;
        t.needsUpdate = true;
        out[k] = t;
      }
      return out;
    };
    const R = <T extends THREE.MeshStandardMaterial>(m: T, k: number) => (light ? probe.use(lightmapped(m, light, EXPOSURE), k, 0) : m);
    const wallT = tiled(4, 3);
    const floorT = tiled(5, 5.5);
    const vent = ventTexture();
    vent.repeat.set(70, 2);
    return {
      wall: R(new THREE.MeshStandardMaterial({ ...wallT, color: "#5d625f", roughness: 1, normalScale: new THREE.Vector2(0.6, 0.6) }), 0.3),
      // polished, sealed concrete: the texture's own grain, a soft wet-look sheen
      floor: R(new THREE.MeshStandardMaterial({ map: floorT.map, normalMap: floorT.normalMap, color: "#6f7472", roughness: 0.16, normalScale: new THREE.Vector2(0.1, 0.1) }), 1),
      ceiling: R(new THREE.MeshStandardMaterial({ ...tiled(4, 4), color: "#3a3d3c", roughness: 1 }), 0.2),
      shaft: R(new THREE.MeshStandardMaterial({ ...tiled(6, 2), color: "#4a4e4c", roughness: 1, side: THREE.BackSide }), 0.2),
      rig: R(new THREE.MeshStandardMaterial({ color: "#2a2e33", metalness: 0.7, roughness: 0.38 }), 0.7),
      vents: R(new THREE.MeshStandardMaterial({ map: vent, color: "#9aa0a6", metalness: 0.6, roughness: 0.45 }), 0.5),
      bezel: R(new THREE.MeshStandardMaterial({ color: "#0d0e10", roughness: 0.42 }), 0.6),
      dais: R(new THREE.MeshStandardMaterial({ color: "#121514", roughness: 0.18 }), 1),
      kick: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 1.5, 0.75) }),
      ring: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.6, 2.4) }),
      daisRing: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 1.4, 0.7) }),
    };
  }, [light, probe, concrete]);

  const screens = useMemo(() => Array.from({ length: 6 }, (_, i) => greenScreenTexture(70 + i)), []);
  const panels = useMemo(() => {
    const out: { pos: [number, number, number]; rot: number; tex: number }[] = [];
    let n = 0;
    for (const w of WALLS)
      for (let col = -2; col <= 2; col++)
        for (const y of ROWS) {
          const a = col * PITCH;
          out.push({ pos: [w.ox + a * Math.cos(w.rot), y, w.oz - a * Math.sin(w.rot)], rot: w.rot, tex: n++ % screens.length });
        }
    return out;
  }, [screens.length]);

  const coin = useRef<THREE.Group>(null);
  const cord = useRef<THREE.Mesh>(null);
  const swing = useRef<THREE.Group>(null);
  const bail = useRef<THREE.Group>(null);
  const cordTex = useMemo(braidTexture, []);
  const motes = useMemo(() => {
    const box = new THREE.Vector3(16, 11, 16);
    const center = new THREE.Vector3(0, 5, 0);
    return { geo: dustGeometry(900, box, center, 14), mat: dustMaterial({ color: "#7dffb0", size: 0.08, opacity: 0.45, box, center, wind: new THREE.Vector3(0, -0.4, 0), turbulence: 0.4, additive: true }) };
  }, []);

  useFrame(({ clock }) => {
    const time = clock.elapsedTime;
    motes.mat.uniforms.uTime.value = time;
    screens.forEach((s, i) => (s.offset.y = (time * (0.05 + i * 0.01)) % 1));
    const u = easeInOut(prog(story.t, GREEN_START, STORY_END - 0.6));
    // the coin hangs on a braided cable from far overhead: it's lowered as you arrive,
    // and the whole thing swings gently, pendulum-like, from the top
    const y = 9 - u * 7.3;
    const len = CORD_TOP - (y + COIN_R + BAIL);
    if (swing.current) {
      swing.current.rotation.z = Math.sin(time * 0.55) * 0.012;
      swing.current.rotation.x = Math.sin(time * 0.43 + 1) * 0.008;
    }
    if (coin.current) {
      coin.current.position.y = -(len + BAIL + COIN_R);
      coin.current.rotation.y = time * 0.5;
    }
    if (bail.current) {
      bail.current.position.y = -(len + BAIL * 0.5);
      bail.current.rotation.y = time * 0.5; // turns with the coin
    }
    // the cord only exists in the green room: from up in the projects it would hang under the coin
    if (cord.current) {
      cord.current.visible = story.t > GREEN_START - 0.2;
      cord.current.position.y = -len / 2;
      cord.current.scale.y = len;
      cordTex.repeat.set(1, len * 9);
    }
  });

  return (
    <group visible={visible}>
      <group ref={room}>
        <mesh geometry={geo.floor} material={mats.floor} userData={{ bake: "floor" }} />
        <mesh geometry={geo.back} material={mats.wall} userData={{ bake: "back" }} />
        <mesh geometry={geo.front} material={mats.wall} userData={{ bake: "front" }} />
        <mesh geometry={geo.left} material={mats.wall} userData={{ bake: "left" }} />
        <mesh geometry={geo.right} material={mats.wall} userData={{ bake: "right" }} />
        <mesh geometry={geo.ceiling} material={mats.ceiling} userData={{ bake: "ceiling" }} />
        <mesh geometry={geo.shaft} material={mats.shaft} userData={{ bake: "shaft", bakeFlip: true }} />
        <mesh geometry={geo.rig} material={mats.rig} userData={{ bake: "rig" }} />
        <mesh geometry={geo.vents} material={mats.vents} userData={{ bake: "vents" }} />
        <mesh geometry={geo.bezels} material={mats.bezel} userData={{ bake: "bezels" }} />
        <mesh geometry={geo.dais} material={mats.dais} userData={{ bake: "dais" }} />
        <mesh geometry={geo.kicks} material={mats.kick} userData={{ emit: 12, emitColor: [0.35, 1, 0.58] }} />
        {/* the ring light round the opening the coin comes down through */}
        <mesh position={[0, H.h - 0.04, H.holeZ]} rotation={[Math.PI / 2, 0, 0]} material={mats.ring} userData={{ emit: 10, emitColor: [0.85, 1, 0.92] }}>
          <torusGeometry args={[H.hole + 0.06, 0.05, 8, 128]} />
        </mesh>
        <mesh position={[0, 0.322, 0]} rotation={[Math.PI / 2, 0, 0]} material={mats.daisRing} userData={{ emit: 14, emitColor: [0.3, 1, 0.55] }}>
          <torusGeometry args={[1.6, 0.011, 8, 192]} />
        </mesh>
        {panels.map((p, i) => (
          <mesh key={i} position={p.pos} rotation={[0, p.rot, 0]} userData={{ emit: 2.2, emitColor: [0.3, 1, 0.58] }}>
            <planeGeometry args={[2.7, 1.7]} />
            <meshBasicMaterial map={screens[p.tex]} color={[1.8, 1.8, 1.8]} />
          </mesh>
        ))}
      </group>
      <group ref={swing} position={[0, CORD_TOP, 0]}>
        <TosCoin ref={coin} scale={COIN_R} />
        <mesh ref={cord}>
          <cylinderGeometry args={[0.026, 0.026, 1, 16, 1, true]} />
          <meshStandardMaterial map={cordTex} bumpMap={cordTex} bumpScale={0.6} color="#d6dde6" metalness={0.9} roughness={0.32} emissive="#1f8a4a" emissiveIntensity={0.35} />
        </mesh>
        {/* where the cable meets the coin: a crimped ferrule and a ring through the coin's rim */}
        <group ref={bail}>
          <mesh position={[0, BAIL * 0.35, 0]}>
            <cylinderGeometry args={[0.045, 0.04, BAIL * 0.5, 20]} />
            <meshStandardMaterial color="#b9c2cc" metalness={1} roughness={0.22} />
          </mesh>
          <mesh position={[0, -BAIL * 0.15, 0]} rotation={[0, Math.PI / 2, 0]}>
            <torusGeometry args={[0.07, 0.016, 12, 32]} />
            <meshStandardMaterial color="#b9c2cc" metalness={1} roughness={0.22} />
          </mesh>
        </group>
      </group>
      <points geometry={motes.geo} material={motes.mat} frustumCulled={false} />
      <ProbeCapture probe={probe} center={PROBE.at} when={inRoom} />
    </group>
  );
}
