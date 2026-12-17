import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { story, viewer } from "./store";
import { warm } from "./warm";

/**
 * A room that exists only around the part of the story it belongs to: it loads a
 * little before the visitor reaches it (`from`, in scroll units) and is cleared
 * from memory once they're well past it (`to`), its textures, models and buffers
 * handed back to the GPU. Scrolling back brings it back (from the browser's cache).
 *
 * The whole story at once is more than a phone will hold (iOS Safari closes the
 * page, which leaves it blank); a few rooms at a time is not.
 */
const LINGER = 2.5; // seconds outside the window before a room is cleared (no thrash at the edges)
const MARGIN = 0.6; // scroll units of slack either side, once it's loaded

type Disposable = { dispose: () => void };

/** Everything under `root` that holds GPU memory: geometries, materials and their textures. */
function collect(root: THREE.Object3D, into: Set<Disposable>) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) into.add(mesh.geometry);
    const mats = mesh.material ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : [];
    for (const m of mats) {
      into.add(m);
      for (const v of Object.values(m)) if (v && (v as THREE.Texture).isTexture && !(v as THREE.Texture).isRenderTargetTexture) into.add(v as THREE.Texture);
      const u = (m as THREE.ShaderMaterial).uniforms;
      if (u) for (const k in u) {
        const v = u[k]?.value as THREE.Texture | undefined;
        if (v && v.isTexture && !v.isRenderTargetTexture) into.add(v);
      }
    }
  });
}

export function During({ from = -Infinity, to = Infinity, children }: { from?: number; to?: number; children: ReactNode }) {
  const inside = (t: number, slack: number) => t >= from - slack && t <= to + slack;
  const [on, setOn] = useState(() => inside(story.t, 0));
  const group = useRef<THREE.Group>(null);
  const away = useRef(0);
  const held = useRef(new Set<Disposable>());

  // shaders: a room loaded ahead of time is still hidden (it isn't its turn yet), and the
  // site only compiles what's on screen; so compile it here, in the background, once what
  // has loaded has settled (and again if more streams in), so it's ready the moment it shows
  const prep = useRef({ count: -1, since: 0, done: -1, busy: false });
  useFrame(({ gl, scene, camera, clock }) => {
    const g = group.current;
    const p = prep.current;
    if (!on || !g || p.busy) return;
    let n = 0;
    g.traverse((o) => void ((o as THREE.Mesh).isMesh && n++));
    if (n !== p.count) {
      p.count = n;
      p.since = clock.elapsedTime;
      return;
    }
    if (n === 0 || n === p.done || clock.elapsedTime - p.since < 0.8) return;
    p.busy = true;
    warm(gl, g, camera, scene, false).finally(() => {
      p.done = n;
      p.busy = false;
    });
  });

  useFrame((_, dt) => {
    const t = story.t;
    if (!on) {
      if (inside(t, 0)) {
        away.current = 0;
        setOn(true);
        viewer.shadowDirty = true;
      }
      return;
    }
    away.current = inside(t, MARGIN) ? 0 : away.current + dt;
    if (away.current > LINGER && group.current) {
      collect(group.current, held.current);
      setOn(false);
    }
  });

  // once it has left the scene, give its memory back (anything still in use elsewhere is
  // simply uploaded again by three the next time it's drawn)
  useEffect(() => {
    if (on) return;
    held.current.forEach((r) => r.dispose());
    held.current.clear();
    viewer.shadowDirty = true;
    // (its shaders are compiled again if it comes back)
    prep.current = { count: -1, since: 0, done: -1, busy: false };
  }, [on]);

  // (its own loading boundary: a room still loading must never blank the rest of the scene)
  return on ? (
    <group ref={group}>
      <Suspense fallback={null}>{children}</Suspense>
    </group>
  ) : null;
}
