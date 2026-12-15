import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import * as THREE from "three";
import { MONO, SANS } from "./textures";

/**
 * Realistic people: Microsoft Rocketbox avatars (MIT licence) with
 * motion-captured animations, converted and compressed for the web.
 */

export type Avatar = "male_adult_03" | "male_adult_08" | "male_adult_14" | "female_adult_09" | "female_adult_15";
export type Motion = "m_walk_neutral_01" | "f_walk_neutral_01" | "m_idle_neutral_01" | "f_idle_neutral_01" | "m_cell_phone_talk_01" | "m_gestic_talk_neutral_01" | "f_sit_chair_idle_neutral_01";

const AV = (a: Avatar) => `/assets/people/${a}.glb`;
const AN = (m: Motion) => `/assets/people/anim_${m}.glb`;

/**
 * Keep a walk cycle in place (the travel is done by moving the person along a path),
 * and report which way it travelled, in the travelling bone's parent space: that is
 * the direction the person really walks, whatever their rest pose says.
 */
function inPlace(clip: THREE.AnimationClip) {
  const c = clip.clone();
  let travel: { bone: string; dir: THREE.Vector3 } | null = null;
  let best = 0;
  c.tracks.forEach((t) => {
    if (!(t instanceof THREE.VectorKeyframeTrack) || !t.name.endsWith(".position")) return;
    const v = t.values;
    const n = v.length / 3;
    const range = [0, 1, 2].map((a) => {
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 0; i < n; i++) {
        lo = Math.min(lo, v[i * 3 + a]);
        hi = Math.max(hi, v[i * 3 + a]);
      }
      return hi - lo;
    });
    const axis = range.indexOf(Math.max(...range));
    if (range[axis] < 0.3) return; // not travelling
    const dir = new THREE.Vector3(v[(n - 1) * 3] - v[0], v[(n - 1) * 3 + 1] - v[1], v[(n - 1) * 3 + 2] - v[2]);
    if (range[axis] > best) {
      best = range[axis];
      travel = { bone: t.name.slice(0, -".position".length), dir };
    }
    // flatten both horizontal travel axes, keep the bob (the smallest-range axis of the other two)
    const first = [v[0], v[1], v[2]];
    for (let i = 0; i < n; i++) v[i * 3 + axis] = first[axis];
  });
  return { clip: c, travel: travel as { bone: string; dir: THREE.Vector3 } | null };
}

function badgeTexture(name: string, role: string) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#f4f1ea";
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = "#121212";
  ctx.fillRect(0, 0, 256, 26);
  ctx.fillStyle = "#f4f1ea";
  ctx.font = `600 15px ${MONO}`;
  ctx.fillText("TOS LABS", 14, 18);
  ctx.fillStyle = "#121212";
  ctx.font = `600 38px ${SANS}`;
  ctx.fillText(name, 14, 72);
  ctx.font = `500 17px ${MONO}`;
  ctx.globalAlpha = 0.6;
  ctx.fillText(role.toUpperCase(), 14, 104);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** scale (per metre of height) that each avatar needed when measured standing */
const SCALE_PER_M = new Map<Avatar, number>();

const findBone = (root: THREE.Object3D, re: RegExp) => {
  let hit: THREE.Object3D | undefined;
  root.traverse((o) => {
    if (!hit && (o as THREE.Bone).isBone && re.test(o.name)) hit = o;
  });
  return hit;
};

/**
 * The avatars arrive with MeshPhysicalMaterial (clearcoat, sheen and all), the
 * most expensive material three has. Skin and clothes read the same with the
 * standard one at a fraction of the cost; one shared copy per source material.
 */
