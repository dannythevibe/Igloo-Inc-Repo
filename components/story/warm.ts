import * as THREE from "three";

/**
 * Shader warm-up without freezes.
 *
 * Compiling a shader the first time something is drawn blocks the page (on
 * some laptops for half a second per material). Instead every part of the
 * scene is compiled in the background before it's ever shown:
 *  - with all of its hidden parts switched on, so nothing is missed;
 *  - into the same kind of target the frame is really drawn into (the
 *    post-processing buffer), because three builds a different shader for a
 *    buffer than for the screen, and warming the wrong one is wasted work.
 */
export const gpu = {
  /** The post-processing input buffer, when post-processing is on. */
  target: null as THREE.WebGLRenderTarget | null,
};

export function warm(gl: THREE.WebGLRenderer, root: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene, unify = true): Promise<unknown> {
  const hidden: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (!o.visible) {
      hidden.push(o);
      o.visible = true;
    }
  });
  // a hidden parent hides the root too
  const parents: THREE.Object3D[] = [];
  for (let p = root.parent; p; p = p.parent) if (!p.visible) (parents.push(p), (p.visible = true));
  queueTexturesOf(root);
  if (unify) unifyVariants(scene);
  const prev = gl.getRenderTarget();
  let done: Promise<unknown> = Promise.resolve();
  try {
    if (gpu.target) gl.setRenderTarget(gpu.target);
    done = gl.compileAsync(root, camera, root === scene ? null : scene);
  } catch {
    // compiling is only a head start; drawing will still work without it
  } finally {
    gl.setRenderTarget(prev);
    hidden.forEach((o) => (o.visible = false));
    parents.forEach((o) => (o.visible = false));
  }
  // once compiled, look up each new shader's uniforms ahead of time, one per frame
  // (three does this lazily on first draw, and on some GPUs it blocks for a while)
  return done.catch(() => {}).then(() => primeUniforms(gl, root));
}

function primeUniforms(gl: THREE.WebGLRenderer, root: THREE.Object3D): Promise<void> {
  const props = (gl as unknown as { properties: { get(m: THREE.Material): { currentProgram?: { getUniforms(): unknown } } } }).properties;
  const progs = new Set<{ getUniforms(): unknown }>();
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) {
      const p = props.get(mat).currentProgram;
      if (p) progs.add(p);
    }
  });
  const list = [...progs];
  return new Promise((resolve) => {
    const step = () => {
      const t0 = performance.now();
      while (list.length && performance.now() - t0 < 6) list.pop()!.getUniforms();
      if (list.length) requestAnimationFrame(step);
      else resolve();
    };
    step();
  });
}

/**
 * Texture uploads, a few per frame. drei uploads every texture of a room the
 * moment it loads, which for a gallery of paintings is one long freeze. Here
 * uploads queue up and go in small, time-boxed batches instead.
 */
const queue: THREE.Texture[] = [];
let upload: ((t: THREE.Texture) => void) | null = null;

let boundTo: THREE.WebGLRenderer | null = null;
export function queueUploads(gl: THREE.WebGLRenderer) {
  if (boundTo === gl) return;
  // a new renderer (first start, or a rebuild after the GPU reset): start a fresh queue
  boundTo = gl;
  queue.length = 0;
  upload = gl.initTexture.bind(gl);
  gl.initTexture = (t: THREE.Texture) => void queue.push(t);
}

/** Upload queued textures for up to `budgetMs`; call once per frame. */
export function drainUploads(budgetMs: number) {
  if (!upload) return;
  const t0 = performance.now();
  while (queue.length && performance.now() - t0 < budgetMs) upload(queue.shift()!);
}

/** Resolves once every queued texture is on the GPU. */
export function uploadsIdle(): Promise<void> {
  return new Promise((resolve) => {
    const check = () => (queue.length === 0 ? resolve() : window.setTimeout(check, 50));
    check();
  });
}

/**
 * Queue every texture a part of the scene uses (model textures, canvases and
 * all), so none of them is uploaded in the middle of a frame when first seen.
 */
const queued = new WeakSet<THREE.Texture>();
export function queueTexturesOf(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) {
      for (const v of Object.values(mat)) {
        if (v && (v as THREE.Texture).isTexture && !queued.has(v as THREE.Texture) && !(v as THREE.Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture) {
          queued.add(v as THREE.Texture);
          queue.push(v as THREE.Texture);
        }
      }
      const u = (mat as THREE.ShaderMaterial).uniforms;
      if (u) for (const k in u) {
        const v = u[k]?.value;
        if (v && v.isTexture && !queued.has(v) && !v.isRenderTargetTexture) {
          queued.add(v);
          queue.push(v);
        }
      }
    }
  });
}

/**
 * One shader per material. three builds a shader variant per (material, does
 * the mesh receive shadows, is it instanced…), and a material shared by meshes
 * that disagree flips between variants on every draw, every frame. So:
 * meshes sharing a material all receive shadows, and instanced meshes get their
 * own copy of a material that plain meshes also use (kept in step each frame).
 */
const instCopy = new WeakMap<THREE.Material, THREE.Material>();
export function unifyVariants(scene: THREE.Object3D) {
  const users = new Map<THREE.Material, THREE.Mesh[]>();
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material) || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return;
    const list = users.get(mesh.material) ?? [];
    list.push(mesh);
    users.set(mesh.material, list);
  });
  for (const [mat, list] of users) {
    if (list.length < 2) continue;
    if (list.some((m) => m.receiveShadow) && list.some((m) => !m.receiveShadow)) list.forEach((m) => (m.receiveShadow = true));
    const inst = list.filter((m) => (m as THREE.InstancedMesh).isInstancedMesh);
    if (inst.length && inst.length < list.length) {
      let copy = instCopy.get(mat);
      if (!copy) {
        copy = mat.clone();
        instCopy.set(mat, copy);
      }
      const c = copy;
      for (const m of inst) {
        m.material = c;
        const prev = m.onBeforeRender;
        // follow any colour/opacity changes made to the original
        m.onBeforeRender = function (...a) {
          const src = mat as THREE.MeshStandardMaterial;
          const dst = c as THREE.MeshStandardMaterial;
          if (src.color && dst.color) dst.color.copy(src.color);
          if (src.emissive && dst.emissive) {
            dst.emissive.copy(src.emissive);
            dst.emissiveIntensity = src.emissiveIntensity;
          }
          dst.opacity = src.opacity;
          dst.visible = src.visible;
          prev.apply(this, a);
        };
      }
    }
  }
}

/**
 * Catch anything that arrived since the last look (a model that streamed into a
 * room after the room itself was ready, say): keep it off-screen on a spare
 * layer while its shaders compile and its textures upload, then let it show.
 */
const PARKED = 31;
let busy = false;
export function warmNew(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
  if (busy) return;
  const props = (gl as unknown as { properties: { get(m: THREE.Material): { currentProgram?: unknown } } }).properties;
  const fresh: THREE.Object3D[] = [];
  // only what would be drawn right now: hidden parts (a room still waiting on its own
  // warm-up, say) are compiled by whoever shows them
  scene.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.material || o.layers.mask !== 1) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    if (mats.some((x) => !props.get(x).currentProgram)) fresh.push(o);
  });
  if (!fresh.length) return;
  busy = true;
  fresh.forEach((o) => o.layers.set(PARKED));
  // compile just the newcomers (each with the scene's lights), not the whole scene again
  Promise.all([...fresh.map((o) => warm(gl, o, camera, scene, false)), uploadsIdle()]).then(() => {
    fresh.forEach((o) => o.layers.set(0));
    busy = false;
  });
}
