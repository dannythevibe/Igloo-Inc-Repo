import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { startPrefetch } from "./prefetch";
import { useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer, useProgress } from "@react-three/drei";
import { Bloom, BrightnessContrast, DepthOfField, EffectComposer, HueSaturation, N8AO, Noise, SMAA, ToneMapping, Vignette } from "@react-three/postprocessing";
import type { DepthOfFieldEffect } from "postprocessing";
import { ToneMappingMode } from "postprocessing";
import * as THREE from "three";
import { Desert } from "./Desert";
import { ServerRoom } from "./ServerRoom";
import { Vault } from "./Vault";
import { GreenRoom } from "./GreenRoom";
import { LightRig } from "./Lights";
import { intro } from "./intro";
import { activeScene, B, cameraFor, GREEN_START, type Pose, type SceneId } from "./timeline";
import { During } from "./Stream";
import { HIGH, OFF, Q } from "./quality";
import { drainUploads, gpu, queueUploads, uploadsIdle, warm, warmNew } from "./warm";
import { smoothstep, story, subscribe, viewer } from "./store";
import { theme } from "./theme";

const LOOK: Record<SceneId, { bg: string; fog: [number, number]; mouse: number }> = {
  desert: { bg: "#cfd2d4", fog: [180, 900], mouse: 0.03 },
  server: { bg: "#0a0f17", fog: [10, 55], mouse: 0.05 },
  vault: { bg: "#040607", fog: [14, 40], mouse: 0.04 },
  green: { bg: "#010703", fog: [8, 30], mouse: 0.04 },
};

function CameraRig() {
  const { camera, size } = useThree();
  const pose = useMemo<Pose>(() => ({ pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 50, shift: 0 }), []);
  const sway = useMemo(() => new THREE.Vector2(), []);
  const right = useMemo(() => new THREE.Vector3(), []);
  const up = useMemo(() => new THREE.Vector3(), []);
  const fwd = useMemo(() => new THREE.Vector3(), []);

  useFrame((_, delta) => {
    const t = story.t;
    const scene = activeScene(t);
    cameraFor(scene, t, size.width / size.height, pose);
    // at reception the visitor can look around: turn the view about where they stand,
    // easing back to straight ahead as they walk on
    const L = story.look;
    L.yaw += (L.target - L.yaw) * (1 - Math.exp(-delta * 4));
    const near = scene === "desert" ? 1 - smoothstep(0.02, 0.25, Math.abs(t - B.lobby)) : 0;
    if (near > 0 && Math.abs(L.yaw) > 1e-4) {
      const dx = pose.look.x - pose.pos.x;
      const dz = pose.look.z - pose.pos.z;
      const a = L.yaw * near;
      const c = Math.cos(a);
      const s2 = Math.sin(a);
      pose.look.x = pose.pos.x + dx * c + dz * s2;
      pose.look.z = pose.pos.z - dx * s2 + dz * c;
    }
    // automated screenshot runs can place the camera directly
    const test = (window as unknown as { __tosCam?: { pos: number[]; look: number[]; fov?: number } }).__tosCam;
    if (test) {
      pose.pos.fromArray(test.pos);
      pose.look.fromArray(test.look);
      pose.fov = test.fov ?? 40;
      pose.shift = 0;
    }

    // look around a little with the mouse
    const k = 1 - Math.exp(-delta * 3);
    sway.x += ((story.pointer.active ? story.pointer.x : 0) - sway.x) * k;
    sway.y += ((story.pointer.active ? story.pointer.y : 0) - sway.y) * k;
    fwd.subVectors(pose.look, pose.pos);
    const dist = fwd.length();
    fwd.normalize();
    right.crossVectors(fwd, THREE.Object3D.DEFAULT_UP).normalize();
    up.crossVectors(right, fwd);
    const m = LOOK[scene].mouse * dist;
    pose.look.addScaledVector(right, sway.x * m).addScaledVector(up, sway.y * m * 0.6);

    camera.position.copy(pose.pos);
    camera.lookAt(pose.look);
    const cam = camera as THREE.PerspectiveCamera;
    // lens shift keeps verticals straight while framing the building higher
    const shiftPx = Math.round(pose.shift * size.height);
    const curShift = cam.view?.enabled ? -cam.view.offsetY : 0;
    if (Math.abs(cam.fov - pose.fov) > 0.01 || curShift !== shiftPx) {
      cam.fov = pose.fov;
      if (shiftPx !== 0) cam.setViewOffset(size.width, size.height, 0, -shiftPx, size.width, size.height);
      else cam.clearViewOffset();
      cam.updateProjectionMatrix();
    }
  });
  return null;
}

