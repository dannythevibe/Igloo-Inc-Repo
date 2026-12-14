import { MeshReflectorMaterial } from "@react-three/drei";
import type * as THREE from "three";
import { tier } from "./quality";

/**
 * Polished floor. Real mirror reflections need a second render of the scene,
 * so they're reserved for high-end devices; everyone else gets a glossy
 * surface that reflects the environment, which costs almost nothing.
 */
export function FloorMaterial({ color, map, mirror = 0.5 }: { color: string; map?: THREE.Texture; mirror?: number }) {
  if (tier === "high")
    return <MeshReflectorMaterial map={map} color={color} blur={[200, 60]} resolution={512} mixBlur={1} mixStrength={1.6} roughness={0.7} metalness={0.4} mirror={mirror} />;
  return <meshStandardMaterial map={map} color={color} roughness={0.22} metalness={0.35} envMapIntensity={1.1} />;
}
