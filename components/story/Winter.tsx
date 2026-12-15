import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import * as THREE from "three";
import { dustGeometry, dustMaterial } from "./materials";
import { INTRO, introTime } from "./intro";
import { qCount } from "./quality";
import { season } from "./season";
import { viewer } from "./store";

/**
 * The holiday layer (see season.ts): snow outside, a tree in the lobby.
 * Both fade with season.amount, so the header toggle eases them in and out.
 */

/** Snow that falls around the camera wherever it goes outside: the field follows the eye and wraps. */
export function Snow() {
  const box = useMemo(() => new THREE.Vector3(70, 34, 70), []);
  const flakes = useMemo(() => {
    const center = new THREE.Vector3(0, 10, 40);
    const geo = dustGeometry(qCount(11000), box, center, 31);
    geo.boundingSphere = null; // follows the camera: never culled
    const mat = dustMaterial({ color: "#ffffff", size: 0.75, opacity: 0.95, box, center, wind: new THREE.Vector3(0.55, -1.6, 0.25), turbulence: 0.55, additive: false });
    return { geo, mat };
  }, [box]);
  const ref = useRef<THREE.Points>(null);
  useFrame(({ clock, camera }, dt) => {
    // ease toward on/off
    const want = season.on ? 1 : 0;
    season.amount += (want - season.amount) * Math.min(1, dt * 2.5);
    const u = flakes.mat.uniforms;
    u.uTime.value = clock.elapsedTime;
    (u.uCenter.value as THREE.Vector3).copy(camera.position);
    // not during the drone shot, and not indoors
    const s = introTime();
    const intro = s < 0 ? 0 : Math.min(1, Math.max(0, (s - INTRO.ground) / 1.5));
    const outside = viewer.inside ? 0 : 1;
    u.uOpacity.value = 0.95 * season.amount * intro * outside;
    if (ref.current) ref.current.visible = u.uOpacity.value > 0.01;
  });
  return <points ref={ref} geometry={flakes.geo} material={flakes.mat} frustumCulled={false} />;
}

