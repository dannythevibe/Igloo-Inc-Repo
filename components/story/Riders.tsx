import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import * as THREE from "three";
import type { Kind } from "./Vehicles";

/**
 * Drivers and passengers. The same motion-captured Rocketbox people as on the
 * pavements, posed once in their seated pose and frozen into plain meshes, so a
 * whole road of passengers costs a handful of instanced draws instead of
 * dozens of animated skeletons.
 */

const AVATARS = ["male_adult_03", "female_adult_09", "male_adult_08", "female_adult_15", "male_adult_14"] as const;
const SIT = "/assets/people/anim_f_sit_chair_idle_neutral_01.glb";
AVATARS.forEach((a) => useGLTF.preload(`/assets/people/${a}.glb`));
useGLTF.preload(SIT);

/** Where people sit, per vehicle (facing +x; Nigeria is left-hand drive, so the driver sits at -z), and how high a head reaches. */
export const SEATS: Record<Kind, { at: [number, number][]; head: number; full?: boolean }> = {
  sedan: { at: [[0.18, -0.4], [0.18, 0.4], [-0.78, -0.38]], head: 1.37 },
  suv: { at: [[0.02, -0.42], [0.02, 0.42], [-1.0, 0.4]], head: 1.76 },
  danfo: {
    // packed, the way a danfo is: driver and two up front, then the benches behind
    at: [[1.55, -0.48], [1.55, 0.05], [1.55, 0.5], [0.72, -0.55], [0.72, 0.55], [-0.08, 0.0], [-0.88, -0.55], [-0.88, 0.55], [-1.68, 0.0]],
    head: 1.98,
  },
  // the real keke (a Bajaj): the driver on his saddle behind the handlebar, three across the bench behind
  keke: { at: [[0.26, 0], [-0.36, -0.4], [-0.36, 0.02], [-0.36, 0.42]], head: 1.6, full: true },
};

type Part = { geo: THREE.BufferGeometry; mat: THREE.Material };
type Baked = { full: Part[]; upper: Part[] };

/** Pose one avatar in the seated clip, freeze the skin, face it along +x with the seat at the origin and the head top at y = 0. */
function bake(scene: THREE.Group, clip: THREE.AnimationClip, height: number): Baked {
  const m = cloneSkinned(scene) as THREE.Group;
  const c = clip.clone();
  c.tracks = c.tracks.filter((t) => !!m.getObjectByName(THREE.PropertyBinding.parseTrackName(t.name).nodeName));
  const mixer = new THREE.AnimationMixer(m);
  mixer.clipAction(c).play();
  mixer.update(0.5);
  m.updateMatrixWorld(true);

  // facing from the feet (bones give directions only on these rigs)
  const find = (re: RegExp) => {
    let b: THREE.Object3D | undefined;
    m.traverse((o) => {
      if (!b && re.test(o.name)) b = o;
    });
    return b;
  };
  let yaw = 0;
  const foot = find(/L.?Foot$/i), toe = find(/L.?Toe0$/i);
  if (foot && toe) {
    const a = foot.getWorldPosition(new THREE.Vector3()), b = toe.getWorldPosition(new THREE.Vector3());
    yaw = Math.PI / 2 - Math.atan2(b.x - a.x, b.z - a.z);
  }

  const raw: Part[] = [];
  const v = new THREE.Vector3();
  m.traverse((o) => {
    const sm = o as THREE.SkinnedMesh;
    if (!sm.isSkinnedMesh) return;
    sm.skeleton.update();
    const src = sm.geometry;
    const n = src.attributes.position.count;
    const out = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(src.attributes.position as THREE.BufferAttribute, i);
      sm.applyBoneTransform(i, v);
      v.applyMatrix4(sm.matrixWorld);
      out.set([v.x, v.y, v.z], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(out, 3));
    if (src.attributes.uv) g.setAttribute("uv", src.attributes.uv);
    if (src.index) g.setIndex(src.index);
    g.rotateY(yaw);
    const src0 = (Array.isArray(sm.material) ? sm.material[0] : sm.material) as THREE.MeshStandardMaterial;
    // a lighter material: at the size anyone in a car is ever seen, it looks the same
    const mat = new THREE.MeshLambertMaterial({ map: src0.map ?? null, color: src0.color ?? new THREE.Color("#ffffff"), alphaTest: src0.transparent || src0.alphaTest > 0 ? 0.5 : 0, side: src0.side });
    raw.push({ geo: g, mat });
  });
  mixer.stopAllAction();

  // size and place from the frozen skin itself
  const box = new THREE.Box3();
  raw.forEach((p) => {
    p.geo.computeBoundingBox();
    box.union(p.geo.boundingBox!);
  });
  const k = (1.24 * (height / 1.76)) / (box.max.y - box.min.y);
  const cz = (box.min.z + box.max.z) / 2;
  raw.forEach((p) => {
    p.geo.translate(-(box.min.x + 0.16 / k), -box.max.y, -cz);
    p.geo.scale(k, k, k);
    p.geo.computeVertexNormals();
    p.geo.computeBoundingSphere();
  });

  // the upper body only, for people seen through car windows (their legs are inside the body shell)
  const cut = -0.62;
  const upper = raw.map(({ geo, mat }) => {
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const idx = geo.index ? Array.from(geo.index.array) : Array.from({ length: pos.count }, (_, i) => i);
    const keep: number[] = [];
    for (let i = 0; i < idx.length; i += 3) {
      if (Math.max(pos.getY(idx[i]), pos.getY(idx[i + 1]), pos.getY(idx[i + 2])) > cut) keep.push(idx[i], idx[i + 1], idx[i + 2]);
    }
    const g = geo.clone();
    g.setIndex(keep);
    return { geo: g, mat };
  });
  return { full: raw, upper };
}

