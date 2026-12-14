import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { products } from "./products";
import { activeProduct, COIN_RING, PANEL_H, PANEL_RING, PANEL_W, PANEL_Y, panelAngle } from "./timeline";
import { lab } from "./store";
import { panelTexture } from "./textures";

/** Product screens standing in a ring around the inside of the dome. */
export function ProjectRing() {
  const textures = useMemo(() => products.map((p, i) => panelTexture(p, i, products.length)), []);
  const mats = useRef<(THREE.MeshBasicMaterial | null)[]>([]);
  const markers = useRef<(THREE.MeshBasicMaterial | null)[]>([]);
  const level = useRef(products.map(() => 0.35));

  useFrame((_, delta) => {
    const active = activeProduct(lab.t);
    const k = 1 - Math.exp(-delta * 5);
    products.forEach((_, i) => {
      const target = active === -1 ? 0.55 : i === active ? 1 : 0.3;
      level.current[i] += (target - level.current[i]) * k;
      const l = level.current[i];
      mats.current[i]?.color.setScalar(l);
      if (markers.current[i]) markers.current[i]!.opacity = 0.15 + (i === active ? 0.75 : 0) * l;
    });
  });

  return (
    <group>
      {products.map((p, i) => {
        const th = panelAngle(i);
        const x = Math.cos(th);
        const z = Math.sin(th);
        const rotY = Math.atan2(-x, -z);
        return (
          <group key={p.name + i}>
            <group position={[x * PANEL_RING, PANEL_Y, z * PANEL_RING]} rotation={[0, rotY, 0]}>
              <mesh position={[0, 0, -0.03]}>
                <boxGeometry args={[PANEL_W + 0.08, PANEL_H + 0.08, 0.05]} />
                <meshStandardMaterial color="#141417" metalness={0.6} roughness={0.35} />
              </mesh>
              <mesh>
                <planeGeometry args={[PANEL_W, PANEL_H]} />
                <meshBasicMaterial
                  ref={(m) => {
                    mats.current[i] = m;
                  }}
                  map={textures[i]}
                  toneMapped={false}
                />
              </mesh>
              {/* stand */}
              <mesh position={[0, -PANEL_Y / 2 - PANEL_H / 4, -0.06]}>
                <boxGeometry args={[0.06, PANEL_Y - PANEL_H / 2, 0.06]} />
                <meshStandardMaterial color="#141417" metalness={0.6} roughness={0.35} />
              </mesh>
            </group>
            {/* glowing floor marker where the coin stops */}
            <mesh
              position={[Math.cos(th - 0.14) * COIN_RING, 0.016, Math.sin(th - 0.14) * COIN_RING]}
              rotation={[-Math.PI / 2, 0, 0]}
            >
              <ringGeometry args={[0.2, 0.23, 48]} />
              <meshBasicMaterial
                ref={(m) => {
                  markers.current[i] = m;
                }}
                color={p.color}
                transparent
                opacity={0.15}
                toneMapped={false}
              />
            </mesh>
          </group>
        );
      })}
      {/* the track the coin rolls on */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.014, 0]}>
        <ringGeometry args={[COIN_RING - 0.015, COIN_RING + 0.015, 160]} />
        <meshBasicMaterial color="#f5f5f2" transparent opacity={0.12} />
      </mesh>
    </group>
  );
}
