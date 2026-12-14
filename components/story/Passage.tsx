import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { PASSAGE } from "./timeline";

/**
 * A short dark passage ending in frosted glass doors. The same passage sits at
 * the end of the gallery and at the start of the server room, so walking from
 * one into the other is seamless. Built along local -z: the entrance is at
 * z = 0, the doors at z = -len.
 */
export function Passage({ open = () => 0 }: { open?: () => number }) {
  const { len, width: w, height: h } = PASSAGE;
  const left = useRef<THREE.Mesh>(null);
  const right = useRef<THREE.Mesh>(null);
  const m = useMemo(
    () => ({
      wall: new THREE.MeshStandardMaterial({ color: "#16181c", roughness: 0.55, metalness: 0.2, envMapIntensity: 0.15 }),
      floor: new THREE.MeshStandardMaterial({ color: "#101114", roughness: 0.25, metalness: 0.3, envMapIntensity: 0.2 }),
      strip: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.8, 3.4) }),
      frost: new THREE.MeshStandardMaterial({ color: "#a9bdd8", emissive: "#7f9cc6", emissiveIntensity: 1.25, roughness: 0.6, transparent: true, opacity: 0.94 }),
      frame: new THREE.MeshStandardMaterial({ color: "#2a2d33", metalness: 0.8, roughness: 0.3 }),
    }),
    [],
  );
  useFrame(() => {
    const o = open();
    if (left.current) left.current.position.x = -w / 4 - o * (w / 2);
    if (right.current) right.current.position.x = w / 4 + o * (w / 2);
  });
  return (
    <group>
      <mesh position={[0, 0.005, -len / 2]} rotation={[-Math.PI / 2, 0, 0]} material={m.floor}>
        <planeGeometry args={[w, len]} />
      </mesh>
      <mesh position={[0, h, -len / 2]} rotation={[Math.PI / 2, 0, 0]} material={m.wall}>
        <planeGeometry args={[w, len]} />
      </mesh>
      <mesh position={[-w / 2, h / 2, -len / 2]} rotation={[0, Math.PI / 2, 0]} material={m.wall}>
        <planeGeometry args={[len, h]} />
      </mesh>
      <mesh position={[w / 2, h / 2, -len / 2]} rotation={[0, -Math.PI / 2, 0]} material={m.wall}>
        <planeGeometry args={[len, h]} />
      </mesh>
      <mesh position={[0, h - 0.02, -len / 2]} material={m.strip}>
        <boxGeometry args={[0.12, 0.03, len - 0.6]} />
      </mesh>
      {/* frosted sliding doors */}
      <mesh ref={left} position={[-w / 4, h / 2 - 0.05, -len]} material={m.frost}>
        <boxGeometry args={[w / 2, h - 0.1, 0.05]} />
      </mesh>
      <mesh ref={right} position={[w / 4, h / 2 - 0.05, -len]} material={m.frost}>
        <boxGeometry args={[w / 2, h - 0.1, 0.05]} />
      </mesh>
      <mesh position={[0, h - 0.04, -len]} material={m.frame}>
        <boxGeometry args={[w, 0.08, 0.12]} />
      </mesh>
    </group>
  );
}
