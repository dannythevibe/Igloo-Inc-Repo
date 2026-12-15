import { forwardRef, useMemo } from "react";
import { MeshTransmissionMaterial } from "@react-three/drei";
import * as THREE from "three";
import { SVGLoader } from "three/examples/jsm/loaders/SVGLoader.js";
import MARK_SVG from "../../public/assets/brand/tos-mark.svg?raw";
import type { ThreeElements } from "@react-three/fiber";

/**
 * The TOS Labs coin: a thin, see-through glass ring with the TOS Labs mark
 * floating inside it in chrome. `glass` uses real refraction (one
 * extra render pass), so it's reserved for devices that can afford it.
 */

/**
 * The TOS Labs mark as solid chrome: the logo's traced outline
 * (public/assets/brand/tos-mark.svg) extruded into a thin badge. Its gaps
 * stay open, so the ring and the room show through the lines of the mark.
 * Built once and shared by every coin.
 */
let markGeometry: THREE.BufferGeometry | null = null;
function logoMark() {
  if (markGeometry) return markGeometry;
  const shapes = new SVGLoader().parse(MARK_SVG).paths.flatMap((p) => SVGLoader.createShapes(p));
  const g = new THREE.ExtrudeGeometry(shapes, { depth: 26, bevelEnabled: true, bevelThickness: 6, bevelSize: 4, bevelSegments: 2, curveSegments: 10 });
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const size = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y);
  const k = 1.62 / size; // fills the ring's inside, with a little air
  g.translate(-(bb.min.x + bb.max.x) / 2, -(bb.min.y + bb.max.y) / 2, -(bb.min.z + bb.max.z) / 2);
  g.scale(k, -k, k); // SVG's y runs down
  // flipping y turned the faces inside out: put them back
  const idx = g.index;
  if (idx) {
    for (let i = 0; i < idx.count; i += 3) {
      const t = idx.getX(i + 1);
      idx.setX(i + 1, idx.getX(i + 2));
      idx.setX(i + 2, t);
    }
  } else {
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i += 3) {
      for (let c = 0; c < 3; c++) {
        const t = pos.getComponent(i + 1, c);
        pos.setComponent(i + 1, c, pos.getComponent(i + 2, c));
        pos.setComponent(i + 2, c, t);
      }
    }
  }
  g.computeVertexNormals();
  markGeometry = g;
  return g;
}

export const TosCoin = forwardRef<THREE.Group, { glass?: boolean } & ThreeElements["group"]>(function TosCoin({ glass = false, ...props }, ref) {
  const mark = useMemo(logoMark, []);
  const chrome = useMemo(() => new THREE.MeshPhysicalMaterial({ color: "#eef1f5", metalness: 0.92, roughness: 0.28, iridescence: 0.5, iridescenceIOR: 1.5, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.6 }), []);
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
      <mesh geometry={mark} material={chrome} />
    </group>
  );
});
