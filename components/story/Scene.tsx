import { useMemo, useRef, useSyncExternalStore } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer } from "@react-three/drei";
import { Bloom, EffectComposer, N8AO, Noise, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import * as THREE from "three";
import { Desert } from "./Desert";
import { ServerRoom } from "./ServerRoom";
import { GreenRoom, Vault } from "./Vault";
import { LightRig } from "./Lights";
import { intro } from "./intro";
import { activeScene, B, cameraFor, type Pose, type SceneId } from "./timeline";
import { Q, tier } from "./quality";
import { story, subscribe } from "./store";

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

function Atmosphere({ scene }: { scene: SceneId }) {
  const { scene: s } = useThree();
  const look = LOOK[scene];
  useMemo(() => {
    s.background = new THREE.Color(look.bg);
    s.fog = new THREE.Fog(look.bg, look.fog[0], look.fog[1]);
  }, [s, look]);
  return null;
}

/** Reflections for each scene, generated locally (no HDR downloads). */
function SceneEnvironment({ scene }: { scene: SceneId }) {
  // the hero lights itself from its photographed sky (see Desert.tsx)
  if (scene === "desert") return null;
  if (scene === "server")
    return (
      <Environment resolution={64} key="interior">
        <Lightformer form="rect" intensity={1.4} color="#9cbcff" position={[0, 5, -5]} scale={[10, 2, 1]} />
      </Environment>
    );
  return (
    <Environment resolution={128} key="vault">
      <Lightformer form="rect" intensity={4} color="#7fe9ff" position={[4, 3, 4]} scale={[3, 8, 1]} />
      <Lightformer form="rect" intensity={4} color="#ff6fb5" position={[-4, -2, 3]} scale={[3, 8, 1]} />
      <Lightformer form="rect" intensity={2} color="#ffffff" position={[0, 6, -4]} scale={[8, 1, 1]} />
      <Lightformer form="ring" intensity={3} color="#ffb36b" position={[0, -4, 5]} scale={3} />
    </Environment>
  );
}

/**
 * Once everything has loaded, prepare every material for the GPU in one go
 * (with all rooms temporarily shown), so no room stalls the first time it
 * comes into view.
 */
function Precompile() {
  const { gl, scene, camera } = useThree();
  const done = useRef(false);
  useFrame(() => {
    if (done.current || intro.start < 0) return;
    done.current = true;
    const hidden: THREE.Object3D[] = [];
    scene.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
    });
    // compileAsync gathers the materials right away, then compiles in the background
    // (in parallel where the browser supports it), so the intro never freezes
    try {
      gl.compileAsync(scene, camera).catch(() => {});
    } finally {
      hidden.forEach((o) => (o.visible = false));
    }
  });
  return null;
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
      <ServerRoom visible={scene === "server"} />
      <Vault visible={scene === "vault" || scene === "green"} />
      {/* the green room lies directly below the column, so the camera simply sinks into it */}
      <group position={[0, B.greenY, 0]}>
        <GreenRoom visible={scene === "vault" || scene === "green"} />
      </group>

      {/* ambient occlusion grounds every object (contact shadows in corners and under things);
          it's skipped on phones, where it would cost too much */}
      <EffectComposer multisampling={Q.multisample} enableNormalPass={false}>
        <>{Q.ao && scene !== "vault" && <N8AO halfRes quality="performance" aoRadius={scene === "desert" ? 2.2 : 1.2} distanceFalloff={1} intensity={scene === "desert" ? 2.2 : 1.6} />}</>
        <Bloom mipmapBlur intensity={scene === "desert" ? 0.3 : 0.9} luminanceThreshold={0.95} luminanceSmoothing={0.2} />
        <Noise opacity={0.04} premultiply />
        <Vignette offset={0.25} darkness={scene === "desert" ? 0.4 : 0.7} />
        <ToneMapping mode={ToneMappingMode.AGX} />
      </EffectComposer>
    </>
  );
}
