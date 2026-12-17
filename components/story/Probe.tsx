import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { LEAN } from "./quality";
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
  /** The sky/ground fill the probe's materials are lit by (kept in step with the scene's environment). */
  ambient: { uAmbSky: { value: THREE.Color }; uAmbGround: { value: THREE.Color } };
  /** Where the capture was taken and the box it's projected onto (world space): move these with a room that moves, like a lift car. */
  box: { uProbePos: { value: THREE.Vector3 }; uProbeMin: { value: THREE.Vector3 }; uProbeMax: { value: THREE.Vector3 } };
  /**
   * Patch a standard/physical material to reflect this probe. `fill` scales the
   * soft light it takes from the room (a room is darker overhead than the open
   * sky the rest of the scene is lit by).
   */
  use: <T extends THREE.MeshStandardMaterial>(m: T, intensity?: number, fill?: number) => T;
};

/** The environment's sky and ground, roughly, as diffuse light (linear). */
const SKY = new THREE.Color(0.78, 0.8, 0.84);
const GROUND = new THREE.Color(0.42, 0.37, 0.31);

/** Probe textures → their render targets (so the capture can draw into them). */
const targets = new WeakMap<THREE.Texture, THREE.WebGLCubeRenderTarget>();

const BOX_GLSL = /* glsl */ `
    // box projection: find where the reflected ray leaves the room, then look that point up from the probe
    {
      vec3 dirW = reflectVec;
      vec3 rmax = (uProbeMax - vProbeW) / dirW;
      vec3 rmin = (uProbeMin - vProbeW) / dirW;
      vec3 rfar = max(rmax, rmin);
      float t = min(min(rfar.x, rfar.y), rfar.z);
      reflectVec = vProbeW + dirW * t - uProbePos;
    }
`;

/** Where three (0.187) turns the reflected ray into world space, and where it returns the diffuse light. */
const RADIANCE_HOOK = "reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );";
const IRRADIANCE_HOOK = "return PI * envMapColor.rgb * envMapIntensity;";

/** The physical env-map chunk with the box projection and a per-material fill strength patched in. */
function probeChunk() {
  const src = THREE.ShaderChunk.envmap_physical_pars_fragment;
  if (!src.includes(RADIANCE_HOOK) || !src.includes(IRRADIANCE_HOOK))
    console.warn("Probe: three's envmap_physical_pars_fragment changed; reflections won't be box-projected");
  // only the first occurrence of each: getIBLIrradiance and getIBLRadiance (not the retro/anisotropic variants)
  // diffuse light comes from the same open sky the walls and everything else are lit by (as a
  // sky/ground hemisphere), not from the room photo: the photo is lit by whichever lights were
  // nearest the visitor when it was taken, so its brightness would depend on timing
  return src
    .replace(RADIANCE_HOOK, RADIANCE_HOOK + "\n" + BOX_GLSL)
    .replace(IRRADIANCE_HOOK, "return PI * mix(uAmbGround, uAmbSky, worldNormal.y * 0.5 + 0.5) * uProbeFill;");
}

