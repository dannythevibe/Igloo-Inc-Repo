import { useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { useGLTF, useTexture } from "@react-three/drei";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { Suspense } from "react";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { smoothstep, viewer } from "./store";
import { theme } from "./theme";
import { REVEAL } from "./reveal";
import { radialTexture } from "./textures";
import { vehicle, type Kind } from "./Vehicles";
import { Riders } from "./Riders";
import { Person } from "./People";

/**
 * The life around the lab: Lagos traffic on the road out front (danfos, kekes,
 * cars), the city across the lagoon behind it (towers, a cable-stayed bridge,
 * lights coming on at night) and birds over the roof by day.
 *
 * Everything is built in code (no downloads) and lights itself (emissive
 * materials and glow sprites), so the site's fixed light rig never changes.
 */

const SUN = new THREE.Vector3(-0.55, 0.75, 0.6).normalize();
const MOON = new THREE.Vector3(0.42, 0.36, -0.83).normalize();

/** Shown only while the camera is outside. */
function useOutside(ref: React.RefObject<THREE.Object3D | null>) {
  useFrame(() => {
    if (ref.current) ref.current.visible = !viewer.inside;
  });
}

// ── shared bits ───────────────────────────────────────────────────────────────
function seeded(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, r = 0) => {
  const g = r > 0 ? new RoundedBoxGeometry(w, h, d, 3, Math.min(r, Math.min(w, h, d) / 2 - 0.001)) : new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g.index ? g.toNonIndexed() : g;
};
const merge = (parts: THREE.BufferGeometry[]) => {
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false)!;
  g.computeBoundingSphere();
  return g;
};

// ══ TRAFFIC ═══════════════════════════════════════════════════════════════════

/** Vehicles modelled in Blender (tools/blender/vehicles.py): AO baked into vertex colours. None any
 * more: every car, SUV, danfo and keke on the road is a real model (below); kept for a vehicle without one. */
const MODELLED = [] as const;
const VEH = (k: string) => `/assets/vehicles/${k}.glb`;
MODELLED.forEach((k) => useGLTF.preload(VEH(k)));

/**
 * Real cars: high-detail CC-BY models of the cars Lagos actually drives (see
 * public/assets/CREDITS.md), rebuilt as game assets by tools/blender/real_vehicle.py:
 * decimated, one baked atlas (colour with occlusion, a paint mask in its alpha,
 * roughness and metalness), separate glass, and a wheel that spins.
 */
const REAL = ["camry", "corolla", "highlander", "landcruiser", "danfo", "keke"] as const;
type RealModel = (typeof REAL)[number];
/** The saloon cars that take turns on the road. */
const SALOONS: RealModel[] = ["camry", "corolla"];
/** And the SUVs: a Highlander, and the Land Cruiser every Lagos big man drives. */
const SUVS: RealModel[] = ["highlander", "landcruiser"];
/** Models whose wheels were separated (and spin); the danfo's are part of its shell. */
const SPINS: Record<RealModel, boolean> = { camry: true, corolla: true, highlander: true, landcruiser: true, danfo: false, keke: false };
const REAL_URL = (m: string, f: string) => `/assets/vehicles/real/${m}${f}`;
/** Geometry is Draco-compressed; the decoder is served from the site itself (no CDN), for every loader that shares it. */
const DRACO = "/draco/";
/** The Nescafé truck's body: "Food Truck" by sandrafaki (CC-BY), rebuilt by tools/blender/prop_rebuild.py. */
const TRUCK_URL = "/assets/props/foodtruck.glb";
useGLTF.setDecoderPath(DRACO);
REAL.forEach((m) => useGLTF.preload(REAL_URL(m, ".glb"), DRACO));
type RealInfo = { wheel: { r: number; at: [number, number, number][] } | null; size: [number, number, number] };

/** The baked atlas: per-car paint (instance colour) lands only where the mask (red of the ORM map) says paint, and so does the clearcoat. */
function realMaterial(base: THREE.Texture, orm: THREE.Texture, coat: boolean) {
  base.colorSpace = THREE.SRGBColorSpace;
  orm.colorSpace = THREE.NoColorSpace;
  for (const t of [base, orm]) {
    // three loads these as ImageBitmaps already flipped (flipY can't be changed after decoding),
    // so the geometry's glTF UVs are flipped to match instead (see the Real cars loader)
    t.anisotropy = 8;
    t.needsUpdate = true;
  }
  const m = new THREE.MeshPhysicalMaterial({ map: base, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1, clearcoat: coat ? 1 : 0, clearcoatRoughness: 0.07, envMapIntensity: 1.2 });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <map_fragment>",
        `float paintMask = 0.0;
        #ifdef USE_MAP
          diffuseColor.rgb *= texture2D( map, vMapUv ).rgb;
        #endif
        #ifdef USE_ROUGHNESSMAP
          // the paint mask rides in the roughness/metal map's spare red channel
          paintMask = texture2D( roughnessMap, vRoughnessMapUv ).r;
        #endif`,
      )
      .replace(
        "#include <color_fragment>",
        `#if defined( USE_COLOR )
          diffuseColor.rgb *= mix( vec3( 1.0 ), vColor.rgb, paintMask );
        #endif`,
      )
      .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\n  material.clearcoat *= paintMask;\n#endif");
  };
  m.customProgramCacheKey = () => `tos-real-car-${coat}`;
  return m;
}

/** Merge a loaded vehicle into one geometry per material name, in the vehicle's own space. */
function byMaterial(scene: THREE.Object3D) {
  scene.updateMatrixWorld(true);
  const lists = new Map<string, THREE.BufferGeometry[]>();
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const name = ((m.material as THREE.Material).name || "Trim").replace(/\.\d+$/, "");
    const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (!["position", "normal", "color"].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.color) g.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
    {
      // baked occlusion arrives as normalised 16-bit RGBA: read it through the attribute (which denormalises) into plain RGB floats
      const src = g.attributes.color as THREE.BufferAttribute;
      const c3 = new Float32Array(src.count * 3);
      for (let i = 0; i < src.count; i++) {
        c3[i * 3] = src.getX(i);
        c3[i * 3 + 1] = src.getY(i);
        c3[i * 3 + 2] = src.getZ(i);
      }
      g.setAttribute("color", new THREE.Float32BufferAttribute(c3, 3));
    }
    if (!lists.has(name)) lists.set(name, []);
    lists.get(name)!.push(g);
  });
  const out = new Map<string, THREE.BufferGeometry>();
  lists.forEach((l, k) => out.set(k, mergeGeometries(l, false)!));
  return out;
}
/** Lane centres (Nigeria drives on the right: +x traffic takes the lane nearer the camera). */
const LANES = [
  { z: 42.7, dir: 1, speed: 11.5 },
  { z: 39.3, dir: -1, speed: 9.5 },
];
const SPAN = 120; // vehicles loop over x ∈ [-SPAN, SPAN]

type Car = { kind: Kind; color: string; lane: number; x0: number; wob: number; model?: RealModel };
/** Busy, as Lagos is: ten to a lane, mostly danfos, kekes and saloon cars. */
const FLEET: Car[] = (() => {
  const r = seeded(4242);
  const kinds: Kind[] = ["danfo", "sedan", "keke", "danfo", "suv", "sedan", "keke", "danfo", "sedan", "suv"];
  const paints = ["#c7cbd1", "#f1f1ee", "#121417", "#7d1c1c", "#1d2a44", "#5d6670", "#2f4f3a", "#b8b2a6"];
  const out: Car[] = [];
  let saloon = 0;
  let suv = 0;
  for (const lane of [0, 1]) {
    for (let i = 0; i < 10; i++) {
      const kind = kinds[(i + lane * 3) % kinds.length];
      // kekes: the same yellow, faded differently by the sun on each
      const color = kind === "danfo" ? "#f2b705" : kind === "keke" ? ["#f6c21c", "#efb40e", "#f4ca3a", "#e8ad12"][Math.floor(r() * 4)] : paints[Math.floor(r() * paints.length)];
      // every one a real model: Camrys and Corollas, Highlanders and Land Cruisers, alternating
      const model: RealModel | undefined = kind === "sedan" ? SALOONS[saloon++ % SALOONS.length] : kind === "suv" ? SUVS[suv++ % SUVS.length] : kind === "danfo" ? "danfo" : kind === "keke" ? "keke" : undefined;
      out.push({ kind, color, lane, x0: -SPAN + (i + 0.2 + r() * 0.5) * ((2 * SPAN) / 10), wob: r() * 6.28, model });
    }
  }
  return out;
})();

