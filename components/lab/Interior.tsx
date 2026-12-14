import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { aboutPage, bootProgress, DESK_Y, DOME_R, MAT_Y, SCREEN, T } from "./timeline";
import { lab } from "./store";
import { createScreen, floorTexture, matTexture } from "./textures";

const WOOD = "#2a211b";
const METAL = "#1b1b1f";

/** Inside the dome: floor, the desk with its PC, engineering mat and lamp. */
export function Interior() {
  const floor = useMemo(floorTexture, []);
  const mat = useMemo(matTexture, []);
  const screen = useMemo(createScreen, []);
  const glowRef = useRef<THREE.PointLight>(null);
  const last = useRef({ boot: -1, page: -1 });

  useFrame(() => {
    const t = lab.t;
    // Screen is off until the camera reaches the desk.
    const boot = t < T.bootStart ? 0 : bootProgress(t);
    const q = Math.round(boot * 60) / 60;
    const page = aboutPage(t);
    if (q !== last.current.boot || (q >= 1 && page !== last.current.page)) {
      screen.draw(q, page);
      last.current = { boot: q, page };
    }
    if (glowRef.current) glowRef.current.intensity = boot * 1.6;
  });

  const legs: [number, number][] = [
    [-0.8, -0.38],
    [0.8, -0.38],
    [-0.8, 0.38],
    [0.8, 0.38],
  ];

  return (
    <group>
      {/* lights */}
      <ambientLight intensity={0.25} />
      <pointLight position={[0, 6.2, 0]} intensity={14} distance={14} decay={1.4} color="#dfe7ff" />
      <pointLight position={[0.58, 1.25, 0.02]} intensity={1.8} distance={3} decay={1.5} color="#ffcf8a" />
      <pointLight ref={glowRef} position={[0, SCREEN.y, SCREEN.z + 0.35]} intensity={0} distance={1.8} decay={1.5} color="#e8eeff" />

      {/* floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
        <circleGeometry args={[DOME_R - 0.15, 96]} />
        <meshStandardMaterial map={floor} roughness={0.35} metalness={0.3} />
      </mesh>

      {/* desk */}
      <mesh position={[0, DESK_Y - 0.025, 0]}>
        <boxGeometry args={[1.7, 0.05, 0.85]} />
        <meshStandardMaterial color={WOOD} roughness={0.55} />
      </mesh>
      {legs.map(([x, z]) => (
        <mesh key={`${x}${z}`} position={[x, (DESK_Y - 0.05) / 2, z]}>
          <boxGeometry args={[0.04, DESK_Y - 0.05, 0.04]} />
          <meshStandardMaterial color={METAL} metalness={0.8} roughness={0.35} />
        </mesh>
      ))}

      {/* monitor */}
      <group>
        <mesh position={[SCREEN.x, SCREEN.y, SCREEN.z - 0.018]}>
          <boxGeometry args={[SCREEN.w + 0.04, SCREEN.h + 0.04, 0.03]} />
          <meshStandardMaterial color={METAL} metalness={0.6} roughness={0.3} />
        </mesh>
        <mesh position={[SCREEN.x, SCREEN.y, SCREEN.z]}>
          <planeGeometry args={[SCREEN.w, SCREEN.h]} />
          <meshBasicMaterial map={screen.texture} toneMapped={false} />
        </mesh>
        <mesh position={[0, (DESK_Y + SCREEN.y - SCREEN.h / 2) / 2, SCREEN.z - 0.05]}>
          <boxGeometry args={[0.05, SCREEN.y - SCREEN.h / 2 - DESK_Y, 0.03]} />
          <meshStandardMaterial color={METAL} metalness={0.7} roughness={0.3} />
        </mesh>
        <mesh position={[0, DESK_Y + 0.006, SCREEN.z - 0.04]}>
          <boxGeometry args={[0.22, 0.012, 0.14]} />
          <meshStandardMaterial color={METAL} metalness={0.7} roughness={0.3} />
        </mesh>
      </group>

      {/* keyboard + mouse */}
      <mesh position={[0.08, DESK_Y + 0.01, 0.2]}>
        <boxGeometry args={[0.42, 0.018, 0.13]} />
        <meshStandardMaterial color="#d9d8d2" roughness={0.6} />
      </mesh>
      <mesh position={[0.4, DESK_Y + 0.012, 0.22]} scale={[1, 0.5, 1.5]}>
        <sphereGeometry args={[0.03, 16, 12]} />
        <meshStandardMaterial color="#d9d8d2" roughness={0.5} />
      </mesh>

      {/* engineering mat (the coin rests here) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-0.5, MAT_Y, 0.12]}>
        <planeGeometry args={[0.6, 0.375]} />
        <meshStandardMaterial map={mat} roughness={0.8} />
      </mesh>
      {/* a few tools on the mat */}
      <mesh position={[-0.68, MAT_Y + 0.006, 0.02]} rotation={[0, 0.5, Math.PI / 2]}>
        <cylinderGeometry args={[0.006, 0.006, 0.16, 8]} />
        <meshStandardMaterial color="#c0392b" roughness={0.4} />
      </mesh>
      <mesh position={[-0.32, MAT_Y + 0.003, 0.24]} rotation={[0, -0.3, 0]}>
        <boxGeometry args={[0.2, 0.004, 0.03]} />
        <meshStandardMaterial color="#b8bcc4" metalness={0.9} roughness={0.2} />
      </mesh>

      {/* desk lamp */}
      <group position={[0.68, DESK_Y, -0.18]}>
        <mesh position={[0, 0.01, 0]}>
          <cylinderGeometry args={[0.07, 0.08, 0.02, 24]} />
          <meshStandardMaterial color={METAL} metalness={0.7} roughness={0.3} />
        </mesh>
        <mesh position={[-0.02, 0.2, 0.04]} rotation={[0.35, 0, 0.12]}>
          <cylinderGeometry args={[0.008, 0.008, 0.4, 8]} />
          <meshStandardMaterial color={METAL} metalness={0.7} roughness={0.3} />
        </mesh>
        <mesh position={[-0.06, 0.4, 0.16]} rotation={[1.1, 0, 0.3]}>
          <coneGeometry args={[0.06, 0.1, 24, 1, true]} />
          <meshStandardMaterial color={METAL} metalness={0.7} roughness={0.3} side={THREE.DoubleSide} />
        </mesh>
        <mesh position={[-0.07, 0.38, 0.19]}>
          <sphereGeometry args={[0.02, 12, 12]} />
          <meshBasicMaterial color="#ffe2b0" toneMapped={false} />
        </mesh>
      </group>

      {/* mug */}
      <mesh position={[0.5, DESK_Y + 0.045, 0.05]}>
        <cylinderGeometry args={[0.035, 0.032, 0.09, 24]} />
        <meshStandardMaterial color="#f5f5f2" roughness={0.4} />
      </mesh>
    </group>
  );
}
