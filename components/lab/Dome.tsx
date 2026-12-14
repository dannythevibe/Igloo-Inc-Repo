import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { DOME_R, T } from "./timeline";
import { lab, smoothstep } from "./store";
import { signTexture } from "./textures";

/**
 * The lab: a dome made of individual obsidian blocks. Each block is an
 * instance with its own spring, so the cursor can shove blocks out of the
 * shell and they wobble back into place.
 */

const BLOCK_H = 0.62;
const BLOCK_D = 0.42;
const GAP = 0.05;
const PHI_MAX = 1.32; // leave an opening at the top for the skylight
const DOOR = { halfW: 1.15, h: 2.5 };

type Block = {
  base: THREE.Vector3;
  normal: THREE.Vector3;
  quat: THREE.Quaternion;
  width: number;
  axis: THREE.Vector3; // random tumble axis
  phase: number;
  window: boolean;
  idx: number;
};

function buildBlocks() {
  const blocks: Block[] = [];
  const dphi = BLOCK_H / DOME_R;
  const rows = Math.floor(PHI_MAX / dphi);
  const m = new THREE.Matrix4();
  const rnd = mulberry32(7);
  for (let j = 0; j < rows; j++) {
    const phi = (j + 0.5) * dphi;
    const rr = DOME_R * Math.cos(phi);
    const y = DOME_R * Math.sin(phi);
    const count = Math.max(8, Math.round((2 * Math.PI * rr) / 1.05));
    const width = (2 * Math.PI * rr) / count - GAP;
    for (let k = 0; k < count; k++) {
      const th = ((k + (j % 2) * 0.5) / count) * Math.PI * 2;
      const n = new THREE.Vector3(Math.cos(phi) * Math.cos(th), Math.sin(phi), Math.cos(phi) * Math.sin(th));
      const base = n.clone().multiplyScalar(DOME_R);
      if (base.z > 0 && Math.abs(base.x) < DOOR.halfW + width * 0.35 && base.y < DOOR.h) continue;
      const x = new THREE.Vector3(Math.sin(th), 0, -Math.cos(th));
      const yy = new THREE.Vector3().crossVectors(n, x);
      m.makeBasis(x, yy, n);
      const quat = new THREE.Quaternion().setFromRotationMatrix(m);
      blocks.push({
        base,
        normal: n,
        quat,
        width,
        axis: new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(),
        phase: rnd() * Math.PI * 2,
        window: j > 0 && j < 7 && rnd() < 0.05,
        idx: blocks.length,
      });
    }
  }
  return blocks;
}

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DOOR_POINT = new THREE.Vector3(0, 1.2, DOME_R);