const NIGHT_HAZE = new THREE.Color("#0b0e16");

function Atmosphere({ scene }: { scene: SceneId }) {
  const { scene: s } = useThree();
  const look = LOOK[scene];
  const base = useMemo(() => new THREE.Color(look.bg), [look]);
  useMemo(() => {
    s.background = new THREE.Color(look.bg);
    s.fog = new THREE.Fog(look.bg, look.fog[0], look.fog[1]);
  }, [s, look]);
  // outside, the haze darkens with the evening
  useFrame(() => {
    if (scene !== "desert") return;
    const n = theme.night;
    (s.background as THREE.Color).copy(base).lerp(NIGHT_HAZE, n);
    (s.fog as THREE.Fog).color.copy(base).lerp(NIGHT_HAZE, n);
  });
  return null;
}

/** The coin and vault's studio, self-hosted (see tools/blender/studio_hdr.py), how bright, and which way round. */
const STUDIO_HDR = "/assets/env/coin-studio.hdr";
const STUDIO_INTENSITY = 0.45;
const STUDIO_TURN = 0;

/** Reflections for each scene, generated locally or rendered in Blender and served from the site (never a CDN). */
function SceneEnvironment({ scene }: { scene: SceneId }) {
  // the hero lights itself from its photographed sky (see Desert.tsx)
  if (scene === "desert") return null;
  if (scene === "server")
    return (
      <Environment resolution={64} key="interior">
        <Lightformer form="rect" intensity={1.4} color="#9cbcff" position={[0, 5, -5]} scale={[10, 2, 1]} />
      </Environment>
    );
  // the green room reflects only its own green glow (the studio's white softboxes
  // showed in its glossy floor as big grey rectangles on the way down)
  if (scene === "green")
    return (
      <Environment resolution={64} key="green">
        <Lightformer form="rect" intensity={0.5} color="#3dff8a" position={[0, 6, -6]} scale={[10, 2, 1]} />
        <Lightformer form="rect" intensity={0.3} color="#1f9a55" position={[6, 2, 0]} rotation-y={-Math.PI / 2} scale={[2, 6, 1]} />
      </Environment>
    );
  return (
    // a product-photography studio built and rendered in Blender (tools/blender/studio_hdr.py):
    // the overhead softbox, warm and cool strips, a rim, sparkle sources and a dark cyclorama
    <Environment files={STUDIO_HDR} key="vault" environmentIntensity={STUDIO_INTENSITY} environmentRotation={[0, STUDIO_TURN, 0]} />
  );
}

/**
 * Once everything has loaded, prepare every material for the GPU in one go
 * (with all rooms temporarily shown), so no room stalls the first time it
 * comes into view.
 */
