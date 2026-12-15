import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { uploadsIdle, warm } from "./warm";

/**
 * Keeps a streamed-in part hidden until its shaders have compiled and its
 * textures have uploaded in the background, so it never freezes the page the
 * first time it's drawn.
 *
 * Put one inside every nested <Suspense>: whatever loads late (people, a
 * painting's image) mounts after the room around it was warmed, and would
 * otherwise compile on the frame it first comes into view.
 *
 * `light` skips re-checking the whole scene's shared materials (fine for a
 * small part such as one painting, and much cheaper when there are many).
 */
export function Warm({ children, light = false }: { children: ReactNode; light?: boolean }) {
  const { gl, camera, scene } = useThree();
  const group = useRef<THREE.Group>(null);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const g = group.current;
    if (!g) return;
    let live = true;
    // a frame later, so everything inside has built its materials
    const id = requestAnimationFrame(() => Promise.all([warm(gl, g, camera, scene, !light), uploadsIdle()]).then(() => live && setReady(true)));
    return () => {
      live = false;
      cancelAnimationFrame(id);
    };
  }, [gl, camera, scene, light]);
  return (
    <group ref={group} visible={ready}>
      {children}
    </group>
  );
}