export function Dome() {
  const blocks = useMemo(buildBlocks, []);
  const solid = useMemo(() => blocks.filter((b) => !b.window), [blocks]);
  const windows = useMemo(() => blocks.filter((b) => b.window), [blocks]);
  const geo = useMemo(() => new RoundedBoxGeometry(1, BLOCK_H - GAP, BLOCK_D, 2, 0.05), []);
  const solidRef = useRef<THREE.InstancedMesh>(null);
  const windowRef = useRef<THREE.InstancedMesh>(null);
  const beaconRef = useRef<THREE.MeshBasicMaterial>(null);
  const sign = useMemo(signTexture, []);
  const { camera } = useThree();

  // spring state: offset (xyz), velocity (xyz), tumble angle + velocity
  const sim = useMemo(() => {
    const n = blocks.length;
    return { off: new Float32Array(n * 3), vel: new Float32Array(n * 3), ang: new Float32Array(n), angV: new Float32Array(n) };
  }, [blocks]);

  const tmp = useMemo(
    () => ({
      ray: new THREE.Raycaster(),
      ndc: new THREE.Vector2(),
      sphere: new THREE.Sphere(new THREE.Vector3(), DOME_R + 0.2),
      hit: new THREE.Vector3(),
      hitSmooth: new THREE.Vector3(0, -100, 0),
      target: new THREE.Vector3(),
      away: new THREE.Vector3(),
      q: new THREE.Quaternion(),
      qt: new THREE.Quaternion(),
      p: new THREE.Vector3(),
      s: new THREE.Vector3(),
      m: new THREE.Matrix4(),
      strength: 0,
    }),
    [],
  );

  // initial per-instance colors: subtle variation so the shell reads as stacked stone
  const colorsSet = useRef(false);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 1 / 30);
    const t = lab.t;
    const time = state.clock.elapsedTime;
    const heroOn = 1 - smoothstep(0.7, 1.3, t);
    const open = smoothstep(T.heroEnd + 0.2, T.door - 0.1, t);

    if (!colorsSet.current && solidRef.current) {
      const c = new THREE.Color();
      const rnd = mulberry32(3);
      solid.forEach((_, i) => {
        const l = 0.06 + rnd() * 0.05;
        c.setRGB(l, l, l * 1.08);
        solidRef.current!.setColorAt(i, c);
      });
      solidRef.current.instanceColor!.needsUpdate = true;
      colorsSet.current = true;
    }

    // Where is the cursor on the dome?
    let hasHit = false;
    if (lab.pointer.active && heroOn > 0.01) {
      tmp.ndc.set(lab.pointer.x, lab.pointer.y);
      tmp.ray.setFromCamera(tmp.ndc, camera);
      hasHit = !!tmp.ray.ray.intersectSphere(tmp.sphere, tmp.hit) && tmp.hit.y > -0.2;
    }
    if (hasHit) {
      if (tmp.hitSmooth.y < -50) tmp.hitSmooth.copy(tmp.hit);
      tmp.hitSmooth.lerp(tmp.hit, 1 - Math.exp(-dt * 14));
    }
    tmp.strength += ((hasHit ? heroOn : 0) - tmp.strength) * (1 - Math.exp(-dt * 6));

    const sigma2 = 2 * 1.5 * 1.5;
    const K = 70; // stiffness
    const C = 7.5; // damping (under-damped → wobble)

    const update = (list: Block[], mesh: THREE.InstancedMesh | null) => {
      if (!mesh) return;
      list.forEach((b, i) => {
        const si = b.idx;
        const o = si * 3;
        // target offset
        tmp.target.set(0, 0, 0);
        let tumble = 0;
        if (tmp.strength > 0.001) {
          const d2 = b.base.distanceToSquared(tmp.hitSmooth);
          const f = Math.exp(-d2 / sigma2) * tmp.strength;
          if (f > 0.002) {
            tmp.away.subVectors(b.base, tmp.hitSmooth);
            tmp.away.addScaledVector(b.normal, -tmp.away.dot(b.normal)).normalize();
            tmp.target.addScaledVector(b.normal, f * 1.4).addScaledVector(tmp.away, f * 0.55);
            tumble = f * 0.9;
          }
        }
        if (open > 0) {
          const d = b.base.distanceTo(DOOR_POINT);
          const f = Math.exp(-(d * d) / (2 * 2.2 * 2.2)) * open;
          if (f > 0.002) {
            tmp.away.subVectors(b.base, DOOR_POINT).setZ(0).normalize();
            tmp.target.addScaledVector(b.normal, f * 0.9).addScaledVector(tmp.away, f * 1.2);
            tumble += f * 0.5;
          }
        }
        // idle breathing ripple
        const breathe = 0.035 * Math.sin(time * 1.3 + b.phase + b.base.y * 0.6) * (0.4 + heroOn * 0.6);
        tmp.target.addScaledVector(b.normal, breathe);

        for (let a = 0; a < 3; a++) {
          const x = sim.off[o + a];
          const tgt = a === 0 ? tmp.target.x : a === 1 ? tmp.target.y : tmp.target.z;
          sim.vel[o + a] += ((tgt - x) * K - sim.vel[o + a] * C) * dt;
          sim.off[o + a] += sim.vel[o + a] * dt;
        }
        sim.angV[si] += ((tumble - sim.ang[si]) * K - sim.angV[si] * C) * dt;
        sim.ang[si] += sim.angV[si] * dt;

        tmp.p.set(b.base.x + sim.off[o], b.base.y + sim.off[o + 1], b.base.z + sim.off[o + 2]);
        tmp.qt.setFromAxisAngle(b.axis, sim.ang[si]);
        tmp.q.copy(b.quat).multiply(tmp.qt);
        tmp.s.set(b.width, 1, 1);
        tmp.m.compose(tmp.p, tmp.q, tmp.s);
        mesh.setMatrixAt(i, tmp.m);
      });
      mesh.instanceMatrix.needsUpdate = true;
    };

    update(solid, solidRef.current);
    update(windows, windowRef.current);

    if (beaconRef.current) beaconRef.current.opacity = 0.35 + 0.65 * (Math.sin(time * 3) > 0.6 ? 1 : 0);
  });

  const topY = DOME_R * Math.sin(PHI_MAX);
  const topR = DOME_R * Math.cos(PHI_MAX);
  const signY = DOOR.h + 0.5;
  const signZ = Math.sqrt(DOME_R * DOME_R - signY * signY) + BLOCK_D / 2 + 0.06;

  return (
    <group>
      <instancedMesh ref={solidRef} args={[geo, undefined, solid.length]} frustumCulled={false}>
        <meshStandardMaterial color="#ffffff" roughness={0.26} metalness={0.6} envMapIntensity={1.1} />
      </instancedMesh>
      <instancedMesh ref={windowRef} args={[geo, undefined, windows.length]} frustumCulled={false}>
        <meshStandardMaterial color="#fff3d6" emissive="#ffd9a0" emissiveIntensity={2.2} roughness={0.4} />
      </instancedMesh>

      {/* door frame: a warm lit portal */}
      <group position={[0, 0, Math.sqrt(DOME_R * DOME_R - DOOR.halfW * DOOR.halfW) - 0.05]}>
        {[-1, 1].map((s) => (
          <mesh key={s} position={[s * DOOR.halfW, DOOR.h / 2, 0]}>
            <boxGeometry args={[0.07, DOOR.h, 0.5]} />
            <meshBasicMaterial color="#ffd9a0" toneMapped={false} />
          </mesh>
        ))}
        <mesh position={[0, DOOR.h, 0]}>
          <boxGeometry args={[DOOR.halfW * 2 + 0.07, 0.07, 0.5]} />
          <meshBasicMaterial color="#ffd9a0" toneMapped={false} />
        </mesh>
      </group>
      <pointLight position={[0, 1.6, DOME_R - 0.8]} color="#ffcf8a" intensity={6} distance={6} decay={1.6} />

      {/* sign over the door */}
      <mesh position={[0, signY, signZ]} rotation={[-Math.asin(signY / DOME_R), 0, 0]}>
        <planeGeometry args={[2.2, 0.55]} />
        <meshBasicMaterial map={sign} toneMapped={false} />
      </mesh>

      {/* skylight ring + glass */}
      <mesh position={[0, topY, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[topR, 0.09, 12, 64]} />
        <meshBasicMaterial color="#dfe9ff" toneMapped={false} />
      </mesh>
      <mesh position={[0, topY + 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[topR, 48]} />
        <meshBasicMaterial color="#eef3ff" transparent opacity={0.92} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>

      {/* antenna mast with a blinking beacon */}
      <group position={[topR * 0.55, topY, -topR * 0.4]}>
        <mesh position={[0, 0.9, 0]}>
          <cylinderGeometry args={[0.025, 0.04, 1.8, 8]} />
          <meshStandardMaterial color="#202024" metalness={0.8} roughness={0.3} />
        </mesh>
        <mesh position={[0, 1.85, 0]}>
          <sphereGeometry args={[0.07, 16, 16]} />
          <meshBasicMaterial ref={beaconRef} color="#ff3b30" transparent toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}
