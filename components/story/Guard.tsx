import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { RoundedBox, useGLTF } from "@react-three/drei";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import * as THREE from "three";

/**
 * Tactical guard, modelled in code after the reference: full-face helmet with
 * rails and a dark visor, armoured plate carrier, shoulder guards, magazine
 * pouches, thigh holsters, knee pads, gloves and lace-up boots. Jointed at the
 * hips, knees, shoulders and elbows so it can walk or stand at ease.
 */

function useGuardMaterials() {
  return useMemo(() => {
    const fabric = new THREE.MeshStandardMaterial({ color: "#121315", roughness: 0.92, metalness: 0 });
    const armour = new THREE.MeshStandardMaterial({ color: "#191a1d", roughness: 0.45, metalness: 0.35 });
    const webbing = new THREE.MeshStandardMaterial({ color: "#0d0e10", roughness: 0.85 });
    const rubber = new THREE.MeshStandardMaterial({ color: "#0a0a0b", roughness: 0.7 });
    const visor = new THREE.MeshPhysicalMaterial({ color: "#040405", roughness: 0.04, metalness: 0.5, clearcoat: 1, clearcoatRoughness: 0.02 });
    const metal = new THREE.MeshStandardMaterial({ color: "#2b2d31", roughness: 0.35, metalness: 0.85 });
    return { fabric, armour, webbing, rubber, visor, metal };
  }, []);
}

/** Tapered limb segment (lathe) so arms and legs aren't plain cylinders. */
function limbGeometry(rTop: number, rBottom: number, len: number) {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const bulge = Math.sin(t * Math.PI) * 0.12;
    pts.push(new THREE.Vector2((rTop + (rBottom - rTop) * t) * (1 + bulge), -t * len));
  }
  return new THREE.LatheGeometry(pts, 16);
}

type Outfit = "guard" | "suit";
/**
 * walk: 0 standing → 1 walking. pace scales the stride cadence to match ground speed.
 * outfit "suit" turns the same rig into a receptionist in a dark suit.
 */