type Car = { kind: Kind };

export function Riders({ fleet, cars, shown }: { fleet: Car[]; cars: React.RefObject<(THREE.Group | null)[]>; shown: (i: number) => boolean }) {
  const scenes = AVATARS.map((a) => useGLTF(`/assets/people/${a}.glb`).scene);
  const { animations } = useGLTF(SIT);
  const heights = [1.76, 1.68, 1.8, 1.64, 1.74];
  const baked = useMemo(() => scenes.map((s, i) => bake(s as THREE.Group, animations[0], heights[i])), [animations, ...scenes]); // eslint-disable-line react-hooks/exhaustive-deps

  // seat assignments: every seat in every vehicle, spread over the five people; some seats stay empty
  const seats = useMemo(() => {
    const out: { car: number; at: [number, number]; head: number; who: number; full: boolean }[] = [];
    let n = 0;
    fleet.forEach((c, i) => {
      const S = SEATS[c.kind];
      S.at.forEach((at, k) => {
        // the driver always; others depending on the car (saloons often carry just the driver)
        const fill = k === 0 || c.kind === "danfo" || c.kind === "keke" ? (c.kind === "keke" && k === 3 && i % 2 ? 0 : 1) : (i + k) % 3 === 0 ? 1 : 0;
        if (!fill) return;
        out.push({ car: i, at, head: S.head, who: n++ % AVATARS.length, full: !!S.full });
      });
    });
    return out;
  }, [fleet]);

  // one instanced mesh per (person, body part, full/upper)
  const groups = useMemo(() => {
    const list: { mesh: THREE.InstancedMesh; seats: number[] }[] = [];
    baked.forEach((b, who) => {
      for (const full of [true, false]) {
        const mine = seats.map((s, i) => ({ s, i })).filter(({ s }) => s.who === who && s.full === full).map(({ i }) => i);
        if (!mine.length) continue;
        (full ? b.full : b.upper).forEach((p) => {
          const im = new THREE.InstancedMesh(p.geo, p.mat, mine.length);
          im.frustumCulled = false;
          im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          list.push({ mesh: im, seats: mine });
        });
      }
    });
    return list;
  }, [baked, seats]);

  // stand-ins for anyone further than NEAR metres: a head and shoulders in their own colours (a few pixels on screen)
  const NEAR = 45;
  const proxy = useMemo(() => {
    const torso = new THREE.BoxGeometry(0.26, 0.52, 0.42).translate(0, -0.47, 0);
    const head = new THREE.SphereGeometry(0.105, 10, 8).translate(0.02, -0.12, 0);
    const mk = (g: THREE.BufferGeometry) => {
      const im = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ color: "#ffffff" }), seats.length);
      im.frustumCulled = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      return im;
    };
    const t = mk(torso), h = mk(head);
    const skins = ["#5a3a24", "#6b4429", "#4a2e1c", "#7a5034", "#3e2617"];
    const shirts = ["#e8e4da", "#1f4f8a", "#b23a2e", "#2f6b3f", "#f2b705", "#5b3b7a", "#202226", "#d77a2a"];
    const c = new THREE.Color();
    seats.forEach((st, i) => {
      t.setColorAt(i, c.set(shirts[(i * 5 + st.car) % shirts.length]));
      h.setColorAt(i, c.set(skins[(i * 3 + st.who) % skins.length]));
    });
    return { t, h };
  }, [seats]);

  const local = useMemo(() => new THREE.Matrix4(), []);
  const out = useMemo(() => new THREE.Matrix4(), []);
  const zero = useMemo(() => new THREE.Matrix4().makeScale(0, 0, 0), []);
  const wp = useMemo(() => new THREE.Vector3(), []);
  const near = useMemo(() => new Uint8Array(seats.length), [seats]);
  const world = useMemo(() => seats.map(() => new THREE.Matrix4()), [seats]);
  const root = useRef<THREE.Group>(null);
  useFrame(({ camera }) => {
    const list = cars.current;
    // where everyone is this frame, and whether they're close enough to be drawn for real
    seats.forEach((s, i) => {
      const g = list[s.car];
      if (!g || !shown(s.car)) {
        near[i] = 2; // hidden
        return;
      }
      g.updateMatrix();
      local.makeTranslation(s.at[0], s.head, s.at[1]);
      world[i].multiplyMatrices(g.matrix, local);
      wp.setFromMatrixPosition(world[i]);
      near[i] = wp.distanceTo(camera.position) < NEAR ? 1 : 0;
    });
    seats.forEach((_, i) => {
      const m = near[i] === 0 ? world[i] : zero;
      proxy.t.setMatrixAt(i, m);
      proxy.h.setMatrixAt(i, m);
    });
    proxy.t.instanceMatrix.needsUpdate = true;
    proxy.h.instanceMatrix.needsUpdate = true;
    groups.forEach(({ mesh, seats: mine }) => {
      let any = false;
      mine.forEach((si, k) => {
        const on = near[si] === 1;
        any ||= on;
        mesh.setMatrixAt(k, on ? out.copy(world[si]) : zero);
      });
      mesh.visible = any;
      mesh.instanceMatrix.needsUpdate = true;
    });
  });

  return (
    <group ref={root}>
      {groups.map(({ mesh }, i) => (
        <primitive key={i} object={mesh} />
      ))}
      <primitive object={proxy.t} />
      <primitive object={proxy.h} />
    </group>
  );
}
