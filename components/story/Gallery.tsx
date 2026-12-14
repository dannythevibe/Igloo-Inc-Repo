import { useMemo, useRef, useState } from "react";
import { Repeat } from "./Repeat";
import { GalleryDetails } from "./Details";
import { useFrame } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import * as THREE from "three";
import { paintings } from "./content";
import { PAINT, paintingHold, paintingSpot, paintingWallZ, PASSAGE, PLAN } from "./timeline";
import { Passage } from "./Passage";
import { artTexture, labelTexture, sunStripesTexture } from "./textures";
import { Q } from "./quality";
import { scrollToUnit, viewer } from "./store";

/**
 * The gallery wing: a long, tall concrete hall. Smooth board-marked walls, a
 * folded angular ceiling rising to a skylight, a strip of clerestory glass
 * along the top of the left wall, sunlight striping the floor, a polished
 * floor, low benches, and a lit niche at the far end with the door onward.
 * The About section hangs here as framed paintings.
 */

const G = PLAN.gallery;
const LEFT_TOP = 9; // left wall height, clerestory glass above
const RIGHT_TOP = 11;
const RIDGE_L = -3.6; // skylight edges (z)
const RIDGE_R = -8.4;

/** Folded-plate ceiling: triangles between each wall top and a zig-zag ridge. */
function foldedCeiling() {
  const pos: number[] = [];
  const step = 7.6;
  const xs: number[] = [];
  for (let x = G.x1; x > G.x0 - 0.01; x -= step) xs.push(x);
  xs.push(G.x0);
  const ridgeY = (i: number) => (i % 2 ? 19.6 : 17.8);
  const tri = (a: number[], b: number[], c: number[]) => pos.push(...a, ...b, ...c);
  for (let i = 0; i < xs.length - 1; i++) {
    const xa = xs[i];
    const xb = xs[i + 1];
    // left slope: wall top (z = z1) up to the left ridge
    const la = [xa, LEFT_TOP + 2.5, G.z1];
    const lb = [xb, LEFT_TOP + 2.5, G.z1];
    const ra = [xa, ridgeY(i), RIDGE_L];
    const rb = [xb, ridgeY(i + 1), RIDGE_L];
    tri(la, lb, ra);
    tri(lb, rb, ra);
    // right slope: wall top (z = z0) up to the right ridge
    const ma = [xa, RIGHT_TOP, G.z0];
    const mb = [xb, RIGHT_TOP, G.z0];
    const sa = [xa, ridgeY(i + 1) - 0.6, RIDGE_R];
    const sb = [xb, ridgeY(i) - 0.6, RIDGE_R];
    tri(ma, sa, mb);
    tri(mb, sa, sb);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function PaintingFrame({ index }: { index: number }) {
  const p = paintings[index];
  const { x, side } = paintingSpot(index);
  const wz = paintingWallZ(side);
  const art = useMemo(() => artTexture(p, index), [p, index]);
  const label = useMemo(() => labelTexture(p), [p]);
  const [hover, setHover] = useState(false);
  const face = side > 0 ? Math.PI : 0; // left wall faces -z, right wall faces +z
  const out = -side * 0.12;
  return (
    <group position={[x, PAINT.y, wz + out]} rotation={[0, face, 0]}>
      <group
        onPointerOver={(e) => {
          e.stopPropagation();
          setHover(true);
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          setHover(false);
          document.body.style.cursor = "";
        }}
        onClick={(e) => {
          e.stopPropagation();
          scrollToUnit(paintingHold(index));
        }}
      >
        {/* carved gilt frame */}
        <mesh position={[0, 0, -0.04]} castShadow>
          <boxGeometry args={[PAINT.w + 0.34, PAINT.h + 0.34, 0.12]} />
          <meshStandardMaterial color="#8a6a32" metalness={0.85} roughness={0.38} envMapIntensity={0.8} />
        </mesh>
        <mesh position={[0, 0, 0.01]}>
          <boxGeometry args={[PAINT.w + 0.1, PAINT.h + 0.1, 0.04]} />
          <meshStandardMaterial color="#3b2c16" metalness={0.6} roughness={0.5} />
        </mesh>
        <mesh position={[0, 0, 0.035]}>
          <planeGeometry args={[PAINT.w, PAINT.h]} />
          <meshStandardMaterial map={art} roughness={0.55} emissiveMap={art} emissive="#ffffff" emissiveIntensity={hover ? 0.32 : 0.16} envMapIntensity={0.25} />
        </mesh>
      </group>
      {/* wall label */}
      <mesh position={[PAINT.w / 2 + 0.75, -1.55, 0.0]}>
        <planeGeometry args={[0.72, 0.36]} />
        <meshStandardMaterial map={label} roughness={0.8} emissiveMap={label} emissive="#ffffff" emissiveIntensity={0.12} />
      </mesh>
    </group>
  );
}

export function Gallery() {
  const wallTex = useTexture({
    map: `/assets/textures/concrete_wall_008_diff_${Q.texRes}.webp`,
    normalMap: `/assets/textures/concrete_wall_008_nor_${Q.texRes}.webp`,
  });
  const mats = useMemo(() => {
    const mk = (rx: number, ry: number) => {
      const map = wallTex.map.clone();
      const normalMap = wallTex.normalMap.clone();
      for (const t of [map, normalMap]) {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(rx, ry);
        t.needsUpdate = true;
      }
      map.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshStandardMaterial({ map, normalMap, normalScale: new THREE.Vector2(0.35, 0.35), color: "#f0e9dc", roughness: 0.92, envMapIntensity: 0.45, side: THREE.DoubleSide });
    };
    const len = G.x1 - G.x0;
    return {
      longWall: mk(len / 6, 2),
      endWall: mk(4, 3.5),
      ceiling: mk(len / 8, 3),
      floor: new THREE.MeshStandardMaterial({ color: "#6f6a63", roughness: 0.28, metalness: 0.05, envMapIntensity: 0.3 }),
      bench: new THREE.MeshStandardMaterial({ color: "#26252a", roughness: 0.45 }),
      sky: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.6, 2.9) }),
      down: new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.7, 3.2) }),
      led: new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.4, 2.4) }),
      niche: new THREE.MeshStandardMaterial({ color: "#d8cdb9", roughness: 0.9, emissive: "#ffcf96", emissiveIntensity: 0.35 }),
      mullion: new THREE.MeshStandardMaterial({ color: "#1c1d1f", metalness: 0.7, roughness: 0.4 }),
      beam: new THREE.MeshStandardMaterial({ color: "#d9d2c6", roughness: 0.9 }),
    };
  }, [wallTex]);
  const ceiling = useMemo(foldedCeiling, []);
  const geos = useMemo(
    () => ({
      mullion: new THREE.BoxGeometry(0.08, 2.5, 0.08),
      beam: new THREE.BoxGeometry(0.12, 0.3, RIDGE_L - RIDGE_R),
      down: new THREE.CircleGeometry(0.08, 14),
    }),
    [],
  );
  const stripes = useMemo(sunStripesTexture, []);
  const len = G.x1 - G.x0;
  const cx = (G.x0 + G.x1) / 2;
  const width = G.z1 - G.z0;

  const group = useRef<THREE.Group>(null);
  useFrame(() => {
    if (group.current) group.current.visible = viewer.inside;
  });

  const downlights = useMemo(() => {
    const out: [number, number, number][] = [];
    for (let x = G.x1 - 4; x > G.x0 + 2; x -= 4) {
      out.push([x, LEFT_TOP + 2.45, G.z1 - 0.6]);
      out.push([x, RIGHT_TOP - 0.05, G.z0 + 0.6]);
    }
    return out;
  }, []);

  return (
    <group ref={group}>
      {/* floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cx, 0.011, G.axisZ]} material={mats.floor} receiveShadow>
        <planeGeometry args={[len, width]} />
      </mesh>
      {/* left wall (clerestory glass above it), right wall, end wall */}
      <mesh position={[cx, LEFT_TOP / 2, G.z1]} rotation={[0, Math.PI, 0]} material={mats.longWall} receiveShadow castShadow>
        <planeGeometry args={[len, LEFT_TOP]} />
      </mesh>
      <mesh position={[cx, RIGHT_TOP / 2, G.z0]} material={mats.longWall} receiveShadow castShadow>
        <planeGeometry args={[len, RIGHT_TOP]} />
      </mesh>
      {/* clerestory: bright sky through a band of glass with mullions */}
      <mesh position={[cx, LEFT_TOP + 1.25, G.z1 + 0.3]} rotation={[0, Math.PI, 0]} material={mats.sky}>
        <planeGeometry args={[len, 2.5]} />
      </mesh>
      <Repeat count={Math.floor(len / 3.2)} at={(i) => [G.x1 - 1.6 - i * 3.2, LEFT_TOP + 1.25, G.z1 + 0.2]} geometry={geos.mullion} material={mats.mullion} />
      <mesh geometry={ceiling} material={mats.ceiling} receiveShadow />
      {/* skylight along the ridge */}
      <mesh position={[cx, 19.4, (RIDGE_L + RIDGE_R) / 2]} rotation={[Math.PI / 2, 0, 0]} material={mats.sky}>
        <planeGeometry args={[len, RIDGE_L - RIDGE_R]} />
      </mesh>
      <Repeat count={Math.floor(len / 4)} at={(i) => [G.x1 - 2 - i * 4, 19.2, (RIDGE_L + RIDGE_R) / 2]} geometry={geos.beam} material={mats.beam} />
      <Repeat count={downlights.length} at={(i) => downlights[i]} rotX={Math.PI / 2} geometry={geos.down} material={mats.down} />

      {/* end wall with a lit niche and the way onward */}
      {/* end wall, cut open for the passage onward */}
      <group position={[G.x0, 0, G.axisZ]} rotation={[0, Math.PI / 2, 0]}>
        {(() => {
          const pw = PASSAGE.width;
          const ph = PASSAGE.height;
          const side = (width - pw) / 2;
          return (
            <>
              <mesh position={[-(pw / 2 + side / 2), 10, 0]} material={mats.endWall}>
                <planeGeometry args={[side, 20]} />
              </mesh>
              <mesh position={[pw / 2 + side / 2, 10, 0]} material={mats.endWall}>
                <planeGeometry args={[side, 20]} />
              </mesh>
              <mesh position={[0, (ph + 20) / 2, 0]} material={mats.endWall}>
                <planeGeometry args={[pw, 20 - ph]} />
              </mesh>
              {/* warm lit reveal around the opening, like the niche in the reference */}
              <mesh position={[0, ph / 2 + 0.6, 0.02]} material={mats.niche}>
                <planeGeometry args={[pw + 3.4, ph + 1.2]} />
              </mesh>
              {[-(pw / 2 + 1.0), pw / 2 + 1.0].map((x) => (
                <mesh key={x} position={[x, 2.2, 0.04]}>
                  <planeGeometry args={[0.7, 0.9]} />
                  <meshStandardMaterial color="#3a2a1c" />
                </mesh>
              ))}
            </>
          );
        })()}
      </group>
      {/* the passage behind it (doors stay shut here; the server room opens them) */}
      <group position={[G.x0, 0, G.axisZ]} rotation={[0, Math.PI / 2, 0]}>
        <Passage />
      </group>

      {/* sunlight falling through the clerestory onto the floor and the right wall */}
      <mesh rotation={[-Math.PI / 2, 0, 0.35]} position={[cx + 10, 0.02, G.axisZ + 2]}>
        <planeGeometry args={[len * 0.7, 9]} />
        <meshBasicMaterial map={stripes} color={new THREE.Color(0.32, 0.26, 0.17)} transparent blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh position={[cx - 6, 4.2, G.z0 + 0.03]} rotation={[0, 0, 0.5]}>
        <planeGeometry args={[len * 0.55, 6]} />
        <meshBasicMaterial map={stripes} color={new THREE.Color(0.45, 0.37, 0.25)} transparent blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      {/* LED line along the base of the right wall */}
      <mesh position={[cx, 0.03, G.z0 + 0.06]} material={mats.led}>
        <boxGeometry args={[len, 0.03, 0.03]} />
      </mesh>

      {/* benches down the middle */}
      {[-58, -82].map((x) => (
        <mesh key={x} position={[x, 0.24, G.axisZ]} material={mats.bench} castShadow receiveShadow>
          <boxGeometry args={[5, 0.48, 1.6]} />
        </mesh>
      ))}

      {paintings.map((_, i) => (
        <PaintingFrame key={i} index={i} />
      ))}
      <GalleryDetails />

    </group>
  );
}
