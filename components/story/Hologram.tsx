import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { presenterHand, SERVER } from "./timeline";
import { DAIS } from "./Command";

/**
 * Blue lightning crackling round the founder's hologram: short arcs that jump
 * along his outline, and now and then a bolt from the coin in his palm.
 *
 * Each bolt is a jagged line (midpoint displacement) drawn as a ribbon that
 * faces the camera, glowing white at its core and blue at its edges. The whole
 * set is one mesh in one preallocated buffer, rebuilt a few times a second
 * (which is what makes it crackle), so it costs a single draw call.
 */

const PZ = SERVER.presenterZ;
/** How far the hologram has materialised (0 → 1), set by the presenter video each frame. */
export const holo = { reveal: 0, /** when it began filling in (clock seconds), or -1 */ start: -1 };
const BOLTS = 7;
const LEVELS = 4; // 2^4 + 1 = 17 points per bolt
const PTS = (1 << LEVELS) + 1;
const BRANCH_PTS = 9;
const MAX_PTS = BOLTS * (PTS + BRANCH_PTS);
/** His outline, roughly: an oval round head and shoulders and down to the console. */
const OUTLINE = { cx: 0, cy: 1.38, rx: 0.33, ry: 0.6, z: 0.03 };

function rand(a: number, b: number) {
  return a + Math.random() * (b - a);
}

function onOutline(t: number, out: THREE.Vector3) {
  // narrow at the head, wider at the shoulders, like a person rather than an egg
  const s = Math.sin(t);
  const c = Math.cos(t);
  const shoulder = 1 + 0.25 * Math.max(0, -s) - 0.35 * Math.max(0, s) ** 3;
  return out.set(OUTLINE.cx + c * OUTLINE.rx * shoulder, DAIS.h + OUTLINE.cy + s * OUTLINE.ry, OUTLINE.z);
}

/** A jagged path from a to b: midpoint displacement, sideways in the plane he stands in. */
function bolt(a: THREE.Vector3, b: THREE.Vector3, rough: number, n: number, out: THREE.Vector3[]) {
  out.length = n;
  for (let i = 0; i < n; i++) out[i] = out[i] ?? new THREE.Vector3();
  out[0].copy(a);
  out[n - 1].copy(b);
  const len = a.distanceTo(b);
  const dir = new THREE.Vector3().subVectors(b, a).normalize();
  const side = new THREE.Vector3(-dir.y, dir.x, 0).normalize();
  let step = n - 1;
  let amp = len * rough;
  while (step > 1) {
    const half = step / 2;
    for (let i = half; i < n - 1; i += step) {
      out[i].lerpVectors(out[i - half], out[i + half], 0.5).addScaledVector(side, rand(-amp, amp));
      out[i].z += rand(-amp, amp) * 0.4;
    }
    step = half;
    amp *= 0.55;
  }
  return out;
}

