import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer, useGLTF } from "@react-three/drei";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import * as THREE from "three";

/**
 * The visitor's own hand, in 3D, reaching in to press the lift button: a
 * sculpted right hand (the WebXR generic hand, MIT: see public/assets/CREDITS.md)
 * in a black leather glove, posed by its finger joints: index out, the others
 * curled into the palm, the thumb folded over them. A suit sleeve and a white
 * shirt cuff with a cufflink finish the wrist.
 *
 * It renders in its own small transparent canvas laid over the lift panel,
 * mounted only while the lift has the visitor. The camera is offset so the
 * scene's origin falls on the button, and the hand is placed so its index
 * fingertip sits exactly there.
 */

const URL = "/assets/models/hand-right.glb";
useGLTF.preload(URL);

/**
 * The model's joints are all siblings (not a chain), in its own axes: fingers
 * point down -y, the palm faces -x, the thumb is on the -z side. So a finger
 * bends by turning each joint, and everything beyond it, about the finger's
 * side-to-side axis (z); a negative angle curls it into the palm.
 */
const CURL: Record<string, [number, number, number]> = {
  index: [-0.08, -0.06, -0.04],
  middle: [-1.5, -1.65, -1.05],
  ring: [-1.55, -1.65, -1.05],
  pinky: [-1.6, -1.6, -1.0],
};
const SCALE = 9.5;
/** The model turned to face us: back of the hand toward the camera, fingers up, thumb on the left. */
const BASE = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI)).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -Math.PI / 2, 0)));
// then how it's held: tipped away into the screen, leaning in from the right
const POSE = new THREE.Euler(-0.5, 0, 0.42, "ZXY");

/** Bend a chain of sibling joints: at each joint, turn it and every joint after it about `axis`. */
function bend(root: THREE.Object3D, names: string[], angles: number[], axis: THREE.Vector3) {
  const nodes = names.map((n) => root.getObjectByName(n)).filter(Boolean) as THREE.Object3D[];
  angles.forEach((ang, k) => {
    if (!nodes[k]) return;
    const pivot = nodes[k].position.clone();
    const q = new THREE.Quaternion().setFromAxisAngle(axis, ang);
    for (let j = k; j < nodes.length; j++) {
      if (j > k) nodes[j].position.sub(pivot).applyQuaternion(q).add(pivot);
      nodes[j].quaternion.premultiply(q);
    }
  });
}

/** Fine pebbled leather, as a bump map. */
function leatherBump() {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const x = c.getContext("2d")!;
  x.fillStyle = "#808080";
  x.fillRect(0, 0, S, S);
  let s = 9;
  const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 3200; i++) {
    const v = 90 + r() * 90;
    x.fillStyle = `rgb(${v},${v},${v})`;
    x.beginPath();
    x.arc(r() * S, r() * S, 0.8 + r() * 1.8, 0, Math.PI * 2);
    x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 4);
  return t;
}

function twill() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d")!;
  x.fillStyle = "#808080";
  x.fillRect(0, 0, 64, 64);
  x.strokeStyle = "#5a5a5a";
  x.lineWidth = 2;
  for (let i = -64; i < 128; i += 6) {
    x.beginPath();
    x.moveTo(i, 0);
    x.lineTo(i + 64, 64);
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(10, 10);
  return t;
}

