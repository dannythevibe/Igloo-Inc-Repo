import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import * as THREE from "three";
import { PASSAGE } from "./timeline";

/**
 * A short dark passage ending in a pair of framed, frosted sliding doors. The
 * same passage sits at the end of the gallery and at the start of the server
 * room, so walking from one into the other is seamless. Built along local -z:
 * the entrance is at z = 0, the doors at z = -len.
 *
 * Detail: a bronze casing round the mouth, a stone threshold, recessed
 * downlights and a skirting light line inside, a track box over the doors,
 * and doors with metal stiles and rails, frosted glass panels, long bar pulls
 * and kick plates.
 */

type B6 = [number, number, number, number, number, number];

/** Many axis-aligned boxes as one geometry. */
function boxes(list: B6[]) {
  return (
    mergeGeometries(
      list.map(([x0, x1, y0, y1, z0, z1]) => {
        const g = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
        g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
        return g;
      }),
    ) ?? new THREE.BufferGeometry()
  );
}

/** One door leaf, centred on its own origin: frame, glass, pull and kick plate. */
function leafGeometry(w: number, h: number, pullSide: number) {
  const st = 0.09; // stile / rail width
  const d = 0.06;
  const frame = boxes([
    [-w / 2, -w / 2 + st, -h / 2, h / 2, -d / 2, d / 2],
    [w / 2 - st, w / 2, -h / 2, h / 2, -d / 2, d / 2],
    [-w / 2, w / 2, h / 2 - st, h / 2, -d / 2, d / 2],
    [-w / 2, w / 2, -h / 2, -h / 2 + 0.28, -d / 2, d / 2], // deep bottom rail
    [-w / 2 + st, w / 2 - st, -0.06, -0.02, -d / 2 + 0.01, d / 2 - 0.01], // mid rail
  ]);
  const glass = boxes([
    [-w / 2 + st, w / 2 - st, -0.02, h / 2 - st, -0.012, 0.012],
    [-w / 2 + st, w / 2 - st, -h / 2 + 0.28, -0.06, -0.012, 0.012],
  ]);
  // long vertical bar pulls on both faces, near the meeting edge
  const px = pullSide * (w / 2 - 0.2);
  const pulls: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const bar = new THREE.CylinderGeometry(0.016, 0.016, 1.2, 10);
    bar.translate(px, 0.05, s * (d / 2 + 0.055));
    pulls.push(bar);
    for (const y of [-0.45, 0.55]) {
      const post = new THREE.CylinderGeometry(0.01, 0.01, 0.055, 8);
      post.rotateX(Math.PI / 2);
      post.translate(px, y, s * (d / 2 + 0.028));
      pulls.push(post);
    }
  }
  const kick = boxes([
    [-w / 2 + 0.01, w / 2 - 0.01, -h / 2 + 0.02, -h / 2 + 0.24, d / 2, d / 2 + 0.004],
    [-w / 2 + 0.01, w / 2 - 0.01, -h / 2 + 0.02, -h / 2 + 0.24, -d / 2 - 0.004, -d / 2],
  ]);
  return { frame, glass, pull: mergeGeometries(pulls) ?? new THREE.BufferGeometry(), kick };
}