export function HoloLightning({ visible }: { visible: boolean }) {
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(MAX_PTS * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(MAX_PTS * 2 * 2), 2).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("alpha", new THREE.BufferAttribute(new Float32Array(MAX_PTS * 2), 1).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(MAX_PTS * 6), 1).setUsage(THREE.DynamicDrawUsage));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.4, 0), 2);
    return g;
  }, []);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        vertexShader: /* glsl */ `
          attribute float alpha;
          varying vec2 vUv; varying float vA;
          void main() { vUv = uv; vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          varying vec2 vUv; varying float vA;
          void main() {
            float x = abs(vUv.y * 2.0 - 1.0);
            float core = pow(1.0 - x, 9.0);
            float glow = pow(1.0 - x, 2.2);
            vec3 col = vec3(0.25, 0.6, 1.6) * glow + vec3(1.6, 1.8, 2.2) * core;
            gl_FragColor = vec4(col * vA, 1.0);
          }`,
      }),
    [],
  );
  const scratch = useMemo(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), path: [] as THREE.Vector3[], branch: [] as THREE.Vector3[], view: new THREE.Vector3(), dir: new THREE.Vector3(), side: new THREE.Vector3() }), []);
  const next = useRef(0);
  const life = useRef(0);
  const ref = useRef<THREE.Mesh>(null);

  useFrame(({ clock, camera }) => {
    const mesh = ref.current;
    if (!mesh) return;
    // no lightning until he has fully materialised
    mesh.visible = visible && holo.reveal > 0.95;
    if (!mesh.visible) return;
    const t = clock.elapsedTime;
    // between rebuilds the current flash fades out
    if (t < next.current) {
      const al = geo.attributes.alpha as THREE.BufferAttribute;
      const arr = al.array as Float32Array;
      for (let i = 0; i < arr.length; i++) arr[i] *= 0.82;
      al.needsUpdate = true;
      return;
    }
    // a new crackle every 60–160 ms, with the occasional quiet spell
    next.current = t + rand(0.06, 0.16) + (Math.random() < 0.12 ? rand(0.2, 0.5) : 0);
    life.current = t;

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const al = geo.attributes.alpha as THREE.BufferAttribute;
    const idx = geo.index!;
    let v = 0;
    let ii = 0;
    // the camera, in this group's space (the group sits at the presenter's spot)
    scratch.view.copy(camera.position).sub(new THREE.Vector3(0, 0, PZ));

    const ribbon = (pts: THREE.Vector3[], width: number, bright: number) => {
      const start = v;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const q = pts[Math.min(i + 1, pts.length - 1)];
        const o = pts[Math.max(i - 1, 0)];
        scratch.dir.subVectors(q, o).normalize();
        scratch.side.subVectors(scratch.view, p).normalize().cross(scratch.dir).normalize();
        // thinner toward the tips
        const taper = Math.sin((i / (pts.length - 1)) * Math.PI) * 0.7 + 0.3;
        const w = width * taper;
        pos.setXYZ(v, p.x + scratch.side.x * w, p.y + scratch.side.y * w, p.z + scratch.side.z * w);
        pos.setXYZ(v + 1, p.x - scratch.side.x * w, p.y - scratch.side.y * w, p.z - scratch.side.z * w);
        uv.setXY(v, i / (pts.length - 1), 0);
        uv.setXY(v + 1, i / (pts.length - 1), 1);
        al.setX(v, bright * taper);
        al.setX(v + 1, bright * taper);
        if (i < pts.length - 1) {
          const a = v, b = v + 1, c = v + 2, d = v + 3;
          idx.setX(ii++, a); idx.setX(ii++, b); idx.setX(ii++, c);
          idx.setX(ii++, b); idx.setX(ii++, d); idx.setX(ii++, c);
        }
        v += 2;
      }
      return start;
    };

    for (let n = 0; n < BOLTS; n++) {
      if (Math.random() > 0.55) continue;
      const fromCoin = n === 0 && Math.random() < 0.45;
      if (fromCoin) {
        // from the coin in his palm out to a point on his outline nearby
        scratch.a.set(presenterHand.x, presenterHand.y, presenterHand.z - PZ);
        onOutline(rand(-1.4, 0.2), scratch.b);
      } else {
        // a short arc jumping along the outline
        const t0 = rand(0, Math.PI * 2);
        onOutline(t0, scratch.a);
        onOutline(t0 + rand(0.25, 0.75) * (Math.random() < 0.5 ? -1 : 1), scratch.b);
        scratch.a.x += rand(-0.03, 0.03);
        scratch.b.x += rand(-0.03, 0.03);
      }
      const path = bolt(scratch.a, scratch.b, fromCoin ? 0.22 : 0.3, PTS, scratch.path);
      ribbon(path, fromCoin ? 0.016 : 0.011, fromCoin ? 1.3 : rand(0.6, 1.1));
      // a fork off the middle, sometimes
      if (Math.random() < 0.5) {
        const from = path[Math.floor(rand(4, PTS - 4))];
        scratch.b.copy(from).add(new THREE.Vector3(rand(-0.15, 0.15), rand(-0.15, 0.15), 0));
        ribbon(bolt(from, scratch.b, 0.35, BRANCH_PTS, scratch.branch), 0.007, 0.6);
      }
    }
    geo.setDrawRange(0, ii);
    pos.needsUpdate = true;
    uv.needsUpdate = true;
    al.needsUpdate = true;
    idx.needsUpdate = true;
  });

  return <mesh ref={ref} geometry={geo} material={mat} frustumCulled={false} renderOrder={6} />;
}