export function GuardModel({ walk = 0, stance = 0, pace = 1, outfit = "guard", shadows = false }: { walk?: number; stance?: number; pace?: number; outfit?: Outfit; shadows?: boolean }) {
  const base = useGuardMaterials();
  const guard = outfit === "guard";
  const m = useMemo(() => {
    if (guard) return base;
    const suit = new THREE.MeshStandardMaterial({ color: "#1d2230", roughness: 0.75 });
    return { ...base, fabric: suit, armour: suit, rubber: new THREE.MeshStandardMaterial({ color: "#0b0b0c", roughness: 0.3, metalness: 0.2 }) };
  }, [base, guard]);
  const skin = useMemo(() => new THREE.MeshStandardMaterial({ color: "#4a3124", roughness: 0.6 }), []);
  const shirt = useMemo(() => new THREE.MeshStandardMaterial({ color: "#f1efea", roughness: 0.8 }), []);
  const geo = useMemo(
    () => ({
      thigh: limbGeometry(0.105, 0.085, 0.44),
      shin: limbGeometry(0.085, 0.07, 0.42),
      upperArm: limbGeometry(0.075, 0.062, 0.3),
      foreArm: limbGeometry(0.064, 0.05, 0.27),
      helmet: new THREE.SphereGeometry(0.148, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.62),
    }),
    [],
  );
  const hipL = useRef<THREE.Group>(null);
  const hipR = useRef<THREE.Group>(null);
  const kneeL = useRef<THREE.Group>(null);
  const kneeR = useRef<THREE.Group>(null);
  const shL = useRef<THREE.Group>(null);
  const shR = useRef<THREE.Group>(null);
  const elL = useRef<THREE.Group>(null);
  const elR = useRef<THREE.Group>(null);
  const torso = useRef<THREE.Group>(null);
  const phase = useMemo(() => Math.random() * 10, []);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime + phase;
    const c = t * 5.4 * pace;
    const sw = Math.sin(c) * 0.5 * walk;
    const breath = Math.sin(t * 1.3) * 0.01 * (1 - walk);
    if (hipL.current) hipL.current.rotation.x = sw;
    if (hipR.current) hipR.current.rotation.x = -sw;
    // knees only bend on the forward swing
    if (kneeL.current) kneeL.current.rotation.x = Math.max(0, -Math.sin(c - 0.6)) * 0.7 * walk;
    if (kneeR.current) kneeR.current.rotation.x = Math.max(0, Math.sin(c - 0.6)) * 0.7 * walk;
    if (shL.current) shL.current.rotation.x = -sw * 0.55 - 0.05;
    if (shR.current) shR.current.rotation.x = sw * 0.55 - 0.05;
    if (elL.current) elL.current.rotation.x = -0.25 - walk * 0.15 - stance * 0.3;
    if (elR.current) elR.current.rotation.x = -0.25 - walk * 0.15 - stance * 0.3;
    if (torso.current) {
      torso.current.position.y = Math.abs(Math.cos(c)) * 0.025 * walk + breath;
      torso.current.rotation.y = Math.sin(c) * 0.05 * walk;
    }
  });

  const leg = (hip: React.RefObject<THREE.Group | null>, knee: React.RefObject<THREE.Group | null>, side: 1 | -1) => (
    <group ref={hip} position={[side * 0.11, 0.93, 0]}>
      <mesh geometry={geo.thigh} material={m.fabric} castShadow={shadows} />
      {/* thigh holster / drop pouch */}
      <group visible={guard} position={[side * 0.1, -0.2, 0.01]} rotation={[0, 0, side * 0.08]}>
        <RoundedBox args={[0.06, 0.2, 0.13]} radius={0.015} material={m.webbing} castShadow={shadows} />
        <mesh position={[0, 0.07, 0]} material={m.webbing}>
          <boxGeometry args={[0.18, 0.025, 0.2]} />
        </mesh>
        <mesh position={[0, -0.08, 0]} material={m.webbing}>
          <boxGeometry args={[0.17, 0.025, 0.19]} />
        </mesh>
      </group>
      <group ref={knee} position={[0, -0.44, 0]}>
        {/* knee pad */}
        <mesh visible={guard} position={[0, 0, 0.07]} material={m.armour} castShadow={shadows}>
          <sphereGeometry args={[0.07, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55]} />
        </mesh>
        <mesh visible={guard} position={[0, 0, 0.055]} rotation={[Math.PI / 2, 0, 0]} material={m.armour}>
          <boxGeometry args={[0.12, 0.02, 0.1]} />
        </mesh>
        <mesh geometry={geo.shin} material={m.fabric} castShadow={shadows} />
        {/* boot: shaft, lacing panel, sole */}
        <group position={[0, -0.42, 0]}>
          <mesh position={[0, 0.06, 0]} material={m.rubber} castShadow={shadows}>
            <cylinderGeometry args={[0.072, 0.075, 0.16, 16]} />
          </mesh>
          <RoundedBox args={[0.12, 0.09, 0.27]} radius={0.03} position={[0, -0.04, 0.05]} material={m.rubber} castShadow={shadows} />
          <mesh position={[0, -0.085, 0.05]} material={m.webbing}>
            <boxGeometry args={[0.13, 0.03, 0.28]} />
          </mesh>
          {[0, 1, 2, 3].map((i) => (
            <mesh key={i} position={[0, 0.0 + i * 0.035, 0.075 - i * 0.004]} material={m.metal}>
              <boxGeometry args={[0.06, 0.006, 0.006]} />
            </mesh>
          ))}
        </group>
      </group>
    </group>
  );

  const arm = (sh: React.RefObject<THREE.Group | null>, el: React.RefObject<THREE.Group | null>, side: 1 | -1) => (
    <group ref={sh} position={[side * 0.25, 1.47, 0]}>
      {/* shoulder guard */}
      <mesh visible={guard} position={[side * 0.03, 0.02, 0]} rotation={[0, 0, -side * 0.35]} material={m.armour} castShadow={shadows}>
        <sphereGeometry args={[0.1, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5]} />
      </mesh>
      <group rotation={[0, 0, side * 0.12]}>
        <mesh geometry={geo.upperArm} material={m.fabric} castShadow={shadows} />
        <group ref={el} position={[0, -0.3, 0]}>
          <mesh position={[0, 0, -0.03]} material={m.armour}>
            <sphereGeometry args={[0.055, 12, 10]} />
          </mesh>
          <mesh geometry={geo.foreArm} material={m.fabric} castShadow={shadows} />
          {/* glove (or hand) */}
          <RoundedBox args={[0.085, 0.12, 0.06]} radius={0.02} position={[0, -0.32, 0.01]} material={guard ? m.rubber : skin} castShadow={shadows} />
          <mesh visible={guard} position={[0, -0.29, 0.035]} material={m.armour}>
            <boxGeometry args={[0.07, 0.035, 0.015]} />
          </mesh>
        </group>
      </group>
    </group>
  );

  return (
    <group>
      {leg(hipL, kneeL, -1)}
      {leg(hipR, kneeR, 1)}
      <group ref={torso}>
        {/* hips + groin flap */}
        <RoundedBox args={[0.34, 0.16, 0.22]} radius={0.04} position={[0, 0.96, 0]} material={m.fabric} castShadow={shadows} />
        <mesh visible={guard} position={[0, 0.86, 0.1]} rotation={[0.12, 0, 0]} material={m.webbing}>
          <coneGeometry args={[0.1, 0.18, 3]} />
        </mesh>
        {/* belt with magazine pouches */}
        <RoundedBox visible={guard} args={[0.4, 0.09, 0.26]} radius={0.02} position={[0, 1.06, 0]} material={m.webbing} castShadow={shadows} />
        {[-0.14, -0.05, 0.05, 0.14].map((x) => (
          <group key={x} visible={guard} position={[x, 1.1, 0.14]}>
            <RoundedBox args={[0.075, 0.13, 0.055]} radius={0.01} material={m.webbing} castShadow={shadows} />
            <mesh position={[0, 0.075, -0.005]} material={m.metal}>
              <boxGeometry args={[0.05, 0.03, 0.03]} />
            </mesh>
          </group>
        ))}
        {/* torso under the carrier */}
        <RoundedBox args={[0.42, 0.42, 0.24]} radius={0.08} position={[0, 1.3, 0]} material={m.fabric} castShadow={shadows} />
        {/* plate carrier, chest plate with vents, back plate */}
        <RoundedBox visible={guard} args={[0.4, 0.34, 0.08]} radius={0.03} position={[0, 1.34, 0.12]} material={m.armour} castShadow={shadows} />
        <RoundedBox visible={guard} args={[0.4, 0.34, 0.06]} radius={0.03} position={[0, 1.34, -0.13]} material={m.armour} castShadow={shadows} />
        {[-0.1, 0.1].map((x) =>
          [0, 1, 2].map((r) => (
            <mesh key={`${x}${r}`} visible={guard} position={[x, 1.44 - r * 0.03, 0.162]} material={m.webbing}>
              <boxGeometry args={[0.08, 0.008, 0.004]} />
            </mesh>
          )),
        )}
        <mesh visible={guard} position={[0, 1.36, 0.163]} rotation={[0, 0, Math.PI / 4]} material={m.metal}>
          <boxGeometry args={[0.03, 0.03, 0.004]} />
        </mesh>
        {/* collar / neck guard */}
        <mesh visible={guard} position={[0, 1.55, 0]} material={m.armour} castShadow={shadows}>
          <cylinderGeometry args={[0.09, 0.14, 0.08, 6]} />
        </mesh>
        {arm(shL, elL, -1)}
        {arm(shR, elR, 1)}
        {/* receptionist: shirt, tie, neck, head and hair */}
        {!guard && (
          <group>
            <mesh position={[0, 1.38, 0.125]} rotation={[0.08, 0, 0]} material={shirt}>
              <planeGeometry args={[0.13, 0.3]} />
            </mesh>
            <mesh position={[0, 1.36, 0.128]} rotation={[0.08, 0, 0]} material={base.webbing}>
              <planeGeometry args={[0.035, 0.26]} />
            </mesh>
            <mesh position={[0, 1.56, 0]} material={skin}>
              <cylinderGeometry args={[0.055, 0.06, 0.1, 14]} />
            </mesh>
            <mesh position={[0, 1.7, 0.01]} scale={[0.9, 1.1, 0.98]} material={skin} castShadow={shadows}>
              <sphereGeometry args={[0.11, 24, 18]} />
            </mesh>
            <mesh position={[0, 1.74, -0.005]} scale={[0.93, 0.9, 1]} material={base.rubber}>
              <sphereGeometry args={[0.112, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.45]} />
            </mesh>
          </group>
        )}
        {/* helmet: shell, visor, rails, side units, top antenna */}
        <group visible={guard} position={[0, 1.71, 0]}>
          <mesh geometry={geo.helmet} material={m.armour} castShadow={shadows} />
          <mesh position={[0, -0.04, 0]} material={m.fabric}>
            <sphereGeometry args={[0.13, 20, 14]} />
          </mesh>
          <mesh position={[0, -0.02, 0.075]} rotation={[-0.15, 0, 0]} material={m.visor}>
            <sphereGeometry args={[0.122, 24, 16, -Math.PI * 0.32, Math.PI * 0.64, Math.PI * 0.35, Math.PI * 0.32]} />
          </mesh>
          <mesh position={[0, -0.12, 0.08]} material={m.armour} castShadow={shadows}>
            <boxGeometry args={[0.13, 0.06, 0.06]} />
          </mesh>
          {[-1, 1].map((s) => (
            <group key={s} position={[s * 0.145, 0.01, 0]}>
              <mesh material={m.metal}>
                <boxGeometry args={[0.025, 0.04, 0.15]} />
              </mesh>
              <mesh position={[s * 0.02, -0.03, -0.01]} rotation={[0, 0, Math.PI / 2]} material={m.rubber}>
                <cylinderGeometry args={[0.04, 0.04, 0.04, 14]} />
              </mesh>
            </group>
          ))}
          <mesh position={[0.06, 0.15, -0.03]} material={m.metal}>
            <cylinderGeometry args={[0.004, 0.004, 0.12, 6]} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

// ── motion-captured guard (Mixamo soldier) ───────────────────────────────────
/**
 * A real animated soldier for the guards: idle when posted, walk on patrol.
 * Each guard gets its own skeleton clone and animation mixer.
 */
export function Soldier({ walking, speed = 1.3 }: { walking: boolean; speed?: number }) {
  const { scene, animations } = useGLTF("/assets/models/soldier.glb");
  const model = useMemo(() => {
    const m = cloneSkinned(scene) as THREE.Group;
    m.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = false;
        mesh.frustumCulled = false;
        const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
        mesh.material = mat;
        if (mat && "color" in mat) {
          // darker, matte tactical kit to match the reference
          mat.color?.multiplyScalar(0.55);
          mat.roughness = 0.75;
        }
      }
    });
    return m;
  }, [scene]);
  const mixer = useMemo(() => new THREE.AnimationMixer(model), [model]);
  useEffect(() => {
    const clip = animations.find((a) => a.name === (walking ? "Walk" : "Idle")) ?? animations[0];
    const action = mixer.clipAction(clip);
    action.timeScale = walking ? speed / 1.35 : 1;
    action.time = Math.random() * clip.duration;
    action.play();
    return () => {
      action.stop();
    };
  }, [animations, mixer, walking, speed]);
  useFrame((_, dt) => mixer.update(Math.min(dt, 0.05)));
  // the rig faces -z; turn it to face +z like the rest of the scene
  return <primitive object={model} rotation={[0, Math.PI, 0]} />;
}
