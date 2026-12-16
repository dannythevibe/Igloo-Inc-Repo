import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { viewer } from "./store";
import { theme } from "./theme";

/**
 * A reflection probe for an interior: the room photographs itself once (one
 * cube face per frame, so nothing stalls), and glossy materials reflect that
 * capture, box-projected onto the room's walls so reflections sit where the
 * things they reflect actually are. One texture lookup at runtime, any device.
 *
 * Materials are given the probe from the start (so they compile once); the
 * capture fills it in when the visitor first walks in, and again if the day
 * turns to night while they're inside.
 */
export type ProbeHandle = {
  texture: THREE.Texture;
  /** Materials using it and the strength each should reach once the room has been captured. */
  users: [THREE.MeshStandardMaterial, number][];
  ready: { value: number };
  /** Patch a standard/physical material to reflect this probe. */
  use: <T extends THREE.MeshStandardMaterial>(m: T, intensity?: number) => T;
};

/** Probe textures → their render targets (so the capture can draw into them). */
const targets = new WeakMap<THREE.Texture, THREE.WebGLCubeRenderTarget>();

const BOX_GLSL = /* glsl */ `
  #ifdef ENVMAP_TYPE_CUBE_UV
    // box projection: find where the reflected ray leaves the room, then look that point up from the probe
    {
      vec3 dirW = reflectVec;
      vec3 rmax = (uProbeMax - vProbeW) / dirW;
      vec3 rmin = (uProbeMin - vProbeW) / dirW;
      vec3 rfar = max(rmax, rmin);
      float t = min(min(rfar.x, rfar.y), rfar.z);
      reflectVec = vProbeW + dirW * t - uProbePos;
    }
  #endif
`;

export function useProbe(center: THREE.Vector3Tuple, min: THREE.Vector3Tuple, max: THREE.Vector3Tuple, size = 128): ProbeHandle {
  const rt = useMemo(() => {
    const t = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false });
    t.texture.name = "probe";
    targets.set(t.texture, t);
    return t;
  }, [size]);
  const uniforms = useMemo(
    () => ({
      uProbePos: { value: new THREE.Vector3(...center) },
      uProbeMin: { value: new THREE.Vector3(...min) },
      uProbeMax: { value: new THREE.Vector3(...max) },
    }),
    [center, min, max],
  );
  const users = useMemo<[THREE.MeshStandardMaterial, number][]>(() => [], []);
  const ready = useMemo(() => ({ value: 0 }), []);
  return useMemo(
    () => ({
      texture: rt.texture,
      users,
      ready,
      use: (m, intensity = 1) => {
        m.envMap = rt.texture;
        // nothing to reflect until the room has been photographed: off until then, faded in after
        m.envMapIntensity = 0;
        users.push([m, intensity]);
        const prev = m.onBeforeCompile;
        m.onBeforeCompile = (sh, r) => {
          prev?.call(m, sh, r);
          Object.assign(sh.uniforms, uniforms);
          sh.vertexShader = sh.vertexShader
            .replace("#include <common>", "#include <common>\nvarying vec3 vProbeW;")
            .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvProbeW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
          const chunk = THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
            "reflectVec = inverseTransformDirection( reflectVec, viewMatrix );",
            "reflectVec = inverseTransformDirection( reflectVec, viewMatrix );\n" + BOX_GLSL,
          );
          sh.fragmentShader = sh.fragmentShader
            .replace("#include <common>", "#include <common>\nvarying vec3 vProbeW;\nuniform vec3 uProbePos;\nuniform vec3 uProbeMin;\nuniform vec3 uProbeMax;")
            .replace("#include <envmap_physical_pars_fragment>", chunk);
        };
        const key = m.customProgramCacheKey.call(m);
        m.customProgramCacheKey = () => `${key}|probe`;
        m.needsUpdate = true;
        return m;
      },
    }),
    [rt, uniforms, users, ready],
  );
}

/**
 * Renders the probe's capture: once the visitor is inside (so the room is lit
 * as they'll see it), one face per frame. `hide` objects (people, the visitor's
 * own UI meshes) are left out of the photo.
 */
export function ProbeCapture({ probe, center, when }: { probe: ProbeHandle; center: THREE.Vector3Tuple; when: () => boolean }) {
  const { gl, scene } = useThree();
  const cams = useMemo(() => {
    // the six faces, as THREE.CubeCamera orients them
    const dirs: [THREE.Vector3Tuple, THREE.Vector3Tuple][] = [
      [[1, 0, 0], [0, -1, 0]], [[-1, 0, 0], [0, -1, 0]], [[0, 1, 0], [0, 0, 1]],
      [[0, -1, 0], [0, 0, -1]], [[0, 0, 1], [0, -1, 0]], [[0, 0, -1], [0, -1, 0]],
    ];
    return dirs.map(([d, up]) => {
      const c = new THREE.PerspectiveCamera(90, 1, 0.1, 400);
      c.position.set(...center);
      c.up.set(...up);
      c.lookAt(c.position.x + d[0], c.position.y + d[1], c.position.z + d[2]);
      c.updateMatrixWorld();
      return c;
    });
  }, [center]);
  const face = useRef(-1);
  const takenAt = useRef(-1);
  useEffect(() => {
    face.current = -1;
  }, [probe]);

  useFrame((_, dt) => {
    // fade the reflections in once there's a capture to show
    if (takenAt.current >= 0 && face.current < 0 && probe.ready.value < 1) {
      probe.ready.value = Math.min(1, probe.ready.value + dt * 2.5);
      probe.users.forEach(([m, k]) => (m.envMapIntensity = k * probe.ready.value));
    }
    const target = targets.get(probe.texture);
    if (!target) return;
    const night = theme.night > 0.5 ? 1 : 0;
    // start a capture: the first time we're inside, or when day/night flips while inside
    if (face.current < 0) {
      if (!when() || takenAt.current === night) return;
      takenAt.current = night;
      face.current = 0;
    }
    const prev = gl.getRenderTarget();
    const xr = gl.xr.enabled;
    gl.xr.enabled = false;
    const toneMapping = gl.toneMapping;
    gl.toneMapping = THREE.NoToneMapping;
    gl.setRenderTarget(target, face.current);
    gl.render(scene, cams[face.current]);
    gl.setRenderTarget(prev);
    gl.toneMapping = toneMapping;
    gl.xr.enabled = xr;
    face.current++;
    if (face.current >= 6) {
      face.current = -1;
      probe.texture.needsPMREMUpdate = true;
    }
  });
  return null;
}

export const insideLobby = () => viewer.inside && !viewer.upstairs;
