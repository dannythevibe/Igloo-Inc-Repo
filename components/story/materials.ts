import * as THREE from "three";

/**
 * Concrete with world-space (triplanar) mapping, so every block of the
 * building gets correctly scaled texture without hand-made UVs.
 */
export function triplanarMaterial(map: THREE.Texture, scale: number, params: THREE.MeshStandardMaterialParameters = {}) {
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.92, metalness: 0, ...params });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTriScale = { value: scale };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vTriPos;\nvarying vec3 vTriNormal;")
      .replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
        vec4 triWorld = modelMatrix * vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          triWorld = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        #endif
        vTriPos = triWorld.xyz;
        vTriNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uTriScale;\nvarying vec3 vTriPos;\nvarying vec3 vTriNormal;")
      .replace(
        "#include <map_fragment>",
        `vec3 triB = pow(abs(normalize(vTriNormal)), vec3(4.0));
        triB /= dot(triB, vec3(1.0));
        vec4 triX = texture2D(map, vTriPos.zy * uTriScale);
        vec4 triY = texture2D(map, vTriPos.xz * uTriScale);
        vec4 triZ = texture2D(map, vTriPos.xy * uTriScale);
        diffuseColor *= triX * triB.x + triY * triB.y + triZ * triB.z;`,
      );
  };
  return m;
}

/** Hazy desert sky: deep blue overhead, dusty beige at the horizon, sun glow. */
export function skyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Color("#5f7d9c") },
      uHorizon: { value: new THREE.Color("#d9c8ad") },
      uSunDir: { value: new THREE.Vector3(-0.5, 0.55, 0.65).normalize() },
      uSun: { value: new THREE.Color("#fff1d6") },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform vec3 uSun;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uTop, pow(h, 0.55));
        float s = max(dot(normalize(vDir), uSunDir), 0.0);
        col += uSun * (pow(s, 24.0) * 0.5 + pow(s, 4.0) * 0.12);
        // haze band
        col = mix(col, uHorizon * 1.04, smoothstep(0.18, 0.0, h) * 0.85);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * GPU particle field. Particles drift with the wind and wrap inside a box, so
 * thousands of motes cost nothing on the CPU.
 */
export function dustMaterial(opts: {
  color: string;
  size: number;
  opacity: number;
  box: THREE.Vector3;
  center: THREE.Vector3;
  wind: THREE.Vector3;
  turbulence: number;
  additive?: boolean;
}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(opts.color) },
      uSize: { value: opts.size },
      uOpacity: { value: opts.opacity },
      uBox: { value: opts.box },
      uCenter: { value: opts.center },
      uWind: { value: opts.wind },
      uTurb: { value: opts.turbulence },
      uGust: { value: 0 },
      uPixel: { value: Math.min(window.devicePixelRatio, 2) },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime; uniform float uSize; uniform vec3 uBox; uniform vec3 uCenter;
      uniform vec3 uWind; uniform float uTurb; uniform float uGust; uniform float uPixel;
      varying float vAlpha;
      void main() {
        float speed = 0.6 + aSeed.x * 0.8;
        vec3 p = position + uWind * (uTime * speed + uGust * 6.0 * aSeed.y);
        p += vec3(
          sin(uTime * 0.7 + aSeed.y * 6.283),
          sin(uTime * 0.5 + aSeed.z * 6.283) * 0.6,
          cos(uTime * 0.6 + aSeed.w * 6.283)
        ) * uTurb * (1.0 + uGust * 2.0);
        p = mod(p - uCenter + uBox * 0.5, uBox) - uBox * 0.5 + uCenter;
        vec3 e = abs(p - uCenter) / (uBox * 0.5);
        vAlpha = (1.0 - smoothstep(0.75, 1.0, max(e.x, max(e.y, e.z)))) * (0.35 + aSeed.w * 0.65);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = uSize * (0.4 + aSeed.z) * uPixel * (60.0 / max(-mv.z, 0.1));
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uOpacity;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(uColor, a * a * uOpacity * vAlpha);
        #include <colorspace_fragment>
      }`,
  });
}

export function dustGeometry(count: number, box: THREE.Vector3, center: THREE.Vector3, seed = 1) {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const s = new Float32Array(count * 4);
  let a = seed * 9301 + 49297;
  const r = () => ((a = (a * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = center.x + (r() - 0.5) * box.x;
    pos[i * 3 + 1] = center.y + (r() - 0.5) * box.y;
    pos[i * 3 + 2] = center.z + (r() - 0.5) * box.z;
    s.set([r(), r(), r(), r()], i * 4);
  }
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aSeed", new THREE.BufferAttribute(s, 4));
  g.boundingSphere = new THREE.Sphere(center.clone(), box.length());
  return g;
}

/** Frosted glass project card with a glitch that fires when it becomes active. */
export function cardMaterial(map: THREE.Texture) {
  return new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    uniforms: {
      map: { value: map },
      uTime: { value: 0 },
      uGlitch: { value: 0 },
      uDim: { value: 0 },
      uAspect: { value: 1.6 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map; uniform float uTime; uniform float uGlitch; uniform float uDim; uniform float uAspect;
      varying vec2 vUv;
      float hash(float n) { return fract(sin(n) * 43758.5453); }
      float roundRect(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
      void main() {
        vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
        float d = roundRect(p, vec2(uAspect, 1.0) * 0.5, 0.07);
        float mask = smoothstep(0.004, -0.004, d);
        if (mask < 0.01) discard;
        vec2 uv = vUv;
        // frosted, watery wobble
        uv += vec2(sin(uv.y * 38.0 + uTime * 1.3), cos(uv.x * 26.0 + uTime * 1.1)) * 0.0035;
        // glitch: horizontal slices jump sideways
        float slice = floor(uv.y * 28.0);
        float n = hash(slice * 13.1 + floor(uTime * 24.0));
        uv.x += (n - 0.5) * 0.14 * uGlitch * step(0.55, n);
        float ca = 0.004 + 0.012 * uGlitch;
        float blur = uDim * 4.5;
        vec3 col = vec3(
          texture2D(map, uv + vec2(ca, 0.0), blur).r,
          texture2D(map, uv, blur).g,
          texture2D(map, uv - vec2(ca, 0.0), blur).b
        );
        // glass: bright rim and a slow sheen
        float rim = smoothstep(-0.035, 0.0, d);
        col += rim * 0.35;
        float sheen = smoothstep(0.18, 0.0, abs(vUv.x + vUv.y * 0.7 - 0.8 - sin(uTime * 0.25) * 0.5));
        col += sheen * 0.07;
        col *= mix(1.0, 0.25, uDim);
        gl_FragColor = vec4(col, mask * mix(0.97, 0.5, uDim));
        #include <colorspace_fragment>
      }`,
  });
}