export function Traffic() {
  const group = useRef<THREE.Group>(null);
  useOutside(group);
  const glow = useMemo(radialTexture, []);

  const mats = useMemo(() => {
    return {
      // colours come per vehicle (instance colours), so one material serves every paint job
      paint: new THREE.MeshPhysicalMaterial({ color: "#ffffff", metalness: 0.45, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06 }),
      accent: new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.5 }),
      // tinted, reflective, but you can see who's inside
      glass: new THREE.MeshPhysicalMaterial({ color: "#2a3a44", metalness: 0.1, roughness: 0.03, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.0, transparent: true, opacity: 0.42, depthWrite: false }),
      // a danfo's windows are usually slid open
      open: new THREE.MeshPhysicalMaterial({ color: "#3a4a52", metalness: 0.1, roughness: 0.05, envMapIntensity: 1.6, transparent: true, opacity: 0.16, depthWrite: false }),
      // the far side of the cabin, seen from inside: dark upholstery and shade
      cabin: new THREE.MeshLambertMaterial({ color: "#17191c", side: THREE.BackSide }),
      chrome: new THREE.MeshStandardMaterial({ color: "#c9ced4", metalness: 1, roughness: 0.18 }),
      trim: new THREE.MeshStandardMaterial({ color: "#151618", roughness: 0.7, metalness: 0.2 }),
      head: new THREE.MeshStandardMaterial({ color: "#f4f6f8", emissive: "#fff4dc", emissiveIntensity: 0.4 }),
      tail: new THREE.MeshStandardMaterial({ color: "#5a0b0b", emissive: "#ff1a10", emissiveIntensity: 0.3 }),
      tyre: new THREE.MeshStandardMaterial({ color: "#121212", roughness: 0.92 }),
      rim: new THREE.MeshStandardMaterial({ color: "#9aa0a6", metalness: 0.9, roughness: 0.3 }),
      shadow: new THREE.MeshBasicMaterial({ map: glow, color: "#000000", transparent: true, opacity: 0.55, depthWrite: false }),
      beam: new THREE.MeshBasicMaterial({ map: glow, color: "#ffe9c4", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      red: new THREE.MeshBasicMaterial({ map: glow, color: "#ff2a1a", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      flare: new THREE.PointsMaterial({ map: glow, color: "#fff3de", size: 1.0, sizeAttenuation: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    };
  }, [glow]);

  const bodies = useMemo(() => ({ danfo: vehicle("danfo"), sedan: vehicle("sedan"), suv: vehicle("suv"), keke: vehicle("keke") }), []);

  // a stand-in object per vehicle: where it is this frame (the riders read these too)
  const cars = useRef<(THREE.Group | null)[]>(FLEET.map(() => new THREE.Group()));

  const realGltf = useGLTF(REAL.map((m) => REAL_URL(m, ".glb")), DRACO);
  const realInfo = useLoader(THREE.FileLoader, REAL.map((m) => REAL_URL(m, ".json"))) as string[];
  // body colour + roughness/metal for every model; the wheels' own pair where the wheels spin
  const texUrls = REAL.flatMap((m) => [REAL_URL(m, "_body.webp"), REAL_URL(m, "_body_orm.webp"), ...(SPINS[m] ? [REAL_URL(m, "_wheel.webp"), REAL_URL(m, "_wheel_orm.webp")] : [])]);
  const realTex = useTexture(texUrls);
  const real = useMemo(() => {
    const out = {} as Record<RealModel, { body: THREE.BufferGeometry; glass?: THREE.BufferGeometry; wheel?: THREE.BufferGeometry; bodyMat: THREE.Material; wheelMat: THREE.Material; info: RealInfo }>;
    REAL.forEach((m, k) => {
      const scene = realGltf[k].scene;
      scene.updateMatrixWorld(true);
      const parts: Record<string, THREE.BufferGeometry[]> = {};
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        // the node is named after the Blender object: Body, Wheel or Glass
        let n: THREE.Object3D | null = mesh;
        while (n && !/^(Body|Wheel|Glass)/.test(n.name)) n = n.parent;
        const role = n ? n.name.replace(/[._]\d+$/, "") : "Body";
        const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
        for (const a of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(a)) g.deleteAttribute(a);
        // glTF UVs run top-down; our textures arrive bottom-up (see realMaterial)
        const uv = g.attributes.uv as THREE.BufferAttribute | undefined;
        if (uv) for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
        (parts[role] ??= []).push(g.index ? g.toNonIndexed() : g);
      });
      const merged = (r: string) => (parts[r] ? mergeGeometries(parts[r], false) ?? undefined : undefined);
      const at = REAL.slice(0, k).reduce((n, p) => n + (SPINS[p] ? 4 : 2), 0);
      const t = realTex.slice(at, at + (SPINS[m] ? 4 : 2));
      const bodyMat = realMaterial(t[0], t[1], true);
      out[m] = {
        body: merged("Body")!,
        glass: merged("Glass"),
        wheel: SPINS[m] ? merged("Wheel") : undefined,
        bodyMat,
        wheelMat: SPINS[m] ? realMaterial(t[2], t[3], false) : bodyMat,
        info: JSON.parse(realInfo[k]) as RealInfo,
      };
    });
    return out;
  }, [realGltf, realInfo, realTex]);
  // length of each car on the road (real cars by their real size)
  const lenOf = (c: Car) => (c.model ? real[c.model].info.size[0] : bodies[c.kind].len);
  const widOf = (c: Car) => (c.model ? real[c.model].info.size[1] : bodies[c.kind].wid);

  const modelled = useMemo(() => ({}) as Record<string, Map<string, THREE.BufferGeometry>>, []);

  // the same looks, reading the baked occlusion from the vertex colours
  const baked = useMemo(() => {
    const v = <T extends THREE.Material>(m: T) => {
      const c = m.clone() as T;
      (c as unknown as { vertexColors: boolean }).vertexColors = true;
      return c;
    };
    return {
      Paint: v(mats.paint),
      Stripe: v(new THREE.MeshStandardMaterial({ color: "#0d0d0e", roughness: 0.5 })),
      Accent: v(new THREE.MeshPhysicalMaterial({ color: "#1f8a3a", roughness: 0.35, clearcoat: 1 })),
      Canopy: v(new THREE.MeshStandardMaterial({ color: "#151515", roughness: 0.95, side: THREE.DoubleSide })),
      Glass: mats.glass,
      Interior: v(new THREE.MeshLambertMaterial({ color: "#2a2b2e", side: THREE.DoubleSide })),
      Chrome: v(mats.chrome),
      Trim: v(mats.trim),
      Rubber: v(mats.tyre),
      HeadLens: v(mats.head),
      TailLens: v(mats.tail),
      Plate: v(new THREE.MeshStandardMaterial({ color: "#f2f2ee", roughness: 0.6 })),
      Liner: v(new THREE.MeshStandardMaterial({ color: "#0a0a0b", roughness: 0.9 })),
    } as Record<string, THREE.Material>;
  }, [mats]);
  useFrame(() => {
    (baked.HeadLens as THREE.MeshStandardMaterial).emissiveIntensity = mats.head.emissiveIntensity;
    (baked.TailLens as THREE.MeshStandardMaterial).emissiveIntensity = mats.tail.emissiveIntensity;
  });

  // every part of every vehicle of a kind in one instanced draw
  const batches = useMemo(() => {
    const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const plane = (x: number, sx: number, sz: number, y = 0.05) => flat.clone().scale(sx, 1, sz).translate(x, y, 0);
    const out: { mesh: THREE.InstancedMesh; cars: number[] }[] = [];
    type Part = [THREE.BufferGeometry, THREE.Material, ((i: number) => string) | null, number?];
    const planes = (len: number, wid: number): Part[] => [
      // soft contact shadow (the scene's shadows are frozen after the intro), then the night glows on the road
      [plane(0, len * 1.25, wid * 1.6, 0.045), mats.shadow, null, 1],
      [plane(len / 2 + 5, 11, 4.2), mats.beam, null, 2],
      [plane(-len / 2 - 1.2, 3, 2.4), mats.red, null, 2],
    ];
    const add = (parts: Part[], ids: number[]) =>
      parts.forEach(([geo, mat, color, order]) => {
        const im = new THREE.InstancedMesh(geo, mat, ids.length);
        im.frustumCulled = false;
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        if (order) im.renderOrder = order;
        if (color) ids.forEach((id, k) => im.setColorAt(k, new THREE.Color(color(id))));
        out.push({ mesh: im, cars: ids });
      });
    REAL.forEach((model) => {
      const ids = FLEET.map((c, i) => (c.model === model ? i : -1)).filter((i) => i >= 0);
      if (!ids.length) return;
      const r = real[model];
      const parts: Part[] = [[r.body, r.bodyMat, (i) => FLEET[i].color]];
      if (r.glass) parts.push([r.glass, mats.glass, null, 3]);
      add([...parts, ...planes(r.info.size[0], r.info.size[1])], ids);
    });
    (Object.keys(bodies) as Kind[]).forEach((kind) => {
      const ids = FLEET.map((c, i) => (c.kind === kind && !c.model ? i : -1)).filter((i) => i >= 0);
      if (!ids.length) return;
      const b = bodies[kind];
      let parts: Part[];
      if (kind in modelled) {
        // the Blender-built body, one draw per material
        const m = modelled[kind as keyof typeof modelled];
        parts = [...m.entries()].map(([name, geo]): Part => {
          const mat = name === "Glass" && kind === "danfo" ? mats.open : baked[name] ?? baked.Trim;
          return [geo, mat, name === "Paint" ? (i) => FLEET[i].color : null, name === "Glass" ? 3 : undefined];
        });
      } else {
        parts = [
          [b.paint, mats.paint, (i) => FLEET[i].color],
          ...(b.accent ? [[b.accent, mats.accent, () => "#1f8a3a"] as Part] : []),
          [b.glass, mats.glass, null, 3],
          [b.trim, mats.trim, null],
          [b.chrome, mats.chrome, null],
          [b.head, mats.head, null],
          [b.tail, mats.tail, null],
        ];
      }
      add([...parts, ...planes(b.len, b.wid)], ids);
    });
    return out;
  }, [bodies, mats, modelled, baked, real]);

  // headlight flares, all in one draw
  const flares = useMemo(() => {
    const spots = FLEET.flatMap((c, i) => (c.kind === "keke" ? [0] : [0.62, -0.62]).map((z) => ({ car: i, at: new THREE.Vector3(lenOf(c) / 2 + 0.05, c.kind === "danfo" ? 0.9 : c.kind === "keke" ? 0.92 : c.kind === "suv" ? 0.98 : 0.74, z * (widOf(c) / 1.9)) })));
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(spots.length * 3), 3));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    const pts = new THREE.Points(g, mats.flare);
    pts.frustumCulled = false;
    pts.renderOrder = 3;
    return { pts, spots };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bodies, mats, real]);

  // every wheel of every vehicle: one instanced draw per wheel material (tyre, rim, the dark of the dish)
  const wheelList = useMemo(() => FLEET.flatMap((c, i) => (c.model ? [] : bodies[c.kind].wheels.map((w) => ({ car: i, at: new THREE.Vector3(...w), r: bodies[c.kind].wheelR })))), [bodies]);
  // the real cars' own wheels, one instanced draw per model; the right-hand ones turned to face out
  const realWheels = useMemo(
    () =>
      REAL.flatMap((model) => {
        const r = real[model];
        if (!r.wheel || !r.info.wheel) return [];
        const wi = r.info.wheel;
        const list = FLEET.flatMap((c, i) => (c.model === model ? wi.at.map((a) => ({ car: i, at: new THREE.Vector3(...a), flip: a[2] > 0 })) : []));
        const im = new THREE.InstancedMesh(r.wheel, r.wheelMat, list.length);
        im.frustumCulled = false;
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        return [{ im, list, r: wi.r }];
      }),
    [real],
  );
  const wheelMeshes = useMemo(
    () =>
      [...(modelled.wheel?.entries() ?? [])].map(([name, geo]) => {
        const im = new THREE.InstancedMesh(geo, baked[name] ?? baked.Trim, wheelList.length);
        im.frustumCulled = false;
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        return im;
      }),
    [modelled, baked, wheelList],
  );

  const state = useMemo(() => FLEET.map(() => ({ x: 0, spin: 0, shown: false })), []);
  const m = useMemo(() => new THREE.Matrix4(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  const e = useMemo(() => new THREE.Euler(), []);
  const v = useMemo(() => new THREE.Vector3(), []);
  const s = useMemo(() => new THREE.Vector3(), []);
  const zero = useMemo(() => new THREE.Matrix4().makeScale(0, 0, 0), []);
  const start = useRef(-1);

  useFrame(({ clock, camera }, dt) => {
    const t = clock.elapsedTime;
    if (start.current < 0) start.current = t;
    const n = theme.night;
    mats.head.emissiveIntensity = 0.5 + 5.5 * n;
    mats.tail.emissiveIntensity = 0.35 + 2.6 * n;
    mats.beam.opacity = 0.5 * n;
    mats.red.opacity = 0.35 * n;
    mats.flare.opacity = 0.2 + 0.75 * n;
    mats.shadow.opacity = 0.6 - 0.25 * n;

    FLEET.forEach((c, i) => {
      const g = cars.current[i]!;
      const lane = LANES[c.lane];
      // everyone in a lane keeps its pace (a slower keke would be driven straight through)
      const speed = lane.speed;
      // travel with a little ebb and flow, wrapped round the loop
      const d = (t - start.current) * speed + Math.sin(t * 0.21 + c.wob) * 3;
      const raw = c.x0 + lane.dir * d;
      const x = ((((raw + SPAN) % (2 * SPAN)) + 2 * SPAN) % (2 * SPAN)) - SPAN;
      const st = state[i];
      // anything that would have popped into view when the scene appeared waits until it wraps round
      if (!st.shown) st.shown = Math.abs(x - camera.position.x) > 75 || (t - start.current > 0.2 && Math.abs(st.x - x) > 100);
      st.spin += (speed * dt) / (c.model && real[c.model].info.wheel ? real[c.model].info.wheel.r : bodies[c.kind].wheelR);
      st.x = x;
      g.position.set(x, 0.02 + Math.sin(t * 9 + c.wob) * 0.008, lane.z);
      g.rotation.y = lane.dir > 0 ? 0 : Math.PI;
      g.updateMatrix();
    });

    batches.forEach(({ mesh, cars: ids }) => {
      ids.forEach((id, k) => mesh.setMatrixAt(k, state[id].shown ? cars.current[id]!.matrix : zero));
      mesh.instanceMatrix.needsUpdate = true;
    });

    const fp = flares.pts.geometry.attributes.position as THREE.BufferAttribute;
    flares.spots.forEach((f, k) => {
      if (!state[f.car].shown) return fp.setXYZ(k, 0, -999, 0);
      v.copy(f.at).applyMatrix4(cars.current[f.car]!.matrix);
      fp.setXYZ(k, v.x, v.y, v.z);
    });
    fp.needsUpdate = true;

    {
      wheelList.forEach((w, k) => {
        const g = cars.current[w.car]!;
        const st = state[w.car];
        if (!st.shown) {
          m.makeScale(0, 0, 0);
        } else {
          v.copy(w.at).applyEuler(e.set(0, g.rotation.y, 0)).add(g.position);
          q.setFromEuler(e.set(0, g.rotation.y, -st.spin));
          // the model is unit radius and twice a tyre's width
          s.set(w.r, w.r, 0.55);
          m.compose(v, q, s);
        }
        wheelMeshes.forEach((wm) => wm.setMatrixAt(k, m));
      });
      wheelMeshes.forEach((wm) => (wm.instanceMatrix.needsUpdate = true));
      realWheels.forEach(({ im, list }) => {
        list.forEach((w, k) => {
          const g = cars.current[w.car]!;
          const st = state[w.car];
          if (!st.shown) return im.setMatrixAt(k, zero);
          v.copy(w.at).applyEuler(e.set(0, g.rotation.y, 0)).add(g.position);
          // the wheel was modelled on the left (-z) side; the right-hand ones are turned round to face out
          q.setFromEuler(e.set(0, g.rotation.y + (w.flip ? Math.PI : 0), w.flip ? st.spin : -st.spin));
          m.compose(v, q, s.set(1, 1, 1));
          im.setMatrixAt(k, m);
        });
        im.instanceMatrix.needsUpdate = true;
      });
    }
  });

  return (
    <group ref={group}>
      {batches.map(({ mesh }, i) => (
        <primitive key={i} object={mesh} />
      ))}
      <primitive object={flares.pts} />
      <Suspense fallback={null}>
        {/* the danfo's windows are part of its painted shell: nobody inside would show */}
        <Riders fleet={FLEET} cars={cars} shown={(i) => state[i].shown && FLEET[i].model !== "danfo"} />
      </Suspense>
      {wheelMeshes.map((wm, i) => (
        <primitive key={`w${i}`} object={wm} />
      ))}
      {realWheels.map(({ im }, i) => (
        <primitive key={`rw${i}`} object={im} />
      ))}
    </group>
  );
}

// ══ THE CITY ACROSS THE LAGOON ════════════════════════════════════════════════
/** Water from the shore behind the lab out to the far bank. */
export const LAGOON = { y: -0.35, z0: -215, z1: -585, farBank: -585 };

const appear = () => smoothstep(260, 820, REVEAL.uGroundR.value);


const TOWER_VERT = /* glsl */ `
  attribute float aSeed;
  varying vec3 vW; varying vec3 vN; varying float vSeed; varying float vH; varying vec3 vC; varying float vR;
  void main(){
    vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vW = w.xyz;
    vN = normalize(mat3(modelMatrix * instanceMatrix) * normal);
    vSeed = aSeed;
    vH = length(instanceMatrix[1].xyz);
    vC = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    vR = length(instanceMatrix[0].xyz) * 0.5;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const TOWER_FRAG = /* glsl */ `
  uniform float uNight; uniform float uAppear; uniform vec3 uHaze; uniform vec3 uSun; uniform float uHazeK; uniform float uTime; uniform float uRound; uniform float uBase;
  varying vec3 vW; varying vec3 vN; varying float vSeed; varying float vH; varying vec3 vC; varying float vR;
  float h21(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  void main(){
    vec3 n = normalize(vN);
    vec3 v = normalize(cameraPosition - vW);
    bool roof = n.y > 0.5;
    // the facade's horizontal axis: along the face for blocks, round the drum for round towers
    float along = uRound > 0.5 ? atan(vW.z - vC.z, vW.x - vC.x) * vR : (abs(n.x) > 0.5 ? vW.z : vW.x);
    float y = vW.y - uBase;
    vec2 cell = vec2(floor(along / 2.6), floor(y / 3.6));
    vec2 f = vec2(fract(along / 2.6), fract(y / 3.6));
    float glassy = step(0.55, vSeed);                 // glass towers vs. concrete blocks
    float aa = clamp(2.6 - 4.0 * max(fwidth(along / 2.6), fwidth(y / 3.6)), 0.0, 1.0);
    // concrete: punched windows; glass: curtain wall with mullions every 1.5 m and a dark spandrel at each floor
    float punched = step(0.16, f.x) * step(f.x, 0.84) * step(0.22, f.y) * step(f.y, 0.86);
    float mull = smoothstep(0.0, 0.08, abs(fract(along / 1.5) - 0.5) * 2.0 - 0.84) ;
    float spandrel = step(f.y, 0.12);
    float win = mix(punched, (1.0 - spandrel) * (1.0 - mull * 0.9), glassy);
    win = mix(mix(0.45, 0.8, glassy), win, aa);
    vec3 concrete = mix(vec3(0.5, 0.48, 0.44), vec3(0.76, 0.72, 0.64), fract(vSeed * 7.3));
    // glass reflects the sky: more of it at grazing angles, a sun glint where the angle's right
    float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
    vec3 sky = mix(uHaze, vec3(0.45, 0.6, 0.8), 0.55);
    vec3 tint = mix(vec3(0.14, 0.22, 0.29), vec3(0.2, 0.3, 0.28), step(0.8, fract(vSeed * 13.1))); // blue or green glass
    vec3 glass = mix(tint, sky, 0.3 + 0.55 * fres) * mix(0.85, 1.15, smoothstep(0.0, vH, y));
    float glint = pow(max(dot(reflect(-v, n), uSun), 0.0), 70.0) * glassy * (1.0 - uNight);
    vec3 base = mix(concrete, mix(concrete * 0.45, glass, win), max(win, glassy));
    float lit = 0.42 + 0.58 * max(dot(n, uSun), 0.0);
    vec3 col = roof ? concrete * 0.78 : base * lit;
    col += vec3(1.6, 1.45, 1.2) * glint;
    // contact shade at the foot
    col *= mix(0.72, 1.0, smoothstep(0.0, 18.0, y));
    // by night: the facade darkens and some windows come on (warm homes, cool offices); a few floors fully lit
    float floorOn = step(0.9, h21(vec2(cell.y, vSeed * 17.0)));
    float on = max(step(0.74, h21(cell + vSeed * 91.0)), floorOn * glassy) * (roof ? 0.0 : 1.0);
    on = mix(0.26, on, aa) * win;
    vec3 lamp = mix(vec3(1.0, 0.72, 0.42), vec3(0.75, 0.86, 1.0), step(0.5, h21(cell.yx + vSeed)));
    col = mix(col, col * 0.1 + vec3(0.012, 0.016, 0.03) + glass * 0.05 * fres, uNight);
    // haze: deeper for the rows further back and lower down, as through real air
    float depth = smoothstep(-600.0, -720.0, vW.z);
    float k = uHazeK * (0.75 + 0.5 * depth) + (1.0 - smoothstep(0.0, 50.0, y)) * 0.08 * (1.0 - uNight);
    col = mix(col, uHaze, clamp(k, 0.0, 0.9));
    col += lamp * on * uNight * 1.05;
    // a lit crown on the glass towers
    col += vec3(0.7, 0.85, 1.0) * glassy * smoothstep(vH - 2.5, vH - 0.5, y) * uNight * 1.4;
    gl_FragColor = vec4(col, uAppear);
    #include <colorspace_fragment>
  }`;

/** Animated LED billboards on the towers: ads that change every few seconds, one of them ours. */
function billboardAtlas() {
  const W = 512, H = 256;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H * 4;
  const x = c.getContext("2d")!;
  const slide = (i: number, bg: [string, string], big: string, small: string, fg = "#ffffff") => {
    const y = i * H;
    const g = x.createLinearGradient(0, y, W, y + H);
    g.addColorStop(0, bg[0]);
    g.addColorStop(1, bg[1]);
    x.fillStyle = g;
    x.fillRect(0, y, W, H);
    x.fillStyle = fg;
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.font = "900 86px Inter, Arial, sans-serif";
    x.fillText(big, W / 2, y + H / 2 - 18);
    x.font = "600 28px Inter, Arial, sans-serif";
    x.fillText(small, W / 2, y + H / 2 + 52);
  };
  slide(0, ["#050a14", "#0d2a5c"], "TOS LABS", "Made in the lab. Built for everyone.");
  slide(1, ["#ff6a00", "#ee0979"], "LAGOS", "The city that never sleeps");
  slide(2, ["#0f9b58", "#05472a"], "GO OPEN", "Software for the public");
  slide(3, ["#141414", "#3a3a3a"], "EKO O NI BAJE", "Lagos will not spoil", "#ffd166");
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function useHaze() {
  const { scene } = useThree();
  return () => (scene.fog as THREE.Fog | null)?.color ?? new THREE.Color("#cfd2d4");
}

type Tower = { x: number; z: number; w: number; d: number; h: number; seed: number; round?: boolean; rot?: number };

export function Skyline() {
  const group = useRef<THREE.Group>(null);
  useOutside(group);
  const haze = useHaze();

  const towers = useMemo(() => {
    const r = seeded(20251);
    const list: Tower[] = [];
    // a dense centre (the island), thinning out to low-rise on either side.
    // Each block is a wide, low podium; the taller ones carry a slim tower on top (some round, some turned).
    for (let i = 0; i < 190; i++) {
      const x = (r() - 0.5) * 1900;
      const core = Math.exp(-Math.pow((x - 290) / 170, 2)) + 0.6 * Math.exp(-Math.pow((x + 420) / 170, 2));
      const z = LAGOON.farBank - 14 - r() * 110;
      const podium = 7 + r() * 10;
      list.push({ x, z, w: 22 + r() * 26, d: 18 + r() * 20, h: podium, seed: r() * 0.5 });
      const tall = core * (40 + r() * r() * 175) + (r() < 0.18 ? 12 + r() * 25 : 0);
      if (tall > 14) {
        const w = 9 + r() * 12;
        const round = r() < 0.18;
        const rot = round ? 0 : r() < 0.25 ? (r() - 0.5) * 0.8 : 0;
        list.push({ x: x + (r() - 0.5) * 8, z: z + (r() - 0.5) * 6, w, d: round ? w : w * (0.7 + r() * 0.6), h: podium + tall, seed: 0.3 + r() * 0.7, round, rot });
        // a few get a slimmer upper stage
        if (tall > 70 && r() < 0.5) list.push({ x: x + (r() - 0.5) * 3, z: z, w: w * 0.62, d: (round ? w : w * 0.9) * 0.62, h: podium + tall + 10 + r() * 22, seed: 0.6 + r() * 0.4, round, rot });
      }
    }
    // low-rise filler between, so the far bank reads as continuous city
    for (let i = 0; i < 260; i++) {
      const x = (r() - 0.5) * 2000;
      list.push({ x, z: LAGOON.farBank - 8 - r() * 130, w: 8 + r() * 14, d: 8 + r() * 12, h: 4 + r() * 9, seed: r() * 0.5 });
    }
    return list;
  }, []);

  const { blocks, drums, mats } = useMemo(() => {
    const make = (round: boolean) => {
      const mat = new THREE.ShaderMaterial({
        uniforms: { uNight: { value: 0 }, uAppear: { value: 0 }, uHaze: { value: new THREE.Color() }, uSun: { value: SUN.clone() }, uHazeK: { value: 0.5 }, uTime: { value: 0 }, uRound: { value: round ? 1 : 0 }, uBase: { value: LAGOON.y } },
        vertexShader: TOWER_VERT,
        fragmentShader: TOWER_FRAG,
        transparent: true,
        fog: false,
      });
      const list = towers.filter((t) => !!t.round === round);
      const geo = (round ? new THREE.CylinderGeometry(0.5, 0.5, 1, 28) : new THREE.BoxGeometry(1, 1, 1)).translate(0, 0.5, 0);
      geo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(new Float32Array(list.map((t) => t.seed)), 1));
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      const mm = new THREE.Matrix4();
      list.forEach((t, i) => im.setMatrixAt(i, mm.compose(new THREE.Vector3(t.x, LAGOON.y, t.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, t.rot ?? 0, 0)), new THREE.Vector3(t.w, t.h, t.d))));
      im.frustumCulled = false;
      return { im, mat };
    };
    const b = make(false), d = make(true);
    return { blocks: b.im, drums: d.im, mats: [b.mat, d.mat] };
  }, [towers]);

  // rooftop plant, masts and antennas on the taller towers
  const plant = useMemo(() => {
    const r = seeded(4040);
    const parts: { p: THREE.Vector3; s: THREE.Vector3 }[] = [];
    towers.filter((t) => t.h > 40).forEach((t) => {
      const n = 1 + Math.floor(r() * 3);
      for (let k = 0; k < n; k++) {
        const w = t.w * (0.2 + r() * 0.3), d = t.d * (0.2 + r() * 0.3), h = 2 + r() * 4;
        parts.push({ p: new THREE.Vector3(t.x + (r() - 0.5) * (t.w - w) * 0.8, LAGOON.y + t.h + h / 2, t.z + (r() - 0.5) * (t.d - d) * 0.8), s: new THREE.Vector3(w, h, d) });
      }
      if (t.h > 110 && r() < 0.7) {
        const h = 12 + r() * 26;
        parts.push({ p: new THREE.Vector3(t.x, LAGOON.y + t.h + h / 2, t.z), s: new THREE.Vector3(0.7, h, 0.7) });
      }
    });
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: "#7d7a74", roughness: 0.9, transparent: true }), parts.length);
    const mm = new THREE.Matrix4();
    parts.forEach((q, i) => im.setMatrixAt(i, mm.compose(q.p, new THREE.Quaternion(), q.s)));
    im.frustumCulled = false;
    return im;
  }, [towers]);

  // LED billboards, facing the lagoon, on some of the mid-height towers
  const boards = useMemo(() => {
    const r = seeded(777);
    // on towers the hero shot can see (right of the lab), at heights clear of the neighbourhood in front
    const hosts = towers.filter((t) => !t.round && !t.rot && t.h > 50 && t.x > 225 && t.x < 390).sort(() => r() - 0.5).slice(0, 6);
    const P: number[] = [], U: number[] = [], A: number[] = [];
    hosts.forEach((t, i) => {
      // building-wrap screens, wider than the tower face, so they read from across the lagoon
      const w = Math.max(t.w * 1.25, 26), h = w * 0.52, cx = t.x, cy = LAGOON.y + Math.max(t.h * (0.6 + r() * 0.15), 46), cz = t.z + t.d / 2 + 1.2;
      const quad = [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, -1, 0, 0], [1, 1, 1, 1], [-1, 1, 0, 1]];
      quad.forEach(([qx, qy, u, v]) => {
        P.push(cx + (qx * w) / 2, cy + (qy * h) / 2, cz);
        U.push(u, v);
        A.push(i === 0 ? 0 : i * 1.7);
      });
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2));
    g.setAttribute("aPhase", new THREE.Float32BufferAttribute(A, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: billboardAtlas() }, uTime: { value: 0 }, uNight: { value: 0 }, uAppear: { value: 0 }, uHaze: { value: new THREE.Color() } },
      vertexShader: `attribute float aPhase; varying vec2 vUv; varying float vPhase; void main(){ vUv = uv; vPhase = aPhase; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform sampler2D uMap; uniform float uTime; uniform float uNight; uniform float uAppear; uniform vec3 uHaze;
        varying vec2 vUv; varying float vPhase;
        void main(){
          // our board holds on TOS LABS longer; the others cycle
          float t = uTime / 6.0 + vPhase;
          float i = mod(floor(t), 4.0), j = mod(i + 1.0, 4.0);
          if (vPhase == 0.0) { i = 0.0; j = 0.0; }
          float k = smoothstep(0.85, 1.0, fract(t));
          vec2 a = vec2(vUv.x, (vUv.y + (3.0 - i)) / 4.0), b = vec2(vUv.x, (vUv.y + (3.0 - j)) / 4.0);
          vec3 c = mix(texture2D(uMap, a).rgb, texture2D(uMap, b).rgb, k);
          // LED texture: a fine pixel grid, a slow scanline
          vec2 px = fract(vUv * vec2(160.0, 80.0));
          c *= 0.82 + 0.18 * step(0.2, px.x) * step(0.2, px.y);
          c *= 0.94 + 0.06 * sin(vUv.y * 40.0 - uTime * 3.0);
          vec3 col = c * mix(1.1, 2.4, uNight);
          col = mix(col, uHaze, 0.28 * (1.0 - uNight));
          gl_FragColor = vec4(col, uAppear);
          #include <colorspace_fragment>
        }`,
      transparent: true,
      fog: false,
      toneMapped: false,
    });
    const m = new THREE.Mesh(g, mat);
    m.frustumCulled = false;
    return m;
  }, [towers]);

  // red aviation lights on the tallest towers
  const beacons = useMemo(() => {
    const tall = [...towers].sort((a, b) => b.h - a.h).slice(0, 18);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(tall.flatMap((t) => [t.x, LAGOON.y + t.h + 1.2, t.z]), 3));
    const mat = new THREE.PointsMaterial({ color: "#ff3322", size: 3.2, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false });
    return new THREE.Points(g, mat);
  }, [towers]);

  // the far bank the city stands on
  const bank = useMemo(() => {
    const g = new THREE.PlaneGeometry(4000, 260).rotateX(-Math.PI / 2);
    g.translate(0, LAGOON.y + 0.3, LAGOON.farBank - 130);
    return g;
  }, []);
  const bankMat = useMemo(() => new THREE.MeshBasicMaterial({ color: "#6f6a60", transparent: true, fog: false }), []);

  useFrame(({ clock }) => {
    const n = theme.night;
    const a = appear();
    const h = haze();
    mats.forEach((m) => {
      const u = m.uniforms;
      u.uNight.value = n;
      u.uAppear.value = a;
      u.uTime.value = clock.elapsedTime;
      u.uHaze.value.copy(h);
      u.uHazeK.value = 0.3 - 0.08 * n;
    });
    const bu = (boards.material as THREE.ShaderMaterial).uniforms;
    bu.uTime.value = clock.elapsedTime;
    bu.uNight.value = n;
    bu.uAppear.value = a;
    bu.uHaze.value.copy(h);
    const pm = plant.material as THREE.MeshStandardMaterial;
    pm.opacity = a;
    pm.color.set("#7d7a74").lerp(new THREE.Color("#0c0f16"), 0.85 * n);
    (beacons.material as THREE.PointsMaterial).opacity = a * (0.25 + 0.75 * n) * (Math.sin(clock.elapsedTime * 3.1) > 0.2 ? 1 : 0.15);
    bankMat.color.copy(h).lerp(new THREE.Color("#4a463f"), 0.35 * (1 - n));
    bankMat.opacity = a;
  });

  return (
    <group ref={group}>
      <mesh geometry={bank} material={bankMat} />
      <primitive object={blocks} />
      <primitive object={drums} />
      <primitive object={plant} />
      <primitive object={boards} />
      <primitive object={beacons} />
      <Bridge />
    </group>
  );
}

/** A cable-stayed bridge over the lagoon, off to the left, its deck lights strung along it at night. */
function Bridge() {
  const haze = useHaze();
  const { deck, pylon, cables, lamps } = useMemo(() => {
    const x0 = -760, x1 = -170, z = -360, y = LAGOON.y + 9;
    const px = -470;
    const deck = merge([
      box(x1 - x0, 1.6, 14, (x0 + x1) / 2, y, z),
      ...Array.from({ length: 12 }, (_, i) => x0 + 25 + i * ((x1 - x0 - 50) / 11)).filter((x) => Math.abs(x - px) > 30).map((x) => box(3, y - LAGOON.y, 5, x, (y + LAGOON.y) / 2, z)),
    ]);
    // one tall A-shaped pylon
    const top = y + 72;
    const pylon = merge([
      box(3.4, top - LAGOON.y, 3.4, px, (top + LAGOON.y) / 2, z - 6),
      box(3.4, top - LAGOON.y, 3.4, px, (top + LAGOON.y) / 2, z + 6),
      box(3, 3, 15, px, top - 4, z),
      box(3, 2.4, 15, px, y + 3, z),
    ]);
    const pts: number[] = [];
    for (let i = 1; i <= 11; i++) {
      for (const side of [-1, 1]) {
        const dx = side * i * 21;
        for (const zz of [-6, 6]) pts.push(px, top - 6 - i * 3.6, z + zz, px + dx, y + 0.8, z + zz);
      }
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    const lg = new THREE.BufferGeometry();
    const lp: number[] = [];
    for (let x = x0 + 4; x < x1; x += 9) lp.push(x, y + 2.2, z - 7.4, x, y + 2.2, z + 7.4);
    lg.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3));
    return { deck, pylon, cables: cg, lamps: lg };
  }, []);
  const mats = useMemo(
    () => ({
      solid: new THREE.MeshBasicMaterial({ color: "#8d8a82", transparent: true, fog: false }),
      cable: new THREE.LineBasicMaterial({ color: "#d9dde2", transparent: true, fog: false }),
      lamp: new THREE.PointsMaterial({ color: "#ffd9a0", size: 2.2, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false }),
    }),
    [],
  );
  useFrame(() => {
    const n = theme.night;
    const a = appear();
    const h = haze();
    mats.solid.color.set("#8a877f").lerp(h, 0.55).lerp(new THREE.Color("#0c0f16"), 0.85 * n);
    mats.cable.color.set("#e8ecf0").lerp(h, 0.45 * (1 - n)).lerp(new THREE.Color("#cfe0ff"), n);
    mats.solid.opacity = a;
    mats.cable.opacity = a * (0.55 + 0.35 * n);
    mats.lamp.opacity = a * n;
  });
  return (
    <group>
      <mesh geometry={deck} material={mats.solid} />
      <mesh geometry={pylon} material={mats.solid} />
      <lineSegments geometry={cables} material={mats.cable} />
      <points geometry={lamps} material={mats.lamp} />
    </group>
  );
}

// ── the water ────────────────────────────────────────────────────────────────
const WATER_FRAG = /* glsl */ `
  uniform float uTime; uniform float uNight; uniform float uAppear; uniform vec3 uHaze; uniform vec3 uSun; uniform vec3 uMoon;
  uniform float uFogNear; uniform float uFogFar;
  varying vec3 vW;
  float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
  vec2 waves(vec2 p){
    float t = uTime;
    vec2 g = vec2(0.0);
    g += vec2(cos(p.x*0.09 + t*0.7), sin(p.y*0.13 + t*0.5)) * 0.06;
    g += (vec2(noise(p*0.35 + t*0.3), noise(p*0.35 - t*0.27 + 17.0)) - 0.5) * 0.18;
    g += (vec2(noise(p*1.7 - t*0.8), noise(p*1.6 + t*0.9 + 5.0)) - 0.5) * 0.08;
    return g;
  }
  void main(){
    vec3 v = normalize(cameraPosition - vW);
    vec2 g = waves(vW.xz);
    vec3 n = normalize(vec3(g.x, 1.0, g.y));
    float fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
    vec3 r = reflect(-v, n);
    // reflected sky: horizon haze to a deeper blue above; dark by night
    vec3 skyDay = mix(uHaze, vec3(0.42, 0.58, 0.78), smoothstep(0.0, 0.35, r.y));
    vec3 skyNight = mix(uHaze * 0.9, vec3(0.01, 0.02, 0.05), smoothstep(0.0, 0.4, r.y));
    vec3 sky = mix(skyDay, skyNight, uNight);
    vec3 deep = mix(vec3(0.1, 0.22, 0.26), vec3(0.01, 0.02, 0.035), uNight);
    vec3 col = mix(deep, sky, fres);
    // glints of the sun by day and the moon by night
    vec3 l = normalize(mix(uSun, uMoon, uNight));
    col += pow(max(dot(r, l), 0.0), 380.0) * mix(vec3(3.0, 2.8, 2.4), vec3(1.2, 1.3, 1.6), uNight);
    // the city's lights trailing across the water at night
    float lane = floor(vW.x / 9.0);
    float strip = step(0.55, h21(vec2(lane, 3.0))) * smoothstep(0.5, 0.0, abs(fract(vW.x / 9.0) - 0.5) - 0.18);
    float shimmer = smoothstep(0.55, 0.9, noise(vec2(vW.x * 0.25, vW.z * 1.4 + uTime * 1.6)));
    float near = smoothstep(-260.0, -560.0, vW.z);
    vec3 warm = mix(vec3(1.0, 0.7, 0.4), vec3(0.75, 0.85, 1.0), h21(vec2(lane, 9.0)));
    col += warm * strip * shimmer * near * uNight * 1.3;
    // fog, as the scene's own
    float d = length(cameraPosition - vW);
    col = mix(col, uHaze, smoothstep(uFogNear, uFogFar, d) * 0.85);
    // a soft edge where the water meets the sand
    float shore = smoothstep(-205.0, -228.0, vW.z);
    gl_FragColor = vec4(col, uAppear * shore);
    #include <colorspace_fragment>
  }`;

export function Lagoon() {
  const ref = useRef<THREE.Mesh>(null);
  useOutside(ref);
  const { scene } = useThree();
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(4200, LAGOON.z0 - LAGOON.z1, 1, 1).rotateX(-Math.PI / 2);
    g.translate(0, LAGOON.y, (LAGOON.z0 + LAGOON.z1) / 2);
    return g;
  }, []);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 }, uNight: { value: 0 }, uAppear: { value: 0 }, uHaze: { value: new THREE.Color() },
          uSun: { value: SUN.clone() }, uMoon: { value: MOON.clone() }, uFogNear: { value: 180 }, uFogFar: { value: 900 },
        },
        vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: WATER_FRAG,
        transparent: true,
        depthWrite: true,
        fog: false,
      }),
    [],
  );
  useFrame(({ clock }) => {
    const u = mat.uniforms;
    const fog = scene.fog as THREE.Fog | null;
    u.uTime.value = clock.elapsedTime;
    u.uNight.value = theme.night;
    u.uAppear.value = appear();
    if (fog) {
      u.uHaze.value.copy(fog.color);
      u.uFogNear.value = fog.near;
      u.uFogFar.value = fog.far;
    }
  });
  return <mesh ref={ref} geometry={geo} material={mat} renderOrder={-1} />;
}

// ══ BIRDS ═════════════════════════════════════════════════════════════════════
/** A loose flock wheeling over the roof by day (they roost at night). */
export function Birds() {
  const ref = useRef<THREE.InstancedMesh>(null);
  useOutside(ref);
  const N = 26;
  const { geo, mat } = useMemo(() => {
    // a body and two swept wings; the wings flap in the vertex shader
    const g = new THREE.BufferGeometry();
    const p = [
      0, 0, 0.32, -0.42, 0, -0.05, 0, 0.02, -0.18,
      0, 0, 0.32, 0, 0.02, -0.18, 0.42, 0, -0.05,
      -0.42, 0, -0.05, -0.9, 0, -0.28, 0, 0.02, -0.18,
      0.42, 0, -0.05, 0, 0.02, -0.18, 0.9, 0, -0.28,
    ];
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    g.computeVertexNormals();
    const m = new THREE.MeshBasicMaterial({ color: "#2a2724", side: THREE.DoubleSide, transparent: true });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = { value: 0 };
      m.userData.shader = sh;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uTime;")
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
           float ph = float(gl_InstanceID) * 1.7;
           transformed.y += abs(position.x) * sin(uTime * 9.0 + ph) * 0.75;`,
        );
    };
    return { geo: g, mat: m };
  }, []);
  const birds = useMemo(() => {
    const r = seeded(77);
    return Array.from({ length: N }, () => ({ r: 18 + r() * 30, h: 34 + r() * 26, sp: 0.12 + r() * 0.1, ph: r() * 6.28, wob: r() * 6.28, s: 0.7 + r() * 0.5 }));
  }, []);
  const m = useMemo(() => new THREE.Matrix4(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  const e = useMemo(() => new THREE.Euler(), []);
  const pos = useMemo(() => new THREE.Vector3(), []);
  const scl = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ clock }) => {
    const im = ref.current;
    if (!im) return;
    const t = clock.elapsedTime;
    const day = 1 - smoothstep(0.35, 0.7, theme.night);
    const sh = mat.userData.shader as { uniforms: { uTime: { value: number } } } | undefined;
    if (sh) sh.uniforms.uTime.value = t;
    mat.opacity = day * appear();
    im.visible = day > 0.01 && !viewer.inside;
    birds.forEach((b, i) => {
      const a = b.ph + t * b.sp;
      pos.set(-14 + Math.cos(a) * b.r, b.h + Math.sin(t * 0.5 + b.wob) * 3, -12 + Math.sin(a) * b.r * 0.7);
      // face along the circle, banking into the turn
      q.setFromEuler(e.set(0, Math.atan2(-Math.sin(a), 0.7 * Math.cos(a)), -0.35));
      scl.setScalar(b.s);
      im.setMatrixAt(i, m.compose(pos, q, scl));
    });
    im.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={ref} args={[geo, mat, N]} frustumCulled={false} />;
}


