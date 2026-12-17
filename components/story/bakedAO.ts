import { useLayoutEffect, useMemo } from "react";
import { useLoader } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import * as THREE from "three";
import { LEAN } from "./quality";

/**
 * Ambient occlusion baked in Blender (Cycles) for a whole room, the way it's
 * done in games: the site hands Blender the room's exact triangles
 * (dumpRoom), tools/blender/room_ao.py bakes occlusion from every surface in
 * the room into one atlas, and writes atlas UVs for each surface that
 * receives it, in the site's own vertex order. useRoomAO puts those UVs back
 * on the meshes (as uv1) and the atlas on their materials (as aoMap).
 *
 * Receivers are tagged in JSX with `userData={{ bake: "<id>" }}`. Everything
 * else that's solid and visible occludes; `userData={{ noOcclude: true }}`
 * leaves something out (glass you can see the sky through, glows).
 */

type Dump = { receivers: { id: string; pos: number[] }[]; occluders: number[] };

const round = (v: number) => Math.round(v * 1e4) / 1e4;

function worldTriangles(mesh: THREE.Mesh, out: number[], matrix = mesh.matrixWorld) {
  const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(matrix);
    out.push(round(v.x), round(v.y), round(v.z));
  }
}

const occludes = (o: THREE.Mesh) => {
  const m = (Array.isArray(o.material) ? o.material[0] : o.material) as THREE.Material & { opacity?: number };
  if (o.userData.noOcclude || (o as unknown as THREE.SkinnedMesh).isSkinnedMesh) return false;
  if (m.blending === THREE.AdditiveBlending || (m.transparent && (m.opacity ?? 1) < 0.6)) return false;
  return true;
};

/** The room's triangles, in world space: receivers by id (in their own vertex order), occluders as one soup. */
export function dumpRoom(root: THREE.Object3D): Dump {
  root.updateMatrixWorld(true);
  const receivers: Dump["receivers"] = [];
  const occluders: number[] = [];
  const m = new THREE.Matrix4();
  const w = new THREE.Matrix4();
  root.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry?.attributes.position) return;
    if (mesh.userData.bake) {
      const pos: number[] = [];
      worldTriangles(mesh, pos);
      receivers.push({ id: mesh.userData.bake, pos });
      return;
    }
    if (!occludes(mesh)) return;
    const inst = mesh as THREE.InstancedMesh;
    if (inst.isInstancedMesh) {
      for (let i = 0; i < inst.count; i++) {
        inst.getMatrixAt(i, m);
        worldTriangles(mesh, occluders, w.multiplyMatrices(mesh.matrixWorld, m));
      }
    } else worldTriangles(mesh, occluders);
  });
  return { receivers, occluders };
}

/** Load a room's bake: `/assets/<dir>/<name>-ao.webp` and `-ao.json`. */
export function useRoomAO(dir: string, name: string) {
  const txt = useLoader(THREE.FileLoader, `/assets/${dir}/${name}-ao.json`) as string;
  // (phones get a half-size copy: a quarter of the memory)
  const tex = useTexture(`/assets/${dir}/${name}-ao${LEAN ? "-1k" : ""}.webp`);
  return useMemo(() => {
    tex.channel = 1; // read through the second UV set (uv1)
    tex.colorSpace = THREE.NoColorSpace;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return { uv: JSON.parse(txt) as Record<string, number[]>, tex };
  }, [txt, tex]);
}

/**
 * Give every tagged mesh under `root` its baked UVs (each mesh gets its own
 * non-indexed copy of its geometry, so shared geometries stay untouched).
 */
export function useApplyRoomAO(root: React.RefObject<THREE.Object3D | null>, ao: { uv: Record<string, number[]> }) {
  useLayoutEffect(() => {
    root.current?.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const id = mesh.userData?.bake as string | undefined;
      if (!mesh.isMesh || !id || mesh.userData.baked === id) return;
      const uv = ao.uv[id];
      // another bake's surface (a room can hold more than one)
      if (!uv) return;
      const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      if (uv.length !== g.attributes.position.count * 2) {
        console.warn(`baked AO: no matching UVs for "${id}"`);
        return;
      }
      g.setAttribute("uv1", new THREE.Float32BufferAttribute(mesh.userData.bakeFlip ? flipCorners(uv.slice(), 2) : uv, 2));
      mesh.geometry = g;
      mesh.userData.baked = id;
    });
  });
}

// ══ baked light (lightmaps) ═══════════════════════════════════════════════════
/**
 * Full lighting baked in Blender (Cycles: every light in the room, bounced, with
 * the soft shadows under every door and frame), for interiors that are lit only
 * by their own fittings (no windows, so day and night look the same).
 *
 * dumpRoomLight hands Blender the room: receivers (by `userData.bake` id) and
 * occluders with the colour light bounces off them in, and the light fittings
 * themselves: any mesh tagged `userData.emit = <strength>` glows in its own
 * colour. tools/blender/room_light.py bakes the light arriving at every receiver
 * into one atlas; useRoomLight loads it and lightmapped() puts it on a material.
 */
export type LightDump = {
  receivers: { id: string; albedo: number[]; pos: number[] }[];
  occluders: { albedo: number[]; pos: number[] }[];
  emitters: { color: number[]; power: number; pos: number[] }[];
};

/** The colour light leaves a surface in (linear): its own colour, darkened by its texture (or `userData.albedo`). */
function albedoOf(mesh: THREE.Mesh) {
  if (mesh.userData.albedo) return mesh.userData.albedo as number[];
  const m = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
  const c = m.color ? m.color.clone() : new THREE.Color(0.5, 0.5, 0.5);
  if (m.map) c.multiplyScalar(0.45);
  // metals hardly scatter diffusely
  if (m.metalness) c.multiplyScalar(1 - 0.7 * m.metalness);
  return [c.r, c.g, c.b].map((v) => round(Math.min(0.9, v)));
}