/** Server rack faces: panels, vents and blinking status LEDs, all procedural. */
export function rackMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vW;
      void main() {
        vUv = uv;
        vec4 w = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          w = instanceMatrix * w;
        #endif
        vW = (modelMatrix * w).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; varying vec2 vUv; varying vec3 vW;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        float seed = floor(vW.x * 2.0) * 7.0 + floor(vW.z * 1.3) * 3.0;
        vec2 p = vUv;

        // ── the equipment behind the door: 1U units, vents, LEDs
        float units = 22.0;
        float u = floor(p.y * units);
        vec2 cell = vec2(fract(p.x), fract(p.y * units));
        float kind = hash(vec2(u, seed));
        vec3 inner = vec3(0.07, 0.08, 0.095) + kind * 0.04;
        inner *= smoothstep(0.0, 0.06, cell.y) * smoothstep(1.0, 0.94, cell.y) * 0.6 + 0.4;
        if (kind > 0.35) inner += step(0.5, fract(p.x * 60.0)) * step(0.3, cell.y) * step(cell.y, 0.7) * step(0.35, p.x) * 0.02;
        vec2 lp = vec2(fract(p.x * 14.0), cell.y);
        float ledCol = floor(p.x * 14.0);
        float on = step(0.6, hash(vec2(ledCol, u + seed)));
        float blink = step(0.5, fract(uTime * (0.4 + hash(vec2(u, ledCol + seed)) * 3.0) + hash(vec2(seed, u))));
        float ledDot = smoothstep(0.26, 0.04, length(lp - vec2(0.5, 0.5)));
        float pick = hash(vec2(ledCol * 3.0, u));
        vec3 ledC = pick < 0.6 ? vec3(0.25, 0.6, 1.0) : pick < 0.85 ? vec3(0.3, 1.0, 0.5) : vec3(1.0, 0.6, 0.15);
        vec3 led = ledC * ledDot * on * blink * 3.2 * step(p.x, 0.32) * step(0.08, p.x);

        // ── the perforated steel door over it (hex holes ~11 mm), averaged out at a distance
        vec2 g = vec2(p.x * 0.66, p.y * 2.24) / 0.011;
        vec2 rr = vec2(1.0, 1.7320508);
        vec2 hh = rr * 0.5;
        vec2 ga = mod(g, rr) - hh;
        vec2 gb = mod(g - hh, rr) - hh;
        float d = length(dot(ga, ga) < dot(gb, gb) ? ga : gb);
        float aa = fwidth(d);
        float hole = 1.0 - smoothstep(0.3 - aa, 0.3 + aa, d);
        hole = mix(hole, 0.3, clamp(fwidth(g.x) * 1.6 - 0.4, 0.0, 1.0));
        // brushed black steel with a soft vertical sheen
        vec3 steel = vec3(0.085, 0.09, 0.1) + vec3(0.05, 0.055, 0.06) * smoothstep(0.15, 0.85, p.y) * smoothstep(1.0, 0.7, p.y);
        vec3 col = mix(steel, inner * 1.4, hole) + led * mix(0.55, 1.0, hole);

        // the door frame, a handle, a label and a status light bar
        float fr = step(p.x, 0.04) + step(0.96, p.x) + step(p.y, 0.018) + step(0.982, p.y);
        if (fr > 0.0) col = vec3(0.06, 0.065, 0.075) + 0.04 * step(0.5, fract(p.y * 2.0));
        float handle = step(0.86, p.x) * step(p.x, 0.9) * step(0.42, p.y) * step(p.y, 0.6);
        col = mix(col, vec3(0.42, 0.45, 0.5), handle);
        float label = step(0.12, p.x) * step(p.x, 0.5) * step(0.935, p.y) * step(p.y, 0.962);
        float text = step(0.5, hash(floor(vec2(p.x * 60.0, seed)))) * step(0.943, p.y) * step(p.y, 0.954);
        col = mix(col, vec3(0.78, 0.8, 0.82) - text * 0.55, label);
        float bar = step(0.56, p.x) * step(p.x, 0.9) * step(0.942, p.y) * step(p.y, 0.952);
        col += bar * vec3(0.2, 0.55, 1.4) * (0.75 + 0.25 * sin(uTime * 1.3 + seed));

        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}