export function useProbe(center: THREE.Vector3Tuple, min: THREE.Vector3Tuple, max: THREE.Vector3Tuple, size = 128): ProbeHandle {
  // phones: a smaller capture (a quarter of the memory; reflections are soft anyway)
  if (LEAN) size = Math.min(size, 128);
  const rt = useMemo(() => {
    const t = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false });
    t.texture.name = "probe";
    targets.set(t.texture, t);
    return t;
  }, [size]);
  // a room that's cleared from memory takes its capture with it (see Stream.tsx)
  useEffect(() => () => rt.dispose(), [rt]);
  const uniforms = useMemo(
    () => ({
      uProbePos: { value: new THREE.Vector3(...center) },
      uProbeMin: { value: new THREE.Vector3(...min) },
      uProbeMax: { value: new THREE.Vector3(...max) },
      uAmbSky: { value: new THREE.Color() },
      uAmbGround: { value: new THREE.Color() },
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
      ambient: uniforms,
      box: uniforms,
      use: (m, intensity = 1, fill = 1) => {
        m.envMap = rt.texture;
        // nothing to reflect until the room has been photographed: off until then, faded in after
        m.envMapIntensity = 0;
        users.push([m, intensity]);
        const prev = m.onBeforeCompile;
        m.onBeforeCompile = (sh, r) => {
          prev?.call(m, sh, r);
          Object.assign(sh.uniforms, uniforms, { uProbeFill: { value: fill } });
          sh.vertexShader = sh.vertexShader
            .replace("#include <common>", "#include <common>\nvarying vec3 vProbeW;")
            .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvProbeW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
          const chunk = probeChunk();
          sh.fragmentShader = sh.fragmentShader
            .replace("#include <common>", "#include <common>\nvarying vec3 vProbeW;\nuniform vec3 uProbePos;\nuniform vec3 uProbeMin;\nuniform vec3 uProbeMax;\nuniform float uProbeFill;\nuniform vec3 uAmbSky;\nuniform vec3 uAmbGround;")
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
export function ProbeCapture({ probe, center, when }: { probe: ProbeHandle; center: THREE.Vector3Tuple; when: (camera: THREE.Camera) => boolean }) {
  const { gl, scene, camera } = useThree();
  // three's own face cameras, so the faces are oriented however this three version expects
  const cams = useMemo(() => {
    const cube = new THREE.CubeCamera(0.1, 400, new THREE.WebGLCubeRenderTarget(1));
    cube.position.set(...center);
    cube.coordinateSystem = gl.coordinateSystem;
    cube.updateCoordinateSystem();
    cube.updateMatrixWorld(true);
    return cube.children as THREE.PerspectiveCamera[];
  }, [center, gl]);
  const face = useRef(-1);
  const takenAt = useRef(-1);
  // what had loaded when the photo was taken, and when that last changed
  const seen = useRef({ sig: -1, changedAt: 0, captured: -1, retakes: 0 });
  useEffect(() => {
    face.current = -1;
  }, [probe]);
  useEffect(() => {
    if (!location.search.includes("debug")) return;
    const w = window as unknown as { __probes?: unknown[] };
    (w.__probes ??= []).push({ center, probe, rt: targets.get(probe.texture), recapture: () => (takenAt.current = -1), state: () => ({ ready: probe.ready.value, takenAt: takenAt.current, face: face.current, retakes: seen.current.retakes }) });
  }, [probe, center]);

  useFrame(({ clock }, dt) => {
    // the open sky's fill, as the scene's environment gives it to everything else
    const e = scene.environmentIntensity;
    probe.ambient.uAmbSky.value.copy(SKY).multiplyScalar(e);
    probe.ambient.uAmbGround.value.copy(GROUND).multiplyScalar(e);
    // fade the reflections in once there's a capture to show
    if (takenAt.current >= 0 && face.current < 0 && probe.ready.value < 1) {
      probe.ready.value = Math.min(1, probe.ready.value + dt * 2.5);
      probe.users.forEach(([m, k]) => (m.envMapIntensity = k * probe.ready.value));
    }
    const target = targets.get(probe.texture);
    if (!target) return;
    const night = theme.night > 0.5 ? 1 : 0;
    // anything still streaming in (a texture, a model) changes what the room looks like
    const s = seen.current;
    const sig = gl.info.memory.geometries + gl.info.memory.textures * 4096;
    if (sig !== s.sig) {
      s.sig = sig;
      s.changedAt = clock.elapsedTime;
    }
    // start a capture: the first time we're inside, when day/night flips while inside, and
    // (a few times at most) again once whatever was still loading has arrived and settled
    if (face.current < 0) {
      if (!when(camera)) return;
      if (takenAt.current !== night) {
        takenAt.current = night;
        s.retakes = 0;
      } else if (s.sig !== s.captured && clock.elapsedTime - s.changedAt > 1.2 && s.retakes < 4) {
        s.retakes++;
      } else return;
      s.captured = s.sig;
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
