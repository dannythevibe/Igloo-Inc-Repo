import { useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { theme } from "./theme";
import * as THREE from "three";
import { REVEAL, GLSL_GROUND_DISCARD } from "./reveal";

/**
 * Instanced grass: thousands of tapered blades bending in the wind, lit with a
 * soft translucent look. Cheap enough for phones at reduced density.
 */

type Rect = { x0: number; x1: number; z0: number; z1: number };

function bladeGeometry() {
  // 3 segments, tapering to a point
  const pts = [
    [-0.5, 0],
    [0.5, 0],
    [-0.38, 0.33],
    [0.38, 0.33],
    [-0.22, 0.66],
    [0.22, 0.66],
    [0, 1],
  ];
  const pos = new Float32Array(pts.flatMap(([x, y]) => [x, y, 0]));
  const idx = [0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6];
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

export function Grass({ areas, count, sunDir }: { areas: Rect[]; count: number; sunDir: THREE.Vector3 }) {
  const { geo, mat } = useMemo(() => {
    const geo = bladeGeometry();
    const total = areas.reduce((s, a) => s + (a.x1 - a.x0) * (a.z1 - a.z0), 0);
    const offsets = new Float32Array(count * 3);
    const params = new Float32Array(count * 4);
    let s = 7;
    const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    let i = 0;
    for (const a of areas) {
      const n = Math.round((count * ((a.x1 - a.x0) * (a.z1 - a.z0))) / total);
      for (let k = 0; k < n && i < count; k++, i++) {
        offsets.set([a.x0 + r() * (a.x1 - a.x0), 0, a.z0 + r() * (a.z1 - a.z0)], i * 3);
        // height, width, rotation, colour variation
        params.set([0.28 + r() * r() * 0.45, 0.035 + r() * 0.03, r() * Math.PI, r()], i * 4);
      }
    }
    geo.instanceCount = i;
    geo.setAttribute("aOffset", new THREE.InstancedBufferAttribute(offsets, 3));
    geo.setAttribute("aParams", new THREE.InstancedBufferAttribute(params, 4));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 20), 120);

    const mat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      fog: true,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uTime: { value: 0 },
          uSun: { value: sunDir.clone().normalize() },
          uBase: { value: new THREE.Color("#2f4a1c") },
          uTip: { value: new THREE.Color("#a7b75a") },
          uDry: { value: new THREE.Color("#b5a46a") },
          uNight: { value: 0 },
        },
      ]),
      vertexShader: /* glsl */ `
        attribute vec3 aOffset; attribute vec4 aParams;
        uniform float uTime;
        varying float vH; varying float vVar; varying vec3 vRevealW; varying vec3 vN;
        #include <fog_pars_vertex>
        void main() {
          float h = aParams.x, w = aParams.y, rot = aParams.z;
          vec3 p = position; p.x *= w; p.y *= h;
          float c = cos(rot), s = sin(rot);
          p = vec3(p.x * c, p.y, p.x * s);
          float wind = sin(uTime * 1.7 + aOffset.x * 0.35 + aOffset.z * 0.22) * 0.6 + sin(uTime * 3.1 + aOffset.x * 1.3) * 0.25;
          float bend = position.y * position.y;
          p.x += wind * 0.18 * bend * h * 2.0;
          p.z += wind * 0.08 * bend * h * 2.0;
          vec3 world = p + aOffset;
          vRevealW = world; vH = position.y; vVar = aParams.w;
          vN = normalize(vec3(-s, 0.35, c));
          vec4 mvPosition = modelViewMatrix * vec4(world, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uSun; uniform vec3 uBase; uniform vec3 uTip; uniform vec3 uDry; uniform float uGroundR; uniform float uNight;
        varying float vH; varying float vVar; varying vec3 vRevealW; varying vec3 vN;
        float revealHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        #include <fog_pars_fragment>
        void main() {
          ${GLSL_GROUND_DISCARD}
          vec3 col = mix(uBase, mix(uTip, uDry, step(0.82, vVar)), vH);
          float lambert = 0.55 + 0.45 * abs(dot(normalize(vN), uSun));
          col *= lambert * (0.75 + vVar * 0.35);
          col += vec3(0.08, 0.1, 0.02) * pow(vH, 3.0);  // light through the tips
          // by night: dim, cool moonlight
          col = mix(col, col * vec3(0.09, 0.11, 0.16), uNight);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    mat.uniforms.uGroundR = REVEAL.uGroundR;
    return { geo, mat };
  }, [areas, count, sunDir]);

  useFrame(({ clock }) => {
    mat.uniforms.uTime.value = clock.elapsedTime;
    mat.uniforms.uNight.value = theme.night;
  });

  return <mesh geometry={geo} material={mat} frustumCulled={false} />;
}
