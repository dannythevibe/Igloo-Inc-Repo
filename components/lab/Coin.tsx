import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { COIN_R, COIN_T, coinPose, T } from "./timeline";
import { lab, smoothstep } from "./store";
import { coinEdgeTexture, coinFaceTexture } from "./textures";

/** The TOS coin: lies on the mat, then rolls off the desk and around the products. */
export function Coin() {
  const ref = useRef<THREE.Mesh>(null);
  const lightRef = useRef<THREE.PointLight>(null);
  const materials = useMemo(() => {
    const face = new THREE.MeshStandardMaterial({ map: coinFaceTexture(), metalness: 0.85, roughness: 0.28 });
    const edge = new THREE.MeshStandardMaterial({ map: coinEdgeTexture(), metalness: 0.95, roughness: 0.25 });
    return [edge, face, face];
  }, []);

  useFrame(() => {
    const m = ref.current;
    if (!m) return;
    coinPose(lab.t, m.position, m.quaternion);
    if (lightRef.current) {
      lightRef.current.position.set(m.position.x, m.position.y + 0.35, m.position.z);
      lightRef.current.intensity = smoothstep(T.coinUp, T.coinEdge, lab.t) * 0.9;
    }
  });

  return (
    <>
      <mesh ref={ref} material={materials}>
        <cylinderGeometry args={[COIN_R, COIN_R, COIN_T, 64]} />
      </mesh>
      <pointLight ref={lightRef} color="#ffd98a" distance={1.4} decay={1.5} intensity={0} />
    </>
  );
}