/**
 * Draw a cluster of fixed props in one call per material: once mounted, every
 * plain mesh inside is merged (in this group's space) and the originals hidden.
 * Anything that moves is marked userData.live and left alone.
 */
export function MergeStatic({ children }: { children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    const g = ref.current;
    if (!g) return;
    g.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(g.matrixWorld).invert();
    const by = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const hidden: THREE.Object3D[] = [];
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || (m as THREE.SkinnedMesh).isSkinnedMesh || Array.isArray(m.material)) return;
      for (let p: THREE.Object3D | null = o; p && p !== g; p = p.parent) if (p.userData.live || (p as THREE.SkinnedMesh).isSkinnedMesh) return;
      // people (and anything else with a skeleton) live in their own subtree
      let skinned = false;
      o.traverseAncestors((a) => void (skinned ||= !!(a as THREE.Object3D).userData.person));
      if (skinned) return;
      const geo = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()) as THREE.BufferGeometry;
      geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
      if (!by.has(m.material)) by.set(m.material, []);
      by.get(m.material)!.push(geo);
      hidden.push(m);
    });
    const made: THREE.Mesh[] = [];
    by.forEach((list, mat) => {
      if (list.length < 2) return;
      // keep only the attributes every piece has
      const keys = Object.keys(list[0].attributes).filter((k) => list.every((l) => l.attributes[k]));
      list.forEach((l) => Object.keys(l.attributes).forEach((k) => !keys.includes(k) && l.deleteAttribute(k)));
      const merged = mergeGeometries(list, false);
      if (!merged) return;
      const mesh = new THREE.Mesh(merged, mat);
      g.add(mesh);
      made.push(mesh);
      list.forEach(() => undefined);
    });
    const mergedMats = new Set(made.map((m) => m.material));
    hidden.forEach((h) => {
      if (mergedMats.has((h as THREE.Mesh).material)) h.visible = false;
    });
    return () => {
      made.forEach((m) => {
        m.removeFromParent();
        m.geometry.dispose();
      });
      hidden.forEach((h) => (h.visible = true));
    };
  }, []);
  return <group ref={ref}>{children}</group>;
}

