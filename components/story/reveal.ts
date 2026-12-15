import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

/**
 * Shared uniforms for the intro reveal. Every hero material reads the same
 * uniform objects, so one update per frame drives the whole sequence:
 *  - building: fills solid from the top (uRevealY), glowing white first (uWhite)
 *  - ground: ripples outward from the building in pixel-like cells (uGroundR)
 */
export const REVEAL = {
  uRevealY: { value: 200 },
  uWhite: { value: 1 },
  uGroundR: { value: 0 },
};

const VERT_HEAD = /* glsl */ `
  varying vec3 vRevealW;
`;
const VERT_BODY = /* glsl */ `
  {
    vec4 rw = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      rw = instanceMatrix * rw;
    #endif
    vRevealW = (modelMatrix * rw).xyz;
  }
`;
const FRAG_HEAD = /* glsl */ `
  varying vec3 vRevealW;
  uniform float uRevealY;
  uniform float uWhite;
  uniform float uGroundR;
  float revealHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
`;

export const GLSL_GROUND_DISCARD = /* glsl */ `
  float rCell = revealHash(floor(vRevealW.xz / 1.6));
  float rDist = length(vRevealW.xz) - rCell * 7.0;
  if (rDist > uGroundR) discard;
`;

/** Patch a built-in material so it takes part in the intro reveal. */
export function withReveal<T extends THREE.Material>(mat: T, kind: "building" | "ground"): T {
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey.call(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    shader.uniforms.uRevealY = REVEAL.uRevealY;
    shader.uniforms.uWhite = REVEAL.uWhite;
    shader.uniforms.uGroundR = REVEAL.uGroundR;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${VERT_HEAD}`)
      .replace("#include <project_vertex>", `#include <project_vertex>\n${VERT_BODY}`);
    let frag = shader.fragmentShader.replace("#include <common>", `#include <common>\n${FRAG_HEAD}`);
    if (kind === "building") {
      frag = frag
        .replace(
          "#include <clipping_planes_fragment>",
          `#include <clipping_planes_fragment>
          if (vRevealW.y < uRevealY) discard;`,
        )
        .replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
          float band = smoothstep(2.5, 0.0, vRevealW.y - uRevealY);
          totalEmissiveRadiance += vec3(2.2) * band + vec3(0.9) * uWhite;`,
        )
        .replace("#include <map_fragment>", `#include <map_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), uWhite);`);
    } else {
      frag = frag
        .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>\n${GLSL_GROUND_DISCARD}`)
        .replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
          totalEmissiveRadiance += vec3(1.8) * smoothstep(3.0, 0.0, uGroundR - rDist) * step(uGroundR, 400.0);`,
        );
    }
    shader.fragmentShader = frag;
  };
  // keep any earlier patch's key, so differently patched materials never share a program
  mat.customProgramCacheKey = () => `reveal-${kind}|${prevKey}`;
  return mat;
}

/**
 * Box geometry with UVs in world units (1 UV = `tile` metres), so real
 * photographed textures keep their scale on every block of the building.
 */
export function worldBox(w: number, h: number, d: number, tile: number, offset: THREE.Vector3, chamfer = 0) {
  // a slight chamfer lets every edge catch the light, like real cast concrete
  const r = Math.min(chamfer, Math.min(w, h, d) * 0.45);
  const g = r > 0.005 ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nor = g.attributes.normal as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + offset.x;
    const y = pos.getY(i) + offset.y;
    const z = pos.getZ(i) + offset.z;
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    const nz = Math.abs(nor.getZ(i));
    if (nx >= ny && nx >= nz) uv.setXY(i, z / tile, y / tile);
    else if (ny >= nz) uv.setXY(i, x / tile, z / tile);
    else uv.setXY(i, x / tile, y / tile);
  }
  return g;
}