const PLAIN = new WeakMap<THREE.Material, THREE.MeshStandardMaterial>();
function plainSkin(src: THREE.MeshStandardMaterial) {
  let m = PLAIN.get(src);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      name: src.name,
      color: src.color,
      map: src.map,
      normalMap: src.normalMap,
      normalScale: src.normalScale,
      roughness: Math.max(src.roughness ?? 0.8, 0.65),
      metalness: Math.min(src.metalness ?? 0, 0.1),
      roughnessMap: src.roughnessMap,
      alphaMap: src.alphaMap,
      alphaTest: src.alphaTest,
      transparent: src.transparent,
      opacity: src.opacity,
      side: src.side,
      envMapIntensity: 0.6,
    });
    PLAIN.set(src, m);
  }
  return m;
}

const _frustum = new THREE.Frustum();
const _pv = new THREE.Matrix4();
const _sphere = new THREE.Sphere();

export function Person({
  avatar,
  motion,
  height = 1.76,
  speed = 1,
  badge,
  phase = Math.random(),
  seat,
}: {
  avatar: Avatar;
  motion: Motion;
  height?: number;
  /** playback speed; for walks, match it to the ground speed (≈ m/s ÷ 1.3) */
  speed?: number;
  badge?: { name: string; role: string };
  phase?: number;
  /** seated poses: how far in front of the spot (the seat's front edge) their toes reach */
  seat?: number;
}) {
  const { scene } = useGLTF(AV(avatar));
  const { animations } = useGLTF(AN(motion));

  const { model, fix } = useMemo(() => {
    const m = cloneSkinned(scene) as THREE.Group;
    m.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (mesh.isMesh) {
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (mat) mesh.material = plainSkin(mat);
      }
    });
    // a first guess at facing (+z forward) from the rest pose; corrected once posed (below).
    // Note: these rigs report bone *positions* at a different scale from the drawn skin, so
    // sizes and positions are always measured from the skin itself; bones give directions only.
    m.updateMatrixWorld(true);
    const fix = new THREE.Group();
    fix.add(m);
    const toe = findBone(m, /L.?Toe0$/i);
    const foot = findBone(m, /L.?Foot$/i);
    if (toe && foot) {
      const a = foot.getWorldPosition(new THREE.Vector3());
      const b = toe.getWorldPosition(new THREE.Vector3());
      fix.rotation.y = -Math.atan2(b.x - a.x, b.z - a.z);
    }
    return { model: m, fix };
  }, [scene]);

  // name badge on the left side of the chest (pinned in place once the person is posed: see below)
  const badgeMesh = useRef<THREE.Mesh | null>(null);
  useEffect(
    () => () => {
      badgeMesh.current?.removeFromParent();
      badgeMesh.current = null;
    },
    [badge, model],
  );

  const mixer = useMemo(() => new THREE.AnimationMixer(model), [model]);
  const travel = useRef<{ bone: string; dir: THREE.Vector3 } | null>(null);
  useEffect(() => {
    const raw = animations[0];
    if (!raw) return;
    let clip = raw;
    travel.current = null;
    if (/walk/.test(motion)) {
      const r = inPlace(raw);
      clip = r.clip;
      travel.current = r.travel;
    }
    // drop tracks for bones this model doesn't have: three would retry (and warn about)
    // each missing one over and over
    clip = clip.clone();
    clip.tracks = clip.tracks.filter((t) => !!model.getObjectByName(THREE.PropertyBinding.parseTrackName(t.name).nodeName));
    const action = mixer.clipAction(clip);
    action.timeScale = speed;
    action.time = phase * clip.duration;
    action.play();
    return () => {
      action.stop();
      mixer.uncacheClip(clip);
    };
  }, [animations, mixer, motion, speed, phase]);
  // Placement, measured from the skin as drawn: on the first frame (rest pose, standing) the
  // size; a couple of frames later (posed by the animation) the facing, footing and centring.
  const step = useRef(0);
  const box = useMemo(() => new THREE.Box3(), []);
  const tmpBox = useMemo(() => new THREE.Box3(), []);
  const acc = useRef(0);
  const tmpV = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera }, dt) => {
    const parent = fix.parent;
    if (step.current >= 4 || !parent) {
      // only animate people who can actually be seen: hidden or far-off ones skip
      // the (costly) skeleton update, and distant ones animate at a lower rate
      acc.current += Math.min(dt, 0.05);
      let shown = true;
      for (let o: THREE.Object3D | null = fix; o; o = o.parent) if (!o.visible) (shown = false);
      if (!shown) return;
      // skinned bounds are unreliable on these rigs, so cull by hand: a 1.4 m sphere around them
      fix.getWorldPosition(tmpV);
      _pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      _frustum.setFromProjectionMatrix(_pv);
      _sphere.center.set(tmpV.x, tmpV.y + 0.9, tmpV.z);
      _sphere.radius = 1.4;
      const d = tmpV.distanceTo(camera.position);
      model.visible = d < 120 && _frustum.intersectsSphere(_sphere);
      if (!model.visible || d > 90) return;
      if (d > 30 && acc.current < 1 / 20) return;
      mixer.update(acc.current);
      acc.current = 0;
      return;
    }
    parent.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(parent.matrixWorld).invert();
    const measure = () => {
      fix.updateMatrixWorld(true);
      box.makeEmpty();
      model.traverse((o) => {
        const sm = o as THREE.SkinnedMesh;
        if (sm.isSkinnedMesh) {
          // the skinning matrices are normally only computed when drawn: compute them now
          sm.skeleton.update();
          sm.computeBoundingBox();
          if (sm.boundingBox) box.union(tmpBox.copy(sm.boundingBox).applyMatrix4(sm.matrixWorld));
        }
      });
      box.applyMatrix4(inv);
      return !box.isEmpty();
    };

    if (step.current === 0) fix.visible = false; // hidden until placed, so nobody pops in at the wrong size
    mixer.update(Math.min(dt, 0.05));
    step.current++;
    if (step.current < 4) return;

    // facing: walkers face the way their walk travels; everyone else the way their feet point
    const invQ = parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    const fwd = new THREE.Vector3();
    const tbn = travel.current && model.getObjectByName(travel.current.bone);
    if (travel.current && tbn?.parent) {
      fwd.copy(travel.current.dir).transformDirection(tbn.parent.matrixWorld).applyQuaternion(invQ);
    } else {
      for (const side of ["L", "R"]) {
        const f = findBone(model, new RegExp(`${side}.?Foot$`, "i"));
        const t = findBone(model, new RegExp(`${side}.?Toe0$`, "i"));
        if (f && t) fwd.add(t.getWorldPosition(new THREE.Vector3()).sub(f.getWorldPosition(new THREE.Vector3())).normalize());
      }
      fwd.applyQuaternion(invQ);
    }
    fwd.y = 0;
    if (fwd.lengthSq() > 1e-8) fix.rotation.y -= Math.atan2(fwd.x, fwd.z);

    if (!measure()) {
      fix.visible = true;
      return;
    }
    // size: these rigs only take their true proportions once posed, so measure them posed.
    // A seated person is shorter than their height: they use the scale learned from standing people.
    if (seat === undefined) {
      const h = box.max.y - box.min.y;
      if (h > 0.01) {
        fix.scale.multiplyScalar(height / h);
        SCALE_PER_M.set(avatar, fix.scale.x / height);
        measure();
      }
    } else {
      const k = SCALE_PER_M.get(avatar) ?? [...SCALE_PER_M.values()][0];
      if (k === undefined && step.current < 120) {
        step.current = 3; // wait for someone standing to be measured
        return;
      }
      fix.scale.setScalar((k ?? 0.00586) * height);
      measure();
    }
    // stand exactly on the spot, feet on the ground; someone seated has their back `seat` behind it
    const c = box.getCenter(new THREE.Vector3());
    fix.position.x -= c.x;
    fix.position.z -= seat !== undefined ? box.max.z - seat : c.z;
    fix.position.y -= box.min.y - 0.01;
    fix.updateMatrixWorld(true);
    fix.visible = true;
    if (badge) pinBadge();
    if ((window as unknown as { __tosDebug?: boolean }).__tosDebug) {
      measure();
      console.log("PERSON", avatar, motion, JSON.stringify({ min: box.min, max: box.max, s: fix.scale.x }));
    }
  });

  /** Find the front of the chest on the left side (from the skin itself) and pin the badge there. */
  function pinBadge() {
    const parent = fix.parent;
    if (!badge || !parent || badgeMesh.current) return;
    const inv = new THREE.Matrix4().copy(parent.matrixWorld).invert();
    const chestY = height * 0.75;
    const v = new THREE.Vector3();
    let front = -Infinity;
    model.traverse((o) => {
      const sm = o as THREE.SkinnedMesh;
      if (!sm.isSkinnedMesh) return;
      sm.skeleton.update();
      const n = sm.geometry.attributes.position.count;
      for (let i = 0; i < n; i++) {
        sm.getVertexPosition(i, v);
        v.applyMatrix4(sm.matrixWorld).applyMatrix4(inv);
        if (Math.abs(v.y - chestY) < 0.04 && Math.abs(v.x - 0.09) < 0.04 && v.z > front) front = v.z;
      }
    });
    if (!Number.isFinite(front)) {
      if ((window as unknown as { __tosDebug?: boolean }).__tosDebug) console.log("BADGE: no chest found");
      return;
    }
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.085, 0.045),
      new THREE.MeshStandardMaterial({ map: badgeTexture(badge.name, badge.role), roughness: 0.4, metalness: 0.1 }),
    );
    mesh.position.set(0.09, chestY, front + 0.008);
    mesh.rotation.x = -0.12; // follows the slope of the chest
    parent.add(mesh);
    badgeMesh.current = mesh;
  }

  return <primitive object={fix} />;
}