// ══ ROADSIDE ══════════════════════════════════════════════════════════════════
function signTexture(lines: [string, string][], bg: string) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.forEach(([text, color], i) => {
    ctx.fillStyle = color;
    ctx.font = i === 0 ? "bold 58px Inter, Arial, sans-serif" : "600 30px Inter, Arial, sans-serif";
    ctx.fillText(text, 256, i === 0 ? 50 : 102);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A big striped market umbrella (alternate panels in two colours). */
function umbrella(a: string, b: string) {
  const g = new THREE.ConeGeometry(1.55, 0.55, 12, 1, true).toNonIndexed();
  const ca = new THREE.Color(a), cb = new THREE.Color(b);
  const col: number[] = [];
  const n = g.attributes.position.count;
  for (let i = 0; i < n; i++) {
    const c = Math.floor(i / 6) % 2 ? ca : cb;
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * The pavement on the camera's side of the road: umbrella stalls, a POS and
 * recharge-card kiosk, and a suya spot whose grill glows by night.
 */
export function Roadside() {
  const group = useRef<THREE.Group>(null);
  useOutside(group);
  const glow = useMemo(radialTexture, []);
  const Z = 49.6;
  const parts = useMemo(() => {
    const r = seeded(909);
    const stalls = [
      { x: -47, a: "#e23b2e", b: "#f4efe4" },
      { x: -41.5, a: "#1f6fd1", b: "#f2c230" },
      { x: 21, a: "#2e9a4a", b: "#f4efe4" },
      { x: 37, a: "#f08a1c", b: "#1f6fd1" },
    ].map((s) => ({ ...s, y: 2.45 + r() * 0.15, rot: r() * 6 }));
    const goods: THREE.BufferGeometry[] = [];
    const tables: THREE.BufferGeometry[] = [];
    stalls.forEach((s) => {
      tables.push(box(1.6, 0.06, 0.8, s.x, 0.85, Z), box(0.05, 0.85, 0.05, s.x - 0.75, 0.42, Z - 0.35), box(0.05, 0.85, 0.05, s.x + 0.75, 0.42, Z - 0.35), box(0.05, 0.85, 0.05, s.x - 0.75, 0.42, Z + 0.35), box(0.05, 0.85, 0.05, s.x + 0.75, 0.42, Z + 0.35));
      tables.push(box(0.05, s.y, 0.05, s.x, s.y / 2, Z));
      for (let k = 0; k < 7; k++) goods.push(box(0.18 + r() * 0.16, 0.12 + r() * 0.2, 0.16 + r() * 0.14, s.x - 0.6 + k * 0.2, 0.95 + r() * 0.04, Z + (r() - 0.5) * 0.4));
    });
    // two cool boxes and a stack of crates by the stalls
    goods.push(box(0.7, 0.45, 0.45, -44.2, 0.23, Z + 0.6), box(0.7, 0.45, 0.45, 23.6, 0.23, Z + 0.5));
    for (let k = 0; k < 3; k++) goods.push(box(0.55, 0.32, 0.4, 34.6, 0.16 + k * 0.33, Z + 0.2));
    // goods get a spread of colours through a vertex colour each
    const gc: number[] = [];
    const palette = ["#d7263d", "#f4a259", "#1b998b", "#f1e9da", "#2e294e", "#f9c80e", "#e8e1d2", "#3a86ff"];
    goods.forEach((g, i) => {
      const c = new THREE.Color(palette[i % palette.length]);
      for (let v = 0; v < g.attributes.position.count; v++) gc.push(c.r, c.g, c.b);
    });
    const goodsGeo = merge(goods);
    goodsGeo.setAttribute("color", new THREE.Float32BufferAttribute(gc, 3));
    return { stalls, goodsGeo, tableGeo: merge(tables) };
  }, []);

  // the POS stand and the coffee truck: their names in their colours, drawn as plain signwriting
  const posSign = useMemo(() => signTexture([["Moniepoint", "#ffffff"], ["POS · Transfers · Withdrawals · Airtime", "#cfe0ff"]], "#0357ee"), []);
  const posBanner = useMemo(() => bannerTexture("Moniepoint", "#0357ee"), []);
  const cafeMark = useMemo(() => wordmarkTexture(true), []);
  const cafeLong = useMemo(() => wordmarkTexture(false), []);
  const galley = useMemo(galleyTexture, []);
  // the coffee truck itself: a real step van (CC-BY, see CREDITS.md), parked with its hatch open
  const truck = useGLTF(TRUCK_URL, DRACO).scene;
  const cafeMenu = useMemo(() => menuTexture(), []);
  const mats = useMemo(
    () => ({
      canopy: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }),
      metal: new THREE.MeshStandardMaterial({ color: "#3a3c40", metalness: 0.6, roughness: 0.5 }),
      goods: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }),
      blue: new THREE.MeshStandardMaterial({ color: "#0357ee", roughness: 0.55 }),
      navy: new THREE.MeshStandardMaterial({ color: "#0b2a6b", roughness: 0.6 }),
      red: new THREE.MeshPhysicalMaterial({ color: "#c8102e", roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.1 }),
      white: new THREE.MeshStandardMaterial({ color: "#efece6", roughness: 0.8 }),
      dark: new THREE.MeshStandardMaterial({ color: "#16181b", roughness: 0.7 }),
      screen: new THREE.MeshStandardMaterial({ color: "#0a1a2a", emissive: "#4fa3ff", emissiveIntensity: 0.8 }),
      glass: new THREE.MeshPhysicalMaterial({ color: "#22303a", metalness: 0.2, roughness: 0.05, envMapIntensity: 2 }),
      posSign: new THREE.MeshStandardMaterial({ map: posSign, emissive: "#ffffff", emissiveMap: posSign, emissiveIntensity: 0.15, side: THREE.DoubleSide }),
      posBanner: new THREE.MeshStandardMaterial({ map: posBanner, side: THREE.DoubleSide, roughness: 0.8 }),
      cafeSign: new THREE.MeshStandardMaterial({ map: cafeMark, transparent: true, roughness: 0.5, emissive: "#ffffff", emissiveMap: cafeMark, emissiveIntensity: 0.05, polygonOffset: true, polygonOffsetFactor: -2 }),
      cafeLong: new THREE.MeshStandardMaterial({ map: cafeLong, transparent: true, roughness: 0.5, emissive: "#ffffff", emissiveMap: cafeLong, emissiveIntensity: 0.05, polygonOffset: true, polygonOffsetFactor: -2 }),
      cafeMenu: new THREE.MeshStandardMaterial({ map: cafeMenu, emissive: "#ffffff", emissiveMap: cafeMenu, emissiveIntensity: 0.1 }),
      hatch: new THREE.MeshStandardMaterial({ map: galley, color: "#6a5040", emissive: "#ffffff", emissiveMap: galley, emissiveIntensity: 0.35, polygonOffset: true, polygonOffsetFactor: -2 }),
      bulb: new THREE.MeshBasicMaterial({ color: "#fff1cc", toneMapped: false }),
      halo: new THREE.SpriteMaterial({ map: glow, color: "#ffc47a", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      pool: new THREE.MeshBasicMaterial({ map: glow, color: "#ffb766", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      steam: new THREE.SpriteMaterial({ map: glow, color: "#f3efe8", transparent: true, opacity: 0.12, depthWrite: false }),
    }),
    [glow, posSign, posBanner, cafeMark, cafeLong, galley, cafeMenu],
  );
  const umbrellas = useMemo(() => [...parts.stalls.map((s) => umbrella(s.a, s.b)), umbrella("#0357ee", "#f4f6fb")], [parts]);
  const steam = useRef<(THREE.Sprite | null)[]>([]);
  const banner = useRef<THREE.Mesh>(null);
  const flat = useMemo(() => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), []);
  const PX = -33, TX = 29; // the POS stand, the coffee truck
  const truckModel = useMemo(() => {
    const m = truck.clone(true);
    m.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) mesh.castShadow = mesh.receiveShadow = true;
    });
    return m;
  }, [truck]);

  useFrame(({ clock }) => {
    const n = theme.night;
    const t = clock.elapsedTime;
    mats.posSign.emissiveIntensity = 0.15 + 1.1 * n;
    mats.cafeSign.emissiveIntensity = 0.05 + 0.35 * n;
    mats.cafeLong.emissiveIntensity = 0.05 + 0.35 * n;
    mats.cafeMenu.emissiveIntensity = 0.1 + 0.8 * n;
    mats.hatch.emissiveIntensity = 0.35 + 1.4 * n;
    mats.screen.emissiveIntensity = 0.6 + 0.8 * n;
    mats.halo.opacity = 0.75 * n;
    mats.pool.opacity = 0.5 * n;
    if (banner.current) banner.current.rotation.y = Math.sin(t * 1.3) * 0.12 + Math.sin(t * 3.1) * 0.04;
    steam.current.forEach((sp, i) => {
      if (!sp) return;
      const k = (t * 0.25 + i / 6) % 1;
      // from the roof vent over the galley
      sp.position.set(TX + 2.5 + Math.sin(t * 0.6 + i) * 0.18 + k * 0.5, 2.95 + k * 2.6, Z + 0.4);
      sp.scale.setScalar(0.35 + k * 1.8);
      sp.material.opacity = (1 - k) * 0.22;
    });
  });

  return (
    <group ref={group}>
      <MergeStatic>
      {parts.stalls.map((s, i) => (
        <mesh key={i} geometry={umbrellas[i]} material={mats.canopy} position={[s.x, s.y, Z]} rotation={[0, s.rot, 0]} />
      ))}
      <mesh geometry={parts.tableGeo} material={mats.metal} />
      <mesh geometry={parts.goodsGeo} material={mats.goods} />

      {/* a POS point: the agent's table under a branded umbrella, two terminals, a chair and a feather flag */}
      <group position={[PX, 0, Z]}>
        <mesh geometry={umbrellas[umbrellas.length - 1]} material={mats.canopy} position={[0, 2.5, 0]} />
        <mesh material={mats.metal} position={[0, 1.25, 0]}><boxGeometry args={[0.05, 2.5, 0.05]} /></mesh>
        <mesh material={mats.blue} position={[0, 0.44, -0.1]}><boxGeometry args={[1.3, 0.88, 0.62]} /></mesh>
        <mesh material={mats.white} position={[0, 0.9, -0.1]}><boxGeometry args={[1.36, 0.04, 0.68]} /></mesh>
        <mesh material={mats.posSign} position={[0, 0.48, -0.415]}><planeGeometry args={[1.2, 0.3]} /></mesh>
        <mesh material={mats.posSign} position={[0, 0.48, 0.215]} rotation={[0, Math.PI, 0]}><planeGeometry args={[1.2, 0.3]} /></mesh>
        {[-0.3, 0.25].map((x) => (
          <group key={x} position={[x, 0.94, -0.2]} rotation={[-0.5, 0, 0]}>
            <mesh material={mats.dark}><boxGeometry args={[0.1, 0.03, 0.2]} /></mesh>
            <mesh material={mats.screen} position={[0, 0.017, -0.03]}><boxGeometry args={[0.075, 0.004, 0.08]} /></mesh>
          </group>
        ))}
        {/* the agent's plastic chair */}
        <group position={[0.15, 0, 0.55]}>
          <mesh material={mats.white} position={[0, 0.45, 0]}><boxGeometry args={[0.46, 0.04, 0.44]} /></mesh>
          <mesh material={mats.white} position={[0, 0.72, 0.21]}><boxGeometry args={[0.46, 0.52, 0.04]} /></mesh>
          {[[-0.2, -0.19], [0.2, -0.19], [-0.2, 0.19], [0.2, 0.19]].map(([x, z]) => (
            <mesh key={`${x}${z}`} material={mats.white} position={[x, 0.22, z]}><boxGeometry args={[0.035, 0.45, 0.035]} /></mesh>
          ))}
        </group>
        {/* the agent, minding the terminals */}
        <group position={[0.15, 0, 0.62]} rotation={[0, Math.PI, 0]} userData={{ live: true, person: true }}>
          <Person avatar="female_adult_09" motion="f_sit_chair_idle_neutral_01" height={1.66} seat={0.3} />
        </group>
        {/* the feather flag, bending in the breeze */}
        <mesh material={mats.metal} position={[1.25, 1.55, 0.1]}><boxGeometry args={[0.04, 3.1, 0.04]} /></mesh>
        <mesh ref={banner} material={mats.posBanner} position={[1.25, 2.1, 0.1]} userData={{ live: true }}>
          <planeGeometry args={[0.7, 1.9]} />
        </mesh>
        <mesh material={mats.bulb} position={[0, 2.2, 0]}><sphereGeometry args={[0.05, 8, 6]} /></mesh>
        <sprite material={mats.halo} position={[0, 2.1, 0]} scale={2.6} />
        <mesh geometry={flat} material={mats.pool} position={[0, 0.06, -0.6]} scale={[5, 1, 3.5]} />
      </group>

      {/* the coffee truck parked up on the verge, cab to the west, its hatch open to the pavement */}
      <group position={[TX, 0, Z + 0.5]}>
        <primitive object={truckModel} />
        {/* the galley through the open hatch, lit from inside */}
        <mesh material={mats.hatch} position={[0.57, 1.66, 1.112]}><planeGeometry args={[1.78, 0.76]} /></mesh>
        {/* cups waiting on the counter */}
        {[-0.2, 0.05, 0.3, 1.0, 1.25].map((x) => (
          <mesh key={x} material={mats.white} position={[x, 1.1, 1.24]}><cylinderGeometry args={[0.045, 0.035, 0.14, 10]} /></mesh>
        ))}
        {/* its name, signwritten on the side the street sees and along the far side */}
        <mesh material={mats.cafeSign} position={[2.25, 1.72, 1.114]}><planeGeometry args={[1.3, 0.41]} /></mesh>
        <mesh material={mats.cafeLong} position={[0.6, 1.75, -1.114]} rotation={[0, Math.PI, 0]}><planeGeometry args={[3.6, 1.12]} /></mesh>
        {/* an A-board with the menu */}
        <group position={[-1.6, 0, 2.2]} rotation={[0, Math.PI - 0.3, 0]}>
          <mesh material={mats.cafeMenu} position={[0, 0.55, 0]} rotation={[-0.18, Math.PI, 0]}><planeGeometry args={[0.6, 0.95]} /></mesh>
          <mesh material={mats.dark} position={[0, 0.55, 0.09]} rotation={[0.18, 0, 0]}><boxGeometry args={[0.62, 0.97, 0.02]} /></mesh>
        </group>
        <sprite material={mats.halo} position={[0.57, 1.72, 1.2]} scale={[2.2, 1.0, 1]} />
        <mesh geometry={flat} material={mats.pool} position={[0.57, 0.06, 2.4]} scale={[6, 1, 4]} />
        {Array.from({ length: 6 }, (_, i) => (
          <sprite key={i} ref={(el) => void (steam.current[i] = el)} material={mats.steam.clone()} />
        ))}
      </group>
      </MergeStatic>
    </group>
  );
}

