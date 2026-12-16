import { useLayoutEffect, useMemo } from "react";
import { useLoader } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import * as THREE from "three";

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
  const tex = useTexture(`/assets/${dir}/${name}-ao.webp`);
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
      const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      if (!uv || uv.length !== g.attributes.position.count * 2) {
        console.warn(`baked AO: no matching UVs for "${id}"`);
        return;
      }
      g.setAttribute("uv1", new THREE.Float32BufferAttribute(uv, 2));
      mesh.geometry = g;
      mesh.userData.baked = id;
    });
  });
}
