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
  // rounder, deeper bevels: every edge of the mark catches a line of light
  const g = new THREE.ExtrudeGeometry(shapes, { depth: 26, bevelEnabled: true, bevelThickness: 8, bevelSize: 4, bevelSegments: 5, curveSegments: 12 });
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


/**
 * Brushing that runs in circles round the coin's centre, exactly, at every pixel: the circle's
 * direction from the pixel's own place on the coin (blended between vertices instead, it bent
 * into straight segments across the mark's big flat triangles), laid into the surface; on the
 * mark's side walls, where that would point along the surface's own normal, it runs through
 * the coin's thickness instead.
 */
function turned(m: THREE.MeshPhysicalMaterial) {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vCoinP; varying vec3 vCoinX; varying vec3 vCoinY; varying vec3 vCoinZ;")
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vCoinP = transformed;
        vCoinX = normalize((modelViewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
        vCoinY = normalize((modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        vCoinZ = normalize((modelViewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vCoinP; varying vec3 vCoinX; varying vec3 vCoinY; varying vec3 vCoinZ;")
      .replace(
        "#include <normal_fragment_begin>",
        `#include <normal_fragment_begin>
        // the mark's faces are dead flat: take their normal from the surface itself (smoothed
        // into the bevels, it tilted across each big triangle, which a mirror finish shows)
        {
          vec3 nf = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
          // (the slope tells a face from a bevel; the face's normal is the coin's own axis, exactly)
          if (abs(dot(nf, vCoinZ)) > 0.97) {
            normal = normalize(vCoinZ) * sign(dot(vCoinZ, normal));
            nonPerturbedNormal = normal;
          }
        }
        #ifdef USE_ANISOTROPY
        {
          vec3 tc = -vCoinP.y * vCoinX + vCoinP.x * vCoinY;
          tc -= normal * dot(normal, tc);
          if (dot(tc, tc) < 0.04 * dot(vCoinP.xy, vCoinP.xy)) tc = vCoinZ - normal * dot(normal, vCoinZ);
          tc = normalize(tc);
          tbn = mat3(tc, cross(normal, tc), normal);
        }
        #endif`,
      );
  };
  m.customProgramCacheKey = () => "tos-coin-turned";
  m.needsUpdate = true;
  return m;
}

export const TosCoin = forwardRef<THREE.Group, { glass?: boolean } & ThreeElements["group"]>(function TosCoin({ glass = false, ...props }, ref) {
  const mark = useMemo(logoMark, []);
  const chrome = useMemo(() => {
    // turned metal, as a machined coin is: brushed in circles round the centre, so highlights
    // stretch into arcs and sweep round as it turns (no texture: the mark's own UVs don't run
    // smoothly across its faces, and anything read through them showed its triangles)
    return new THREE.MeshPhysicalMaterial({
      color: "#eef1f5",
      metalness: 1,
      roughness: 0.3,
      // brushed round the centre (the direction is worked out per pixel: see turned())
      anisotropy: 0.75,
      iridescence: 0.15,
      iridescenceIOR: 1.5,
      clearcoat: 0.6,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.3,
    });
  }, []);
  useMemo(() => turned(chrome), [chrome]);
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