/** A tall tree by the lobby's front windows: three tiers, baubles, twinkling bulbs, a star, gifts. */
export function ChristmasTree({ position = [8.2, 0, -4.6] as [number, number, number] }) {
  const parts = useMemo(() => {
    // the tiers: slightly irregular cones, so it reads as foliage rather than geometry
    const tiers: THREE.BufferGeometry[] = [];
    const T = [
      [1.9, 2.2, 0.7],
      [1.5, 1.9, 1.95],
      [1.05, 1.7, 3.1],
      [0.6, 1.3, 4.05],
    ];
    T.forEach(([r, h, y], k) => {
      const g = new THREE.ConeGeometry(r, h, 28, 6, true);
      const p = g.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), yy = p.getY(i), z = p.getZ(i);
        const a = Math.atan2(z, x);
        const wob = 1 + 0.08 * Math.sin(a * 9 + k * 2) * (0.5 - yy / h) + 0.04 * Math.sin(a * 23 + yy * 6);
        p.setXYZ(i, x * wob, yy, z * wob);
      }
      g.translate(0, y + h / 2, 0);
      g.computeVertexNormals();
      tiers.push(g);
    });
    const foliage = mergeGeometries(tiers)!;
    const trunk = new THREE.CylinderGeometry(0.16, 0.2, 0.8, 12).translate(0, 0.4, 0);
    const pot = new THREE.CylinderGeometry(0.62, 0.5, 0.55, 28).translate(0, 0.275, 0);

    // points on the tree's surface, spiralling up: for baubles and bulbs
    const surface = (count: number, seed: number, inset: number) => {
      const out: THREE.Vector3[] = [];
      let s = seed;
      const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
      for (let i = 0; i < count; i++) {
        const y = 0.85 + r() * 4.1;
        // the tree's radius at that height (the envelope of the tiers)
        let rad = 0;
        for (const [tr, th, ty] of T) if (y >= ty && y <= ty + th) rad = Math.max(rad, tr * (1 - (y - ty) / th));
        if (rad < 0.12) continue;
        const a = r() * Math.PI * 2;
        out.push(new THREE.Vector3(Math.cos(a) * rad * inset, y, Math.sin(a) * rad * inset));
      }
      return out;
    };
    const baubles = surface(70, 17, 0.97);
    const bulbs = surface(220, 41, 1.0);
    // star: a flat five-point extrusion
    const star = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
      const rr = i % 2 ? 0.12 : 0.28;
      if (i === 0) star.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else star.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    const starGeo = new THREE.ExtrudeGeometry(star, { depth: 0.06, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 1 }).translate(0, 5.5, -0.03);
    // gifts
    const gifts: THREE.BufferGeometry[] = [];
    const ribbons: THREE.BufferGeometry[] = [];
    [
      [1.0, 0.3, 0.45, 0.4, 0.5, 0.4],
      [-0.95, 0.5, 0.35, 0.55, 0.38, 0.5],
      [0.2, 1.05, 0.3, 0.32, 0.3, 0.32],
      [-0.35, -0.95, 0.5, 0.42, 0.45, 0.42],
      [1.15, -0.55, 0.28, 0.3, 0.26, 0.3],
    ].forEach(([x, z, w, h, d]) => {
      gifts.push(new THREE.BoxGeometry(w, h, d).translate(x, h / 2, z));
      ribbons.push(new THREE.BoxGeometry(w + 0.01, h + 0.01, 0.05).translate(x, h / 2, z), new THREE.BoxGeometry(0.05, h + 0.012, d + 0.01).translate(x, h / 2, z));
    });
    return { foliage, trunk, pot, baubles, bulbs, starGeo, gifts: mergeGeometries(gifts)!, ribbons: mergeGeometries(ribbons)! };
  }, []);

  const mats = useMemo(
    () => ({
      foliage: new THREE.MeshStandardMaterial({ color: "#163a26", roughness: 0.85, side: THREE.DoubleSide }),
      trunk: new THREE.MeshStandardMaterial({ color: "#4a3324", roughness: 0.9 }),
      pot: new THREE.MeshStandardMaterial({ color: "#1b1c1f", roughness: 0.35, metalness: 0.4 }),
      bauble: new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.18, metalness: 0.75 }),
      bulbA: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.7, 0.9), toneMapped: false }),
      bulbB: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.7, 0.9), toneMapped: false }),
      star: new THREE.MeshStandardMaterial({ color: "#f6d48a", emissive: "#ffcf6a", emissiveIntensity: 2.2, metalness: 0.6, roughness: 0.3 }),
      gift: new THREE.MeshStandardMaterial({ color: "#f2efe8", roughness: 0.6 }),
      ribbon: new THREE.MeshStandardMaterial({ color: "#9c1c22", roughness: 0.45, metalness: 0.2 }),
    }),
    [],
  );

  const baubleRef = useRef<THREE.InstancedMesh>(null);
  const bulbARef = useRef<THREE.InstancedMesh>(null);
  const bulbBRef = useRef<THREE.InstancedMesh>(null);
  const half = Math.floor(parts.bulbs.length / 2);
  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    const palette = [new THREE.Color("#c9a24a"), new THREE.Color("#a81e28"), new THREE.Color("#e8e4dc"), new THREE.Color("#c9a24a")];
    parts.baubles.forEach((p, i) => {
      o.position.copy(p);
      o.scale.setScalar(0.07 + (i % 3) * 0.022);
      o.updateMatrix();
      baubleRef.current?.setMatrixAt(i, o.matrix);
      baubleRef.current?.setColorAt(i, palette[i % palette.length]);
    });
    parts.bulbs.forEach((p, i) => {
      o.position.copy(p);
      o.scale.setScalar(0.028);
      o.updateMatrix();
      (i < half ? bulbARef : bulbBRef).current?.setMatrixAt(i < half ? i : i - half, o.matrix);
    });
    for (const r of [baubleRef, bulbARef, bulbBRef]) if (r.current) r.current.instanceMatrix.needsUpdate = true;
    if (baubleRef.current?.instanceColor) baubleRef.current.instanceColor.needsUpdate = true;
  }, [parts, half]);

  const group = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    // two strings of bulbs breathing out of step
    const a = 0.55 + 0.45 * Math.max(0, Math.sin(t * 1.6));
    const b = 0.55 + 0.45 * Math.max(0, Math.sin(t * 1.6 + Math.PI));
    mats.bulbA.color.setRGB(2.4 * a, 1.7 * a, 0.9 * a);
    mats.bulbB.color.setRGB(2.4 * b, 1.7 * b, 0.9 * b);
    mats.star.emissiveIntensity = 1.9 + 0.4 * Math.sin(t * 0.8);
    if (group.current) group.current.visible = season.amount > 0.5;
  });

  return (
    <group ref={group} position={position}>
      <mesh geometry={parts.foliage} material={mats.foliage} castShadow receiveShadow />
      <mesh geometry={parts.trunk} material={mats.trunk} />
      <mesh geometry={parts.pot} material={mats.pot} receiveShadow />
      <instancedMesh ref={baubleRef} args={[undefined, mats.bauble, parts.baubles.length]}>
        <sphereGeometry args={[1, 14, 10]} />
      </instancedMesh>
      <instancedMesh ref={bulbARef} args={[undefined, mats.bulbA, half]}>
        <sphereGeometry args={[1, 6, 5]} />
      </instancedMesh>
      <instancedMesh ref={bulbBRef} args={[undefined, mats.bulbB, parts.bulbs.length - half]}>
        <sphereGeometry args={[1, 6, 5]} />
      </instancedMesh>
      <mesh geometry={parts.starGeo} material={mats.star} />
      <mesh geometry={parts.gifts} material={mats.gift} castShadow receiveShadow />
      <mesh geometry={parts.ribbons} material={mats.ribbon} />
    </group>
  );
}