function Precompile() {
  const { gl, scene, camera } = useThree();
  const active = useProgress((p) => p.active);
  // when to compile next: at the start, then shortly after each batch of streamed assets lands
  const due = useRef(0);
  const first = useRef(true);
  const lastScan = useRef(0);
  useEffect(() => queueUploads(gl), [gl]);
  useEffect(() => {
    if (!active) due.current = performance.now() + 250;
  }, [active]);
  useFrame(() => {
    // generous while the loader is up, a sliver of each frame once things move
    drainUploads(intro.start < 0 ? 40 : 4);
    if (!intro.assets) return;
    if (first.current) {
      // the opening: compile everything in the background, then start the show
      first.current = false;
      due.current = 0;
      // ...and only once every file of the whole story has downloaded (prefetch.ts)
      const all = startPrefetch();
      Promise.all([warm(gl, scene, camera, scene), uploadsIdle(), all]).then(() => {
        if (intro.start < 0) intro.start = performance.now();
      });
      // a driver slow to report back on the compile mustn't hold the loader (the downloads always do)
      all.then(() => window.setTimeout(() => intro.start < 0 && (intro.start = performance.now()), 6000));
      return;
    }
    // a few times a second: compile (off-screen) anything that has just appeared
    const now = performance.now();
    if (intro.start >= 0 && now - lastScan.current > 300) {
      lastScan.current = now;
      warmNew(gl, scene, camera);
    }
    if (!due.current || performance.now() < due.current) return;
    due.current = 0;
    // (each streamed-in room compiles itself before it's shown: see Warm in Desert.tsx)
    // anything that just arrived should cast its shadow too (the site redraws the shadows
    // when it's safe to: see Director in Desert.tsx)
    viewer.shadowDirty = true;
  });
  return null;
}

/** A shallow, photographic depth of field on the opening shot; it opens up as you start walking. */
function HeroFocus() {
  const ref = useRef<DepthOfFieldEffect>(null);
  useFrame(() => {
    const d = ref.current;
    if (!d) return;
    d.bokehScale = 2.2 * (1 - Math.min(1, story.t / B.heroHold));
  });
  return <DepthOfField ref={ref} worldFocusDistance={110} worldFocusRange={70} bokehScale={2.2} />;
}

export function Scene() {
  const scene = useSyncExternalStore(subscribe, () => activeScene(story.t));
  return (
    <>
      <CameraRig />
      <LightRig />
      <Precompile />
      <Atmosphere scene={scene} />
      <SceneEnvironment scene={scene} />

      <Desert visible={scene === "desert"} />
      {/* each room loads a little before you reach it and is let go once you're past (Stream.tsx) */}
      <During from={B.serverStart - 6} to={B.vaultStart + 1.5}>
        <ServerRoom visible={scene === "server"} />
      </During>
      <During from={B.gate - 3}>
        <Vault visible={scene === "vault" || scene === "green"} />
      </During>
      {/* the green room lies directly below the column, so the camera simply sinks into it */}
      <During from={GREEN_START - 4.5}>
        <group position={[0, B.greenY, 0]}>
          <GreenRoom visible={scene === "vault" || scene === "green"} />
        </group>
      </During>

      {/* ambient occlusion grounds every object (contact shadows in corners and under things);
          it's skipped on phones, where it would cost too much */}
      {!OFF.has("post") && <EffectComposer ref={(c: { inputBuffer?: THREE.WebGLRenderTarget } | null) => void (gpu.target = c?.inputBuffer ?? null)} multisampling={Q.multisample} enableNormalPass={false}>
        <>{Q.ao && !OFF.has("ao") && scene !== "vault" && <N8AO halfRes quality="performance" aoRadius={scene === "desert" ? 2.2 : 1.2} distanceFalloff={1} intensity={scene === "desert" ? 2.2 : 1.6} />}</>
        <>{HIGH && scene === "desert" && <HeroFocus />}</>
        <>{!OFF.has("bloom") && <Bloom mipmapBlur intensity={scene === "desert" ? 0.3 : 0.9} luminanceThreshold={0.95} luminanceSmoothing={0.2} />}</>
        <BrightnessContrast brightness={0} contrast={0.08} />
        <HueSaturation hue={0} saturation={0.06} />
        <Noise opacity={0.04} premultiply />
        <Vignette offset={0.25} darkness={scene === "desert" ? 0.4 : 0.7} />
        <ToneMapping mode={ToneMappingMode.AGX} />
        {/* edge smoothing for the tiers without multisampling (cheap, and it ends the stair-stepped edges) */}
        <>{Q.multisample === 0 && !OFF.has("smaa") && <SMAA />}</>
      </EffectComposer>}
    </>
  );
}
