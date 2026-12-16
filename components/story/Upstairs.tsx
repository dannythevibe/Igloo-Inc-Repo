import { Suspense, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Warm } from "./WarmGroup";
import * as THREE from "three";
import { B, CORRIDOR, EYE, LIFT, PASSAGE } from "./timeline";
import { smoothstep, story, viewer } from "./store";
import { products } from "./content";
import { MONO, SANS, radialTexture } from "./textures";
import { Passage } from "./Passage";
import { artUrl, fit, prepArt } from "./art";
import { dumpRoomLight, lightmapped, useApplyRoomAO, useRoomLight, type RoomLight } from "./bakedAO";
import { ProbeCapture, useProbe, type ProbeHandle } from "./Probe";

/** ?dumpcorridor / ?dumpcar: hand the room to Blender for its light bake (tools/blender/room_light.py), unbaked. */
const DUMP_CORRIDOR = typeof window !== "undefined" && location.search.includes("dumpcorridor");
const DUMP_CAR = typeof window !== "undefined" && location.search.includes("dumpcar");

/**
 * The way up to the projects: the lift on the lobby's right-hand wall (landing
 * doors, call panel, floor display), the lift car itself (which rides with the
 * camera), and upstairs a long corridor lined with project rooms, ending at the
 * server-room door — the same passage the server room begins in, so stepping
 * through it is seamless.
 */

type B6 = [number, number, number, number, number, number];

function boxes(list: B6[], m?: THREE.Matrix4) {
  const g =
    mergeGeometries(
      list.map(([x0, x1, y0, y1, z0, z1]) => {
        const b = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
        b.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
        return b;
      }),
    ) ?? new THREE.BufferGeometry();
  if (m) g.applyMatrix4(m);
  return g;
}
const merge = (gs: THREE.BufferGeometry[]) => mergeGeometries(gs) ?? new THREE.BufferGeometry();

// ── timing ───────────────────────────────────────────────────────────────────
const groundOpen = (t: number) => smoothstep(B.liftOpen - 0.2, B.liftOpen + 0.15, t) * (1 - smoothstep(B.liftClose - 0.05, B.liftClose + 0.18, t));
const topOpen = (t: number) => smoothstep(B.rideEnd, B.liftArrive + 0.1, t);
const CAR_X = LIFT.carX0; // the car sits just behind the building's outer wall

/** The floor shown on the displays, from the camera's height. */
function floorLabel(camY: number, camX: number) {
  if (camY < 3) return "G";
  return String(Math.min(4, Math.max(1, Math.round((camY - EYE) / 3.5))));
}

function displayTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 96;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const draw = (label: string, moving: boolean) => {
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#07080a";
    ctx.fillRect(0, 0, 256, 96);
    ctx.fillStyle = "#ffb35c";
    ctx.font = `600 58px ${MONO}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 150, 52);
    ctx.font = `600 40px ${SANS}`;
    ctx.globalAlpha = moving ? 1 : 0.25;
    ctx.fillText("▲", 70, 50);
    ctx.globalAlpha = 1;
    t.needsUpdate = true;
  };
  draw("G", false);
  return { tex: t, draw };
}

function plateTexture(room: string, name: string, status: string) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 160;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#1a1b1f";
  ctx.fillRect(0, 0, 256, 160);
  ctx.fillStyle = "#efe9de";
  ctx.font = `500 22px ${MONO}`;
  ctx.globalAlpha = 0.55;
  ctx.fillText(`ROOM ${room}`, 20, 40);
  ctx.globalAlpha = 1;
  ctx.font = `600 34px ${SANS}`;
  ctx.fillText(name.length > 13 ? name.slice(0, 12) + "…" : name, 20, 92);
  ctx.font = `500 18px ${MONO}`;
  ctx.fillStyle = status === "Live" ? "#5fe39a" : status === "Beta" ? "#ffc45c" : "#8fb4ff";
  ctx.fillText(`● ${status.toUpperCase()}`, 20, 132);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function signTexture() {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#111215";
  ctx.fillRect(0, 0, 1024, 256);
  ctx.fillStyle = "#efe9de";
  ctx.font = `600 76px ${SANS}`;
  ctx.fillText("Server Room", 60, 130);
  ctx.font = `500 30px ${MONO}`;
  ctx.globalAlpha = 0.6;
  ctx.fillText("PROJECTS · STRAIGHT AHEAD", 62, 192);
  ctx.globalAlpha = 1;
  ctx.font = `300 120px ${SANS}`;
  ctx.fillText("↑", 870, 160);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ── materials (shared) ───────────────────────────────────────────────────────
function useMats() {
  return useMemo(
    () => ({
      // brushed, not mirror-polished: the sky the scene is lit by mustn't show in them
      steel: new THREE.MeshStandardMaterial({ color: "#a3a6ab", metalness: 0.55, roughness: 0.42, envMapIntensity: 0.3, side: THREE.DoubleSide }),
      darkSteel: new THREE.MeshStandardMaterial({ color: "#2b2e33", metalness: 0.6, roughness: 0.4, envMapIntensity: 0.3, side: THREE.DoubleSide }),
      bronze: new THREE.MeshStandardMaterial({ color: "#6e5536", metalness: 0.7, roughness: 0.38, envMapIntensity: 0.4 }),
      // the car is seen from inside, so its boxes draw both faces
      carWall: new THREE.MeshStandardMaterial({ color: "#8c8e92", metalness: 0.5, roughness: 0.35, envMapIntensity: 0.25, side: THREE.DoubleSide }),
      carFloor: new THREE.MeshStandardMaterial({ color: "#2a2724", roughness: 0.35, metalness: 0.1, side: THREE.DoubleSide }),
      wall: new THREE.MeshStandardMaterial({ color: "#d9d4cb", roughness: 0.92 }),
      floor: new THREE.MeshStandardMaterial({ color: "#5b5650", roughness: 0.18, metalness: 0.05, envMapIntensity: 0.6 }),
      ceiling: new THREE.MeshStandardMaterial({ color: "#e2ddd5", roughness: 1 }),
      skirting: new THREE.MeshStandardMaterial({ color: "#2a2a2c", roughness: 0.6 }),
      veneer: new THREE.MeshStandardMaterial({ color: "#5b3f2b", roughness: 0.55, metalness: 0.05 }),
      frost: new THREE.MeshStandardMaterial({ color: "#5d6368", emissive: "#ffe2bd", emissiveIntensity: 0.3, roughness: 0.6 }),
      panel: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.25, 2.0) }),
      led: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.0, 1.3) }),
      button: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.5, 0.7) }),
      pool: new THREE.MeshBasicMaterial({ map: radialTexture(), color: new THREE.Color(0.3, 0.26, 0.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    }),
    [],
  );
}
type Mats = ReturnType<typeof useMats>;

/** Brushed stainless: fine vertical grain, as roughness (the doors catch the light in streaks). */
function brushedTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#6e6e6e";
  ctx.fillRect(0, 0, 256, 256);
  const r = rng(77);
  for (let i = 0; i < 900; i++) {
    const v = 70 + r() * 90;
    ctx.fillStyle = `rgba(${v},${v},${v},${0.25 + r() * 0.35})`;
    ctx.fillRect(r() * 256, r() * 256 - 40, 0.6 + r() * 1.2, 40 + r() * 220);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 1);
  return t;
}

/** The ground-floor lift lobby's probe: by the lifts, projected onto the lobby out to the lift wall. */
const LPROBE = {
  at: [13, 1.7, LIFT.z] as THREE.Vector3Tuple,
  min: [-34, 0, -14] as THREE.Vector3Tuple,
  max: [LIFT.wallX, 12, 2] as THREE.Vector3Tuple,
};
const nearLifts = (cam: THREE.Camera) => viewer.inside && !viewer.upstairs && cam.position.x > 4 && cam.position.x < LIFT.wallX;

/** The landing as the lobby sees it: brushed steel doors and a bronze portal reflecting the lobby. */
function useGroundMats(mats: Mats) {
  const probe = useProbe(LPROBE.at, LPROBE.min, LPROBE.max, 256);
  const m = useMemo(() => {
    const brushed = brushedTexture();
    return {
      ...mats,
      steel: probe.use(new THREE.MeshStandardMaterial({ color: "#c4c7cb", metalness: 1, roughness: 1, roughnessMap: brushed, side: THREE.DoubleSide }), 1.0),
      bronze: probe.use(new THREE.MeshStandardMaterial({ color: "#8a6a42", metalness: 1, roughness: 0.3 }), 1.0),
      darkSteel: probe.use(new THREE.MeshStandardMaterial({ color: "#2b2e33", metalness: 0.8, roughness: 0.3 }), 0.8),
    };
  }, [mats, probe]);
  return { mats: m, probe };
}

// ── the landing: portal, sliding doors, call panel, display ──────────────────
/** Built facing -x (into the lobby / corridor), centred on the door at local z = 0, floor at y = 0. */
function Landing({ mats, display, open }: { mats: Mats; display: THREE.Texture; open: (t: number) => number }) {
  const { doorW: w, doorH: h } = LIFT;
  const left = useRef<THREE.Mesh>(null);
  const right = useRef<THREE.Mesh>(null);
  const portal = useMemo(
    () =>
      boxes([
        // a deep bronze portal with returns into the wall
        [-0.05, 0.12, 0, h + 0.18, -w / 2 - 0.18, -w / 2],
        [-0.05, 0.12, 0, h + 0.18, w / 2, w / 2 + 0.18],
        [-0.05, 0.12, h, h + 0.18, -w / 2 - 0.18, w / 2 + 0.18],
        // jambs and head lining the reveal back to the car
        [0.12, CAR_X - LIFT.wallX + 0.1, 0, h, -w / 2 - 0.04, -w / 2],
        [0.12, CAR_X - LIFT.wallX + 0.1, 0, h, w / 2, w / 2 + 0.04],
        [0.12, CAR_X - LIFT.wallX + 0.1, h, h + 0.04, -w / 2, w / 2],
        // threshold
        [-0.25, 0.12, 0, 0.02, -w / 2, w / 2],
      ]),
    [w, h],
  );
  const leaf = useMemo(() => new THREE.BoxGeometry(0.04, h, w / 2 + 0.1), [w, h]);
  useFrame(() => {
    const o = open(story.t);
    if (left.current) left.current.position.z = -w / 4 - o * (w / 2 - 0.02);
    if (right.current) right.current.position.z = w / 4 + o * (w / 2 - 0.02);
  });
  return (
    <group>
      <mesh geometry={portal} material={mats.bronze} />
      <mesh ref={left} geometry={leaf} material={mats.steel} position={[0.08, h / 2, -w / 4]} />
      <mesh ref={right} geometry={leaf} material={mats.steel} position={[0.095, h / 2, w / 4]} />
      {/* the floor display over the doors */}
      <mesh position={[-0.06, h + 0.42, 0]} rotation={[0, -Math.PI / 2, 0]}>
        <planeGeometry args={[0.62, 0.23]} />
        <meshBasicMaterial map={display} toneMapped={false} />
      </mesh>
      {/* call panel */}
      <mesh position={[-0.02, 1.2, w / 2 + 0.55]} material={mats.darkSteel}>
        <boxGeometry args={[0.03, 0.34, 0.16]} />
      </mesh>
      {[0.07, -0.07].map((dy) => (
        <mesh key={dy} position={[-0.045, 1.2 + dy, w / 2 + 0.55]} rotation={[0, -Math.PI / 2, 0]} material={mats.button}>
          <circleGeometry args={[0.025, 16]} />
        </mesh>
      ))}
    </group>
  );
}

// ── the car ──────────────────────────────────────────────────────────────────
/** The car's reflection probe, in the car's own space (the car rides; the probe's box rides with it). */
const CAR_IN = { x0: CAR_X + 0.08, x1: CAR_X + 0.08 + LIFT.carD, zc: LIFT.z };
const CARPROBE = {
  at: [(CAR_IN.x0 + CAR_IN.x1) / 2, 1.45, LIFT.z] as THREE.Vector3Tuple,
  min: [CAR_IN.x0, 0, LIFT.z - LIFT.carW / 2] as THREE.Vector3Tuple,
  max: [CAR_IN.x1, LIFT.carH, LIFT.z + LIFT.carW / 2] as THREE.Vector3Tuple,
};
/** Photograph the car from inside, at the ground floor (where the probe is). */
const carAtGround = (cam: THREE.Camera) => viewer.inside && cam.position.x > CAR_X + 0.1 && cam.position.y < EYE + 0.05;

function Car({ mats, display }: { mats: Mats; display: THREE.Texture }) {
  const { doorW: w, doorH: h, carD: d, carW: cw, carH: ch } = LIFT;
  const car = useRef<THREE.Group>(null);
  const light = DUMP_CAR ? null : useRoomLight("upstairs", "car");
  const probe = useProbe(CARPROBE.at, CARPROBE.min, CARPROBE.max, 256);
  // the car's own copies (the landings share the originals): lit by the bake, reflecting the car
  const cm = useMemo(() => {
    const R = <T extends THREE.MeshStandardMaterial>(m: T, k: number) => (light ? probe.use(lightmapped(m, light, CAR_EXPOSURE), k, 0) : m);
    return {
      wall: R(mats.carWall.clone(), 0.7),
      floor: R(mats.carFloor.clone(), 0.8),
      dark: R(mats.darkSteel.clone(), 0.6),
      steel: R(mats.steel.clone(), 0.9),
    };
  }, [mats, light, probe]);
  useApplyRoomAO(car, light ?? { uv: {} });
  useEffect(() => {
    if (!DUMP_CAR) return;
    (window as unknown as { __dumpCar: () => unknown }).__dumpCar = () => car.current && dumpRoomLight(car.current);
  }, []);
  const left = useRef<THREE.Mesh>(null);
  const right = useRef<THREE.Mesh>(null);
  const geo = useMemo(() => {
    const x0 = 0.08;
    const x1 = x0 + d;
    const walls = boxes([
      [x1, x1 + 0.05, 0, ch, -cw / 2, cw / 2], // back
      [x0, x1, 0, ch, -cw / 2 - 0.05, -cw / 2], // sides
      [x0, x1, 0, ch, cw / 2, cw / 2 + 0.05],
      // front wall around the door
      [x0, x0 + 0.05, 0, ch, -cw / 2, -w / 2],
      [x0, x0 + 0.05, 0, ch, w / 2, cw / 2],
      [x0, x0 + 0.05, h, ch, -w / 2, w / 2],
    ]);
    const floor = boxes([[x0, x1, -0.05, 0, -cw / 2, cw / 2]]);
    const ceiling = boxes([[x0, x1, ch, ch + 0.05, -cw / 2, cw / 2]]);
    const trim = boxes([
      // handrails on the back and sides, skirting
      [x1 - 0.06, x1 - 0.02, 0.92, 0.96, -cw / 2 + 0.1, cw / 2 - 0.1],
      [x0 + 0.3, x1 - 0.1, 0.92, 0.96, -cw / 2 + 0.02, -cw / 2 + 0.06],
      [x0 + 0.3, x1 - 0.1, 0.92, 0.96, cw / 2 - 0.06, cw / 2 - 0.02],
      [x0, x1, 0, 0.1, -cw / 2, -cw / 2 + 0.015],
      [x0, x1, 0, 0.1, cw / 2 - 0.015, cw / 2],
      // panel joints on the walls
      ...[0.6, 1.2, 1.8].map((x): B6 => [x0 + x, x0 + x + 0.01, 0.1, ch, -cw / 2, -cw / 2 + 0.006]),
      ...[0.6, 1.2, 1.8].map((x): B6 => [x0 + x, x0 + x + 0.01, 0.1, ch, cw / 2 - 0.006, cw / 2]),
    ]);
    const light = merge([0.5, 1.2, 1.9].map((x) => new THREE.PlaneGeometry(0.42, cw - 0.5).rotateX(Math.PI / 2).translate(x0 + x, ch - 0.01, 0)));
    return { walls, floor, ceiling, trim, light };
  }, [w, h, d, cw, ch]);
  const leaf = useMemo(() => new THREE.BoxGeometry(0.035, h + 0.06, w / 2 + 0.1), [w, h]);

  useFrame(({ camera }) => {
    const g = car.current;
    if (!g) return;
    g.visible = viewer.inside;
    // the car rides with the camera whenever the camera is in it
    const inCar = camera.position.x > CAR_X + 0.1;
    const y = inCar ? THREE.MathUtils.clamp(camera.position.y - EYE, 0, LIFT.upY) : camera.position.y > 8 ? LIFT.upY : 0;
    g.position.y = y;
    // the reflections ride up with the car
    probe.box.uProbePos.value.set(CARPROBE.at[0], CARPROBE.at[1] + y, CARPROBE.at[2]);
    probe.box.uProbeMin.value.set(CARPROBE.min[0], CARPROBE.min[1] + y, CARPROBE.min[2]);
    probe.box.uProbeMax.value.set(CARPROBE.max[0], CARPROBE.max[1] + y, CARPROBE.max[2]);
    const o = y < 0.01 ? groundOpen(story.t) : y > LIFT.upY - 0.01 ? topOpen(story.t) : 0;
    if (left.current) left.current.position.z = -w / 4 - o * (w / 2 - 0.03);
    if (right.current) right.current.position.z = w / 4 + o * (w / 2 - 0.03);
  });

  return (
    <group ref={car} position={[CAR_X, 0, LIFT.z]}>
      <ProbeCapture probe={probe} center={CARPROBE.at} when={carAtGround} />
      <mesh geometry={geo.walls} material={cm.wall} userData={{ bake: "carWalls" }} />
      <mesh geometry={geo.floor} material={cm.floor} userData={{ bake: "carFloor" }} />
      <mesh geometry={geo.ceiling} material={cm.dark} userData={{ bake: "carCeiling" }} />
      <mesh geometry={geo.trim} material={cm.dark} userData={{ bake: "carTrim" }} />
      <mesh geometry={geo.light} material={mats.panel} />
      <mesh ref={left} geometry={leaf} material={cm.steel} position={[0.04, h / 2, -w / 4]} userData={{ bake: "carDoorL" }} />
      <mesh ref={right} geometry={leaf} material={cm.steel} position={[0.052, h / 2, w / 4]} userData={{ bake: "carDoorR" }} />
      <CarInterior light={light} probe={probe} />
      {/* button panel and display beside the door, inside */}
      <group position={[0.16, 0, w / 2 + 0.28]}>
        <mesh position={[0, 1.25, 0]} material={mats.darkSteel}>
          <boxGeometry args={[0.03, 0.7, 0.22]} />
        </mesh>
        <mesh position={[0.02, 1.52, 0]} rotation={[0, Math.PI / 2, 0]}>
          <planeGeometry args={[0.18, 0.07]} />
          <meshBasicMaterial map={display} toneMapped={false} />
        </mesh>
        {[0, 1, 2, 3, 4].map((i) => (
          <mesh key={i} position={[0.02, 1.0 + i * 0.085, 0]} rotation={[0, Math.PI / 2, 0]} material={mats.button} userData={{ emit: 4 }}>
            <circleGeometry args={[0.018, 14]} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

// ── the car's bespoke interior ───────────────────────────────────────────────
/** The car floor: dark stone with a bronze border inlay and the TOS mark in a medallion. */
function carFloorTexture(mark: HTMLImageElement | null) {
  const S = 1024;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const x = c.getContext("2d")!;
  const g = x.createLinearGradient(0, 0, S, S);
  g.addColorStop(0, "#1b1a19");
  g.addColorStop(1, "#0f0e0d");
  x.fillStyle = g;
  x.fillRect(0, 0, S, S);
  // faint veining
  const r = rng(5);
  x.strokeStyle = "rgba(200,190,175,0.07)";
  for (let i = 0; i < 26; i++) {
    x.lineWidth = 0.6 + r() * 1.6;
    x.beginPath();
    let px = r() * S, py = r() * S;
    x.moveTo(px, py);
    for (let k = 0; k < 8; k++) x.lineTo((px += (r() - 0.3) * 160), (py += (r() - 0.5) * 120));
    x.stroke();
  }
  // bronze border, a second fine line, and the medallion
  x.strokeStyle = "#a07a4c";
  x.lineWidth = 10;
  x.strokeRect(70, 70, S - 140, S - 140);
  x.lineWidth = 3;
  x.strokeRect(100, 100, S - 200, S - 200);
  x.lineWidth = 6;
  x.beginPath();
  x.arc(S / 2, S / 2, 210, 0, Math.PI * 2);
  x.stroke();
  x.lineWidth = 2;
  x.beginPath();
  x.arc(S / 2, S / 2, 186, 0, Math.PI * 2);
  x.stroke();
  if (mark) {
    x.globalAlpha = 0.55;
    x.drawImage(mark, S / 2 - 140, S / 2 - 140, 280, 280);
    x.globalAlpha = 1;
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The mirror's etching: the TOS mark, faint, as if frosted into the glass. */
function etchTexture(mark: HTMLImageElement | null) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 820;
  const x = c.getContext("2d")!;
  x.fillStyle = "#000";
  x.fillRect(0, 0, 512, 820);
  if (mark) {
    x.globalAlpha = 0.9;
    x.drawImage(mark, 156, 250, 200, 200);
  }
  x.globalAlpha = 1;
  x.fillStyle = "#fff";
  x.font = `600 30px ${SANS}`;
  x.textAlign = "center";
  x.fillText("TOS LABS", 256, 510);
  return new THREE.CanvasTexture(c);
}

/** How bright the car's baked light is shown. */
const CAR_EXPOSURE = 2.1;

function CarInterior({ light, probe }: { light: RoomLight | null; probe: ProbeHandle }) {
  const { carD: d, carW: cw, carH: ch } = LIFT;
  const x0 = 0.08;
  const x1 = x0 + d;
  const zi = cw / 2 - 0.012; // just inside the side walls
  const mark = useMemo(() => {
    const img = new Image();
    img.src = "/assets/brand/tos-mark-white.png";
    return img;
  }, []);
  const tex = useMemo(() => {
    const floor = carFloorTexture(null);
    const etch = etchTexture(null);
    // draw the mark in once it has loaded (one more upload each)
    mark.onload = () => {
      const f = carFloorTexture(mark);
      floor.image = f.image;
      floor.needsUpdate = true;
      const e = etchTexture(mark);
      etch.image = e.image;
      etch.needsUpdate = true;
    };
    return { floor, etch, walnut: walnutTexture() };
  }, [mark]);
  const geo = useMemo(() => {
    const wood: THREE.BufferGeometry[] = [];
    const bronze: THREE.BufferGeometry[] = [];
    const led: THREE.BufferGeometry[] = [];
    // three walnut panels down each side, with bronze reveals between them
    const xs = [x0 + 0.3, x0 + 1.0, x0 + 1.7, x1 - 0.05];
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const a = xs[i] + 0.012, b = xs[i + 1] - 0.012;
        // facing into the car: +z on the left wall, -z on the right
        const g = new THREE.PlaneGeometry(b - a, ch - 0.32);
        if (s > 0) g.rotateY(Math.PI);
        wood.push(g.translate((a + b) / 2, 0.14 + (ch - 0.32) / 2, s * zi));
      }
      for (const x of xs) bronze.push(new THREE.BoxGeometry(0.014, ch - 0.3, 0.008).translate(x, 0.14 + (ch - 0.3) / 2, s * (zi - 0.002)));
      // the handrail on standoffs
      bronze.push(new THREE.CylinderGeometry(0.018, 0.018, d - 0.5, 16).rotateZ(Math.PI / 2).translate(x0 + 0.25 + (d - 0.5) / 2, 0.94, s * (zi - 0.07)));
      for (const x of [x0 + 0.45, x1 - 0.35]) bronze.push(new THREE.CylinderGeometry(0.008, 0.008, 0.07, 10).rotateX(Math.PI / 2).translate(x, 0.94, s * (zi - 0.035)));
      // a skirting of bronze, and a lit cove in each back corner
      bronze.push(new THREE.BoxGeometry(d - 0.05, 0.12, 0.01).translate(x0 + d / 2, 0.07, s * (zi - 0.004)));
      led.push(new THREE.BoxGeometry(0.012, ch - 0.3, 0.012).translate(x1 - 0.025, 0.14 + (ch - 0.3) / 2, s * (zi - 0.02)));
    }
    // the back wall: walnut either side of a bronze-framed mirror
    for (const s of [-1, 1]) {
      const w = cw / 2 - 0.66;
      wood.push(new THREE.PlaneGeometry(w, ch - 0.32).rotateY(-Math.PI / 2).translate(x1 - 0.012, 0.14 + (ch - 0.32) / 2, s * (0.66 + w / 2)));
    }
    const mirror = new THREE.PlaneGeometry(1.2, 1.95).rotateY(-Math.PI / 2).translate(x1 - 0.014, 0.42 + 0.975, 0);
    const etch = mirror.clone().translate(-0.002, 0, 0);
    for (const [y, h] of [[0.42 - 0.02, 0.04], [0.42 + 1.95 + 0.02, 0.04]] as const) bronze.push(new THREE.BoxGeometry(0.02, h, 1.28).translate(x1 - 0.02, y, 0));
    for (const s of [-1, 1]) bronze.push(new THREE.BoxGeometry(0.02, 2.03, 0.04).translate(x1 - 0.02, 0.42 + 0.975, s * 0.62));
    // the ceiling: a dark coffer with a lit ring and four downlights
    const coffer = new THREE.PlaneGeometry(d - 0.1, cw - 0.1).rotateX(Math.PI / 2).translate(x0 + d / 2, ch - 0.015, 0);
    led.push(new THREE.TorusGeometry(0.62, 0.012, 8, 96).rotateX(Math.PI / 2).translate(x0 + d / 2, ch - 0.03, 0));
    for (const [dx, dz] of [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]]) led.push(new THREE.CircleGeometry(0.035, 16).rotateX(Math.PI / 2).translate(x0 + d / 2 + dx, ch - 0.02, dz));
    const floor = new THREE.PlaneGeometry(d - 0.02, cw - 0.02).rotateX(-Math.PI / 2).translate(x0 + d / 2, 0.003, 0);
    return { wood: mergeGeometries(wood)!, bronze: mergeGeometries(bronze)!, led: mergeGeometries(led)!, mirror, etch, coffer, floor };
  }, [d, cw, ch, x1, zi]);
  const m = useMemo(() => {
    const R = <T extends THREE.MeshStandardMaterial>(mat: T, k: number) => (light ? probe.use(lightmapped(mat, light, CAR_EXPOSURE), k, 0) : mat);
    return {
      wood: R(new THREE.MeshStandardMaterial({ map: tex.walnut, color: "#c9b3a0", roughness: 0.36, metalness: 0.05 }), 0.45),
      bronze: R(new THREE.MeshStandardMaterial({ color: "#9a7448", metalness: 1, roughness: 0.24 }), 1.3),
      led: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.25, 1.8), toneMapped: false }),
      // a real mirror: the car reflected in it (no lightmap: a mirror has no diffuse light of its own)
      mirror: light ? probe.use(new THREE.MeshStandardMaterial({ color: "#d8dadc", metalness: 1, roughness: 0.02 }), 1.0, 0) : new THREE.MeshStandardMaterial({ color: "#14161a", metalness: 1, roughness: 0.06, envMapIntensity: 1.2 }),
      etch: new THREE.MeshBasicMaterial({ alphaMap: tex.etch, color: new THREE.Color(0.75, 0.72, 0.66), transparent: true, opacity: 0.35, depthWrite: false }),
      coffer: R(new THREE.MeshStandardMaterial({ color: "#0d0e10", roughness: 0.6 }), 0.3),
      floor: R(new THREE.MeshStandardMaterial({ map: tex.floor, roughness: 0.14, metalness: 0.2, envMapIntensity: 1.0 }), 1.0),
    };
  }, [tex, light, probe]);
  return (
    <group>
      <mesh geometry={geo.floor} material={m.floor} userData={{ bake: "carStone" }} />
      <mesh geometry={geo.wood} material={m.wood} userData={{ bake: "carWood" }} />
      <mesh geometry={geo.bronze} material={m.bronze} userData={{ bake: "carBronze" }} />
      <mesh geometry={geo.mirror} material={m.mirror} />
      <mesh geometry={geo.etch} material={m.etch} />
      <mesh geometry={geo.coffer} material={m.coffer} userData={{ bake: "carCoffer" }} />
      <mesh geometry={geo.led} material={m.led} userData={{ emit: 30 }} />
    </group>
  );
}

// ── the corridor ─────────────────────────────────────────────────────────────
const ROOM_XS = [13, 8.6, 4.2, -0.2, -4.6, -9, -13.4, -17.4];
const EXTRA = ["Kora", "Atlas", "Mosaic", "Ember", "Harbour", "Lumen", "Okapi", "Sable", "Tidal", "Vesper"];
/** Prints hung in alternate gaps between the doors (portrait works from the gallery's set). */
const PRINTS = ["wanderer", "milkmaid", "parasol", "cafe_terrace", "ballet_class", "flaming_june"];
const PRINT_ASPECT: Record<string, number> = { wanderer: 0.7795, milkmaid: 0.892, parasol: 0.805, cafe_terrace: 0.7975, ballet_class: 0.8707, flaming_june: 0.9992 };

function rng(seed: number) {
  return () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
}

/** Dark walnut: long, slightly wavering grain. */
function walnutTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 1024;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#3b2618";
  ctx.fillRect(0, 0, 256, 1024);
  const r = rng(17);
  for (let i = 0; i < 140; i++) {
    const x = r() * 256;
    const wv = 2 + r() * 6;
    const light = r() > 0.55;
    ctx.strokeStyle = light ? `rgba(120,80,48,${0.12 + r() * 0.2})` : `rgba(16,9,5,${0.15 + r() * 0.3})`;
    ctx.lineWidth = 0.6 + r() * 2.6;
    ctx.beginPath();
    for (let y = 0; y <= 1024; y += 32) ctx.lineTo(x + Math.sin(y * 0.006 + i) * wv, y);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Plaster: a soft, uneven trowelled surface (used as bump and roughness). */
function plasterTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, 512, 512);
  const r = rng(5);
  for (let i = 0; i < 2600; i++) {
    const v = 100 + r() * 60;
    ctx.fillStyle = `rgba(${v},${v},${v},${0.05 + r() * 0.08})`;
    const x = r() * 512;
    const y = r() * 512;
    const rad = 4 + r() * 26;
    for (const [dx, dy] of [[0, 0], [512, 0], [-512, 0], [0, 512], [0, -512]]) {
      ctx.beginPath();
      ctx.ellipse(x + dx, y + dy, rad * 1.6, rad, r() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 1.2);
  return t;
}

/** The runner: charcoal wool with two fine bronze borders (u runs along the corridor). */
function runnerTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#26231f";
  ctx.fillRect(0, 0, 256, 256);
  const r = rng(29);
  for (let i = 0; i < 4000; i++) {
    const v = 30 + r() * 30;
    ctx.fillStyle = `rgba(${v + 6},${v + 3},${v},0.35)`;
    ctx.fillRect(r() * 256, r() * 256, 1 + r() * 2, 1);
  }
  ctx.fillStyle = "#151311";
  ctx.fillRect(0, 0, 256, 14);
  ctx.fillRect(0, 242, 256, 14);
  ctx.fillStyle = "#8a6a43";
  ctx.fillRect(0, 22, 256, 3);
  ctx.fillRect(0, 231, 256, 3);
  ctx.fillRect(0, 30, 256, 1);
  ctx.fillRect(0, 225, 256, 1);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** How bright the baked light is shown (1 = as Blender traced it). */
const CORRIDOR_EXPOSURE = 1.35;

/** Corridor-only materials: darker, quieter and less reflective than the lobby's, so it reads moody, not washed out. */
function useCorridorMats(light: RoomLight | null, probe: ProbeHandle) {
  return useMemo(() => {
    const plaster = plasterTexture();
    const walnut = walnutTexture();
    const runner = runnerTexture();
    const glow = radialTexture();
    // lit by the bake alone (when there is one), reflecting the corridor itself
    const L = <T extends THREE.MeshStandardMaterial>(m: T) => lightmapped(m, light, CORRIDOR_EXPOSURE);
    const R = <T extends THREE.MeshStandardMaterial>(m: T, k: number) => (light ? probe.use(L(m), k, 0) : m);
    return {
      wall: L(new THREE.MeshStandardMaterial({ color: "#6f665d", roughness: 0.95, bumpMap: plaster, bumpScale: 0.6, roughnessMap: plaster, envMapIntensity: 0.1 })),
      floor: R(new THREE.MeshStandardMaterial({ color: "#2a221c", roughness: 0.2, metalness: 0.05, envMapIntensity: 0.22 }), 1.0),
      void: new THREE.MeshBasicMaterial({ color: "#0b0a09" }),
      slat: L(new THREE.MeshStandardMaterial({ map: walnut, color: "#9a7a62", roughness: 0.62, envMapIntensity: light ? 0 : 0.15 })),
      leaf: R(new THREE.MeshStandardMaterial({ map: walnut, roughness: 0.42, envMapIntensity: 0.2 }), 0.5),
      black: R(new THREE.MeshStandardMaterial({ color: "#121214", metalness: 0.55, roughness: 0.38, envMapIntensity: 0.2 }), 0.8),
      bronze: R(new THREE.MeshStandardMaterial({ color: "#7a5c38", metalness: 0.85, roughness: 0.3, envMapIntensity: 0.35 }), 1.2),
      gap: new THREE.MeshBasicMaterial({ color: "#060505" }),
      rug: L(new THREE.MeshStandardMaterial({ map: runner, color: "#8a7462", roughness: 1, envMapIntensity: 0 })),
      slot: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.3, 1.75, 1.15) }),
      // baked light: warm washes on the walls and pools on the floor, added on top
      wash: new THREE.MeshBasicMaterial({ map: glow, color: new THREE.Color(0.55, 0.38, 0.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      pool: new THREE.MeshBasicMaterial({ map: glow, color: new THREE.Color(0.26, 0.18, 0.1), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      leafGreen: new THREE.MeshStandardMaterial({ color: "#2d4029", roughness: 0.7, side: THREE.DoubleSide }),
      pot: L(new THREE.MeshStandardMaterial({ color: "#2a2826", roughness: 0.85 })),
    };
  }, [light, probe]);
}

/** One framed print, lit from above. */
function Print({ slug, pos, rotY, light }: { slug: string; pos: [number, number, number]; rotY: number; light: RoomLight | null }) {
  const t = useTexture(artUrl(slug));
  useMemo(() => prepArt(t), [t]);
  const { w, h } = fit(PRINT_ASPECT[slug] ?? 0.8, 0.95, 1.2);
  const mat = useMemo(() => lightmapped(new THREE.MeshStandardMaterial({ map: t, roughness: 0.85, envMapIntensity: 0.1 }), light, CORRIDOR_EXPOSURE), [t, light]);
  // the prints arrive after the room (their images stream in): each takes its baked UVs itself
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(w, h).toNonIndexed();
    const uv = light?.uv[`print_${slug}`];
    if (uv && uv.length === g.attributes.position.count * 2) g.setAttribute("uv1", new THREE.Float32BufferAttribute(uv, 2));
    return g;
  }, [w, h, light, slug]);
  return <mesh position={pos} rotation={[0, rotY, 0]} geometry={geo} material={mat} userData={{ bake: `print_${slug}` }} />;
}

/** The corridor's reflection probe: mid-corridor at eye height, projected onto the corridor's box. */
const CPROBE = {
  at: [-2, CORRIDOR.y + 1.7, CORRIDOR.z] as THREE.Vector3Tuple,
  min: [CORRIDOR.x0, CORRIDOR.y, CORRIDOR.z - CORRIDOR.w / 2] as THREE.Vector3Tuple,
  max: [CORRIDOR.x1, CORRIDOR.y + CORRIDOR.h, CORRIDOR.z + CORRIDOR.w / 2] as THREE.Vector3Tuple,
};
const inCorridor = (cam: THREE.Camera) => viewer.inside && cam.position.y > CORRIDOR.y + 1 && cam.position.x < CORRIDOR.x1 - 0.2;

function Corridor({ mats, light }: { mats: Mats; light: RoomLight | null }) {
  const { x0, x1, z, w, h, y } = CORRIDOR;
  const zL = z + w / 2; // the two long walls
  const zR = z - w / 2;
  const probe = useProbe(CPROBE.at, CPROBE.min, CPROBE.max, 256);
  const c = useCorridorMats(light, probe);
  const rooms = useMemo(() => {
    const list: { x: number; side: 1 | -1; room: string; name: string; status: string }[] = [];
    let n = 0;
    for (const x of ROOM_XS)
      for (const side of [1, -1] as const) {
        const p = products[n];
        const name = p ? p.name : EXTRA[(n - products.length) % EXTRA.length];
        const status = p ? p.status : ["Live", "Beta", "In the lab"][n % 3];
        list.push({ x, side, room: `2.${String(n + 1).padStart(2, "0")}`, name, status });
        n++;
      }
    return list;
  }, []);
  const plates = useMemo(() => rooms.map((r) => plateTexture(r.room, r.name, r.status)), [rooms]);
  const sign = useMemo(signTexture, []);

  /** The gaps between doors: alternately a framed print or a bronze light fin. */
  const gaps = useMemo(() => {
    const out: { x: number; side: 1 | -1; kind: "print" | "fin"; slug?: string }[] = [];
    let k = 0;
    for (const side of [1, -1] as const)
      for (let i = 0; i < ROOM_XS.length - 1; i++) {
        const x = ROOM_XS[i + 1] + 2.5;
        const print = (i + (side > 0 ? 0 : 1)) % 2 === 0;
        out.push({ x, side, kind: print && k < PRINTS.length ? "print" : "fin", slug: print && k < PRINTS.length ? PRINTS[k++] : undefined });
      }
    return out;
  }, []);

  const geo = useMemo(() => {
    const L = x1 - x0;
    const cx = (x0 + x1) / 2;
    // local → world for something on a long wall, facing into the corridor
    const onWall = (x: number, side: 1 | -1) => {
      const m = new THREE.Matrix4().makeTranslation(x, y, side > 0 ? zL : zR);
      if (side > 0) m.multiply(new THREE.Matrix4().makeRotationY(Math.PI));
      return m;
    };
    const shell = merge([
      // walls (the end at x1 has the lift opening; the end at x0 the server-room passage)
      new THREE.PlaneGeometry(L, h).rotateY(Math.PI).translate(cx, y + h / 2, zL),
      new THREE.PlaneGeometry(L, h).translate(cx, y + h / 2, zR),
      // lift end
      new THREE.PlaneGeometry(w / 2 - LIFT.doorW / 2 - 0.18, h).rotateY(-Math.PI / 2).translate(x1, y + h / 2, z - (w / 4 + LIFT.doorW / 4 + 0.09)),
      new THREE.PlaneGeometry(w / 2 - LIFT.doorW / 2 - 0.18, h).rotateY(-Math.PI / 2).translate(x1, y + h / 2, z + (w / 4 + LIFT.doorW / 4 + 0.09)),
      new THREE.PlaneGeometry(LIFT.doorW + 0.36, h - LIFT.doorH - 0.18).rotateY(-Math.PI / 2).translate(x1, y + (LIFT.doorH + 0.18 + h) / 2, z),
      // passage end: the strips either side of, and the band above, the passage mouth
      new THREE.PlaneGeometry(w / 2 - PASSAGE.width / 2, h).rotateY(Math.PI / 2).translate(x0, y + h / 2, z - (w / 4 + PASSAGE.width / 4)),
      new THREE.PlaneGeometry(w / 2 - PASSAGE.width / 2, h).rotateY(Math.PI / 2).translate(x0, y + h / 2, z + (w / 4 + PASSAGE.width / 4)),
      new THREE.PlaneGeometry(PASSAGE.width, h - PASSAGE.height).rotateY(Math.PI / 2).translate(x0, y + (PASSAGE.height + h) / 2, z),
    ]);
    // plaster UVs in metres, so the texture keeps its scale on every wall
    {
      const pos = shell.attributes.position as THREE.BufferAttribute;
      const nor = shell.attributes.normal as THREE.BufferAttribute;
      const uv = shell.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const along = Math.abs(nor.getZ(i)) > 0.5 ? pos.getX(i) : pos.getZ(i);
        uv.setXY(i, along / 4, (pos.getY(i) - y) / h);
      }
    }
    const floor = new THREE.PlaneGeometry(L, w).rotateX(-Math.PI / 2).translate(cx, y + 0.005, z);
    const runner = new THREE.PlaneGeometry(L - 1.2, 1.5).rotateX(-Math.PI / 2).translate(cx - 0.4, y + 0.009, z);
    (runner.attributes.uv as THREE.BufferAttribute).array.forEach((_, i, a) => i % 2 === 0 && ((a as Float32Array)[i] *= (L - 1.2) / 1.6));
    // a dark void above the timber slats
    const ceiling = new THREE.PlaneGeometry(L, w).rotateX(Math.PI / 2).translate(cx, y + h, z);
    // timber slats along the corridor, with two recessed light slots between them
    const slats: B6[] = [];
    const slotZ = [z - 0.62, z + 0.62];
    for (let zz = zR + 0.05; zz < zL - 0.03; zz += 0.085) {
      if (slotZ.some((s) => Math.abs(zz - s) < 0.09)) continue;
      slats.push([x0, x1, y + h - 0.09, y + h - 0.015, zz - 0.022, zz + 0.022]);
    }
    const slots = boxes(slotZ.map((s) => [x0 + 0.3, x1 - 0.3, y + h - 0.035, y + h - 0.025, s - 0.035, s + 0.035] as B6));
    // skirting: a dark plinth with a shadow gap above it
    const skirting = boxes([
      [x0, x1, y, y + 0.08, zL - 0.012, zL],
      [x0, x1, y, y + 0.08, zR, zR + 0.012],
    ]);
    const gap = boxes([
      [x0, x1, y + 0.08, y + 0.095, zL - 0.004, zL],
      [x0, x1, y + 0.08, y + 0.095, zR, zR + 0.004],
    ]);

    // the room doors: black frame with a deep reveal, walnut leaf, frosted vision strip,
    // bronze bar pull, kick plate, and a lit number above
    const frame: THREE.BufferGeometry[] = [];
    const leaf: THREE.BufferGeometry[] = [];
    const frost: THREE.BufferGeometry[] = [];
    const bronze: THREE.BufferGeometry[] = [];
    const light: THREE.BufferGeometry[] = [];
    const dw = 1.1;
    const dh = 2.35;
    rooms.forEach((r) => {
      const m = onWall(r.x, r.side);
      frame.push(
        boxes(
          [
            [-dw / 2 - 0.06, -dw / 2, 0, dh + 0.06, -0.02, 0.045],
            [dw / 2, dw / 2 + 0.06, 0, dh + 0.06, -0.02, 0.045],
            [-dw / 2 - 0.06, dw / 2 + 0.06, dh, dh + 0.06, -0.02, 0.045],
            // a slim black transom band above, carrying the number
            [-dw / 2 - 0.06, dw / 2 + 0.06, dh + 0.06, dh + 0.3, -0.01, 0.012],
          ],
          m,
        ),
      );
      leaf.push(boxes([[-dw / 2, dw / 2, 0.01, dh, -0.012, 0.022]], m));
      frost.push(boxes([[dw / 2 - 0.26, dw / 2 - 0.14, 0.7, dh - 0.2, 0.022, 0.026]], m));
      bronze.push(
        boxes(
          [
            [-dw / 2 + 0.09, -dw / 2 + 0.115, 0.55, 1.6, 0.065, 0.085], // tall bar pull
            [-dw / 2 + 0.09, -dw / 2 + 0.115, 0.6, 0.62, 0.022, 0.07],
            [-dw / 2 + 0.09, -dw / 2 + 0.115, 1.53, 1.55, 0.022, 0.07],
            [-dw / 2, dw / 2, 0.01, 0.18, 0.022, 0.027], // kick plate
          ],
          m,
        ),
      );
      // status line in the transom
      light.push(boxes([[dw / 2 - 0.22, dw / 2 - 0.04, dh + 0.17, dh + 0.19, 0.012, 0.02]], m));
    });

    // between the doors: framed prints with a bronze picture light, or a vertical light fin
    const frames: THREE.BufferGeometry[] = [];
    const washes: THREE.BufferGeometry[] = [];
    const pools: THREE.BufferGeometry[] = [];
    gaps.forEach((g) => {
      const m = onWall(g.x, g.side);
      if (g.kind === "print") {
        const { w: pw, h: ph } = fit(PRINT_ASPECT[g.slug!] ?? 0.8, 0.95, 1.2);
        const cy = 1.55;
        const f = 0.035;
        frames.push(
          boxes(
            [
              [-pw / 2 - f, pw / 2 + f, cy + ph / 2, cy + ph / 2 + f, 0, 0.035],
              [-pw / 2 - f, pw / 2 + f, cy - ph / 2 - f, cy - ph / 2, 0, 0.035],
              [-pw / 2 - f, -pw / 2, cy - ph / 2, cy + ph / 2, 0, 0.035],
              [pw / 2, pw / 2 + f, cy - ph / 2, cy + ph / 2, 0, 0.035],
              [-pw / 2, pw / 2, cy - ph / 2, cy + ph / 2, 0, 0.006], // backing
            ],
            m,
          ),
        );
        bronze.push(
          boxes(
            [
              [-pw * 0.38, pw * 0.38, cy + ph / 2 + 0.16, cy + ph / 2 + 0.2, 0.09, 0.14], // picture light
              [-0.012, 0.012, cy + ph / 2 + 0.17, cy + ph / 2 + 0.19, 0, 0.1],
            ],
            m,
          ),
        );
        light.push(boxes([[-pw * 0.36, pw * 0.36, cy + ph / 2 + 0.155, cy + ph / 2 + 0.162, 0.095, 0.135]], m));
        washes.push(new THREE.PlaneGeometry(pw + 0.9, ph + 0.7).translate(0, cy + 0.2, 0.003).applyMatrix4(m));
      } else {
        // a slim bronze fin with a glowing slit, washing the wall up and down
        bronze.push(boxes([[-0.035, 0.035, 1.25, 2.15, 0, 0.07]], m));
        light.push(boxes([[-0.008, 0.008, 1.27, 2.13, 0.07, 0.074]], m));
        washes.push(new THREE.PlaneGeometry(0.9, 2.8).translate(0, 1.7, 0.003).applyMatrix4(m));
      }
      pools.push(new THREE.PlaneGeometry(1.5, 0.9).rotateX(-Math.PI / 2).translate(g.x, y + 0.011, g.side > 0 ? zL - 0.5 : zR + 0.5));
    });
    // pools under the light slots, every few metres, on floor and runner
    for (let x = x1 - 1.5; x > x0 + 1; x -= 2.6) pools.push(new THREE.PlaneGeometry(2.6, 2.2).rotateX(-Math.PI / 2).translate(x, y + 0.012, z));

    // a bench and a planter by the lift
    const bench = boxes([
      [14.6, 16.2, y + 0.42, y + 0.47, zR + 0.06, zR + 0.48],
    ]);
    const benchLegs = boxes([
      [14.7, 14.74, y, y + 0.42, zR + 0.1, zR + 0.44],
      [16.06, 16.1, y, y + 0.42, zR + 0.1, zR + 0.44],
    ]);
    const pot = new THREE.CylinderGeometry(0.24, 0.19, 0.62, 28).translate(15.9, y + 0.31, zL - 0.32);
    const leaves: THREE.BufferGeometry[] = [];
    const r = rng(41);
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + r() * 0.4;
      const tilt = 0.35 + r() * 0.6;
      const len = 0.55 + r() * 0.5;
      const lf = new THREE.PlaneGeometry(0.09, len, 1, 3);
      // a gentle curve
      const lp = lf.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < lp.count; k++) {
        const v = (lp.getY(k) + len / 2) / len;
        lp.setZ(k, -v * v * 0.18);
        lp.setX(k, lp.getX(k) * (1 - v * 0.7));
      }
      lf.translate(0, len / 2, 0).rotateX(-tilt).rotateY(a).translate(15.9, y + 0.6, zL - 0.32);
      leaves.push(lf);
    }

    return {
      shell,
      floor,
      runner,
      ceiling,
      slats: boxes(slats),
      slots,
      skirting,
      gap,
      frame: merge([...frame, ...frames]),
      leaf: merge(leaf),
      frost: merge(frost),
      bronze: merge(bronze),
      light: merge(light),
      washes: merge(washes),
      pools: merge(pools),
      bench,
      benchLegs,
      pot,
      leaves: merge(leaves),
    };
  }, [rooms, gaps, x0, x1, z, w, h, y, zL, zR]);

  return (
    <group>
      <ProbeCapture probe={probe} center={CPROBE.at} when={inCorridor} />
      <mesh geometry={geo.shell} material={c.wall} userData={{ bake: "wall" }} />
      <mesh geometry={geo.floor} material={c.floor} userData={{ bake: "floor" }} />
      <mesh geometry={geo.runner} material={c.rug} userData={{ bake: "runner" }} />
      <mesh geometry={geo.ceiling} material={c.void} />
      <mesh geometry={geo.slats} material={c.slat} userData={{ bake: "slats" }} />
      {/* the light fittings: what Blender lights the corridor with (strengths in Cycles' units) */}
      <mesh geometry={geo.slots} material={c.slot} userData={{ emit: 40 }} />
      <mesh geometry={geo.skirting} material={c.black} userData={{ bake: "skirting" }} />
      <mesh geometry={geo.gap} material={c.gap} />
      <mesh geometry={geo.frame} material={c.black} userData={{ bake: "frame" }} />
      <mesh geometry={geo.leaf} material={c.leaf} userData={{ bake: "leaf" }} />
      <mesh geometry={geo.frost} material={mats.frost} userData={{ emit: 3 }} />
      <mesh geometry={geo.bronze} material={c.bronze} userData={{ bake: "bronze" }} />
      <mesh geometry={geo.light} material={mats.led} userData={{ emit: 45 }} />
      {/* painted-on light, only until the real bake is there */}
      {!light && <mesh geometry={geo.washes} material={c.wash} renderOrder={1} />}
      {!light && <mesh geometry={geo.pools} material={c.pool} renderOrder={1} />}
      <mesh geometry={geo.bench} material={c.leaf} userData={{ bake: "bench" }} />
      <mesh geometry={geo.benchLegs} material={c.black} userData={{ bake: "benchLegs" }} />
      <mesh geometry={geo.pot} material={c.pot} userData={{ bake: "pot" }} />
      <mesh geometry={geo.leaves} material={c.leafGreen} />
      {/* the prints (each its own image) */}
      <Suspense fallback={null}>
        <Warm light>
        {gaps
          .filter((g) => g.kind === "print")
          .map((g) => (
            <Print key={g.slug} slug={g.slug!} light={light} pos={[g.x, y + 1.55, g.side > 0 ? zL - 0.03 : zR + 0.03]} rotY={g.side > 0 ? Math.PI : 0} />
          ))}
        </Warm>
      </Suspense>
      {/* a name plate beside each door */}
      {rooms.map((r, i) => (
        <mesh key={r.room} position={[r.x + 0.95, y + 1.5, r.side > 0 ? zL - 0.012 : zR + 0.012]} rotation={[0, r.side > 0 ? Math.PI : 0, 0]}>
          <planeGeometry args={[0.36, 0.225]} />
          <meshStandardMaterial map={plates[i]} emissiveMap={plates[i]} emissive="#ffffff" emissiveIntensity={0.55} roughness={0.4} envMapIntensity={0.1} />
        </mesh>
      ))}
      {/* a hanging sign before the end */}
      <group position={[x0 + 5, y + h - 0.45, z]}>
        <mesh position={[0, 0.27, 0]} material={c.black}>
          <boxGeometry args={[0.02, 0.36, 0.02]} />
        </mesh>
        <mesh rotation={[0, Math.PI / 2, 0]} position={[0.012, 0, 0]}>
          <planeGeometry args={[1.6, 0.4]} />
          <meshStandardMaterial map={sign} emissiveMap={sign} emissive="#ffffff" emissiveIntensity={0.9} roughness={0.4} envMapIntensity={0.1} />
        </mesh>
      </group>
      {/* the server-room door at the end (its doors are opened from the server-room side) */}
      <group position={[x0, y, z]} rotation={[0, Math.PI / 2, 0]}>
        <Passage />
      </group>
    </group>
  );
}

// ── all of it ────────────────────────────────────────────────────────────────
export function Upstairs() {
  return (
    <Suspense fallback={null}>
      <UpstairsInner />
    </Suspense>
  );
}

function UpstairsInner() {
  const mats = useMats();
  const ground_ = useGroundMats(mats);
  const corridorLight = DUMP_CORRIDOR ? null : useRoomLight("upstairs", "corridor");
  const disp = useMemo(displayTexture, []);
  const last = useRef("");
  const ground = useRef<THREE.Group>(null);
  const up = useRef<THREE.Group>(null);
  useApplyRoomAO(up, corridorLight ?? { uv: {} });
  useEffect(() => {
    if (!DUMP_CORRIDOR) return;
    (window as unknown as { __dumpCorridor: () => unknown }).__dumpCorridor = () => up.current && dumpRoomLight(up.current);
  }, []);
  useFrame(({ camera }) => {
    const c = camera.position;
    // only what can be seen: the ground landing from the lobby, the upper floor from up there
    if (ground.current) ground.current.visible = viewer.inside && c.y < 8;
    if (up.current) up.current.visible = viewer.inside && c.y > 3;
    const label = floorLabel(c.y, c.x);
    const moving = story.t > B.rideStart && story.t < B.rideEnd;
    const key = label + moving;
    if (key !== last.current) {
      last.current = key;
      disp.draw(label, moving);
    }
  });
  return (
    <group>
      <group ref={ground}>
        <ProbeCapture probe={ground_.probe} center={LPROBE.at} when={nearLifts} />
        <group position={[LIFT.wallX, 0, LIFT.z]}>
          <Landing mats={ground_.mats} display={disp.tex} open={groundOpen} />
        </group>
        {/* a second lift beside it, doors shut */}
        <group position={[LIFT.wallX, 0, LIFT.z + 3.4]}>
          <Landing mats={ground_.mats} display={disp.tex} open={() => 0} />
        </group>
      </group>
      <Car mats={mats} display={disp.tex} />
      <group ref={up}>
        <group position={[LIFT.wallX, LIFT.upY, LIFT.z]}>
          <Landing mats={mats} display={disp.tex} open={topOpen} />
        </group>
        <Corridor mats={mats} light={corridorLight} />
      </group>
    </group>
  );
}