/**
 * Someone walking a closed route of straight legs (say, up the pavement, step
 * across, and back), turning naturally at the corners. Straight legs keep them
 * exactly on the route: a smoothed curve overshoots tight turns onto the grass.
 */
export function Stroller({ avatar, motion, path, speed = 1.3, phase = 0, height }: { avatar: Avatar; motion: Motion; path: [number, number][]; speed?: number; phase?: number; height?: number }) {
  const ref = useRef<THREE.Group>(null);
  const legs = useMemo(() => {
    const out: { a: THREE.Vector2; b: THREE.Vector2; len: number; at: number }[] = [];
    let at = 0;
    path.forEach(([x, z], i) => {
      const [nx, nz] = path[(i + 1) % path.length];
      const a = new THREE.Vector2(x, z);
      const b = new THREE.Vector2(nx, nz);
      const len = a.distanceTo(b);
      out.push({ a, b, len, at });
      at += len;
    });
    return { out, total: at };
  }, [path]);
  const heading = useRef<number | null>(null);
  useFrame(({ clock }, dt) => {
    const g = ref.current;
    if (!g) return;
    const d = (clock.elapsedTime * speed + phase * legs.total) % legs.total;
    const leg = legs.out.find((l) => d < l.at + l.len) ?? legs.out[legs.out.length - 1];
    const u = (d - leg.at) / (leg.len || 1);
    g.position.x = leg.a.x + (leg.b.x - leg.a.x) * u;
    g.position.z = leg.a.y + (leg.b.y - leg.a.y) * u;
    const want = Math.atan2(leg.b.x - leg.a.x, leg.b.y - leg.a.y);
    if (heading.current === null) heading.current = want;
    // turn towards the new direction over about half a second
    let diff = want - heading.current;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    heading.current += diff * Math.min(1, dt * 6);
    g.rotation.y = heading.current;
  });
  return (
    <group ref={ref}>
      <Person avatar={avatar} motion={motion} speed={speed / 1.3} phase={phase} height={height} />
    </group>
  );
}
