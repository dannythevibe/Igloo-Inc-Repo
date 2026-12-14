import { useLayoutEffect, useRef } from "react";
import * as THREE from "three";

/** Many copies of one mesh in a single draw call. */
export function Repeat({
  count,
  at,
  geometry,
  material,
  rotX = 0,
  rotY = 0,
}: {
  count: number;
  at: (i: number) => [number, number, number];
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  rotX?: number;
  rotY?: number;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const o = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      o.position.set(...at(i));
      o.rotation.set(rotX, rotY, 0);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, [count, at, rotX, rotY]);
  return <instancedMesh ref={ref} args={[geometry, material, count]} />;
}