export function Passage({ open = () => 0 }: { open?: () => number }) {
  const { len, width: w, height: h } = PASSAGE;
  const left = useRef<THREE.Group>(null);
  const right = useRef<THREE.Group>(null);
  const m = useMemo(
    () => ({
      wall: new THREE.MeshStandardMaterial({ color: "#17191d", roughness: 0.55, metalness: 0.2, envMapIntensity: 0.15 }),
      floor: new THREE.MeshStandardMaterial({ color: "#101114", roughness: 0.22, metalness: 0.3, envMapIntensity: 0.25 }),
      strip: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.8, 3.4) }),
      warm: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.7, 2.0) }),
      frost: new THREE.MeshStandardMaterial({ color: "#a9bdd8", emissive: "#7f9cc6", emissiveIntensity: 1.25, roughness: 0.6, transparent: true, opacity: 0.94 }),
      frame: new THREE.MeshStandardMaterial({ color: "#2a2d33", metalness: 0.85, roughness: 0.28 }),
      bronze: new THREE.MeshStandardMaterial({ color: "#6e5536", metalness: 0.9, roughness: 0.32 }),
      steel: new THREE.MeshStandardMaterial({ color: "#b9bec6", metalness: 1, roughness: 0.18 }),
      stone: new THREE.MeshStandardMaterial({ color: "#3b3a38", roughness: 0.4 }),
    }),
    [],
  );
  const g = useMemo(() => {
    const dz = -len;
    // bronze casing round the mouth (jambs + head, with a return into the reveal)
    const casing = boxes([
      [-w / 2 - 0.16, -w / 2, 0, h + 0.16, -0.02, 0.06],
      [w / 2, w / 2 + 0.16, 0, h + 0.16, -0.02, 0.06],
      [-w / 2 - 0.16, w / 2 + 0.16, h, h + 0.16, -0.02, 0.06],
      [-w / 2, -w / 2 + 0.03, 0, h, -0.3, 0],
      [w / 2 - 0.03, w / 2, 0, h, -0.3, 0],
      [-w / 2, w / 2, h - 0.03, h, -0.3, 0],
    ]);
    // the door frame: jambs, head, the track box over the doors
    const doorFrame = boxes([
      [-w / 2, -w / 2 + 0.1, 0, h, dz - 0.08, dz + 0.08],
      [w / 2 - 0.1, w / 2, 0, h, dz - 0.08, dz + 0.08],
      [-w / 2, w / 2, h - 0.22, h, dz + 0.02, dz + 0.24],
    ]);
    // stone thresholds at the mouth and under the doors
    const stone = boxes([
      [-w / 2, w / 2, 0, 0.012, -0.32, 0.02],
      [-w / 2, w / 2, 0, 0.014, dz - 0.12, dz + 0.12],
    ]);
    // light lines: along the ceiling, skirting both walls, and a slot under the track box
    const lines = boxes([
      [-0.06, 0.06, h - 0.035, h - 0.005, dz + 0.6, -0.6],
      [-w / 2 + 0.005, -w / 2 + 0.03, 0.04, 0.06, dz + 0.3, -0.35],
      [w / 2 - 0.03, w / 2 - 0.005, 0.04, 0.06, dz + 0.3, -0.35],
    ]);
    const slot = boxes([[-w / 2 + 0.15, w / 2 - 0.15, h - 0.235, h - 0.22, dz + 0.1, dz + 0.16]]);
    // recessed downlights: a dark can with a bright lens
    const cans: THREE.BufferGeometry[] = [];
    const lenses: THREE.BufferGeometry[] = [];
    for (const z of [-1.4, -len / 2, -len + 1.3]) {
      const c = new THREE.CylinderGeometry(0.11, 0.11, 0.02, 20);
      c.translate(0, h - 0.009, z);
      cans.push(c);
      const l = new THREE.CircleGeometry(0.06, 16);
      l.rotateX(Math.PI / 2);
      l.translate(0, h - 0.021, z);
      lenses.push(l);
    }
    const leafL = leafGeometry(w / 2, h - 0.12, 1);
    const leafR = leafGeometry(w / 2, h - 0.12, -1);
    return {
      casing,
      doorFrame,
      stone,
      lines,
      slot,
      cans: mergeGeometries(cans) ?? new THREE.BufferGeometry(),
      lenses: mergeGeometries(lenses) ?? new THREE.BufferGeometry(),
      leafL,
      leafR,
    };
  }, [len, w, h]);

  useFrame(() => {
    const o = open();
    if (left.current) left.current.position.x = -w / 4 - o * (w / 2);
    if (right.current) right.current.position.x = w / 4 + o * (w / 2);
  });
  const leafY = (h - 0.12) / 2 + 0.02;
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
      <mesh geometry={g.casing} material={m.bronze} />
      <mesh geometry={g.doorFrame} material={m.frame} />
      <mesh geometry={g.stone} material={m.stone} />
      <mesh geometry={g.lines} material={m.strip} />
      <mesh geometry={g.slot} material={m.warm} />
      <mesh geometry={g.cans} material={m.frame} />
      <mesh geometry={g.lenses} material={m.warm} />
      {/* framed frosted sliding doors */}
      <group ref={left} position={[-w / 4, leafY, -len]}>
        <mesh geometry={g.leafL.frame} material={m.frame} />
        <mesh geometry={g.leafL.glass} material={m.frost} />
        <mesh geometry={g.leafL.pull} material={m.steel} />
        <mesh geometry={g.leafL.kick} material={m.steel} />
      </group>
      <group ref={right} position={[w / 4, leafY, -len]}>
        <mesh geometry={g.leafR.frame} material={m.frame} />
        <mesh geometry={g.leafR.glass} material={m.frost} />
        <mesh geometry={g.leafR.pull} material={m.steel} />
        <mesh geometry={g.leafR.kick} material={m.steel} />
      </group>
    </group>
  );
}
