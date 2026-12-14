import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, Environment, Lightformer } from "@react-three/drei";
import * as THREE from "three";
import { Dome } from "./Dome";
import { Interior } from "./Interior";
import { Coin } from "./Coin";
import { ProjectRing } from "./ProjectRing";
import { cameraPose, T } from "./timeline";
import { lab, smoothstep } from "./store";

const BG = "#f5f5f2";

function CameraRig() {
  const { camera, size } = useThree();
  const pose = useMemo(() => ({ pos: new THREE.Vector3(), look: new THREE.Vector3() }), []);
  const sway = useMemo(() => new THREE.Vector2(), []);

  useFrame((state, delta) => {
    const t = lab.t;
    cameraPose(t, size.width / size.height, pose);

    // Mouse parallax: strong outside, gentle inside, none while reading the PC.
    const outside = 1 - smoothstep(T.heroEnd, T.approach, t);
    const reading = smoothstep(T.inside, T.bootEnd, t) * (1 - smoothstep(T.aboutEnd, T.coinEdge, t));
    const amount = outside * 1.2 + (1 - outside) * (1 - reading) * 0.12;
    const k = 1 - Math.exp(-delta * 3);
    sway.x += ((lab.pointer.active ? lab.pointer.x : 0) - sway.x) * k;
    sway.y += ((lab.pointer.active ? lab.pointer.y : 0) - sway.y) * k;

    camera.position.copy(pose.pos);
    camera.position.x += sway.x * amount;
    camera.position.y += sway.y * amount * 0.5;
    // tiny idle drift so the scene never feels frozen
    camera.position.y += Math.sin(state.clock.elapsedTime * 0.6) * 0.01 * (1 - reading);
    camera.lookAt(pose.look);
  });
  return null;
}

/** Sunlight would leak through the shell, so it fades out as we step inside. */
const BG_IN = new THREE.Color("#0b0b0d");
const BG_OUT = new THREE.Color(BG);

function ExteriorLights() {
  const hemi = useRef<THREE.HemisphereLight>(null);
  const sun = useRef<THREE.DirectionalLight>(null);
  const { scene } = useThree();
  useFrame(() => {
    const out = 1 - smoothstep(T.door - 0.3, T.inside, lab.t);
    // Inside, the world beyond the shell goes dark so gaps between blocks read as shadow.
    if (scene.background instanceof THREE.Color) scene.background.lerpColors(BG_IN, BG_OUT, out);
    if (scene.fog) scene.fog.color.lerpColors(BG_IN, BG_OUT, out);
    if (hemi.current) hemi.current.intensity = 0.12 + 0.78 * out;
    if (sun.current) sun.current.intensity = 1.4 * out;
  });
  return (
    <>
      <hemisphereLight ref={hemi} args={["#ffffff", "#d8d6cf", 0.9]} />
      <directionalLight ref={sun} position={[8, 14, 10]} intensity={1.4} />
    </>
  );
}

export function Scene() {
  return (
    <>
      <color attach="background" args={[BG]} />
      <fog attach="fog" args={[BG, 30, 75]} />
      <CameraRig />

      <ExteriorLights />

      {/* studio reflections, generated locally (no HDR download) */}
      <Environment resolution={256}>
        <Lightformer form="rect" intensity={3} position={[0, 6, 6]} scale={[12, 4, 1]} />
        <Lightformer form="rect" intensity={1.5} position={[-8, 2, 0]} rotation-y={Math.PI / 2} scale={[10, 3, 1]} />
        <Lightformer form="rect" intensity={1.5} position={[8, 2, 0]} rotation-y={-Math.PI / 2} scale={[10, 3, 1]} />
        <Lightformer form="ring" color="#ffd9a0" intensity={2} position={[0, 3, -8]} scale={3} />
      </Environment>

      {/* ground outside */}
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[400, 400]} />
        <meshStandardMaterial color="#ecebe5" roughness={1} />
      </mesh>
      <ContactShadows position={[0, 0.005, 0]} scale={30} far={10} blur={2.6} opacity={0.5} resolution={512} />

      <Dome />
      <Interior />
      <ProjectRing />
      <Coin />
    </>
  );
}