/** The Nescafé wordmark as signwriting on the truck's red side: white letters, no panel. */
function wordmarkTexture(tagline: boolean) {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 320;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, 1024, 320);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "800 172px Inter, Arial, sans-serif";
  ctx.fillText("NESCAFÉ", 512, tagline ? 128 : 160);
  if (tagline) {
    ctx.font = "600 52px Inter, Arial, sans-serif";
    ctx.globalAlpha = 0.9;
    ctx.fillText("Hot coffee · Iced · Frappé", 512, 262);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** What you see through the truck's open hatch: a warm-lit galley, shelves of cups, the coffee machine. */
function galleyTexture() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, "#f3c98e");
  g.addColorStop(0.55, "#b9763f");
  g.addColorStop(1, "#4a2a16");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 256);
  // two shelves of cups and tins
  for (const [y, n] of [[70, 14], [128, 11]] as const) {
    ctx.fillStyle = "#3b2414";
    ctx.fillRect(20, y, 300, 7);
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = i % 4 === 0 ? "#c8102e" : i % 3 === 0 ? "#2b1a10" : "#f4efe6";
      ctx.fillRect(28 + i * (280 / n), y - 26, 15, 26);
    }
  }
  // the coffee machine, in Nescafé red, with its steel group heads
  ctx.fillStyle = "#a90d26";
  ctx.fillRect(345, 60, 140, 120);
  ctx.fillStyle = "#d9dde2";
  ctx.fillRect(360, 120, 30, 16);
  ctx.fillRect(420, 120, 30, 16);
  ctx.fillStyle = "#fff6e0";
  ctx.fillRect(352, 70, 126, 26);
  // the counter top inside, and someone's shoulder working at it
  ctx.fillStyle = "#2a1a10";
  ctx.fillRect(0, 196, 512, 60);
  ctx.fillStyle = "#1c1410";
  ctx.beginPath();
  ctx.ellipse(250, 210, 70, 52, 0, Math.PI, 0);
  ctx.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A tall feather flag with a name running up it. */
function bannerTexture(name: string, color: string) {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 384;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 128, 384);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 344, 128, 40);
  ctx.save();
  ctx.translate(64, 180);
  ctx.rotate(-Math.PI / 2);
  ctx.font = "bold 44px Inter, Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(name, 0, 0);
  ctx.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The coffee truck's chalkboard. */
function menuTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 400;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#1c1d1f";
  ctx.fillRect(0, 0, 256, 400);
  ctx.fillStyle = "#f4efe6";
  ctx.textAlign = "center";
  ctx.font = "bold 38px Inter, Arial, sans-serif";
  ctx.fillText("TODAY", 128, 60);
  ctx.font = "600 24px Inter, Arial, sans-serif";
  ["Hot coffee", "Iced coffee", "Frappé", "Hot chocolate", "Cold milk"].forEach((l, i) => ctx.fillText(l, 128, 120 + i * 50));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
