import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import * as THREE from "three";
import { B, CORRIDOR, LIFT, PASSAGE } from "./timeline";
import { smoothstep, story, viewer } from "./store";
import { products } from "./content";
import { MONO, SANS, radialTexture } from "./textures";
import { Passage } from "./Passage";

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
  return String(Math.min(4, Math.max(1, Math.round((camY - 1.7) / 3.5))));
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
      frost: new THREE.MeshStandardMaterial({ color: "#c9d3dc", emissive: "#ffe2bd", emissiveIntensity: 0.55, roughness: 0.6 }),
      panel: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.25, 2.0) }),
      led: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.0, 1.3) }),
      button: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.5, 0.7) }),
      pool: new THREE.MeshBasicMaterial({ map: radialTexture(), color: new THREE.Color(0.3, 0.26, 0.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    }),
    [],
  );
}
type Mats = ReturnType<typeof useMats>;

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
function Car({ mats, display }: { mats: Mats; display: THREE.Texture }) {
  const { doorW: w, doorH: h, carD: d, carW: cw, carH: ch } = LIFT;
  const car = useRef<THREE.Group>(null);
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
    const y = inCar ? THREE.MathUtils.clamp(camera.position.y - 1.7, 0, LIFT.upY) : camera.position.y > 8 ? LIFT.upY : 0;
    g.position.y = y;
    const o = y < 0.01 ? groundOpen(story.t) : y > LIFT.upY - 0.01 ? topOpen(story.t) : 0;
    if (left.current) left.current.position.z = -w / 4 - o * (w / 2 - 0.03);
    if (right.current) right.current.position.z = w / 4 + o * (w / 2 - 0.03);
  });

  return (
    <group ref={car} position={[CAR_X, 0, LIFT.z]}>
      <mesh geometry={geo.walls} material={mats.carWall} />
      <mesh geometry={geo.floor} material={mats.carFloor} />
      <mesh geometry={geo.ceiling} material={mats.darkSteel} />
      <mesh geometry={geo.trim} material={mats.darkSteel} />
      <mesh geometry={geo.light} material={mats.panel} />
      <mesh ref={left} geometry={leaf} material={mats.steel} position={[0.04, h / 2, -w / 4]} />
      <mesh ref={right} geometry={leaf} material={mats.steel} position={[0.052, h / 2, w / 4]} />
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
          <mesh key={i} position={[0.02, 1.0 + i * 0.085, 0]} rotation={[0, Math.PI / 2, 0]} material={mats.button}>
            <circleGeometry args={[0.018, 14]} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

// ── the corridor ─────────────────────────────────────────────────────────────
const ROOM_XS = [13, 8.6, 4.2, -0.2, -4.6, -9, -13.4, -17.4];
const EXTRA = ["Kora", "Atlas", "Mosaic", "Ember", "Harbour", "Lumen", "Okapi", "Sable", "Tidal", "Vesper"];

function Corridor({ mats }: { mats: Mats }) {
  const { x0, x1, z, w, h, y } = CORRIDOR;
  const zL = z + w / 2; // the two long walls
  const zR = z - w / 2;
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

  const geo = useMemo(() => {
    const L = x1 - x0;
    const cx = (x0 + x1) / 2;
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
    const floor = new THREE.PlaneGeometry(L, w).rotateX(-Math.PI / 2).translate(cx, y + 0.005, z);
    const ceiling = new THREE.PlaneGeometry(L, w).rotateX(Math.PI / 2).translate(cx, y + h, z);
    const skirting = boxes([
      [x0, x1, y, y + 0.1, zL - 0.015, zL],
      [x0, x1, y, y + 0.1, zR, zR + 0.015],
    ]);
    // cove LEDs along both top edges, and a lit line at the foot of each wall
    const led = boxes([
      [x0, x1, y + h - 0.04, y + h - 0.02, zL - 0.05, zL - 0.03],
      [x0, x1, y + h - 0.04, y + h - 0.02, zR + 0.03, zR + 0.05],
      [x0, x1, y + 0.1, y + 0.115, zL - 0.02, zL - 0.008],
      [x0, x1, y + 0.1, y + 0.115, zR + 0.008, zR + 0.02],
    ]);
    // ceiling light panels, and their pools on the polished floor
    const panelXs: number[] = [];
    for (let x = x1 - 2; x > x0 + 1; x -= 3.2) panelXs.push(x);
    const panels = merge(panelXs.map((x) => new THREE.PlaneGeometry(1.5, 0.5).rotateX(Math.PI / 2).translate(x, y + h - 0.01, z)));
    const pools = merge(panelXs.map((x) => new THREE.PlaneGeometry(3.2, 3.2).rotateX(-Math.PI / 2).translate(x, y + 0.012, z)));

    // the room doors: frame, veneer leaf, frosted vision strip, pull, kick plate
    const frame: THREE.BufferGeometry[] = [];
    const leaf: THREE.BufferGeometry[] = [];
    const frost: THREE.BufferGeometry[] = [];
    const metal: THREE.BufferGeometry[] = [];
    const light: THREE.BufferGeometry[] = [];
    const dw = 1.1;
    const dh = 2.35;
    rooms.forEach((r) => {
      // local: door in the plane z = 0 facing +z, floor at y = 0
      const m = new THREE.Matrix4().makeTranslation(r.x, y, r.side > 0 ? zL : zR);
      if (r.side > 0) m.multiply(new THREE.Matrix4().makeRotationY(Math.PI));
      frame.push(
        boxes(
          [
            [-dw / 2 - 0.07, -dw / 2, 0, dh + 0.07, -0.02, 0.05],
            [dw / 2, dw / 2 + 0.07, 0, dh + 0.07, -0.02, 0.05],
            [-dw / 2 - 0.07, dw / 2 + 0.07, dh, dh + 0.07, -0.02, 0.05],
          ],
          m,
        ),
      );
      leaf.push(boxes([[-dw / 2, dw / 2, 0, dh, -0.01, 0.025]], m));
      frost.push(boxes([[dw / 2 - 0.3, dw / 2 - 0.16, 0.95, dh - 0.25, 0.025, 0.03]], m));
      metal.push(
        boxes(
          [
            [-dw / 2 + 0.1, -dw / 2 + 0.13, 0.75, 1.35, 0.06, 0.08], // pull
            [-dw / 2 + 0.1, -dw / 2 + 0.13, 0.78, 0.8, 0.025, 0.06],
            [-dw / 2 + 0.1, -dw / 2 + 0.13, 1.3, 1.32, 0.025, 0.06],
            [-dw / 2, dw / 2, 0, 0.22, 0.025, 0.03], // kick plate
          ],
          m,
        ),
      );
      // status light over the door
      light.push(boxes([[-0.12, 0.12, dh + 0.14, dh + 0.17, 0, 0.03]], m));
    });
    return { shell, floor, ceiling, skirting, led, panels, pools, frame: merge(frame), leaf: merge(leaf), frost: merge(frost), metal: merge(metal), light: merge(light) };
  }, [rooms, x0, x1, z, w, h, y, zL, zR]);

  return (
    <group>
      <mesh geometry={geo.shell} material={mats.wall} />
      <mesh geometry={geo.floor} material={mats.floor} />
      <mesh geometry={geo.ceiling} material={mats.ceiling} />
      <mesh geometry={geo.skirting} material={mats.skirting} />
      <mesh geometry={geo.led} material={mats.led} />
      <mesh geometry={geo.panels} material={mats.panel} />
      <mesh geometry={geo.pools} material={mats.pool} />
      <mesh geometry={geo.frame} material={mats.darkSteel} />
      <mesh geometry={geo.leaf} material={mats.veneer} />
      <mesh geometry={geo.frost} material={mats.frost} />
      <mesh geometry={geo.metal} material={mats.steel} />
      <mesh geometry={geo.light} material={mats.led} />
      {/* a name plate beside each door */}
      {rooms.map((r, i) => (
        <mesh key={r.room} position={[r.x + 0.95, y + 1.5, r.side > 0 ? zL - 0.012 : zR + 0.012]} rotation={[0, r.side > 0 ? Math.PI : 0, 0]}>
          <planeGeometry args={[0.36, 0.225]} />
          <meshStandardMaterial map={plates[i]} emissiveMap={plates[i]} emissive="#ffffff" emissiveIntensity={0.35} roughness={0.4} />
        </mesh>
      ))}
      {/* a hanging sign before the end */}
      <group position={[x0 + 5, y + h - 0.45, z]}>
        <mesh position={[0, 0.27, 0]} material={mats.darkSteel}>
          <boxGeometry args={[0.02, 0.36, 0.02]} />
        </mesh>
        <mesh rotation={[0, Math.PI / 2, 0]} position={[0.012, 0, 0]}>
          <planeGeometry args={[1.6, 0.4]} />
          <meshStandardMaterial map={sign} emissiveMap={sign} emissive="#ffffff" emissiveIntensity={0.7} roughness={0.4} />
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
  const mats = useMats();
  const disp = useMemo(displayTexture, []);
  const last = useRef("");
  const ground = useRef<THREE.Group>(null);
  const up = useRef<THREE.Group>(null);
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
        <group position={[LIFT.wallX, 0, LIFT.z]}>
          <Landing mats={mats} display={disp.tex} open={groundOpen} />
        </group>
        {/* a second lift beside it, doors shut */}
        <group position={[LIFT.wallX, 0, LIFT.z + 3.4]}>
          <Landing mats={mats} display={disp.tex} open={() => 0} />
        </group>
      </group>
      <Car mats={mats} display={disp.tex} />
      <group ref={up}>
        <group position={[LIFT.wallX, LIFT.upY, LIFT.z]}>
          <Landing mats={mats} display={disp.tex} open={topOpen} />
        </group>
        <Corridor mats={mats} />
      </group>
    </group>
  );
}
