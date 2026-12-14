import { forwardRef, useMemo } from "react";
import { MeshTransmissionMaterial } from "@react-three/drei";
import * as THREE from "three";
import type { ThreeElements } from "@react-three/fiber";

/**
 * The TOS Labs coin: a thin, see-through glass ring with the shard mark
 * floating inside it as a chrome outline. `glass` uses real refraction (one
 * extra render pass), so it's reserved for devices that can afford it.
 */

const SHARD: [number, number][] = [
  [6, 3],
  [18, 3],
  [22, 9],
  [12, 22],
  [2, 9],
];

function shardOutline() {
  const s = 0.05;
  const pts = SHARD.map(([x, y]) => new THREE.Vector2((x - 12) * s, -(y - 12.5) * s));
  const c = pts.reduce((a, p) => a.add(p), new THREE.Vector2()).multiplyScalar(1 / pts.length);
  const outer = new THREE.Shape(pts);
  // inner edge: the same polygon pulled toward its centre, leaving a band
  const inner = new THREE.Path(pts.map((p) => p.clone().sub(c).multiplyScalar(0.8).add(c)).reverse());
  outer.holes.push(inner);
  const g = new THREE.ExtrudeGeometry(outer, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.012, bevelSegments: 3 });
  g.translate(0, 0, -0.025);
  // the facet lines inside the shard
  const facets: THREE.BufferGeometry[] = [];
  const P = (x: number, y: number) => new THREE.Vector2((x - 12) * s, -(y - 12.5) * s);
  const bar = (a: THREE.Vector2, b: THREE.Vector2) => {
    const m = new THREE.BoxGeometry(0.03, a.distanceTo(b), 0.03);
    m.rotateZ(Math.atan2(b.y - a.y, b.x - a.x) - Math.PI / 2);
    m.translate((a.x + b.x) / 2, (a.y + b.y) / 2, 0);
    facets.push(m);
  };
  bar(P(2, 9), P(22, 9));
  bar(P(10, 9), P(12, 22));
  bar(P(14, 9), P(12, 22));
  return { outline: g, facets };
}

export const TosCoin = forwardRef<THREE.Group, { glass?: boolean } & ThreeElements["group"]>(function TosCoin({ glass = false, ...props }, ref) {
  const logo = useMemo(shardOutline, []);
  const chrome = useMemo(() => new THREE.MeshPhysicalMaterial({ color: "#e8ecf2", metalness: 1, roughness: 0.08, iridescence: 0.8, iridescenceIOR: 1.5, clearcoat: 1 }), []);
  return (
    <group ref={ref} {...props}>
      <mesh>
        <torusGeometry args={[1, 0.075, 40, 180]} />
        {glass ? (
          <MeshTransmissionMaterial
            transmission={1}
            thickness={0.35}
            roughness={0.02}
            ior={1.5}
            chromaticAberration={0.6}
            anisotropy={0.2}
            distortion={0.15}
            distortionScale={0.3}
            temporalDistortion={0.05}
            iridescence={1}
            iridescenceIOR={1.3}
            backside
            samples={6}
            resolution={512}
            color="#eef6ff"
          />
        ) : (
          <meshPhysicalMaterial color="#dfe6ee" metalness={0.9} roughness={0.06} iridescence={1} iridescenceIOR={1.4} clearcoat={1} />
        )}
      </mesh>
      <mesh material={chrome}>
        <torusGeometry args={[0.9, 0.012, 12, 140]} />
      </mesh>
      <mesh geometry={logo.outline} material={chrome} />
      {logo.facets.map((g, i) => (
        <mesh key={i} geometry={g} material={chrome} />
      ))}
    </group>
  );
});