function HandModel({ shown, pressing }: { shown: boolean; pressing: boolean }) {
  const { scene } = useGLTF(URL);
  const built = useMemo(() => {
    const root = cloneSkinned(scene) as THREE.Group;
    const glove = new THREE.MeshPhysicalMaterial({ color: "#141518", roughness: 0.5, metalness: 0, clearcoat: 0.45, clearcoatRoughness: 0.4, sheen: 0.7, sheenColor: new THREE.Color("#6a7383"), sheenRoughness: 0.55, bumpMap: leatherBump(), bumpScale: 0.35 });
    root.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (m.isMesh) {
        m.material = glove;
        m.frustumCulled = false;
      }
    });
    // pose the fingers: index out, the rest curled into the palm
    const Z = new THREE.Vector3(0, 0, 1);
    for (const [f, c] of Object.entries(CURL)) bend(root, [`${f}-finger-phalanx-proximal`, `${f}-finger-phalanx-intermediate`, `${f}-finger-phalanx-distal`, `${f}-finger-tip`], c, Z);
    // the thumb swings across toward the little finger, then folds over the curled fingers
    bend(root, ["thumb-metacarpal", "thumb-phalanx-proximal", "thumb-phalanx-distal", "thumb-tip"], [-0.55], new THREE.Vector3(1, 0, 0));
    bend(root, ["thumb-phalanx-proximal", "thumb-phalanx-distal", "thumb-tip"], [-0.45, -0.55], Z);
    root.quaternion.copy(BASE);
    root.scale.setScalar(SCALE);
    root.updateMatrixWorld(true);
    // where the index fingertip is, and which way the finger points (to press along it)
    const tipNode = root.getObjectByName("index-finger-tip");
    const distal = root.getObjectByName("index-finger-phalanx-distal");
    const tip = tipNode ? tipNode.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3();
    const dir = distal ? tip.clone().sub(distal.getWorldPosition(new THREE.Vector3())).normalize() : new THREE.Vector3(0, 0, -1);
    const wrist = root.getObjectByName("wrist");
    const wristPos = wrist ? wrist.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3();
    return { root, tip, dir, wristPos };
  }, [scene]);
  const m = useMemo(
    () => ({
      sleeve: new THREE.MeshStandardMaterial({ color: "#1c2433", roughness: 0.85, bumpMap: twill(), bumpScale: 0.4 }),
      cuff: new THREE.MeshStandardMaterial({ color: "#eef0f3", roughness: 0.6 }),
      link: new THREE.MeshStandardMaterial({ color: "#c9ced6", metalness: 1, roughness: 0.18 }),
    }),
    [],
  );
  // the sleeve runs back from the wrist, the way the forearm goes (out of the hand, away from the fingers)
  const arm = useMemo(() => {
    const back = new THREE.Vector3(0, 1, 0).applyQuaternion(BASE);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), back);
    return { q, at: built.wristPos.clone().addScaledVector(back, 0.12) };
  }, [built]);
  const group = useRef<THREE.Group>(null);
  // compile the glove's shaders in the background as soon as the model is in, so the
  // first press doesn't stall on them (the hand stays hidden until they're ready)
  const { gl, scene: world, camera, invalidate } = useThree();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const g = group.current;
    if (!g) return;
    let live = true;
    gl.compileAsync(g, camera, world).then(() => {
      if (!live) return;
      setReady(true);
      invalidate();
    }, () => live && setReady(true));
    return () => {
      live = false;
    };
  }, [gl, camera, world, invalidate]);
  const rest = useMemo(() => built.tip.clone().applyEuler(POSE).negate(), [built]);
  const away = useMemo(() => rest.clone().add(new THREE.Vector3(3.2, -3.8, 0.8)), [rest]);
  const push = useMemo(() => built.dir.clone().applyEuler(POSE), [built]);
  const k = useRef(0);
  const p = useRef(0);
  useFrame((state, dt) => {
    const g = group.current;
    if (!g) return;
    // reach in (or back out) with an ease, then a short press along the finger
    k.current += ((shown ? 1 : 0) - k.current) * Math.min(1, dt * 4.2);
    p.current += ((pressing ? 1 : 0) - p.current) * Math.min(1, dt * 14);
    const e = 1 - Math.pow(1 - k.current, 3);
    g.position.lerpVectors(away, rest, e).addScaledVector(push, p.current * 0.08);
    // (the same rotation order as POSE, or the fingertip would miss the button)
    g.rotation.set(POSE.x - (1 - e) * 0.3, POSE.y, POSE.z - (1 - e) * 0.25, POSE.order);
  });
  return (
    <group ref={group} visible={ready}>
      <primitive object={built.root} />
      {/* the shirt cuff with its cufflink, and the suit sleeve beyond it */}
      <group position={arm.at} quaternion={arm.q}>
        <mesh position={[0, 0.18, 0]} material={m.cuff}>
          <cylinderGeometry args={[0.47, 0.5, 0.34, 48]} />
        </mesh>
        <mesh position={[0.0, 0.2, 0.47]} material={m.link}>
          <boxGeometry args={[0.1, 0.07, 0.05]} />
        </mesh>
        <mesh position={[0, 2.58, 0]} material={m.sleeve}>
          <cylinderGeometry args={[0.6, 0.72, 4.5, 48]} />
        </mesh>
      </group>
    </group>
  );
}

const HALF = 6 * Math.tan(THREE.MathUtils.degToRad(15)); // half the view's height at the origin's depth (fov 30, distance 6)

/** Keeps the camera shifted so the origin (where the fingertip lands) sits on the target element's centre. */
function FollowTarget({ selector }: { selector: string }) {
  useFrame(({ camera, size }) => {
    const el = document.querySelector(selector);
    if (!el) return;
    const r = el.getBoundingClientRect();
    const nx = ((r.left + r.width / 2) / size.width) * 2 - 1;
    const ny = 1 - ((r.top + r.height / 2) / size.height) * 2;
    camera.position.set(-nx * HALF * (size.width / size.height), -ny * HALF, 6);
  });
  return null;
}

/**
 * A transparent canvas over the whole screen (so the arm runs off its edge
 * rather than being cut off), its camera looking straight ahead and shifted
 * so the fingertip lands on the element `target` selects.
 */
export function Hand3D({ shown, pressing, target, active }: { shown: boolean; pressing: boolean; target: string; /** drawing; otherwise it sleeps, hidden */ active: boolean }) {
  return (
    <div className="pointer-events-none" style={{ position: "fixed", inset: 0, visibility: active ? "visible" : "hidden" }}>
      <Canvas
        // asleep (no frames drawn) except while it's reaching in
        frameloop={active ? "always" : "demand"}
        dpr={[1, 2]}
        gl={{ alpha: true, antialias: true, powerPreference: "high-performance" }}
        camera={{ position: [0, 0, 6], fov: 30 }}
        // the camera looks straight ahead (fiber aims it at the origin by default)
        onCreated={({ camera }) => camera.rotation.set(0, 0, 0)}
      >
        <FollowTarget selector={target} />
        <ambientLight intensity={0.25} />
        {/* a warm key from the top left, a blue rim from the panel's glow */}
        <directionalLight position={[-3, 4, 5]} intensity={2.4} color="#fff1e2" />
        <directionalLight position={[4, 1, -3]} intensity={2.4} color="#6fa8ff" />
        <pointLight position={[0.2, 0.3, 0.8]} intensity={1.4} color="#5aa2ff" distance={3} />
        <Environment resolution={64}>
          <Lightformer form="rect" intensity={1.6} color="#ffffff" position={[-2, 3, 3]} scale={[3, 1.5, 1]} />
          <Lightformer form="rect" intensity={1.2} color="#7fb0ff" position={[3, 0, -2]} rotation-y={-Math.PI / 2} scale={[1, 4, 1]} />
        </Environment>
        <Suspense fallback={null}>
          <HandModel shown={shown} pressing={pressing} />
        </Suspense>
      </Canvas>
    </div>
  );
}