function emitColour(mesh: THREE.Mesh) {
  if (mesh.userData.emitColor) return mesh.userData.emitColor as number[];
  const m = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
  const c = (m.emissive && m.emissive.getHex() ? m.emissive : m.color).clone();
  const k = Math.max(c.r, c.g, c.b) || 1;
  return [c.r / k, c.g / k, c.b / k].map(round);
}

/**
 * `keep` picks this bake's receivers when a room holds more than one bake (the rest occlude).
 * `userData.bakeFlip`: a surface seen from behind (a cave's inside): its faces are turned round
 * for Blender, which lights the front of a face; flipCorners() turns its UVs back.
 */
export function dumpRoomLight(root: THREE.Object3D, keep: (id: string) => boolean = () => true): LightDump {
  root.updateMatrixWorld(true);
  const out: LightDump = { receivers: [], occluders: [], emitters: [] };
  const byAlbedo = new Map<string, number[]>();
  const m = new THREE.Matrix4();
  const w = new THREE.Matrix4();
  root.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry?.attributes.position) return;
    const tris = (into: number[]) => {
      const inst = mesh as THREE.InstancedMesh;
      if (inst.isInstancedMesh)
        for (let i = 0; i < inst.count; i++) {
          inst.getMatrixAt(i, m);
          worldTriangles(mesh, into, w.multiplyMatrices(mesh.matrixWorld, m));
        }
      else worldTriangles(mesh, into);
    };
    if (mesh.userData.emit) {
      const pos: number[] = [];
      tris(pos);
      out.emitters.push({ color: emitColour(mesh), power: mesh.userData.emit as number, pos });
      return;
    }
    if (mesh.userData.bake && keep(mesh.userData.bake)) {
      const pos: number[] = [];
      worldTriangles(mesh, pos);
      if (mesh.userData.bakeFlip) flipCorners(pos, 3);
      out.receivers.push({ id: mesh.userData.bake, albedo: albedoOf(mesh), pos });
      return;
    }
    if (!occludes(mesh)) return;
    const a = albedoOf(mesh);
    const key = a.join(",");
    if (!byAlbedo.has(key)) byAlbedo.set(key, []);
    tris(byAlbedo.get(key)!);
  });
  byAlbedo.forEach((pos, key) => out.occluders.push({ albedo: key.split(",").map(Number), pos }));
  return out;
}

/** Swap the 2nd and 3rd corner of every triangle (positions: n = 3, UVs: n = 2), in place. */
export function flipCorners(a: number[] | Float32Array, n: number) {
  for (let t = 0; t + 3 * n <= a.length; t += 3 * n)
    for (let k = 0; k < n; k++) {
      const v = a[t + n + k];
      a[t + n + k] = a[t + 2 * n + k];
      a[t + 2 * n + k] = v;
    }
  return a;
}

export type RoomLight = { uv: Record<string, number[]>; tex: THREE.Texture; scale: number };

/** Load a room's light bake: `/assets/<dir>/<name>-light.webp` and `-light.json` ({ scale, uv }). */
export function useRoomLight(dir: string, name: string): RoomLight {
  const txt = useLoader(THREE.FileLoader, `/assets/${dir}/${name}-light.json`) as string;
  // (phones get a half-size copy: a quarter of the memory)
  const tex = useTexture(`/assets/${dir}/${name}-light${LEAN ? "-1k" : ""}.webp`);
  return useMemo(() => {
    tex.channel = 1;
    // stored as the square root of the light (more precision in the shadows): decoded in lightmapped()
    tex.colorSpace = THREE.NoColorSpace;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    const j = JSON.parse(txt) as { scale: number; uv: Record<string, number[]> };
    return { uv: j.uv, tex, scale: j.scale };
  }, [txt, tex]);
}

/**
 * Light a material by the bake alone: the scene's own lights (which follow the
 * visitor about) and its sky fill are switched off for it, so what's on screen
 * is the light Blender traced. Reflections (a probe) still add on top.
 */
export function lightmapped<T extends THREE.MeshStandardMaterial>(mat: T, light: RoomLight | null, exposure = 1, direct = 0): T {
  if (!light) return mat;
  mat.lightMap = light.tex;
  // the bake gives the light leaving a white surface; three divides by pi for diffuse surfaces
  mat.lightMapIntensity = light.scale * Math.PI * exposure;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <lights_fragment_maps>",
        // nothing but the baked light reaches the surface diffusely (the texel holds its square root)
        "irradiance = vec3( 0.0 );\n#ifdef USE_LIGHTMAP\n{ vec3 lmT = texture2D( lightMap, vLightMapUv ).rgb; irradiance += lmT * lmT * lightMapIntensity; }\n#endif\n#undef USE_LIGHTMAP\n#include <lights_fragment_maps>\n#define USE_LIGHTMAP\n#if defined( RE_IndirectSpecular )\niblIrradiance = vec3( 0.0 );\n#endif",
      )
      // (`direct` keeps a share of the scene's own lights: on a surface whose fine relief is in
      // its normal map, as rock is, the bake alone would leave the relief flat)
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>\nreflectedLight.directDiffuse *= ${direct.toFixed(3)};\nreflectedLight.directSpecular *= ${direct.toFixed(3)};`);
  };
  const key = mat.customProgramCacheKey.call(mat);
  mat.customProgramCacheKey = () => `${key}|baked${direct}`;
  mat.needsUpdate = true;
  return mat;
}
