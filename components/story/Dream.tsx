import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { smoothstep, viewer } from "./store";
import { theme } from "./theme";
import { REVEAL } from "./reveal";

/**
 * The surreal touch over Lagos: a colossal whale made of light, swimming slowly
 * through the sky above the lagoon and the skyline, shedding stardust that
 * drifts down towards the water. By day it's a pale, glassy apparition with
 * rainbow edges; by night it glows cyan and gold, pulses running along it.
 */

const LEN = 72;

/** The whale's skin: an elliptical body, flattened belly, a tail stock, flukes and two long pectoral fins. Head at +x. */
function whaleGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  // body: rings along its length
  const U = 90, V = 36;
  const pos: number[] = [];
  const along: number[] = [];
  const radius = (u: number) => {
    // u = 0 tail … 1 nose
    const body = Math.pow(Math.sin(Math.PI * Math.pow(u, 0.62)), 0.85);
    const stock = THREE.MathUtils.smoothstep(u, 0.0, 0.28);
    return 6.2 * body * (0.28 + 0.72 * stock);
  };
  const ring = (u: number) => {
    const r = radius(u);
    const x = (u - 0.55) * LEN;
    const pts: [number, number, number][] = [];
    for (let j = 0; j <= V; j++) {
      const a = (j / V) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      const y = s * r * (s < 0 ? 0.72 : 0.86); // flatter belly
      pts.push([x, y, c * r]);
    }
    return pts;
  };
  const rings = Array.from({ length: U + 1 }, (_, i) => ring(i / U));
  for (let i = 0; i < U; i++) {
    for (let j = 0; j < V; j++) {
      const a = rings[i][j], b = rings[i + 1][j], c = rings[i + 1][j + 1], d = rings[i][j + 1];
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
      const ua = i / U, ub = (i + 1) / U;
      along.push(ua, ub, ub, ua, ub, ua);
    }
  }
  const body = new THREE.BufferGeometry();
  body.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  body.setAttribute("aAlong", new THREE.Float32BufferAttribute(along, 1));
  body.computeVertexNormals();
  parts.push(body);

  // a flattened fin, as a squashed, swept ellipsoid
  const fin = (len: number, wide: number, thick: number, sweep: number, at: THREE.Vector3, rotY: number, rotZ: number, u: number) => {
    const g = new THREE.SphereGeometry(1, 24, 12).toNonIndexed();
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      // taper towards the tip (z+), sweep back along -x
      const k = (z + 1) / 2;
      x = x * wide * (1 - 0.75 * k) - sweep * k * k;
      y *= thick * (1 - 0.6 * k);
      z = z * len * 0.5 + len * 0.5;
      p.setXYZ(i, x, y, z);
    }
    g.rotateZ(rotZ);
    g.rotateY(rotY);
    g.translate(at.x, at.y, at.z);
    g.deleteAttribute("uv");
    g.setAttribute("aAlong", new THREE.Float32BufferAttribute(new Array(p.count).fill(u), 1));
    g.computeVertexNormals();
    return g;
  };
  const tailX = (0 - 0.55) * LEN;
  // flukes: two broad, swept blades at the tail
  parts.push(fin(15, 3.4, 0.35, 5, new THREE.Vector3(tailX + 1.5, 0, 0.4), 0, 0, 0));
  parts.push(fin(15, 3.4, 0.35, 5, new THREE.Vector3(tailX + 1.5, 0, -0.4), Math.PI, 0, 0));
  // pectoral fins: long, like a humpback's
  parts.push(fin(19, 2.2, 0.32, 7, new THREE.Vector3(LEN * 0.12, -2.6, 4.6), 0.15, -0.35, 0.65));
  parts.push(fin(19, 2.2, 0.32, 7, new THREE.Vector3(LEN * 0.12, -2.6, -4.6), Math.PI - 0.15, 0.35, 0.65));

  const all = parts.map((g) => {
    const o = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(o.attributes)) if (k !== "position" && k !== "normal" && k !== "aAlong") o.deleteAttribute(k);
    return o;
  });
  const merged = new THREE.BufferGeometry();
  const P: number[] = [], N: number[] = [], A: number[] = [];
  all.forEach((g) => {
    P.push(...(g.attributes.position.array as Float32Array));
    N.push(...(g.attributes.normal.array as Float32Array));
    A.push(...(g.attributes.aAlong.array as Float32Array));
  });
  merged.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  merged.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3));
  merged.setAttribute("aAlong", new THREE.Float32BufferAttribute(A, 1));
  merged.computeBoundingSphere();
  return merged;
}

const VERT = /* glsl */ `
  attribute float aAlong;
  uniform float uTime;
  varying vec3 vN; varying vec3 vV; varying float vAlong; varying vec3 vLocal;
  void main(){
    vec3 p = position;
    // swimming: a slow wave down the body, strongest at the tail
    float tail = pow(1.0 - aAlong, 1.6);
    float wave = sin(aAlong * 5.0 - uTime * 0.9);
    p.y += wave * 3.2 * tail;
    p.y += sin(uTime * 0.9 + 1.2) * 1.1 * smoothstep(0.5, 0.9, aAlong) * step(abs(p.z), 4.0) * 0.0;
    vLocal = p;
    vAlong = aAlong;
    vec4 w = modelMatrix * vec4(p, 1.0);
    vN = normalize(mat3(modelMatrix) * normal);
    vV = normalize(cameraPosition - w.xyz);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const FRAG = /* glsl */ `
  uniform float uTime; uniform float uNight; uniform float uShow;
  varying vec3 vN; varying vec3 vV; varying float vAlong; varying vec3 vLocal;
  float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  vec3 hue(float h){ return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
  void main(){
    vec3 n = normalize(vN);
    float f = pow(1.0 - abs(dot(n, normalize(vV))), 2.2);
    // night: cyan rim fading to gold along the belly, pulses travelling nose → tail
    vec3 cyan = vec3(0.35, 0.9, 1.6), gold = vec3(1.6, 1.05, 0.45);
    float belly = smoothstep(0.2, -0.6, n.y);
    vec3 nightCol = mix(cyan, gold, belly * 0.8);
    float pulse = smoothstep(0.85, 1.0, sin(vAlong * 22.0 + uTime * 2.4)) * 0.8;
    // throat grooves glowing on the belly, like a rorqual's
    float grooves = belly * smoothstep(0.4, 0.9, vAlong) * smoothstep(0.75, 1.0, sin(vLocal.z * 3.2)) * 0.7;
    // constellations in the skin
    vec2 cell = floor(vLocal.xz * 0.9 + vLocal.y * 0.3);
    float star = step(0.985, h21(cell)) * (0.6 + 0.4 * sin(uTime * 3.0 + h21(cell + 3.0) * 30.0));
    vec3 night = nightCol * (f * 1.3 + 0.07 + pulse * 0.5 + grooves) + vec3(1.2, 1.3, 1.5) * star * 1.4;
    // day: a pale glass apparition with rainbow edges
    vec3 rainbow = hue(fract(f * 1.4 + vAlong * 0.6 + uTime * 0.03)) * 0.9 + 0.25;
    vec3 day = rainbow * f * 1.6 + vec3(0.22, 0.28, 0.36) + vec3(0.9, 0.97, 1.0) * pulse * 0.25 + vec3(1.0) * star * 0.8;
    vec3 col = mix(day, night, uNight);
    float a = clamp(mix(0.32 + 0.9 * f, 0.25 + f, uNight), 0.0, 1.0) * uShow;
    gl_FragColor = vec4(col * a, 1.0);
  }`;

const DUST = 900;

export function Dream() {
  const group = useRef<THREE.Group>(null);
  const whale = useRef<THREE.Mesh>(null);
  const geo = useMemo(whaleGeometry, []);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uNight: { value: 0 }, uShow: { value: 0 } },
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
        toneMapped: false,
      }),
    [],
  );

  // stardust shed from the tail: each mote knows where and when it was born, the shader does the rest
  const dust = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(DUST * 3), 3));
    g.setAttribute("aBorn", new THREE.Float32BufferAttribute(new Float32Array(DUST).fill(-999), 1));
    g.setAttribute("aSeed", new THREE.Float32BufferAttribute(Float32Array.from({ length: DUST }, () => Math.random()), 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const m = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uNight: { value: 0 }, uShow: { value: 0 }, uPx: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute float aBorn; attribute float aSeed;
        uniform float uTime; uniform float uPx;
        varying float vLife; varying float vSeed;
        void main(){
          float age = uTime - aBorn;
          vLife = clamp(1.0 - age / 14.0, 0.0, 1.0);
          vSeed = aSeed;
          vec3 p = position;
          // drifting down towards the lagoon, swirling a little as it falls
          p.y -= age * (2.0 + aSeed * 2.5);
          p.x += sin(age * 0.6 + aSeed * 20.0) * age * 0.6;
          p.z += cos(age * 0.5 + aSeed * 13.0) * age * 0.6;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = (1.5 + aSeed * 2.5) * uPx * (260.0 / -mv.z) * vLife;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uNight; uniform float uShow;
        varying float vLife; varying float vSeed;
        void main(){
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.0, d) * vLife * uShow;
          vec3 c = mix(vec3(0.5, 0.9, 1.4), vec3(1.5, 1.1, 0.5), step(0.7, vSeed));
          c = mix(vec3(0.95, 0.98, 1.0) * 0.8, c, uNight);
          gl_FragColor = vec4(c * a * mix(0.45, 1.0, uNight), 1.0);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      toneMapped: false,
    });
    const pts = new THREE.Points(g, m);
    pts.frustumCulled = false;
    return pts;
  }, []);

  const next = useRef(0);
  const tail = useMemo(() => new THREE.Vector3(), []);
  const prev = useMemo(() => new THREE.Vector3(), []);
  const pos = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ clock, gl }) => {
    const t = clock.elapsedTime;
    const w = whale.current;
    const g = group.current;
    if (!w || !g) return;
    g.visible = !viewer.inside;
    const show = smoothstep(500, 900, REVEAL.uGroundR.value);
    const n = theme.night;
    mat.uniforms.uTime.value = t;
    mat.uniforms.uNight.value = n;
    mat.uniforms.uShow.value = show;
    const dm = dust.material as THREE.ShaderMaterial;
    dm.uniforms.uTime.value = t;
    dm.uniforms.uNight.value = n;
    dm.uniforms.uShow.value = show;
    dm.uniforms.uPx.value = gl.getPixelRatio();

    // a long, lazy loop over the lagoon and the city: across the back of the view, then round
    const th = 1.1 + t * 0.042;
    const at = (a: number, out: THREE.Vector3) => out.set(40 + Math.cos(a) * 270, 92 + Math.sin(a * 2) * 14 + Math.sin(a * 5) * 3, -360 + Math.sin(a) * 120);
    at(th, pos);
    at(th - 0.01, prev);
    w.position.copy(pos);
    const dx = pos.x - prev.x, dy = pos.y - prev.y, dz = pos.z - prev.z;
    w.rotation.set(0, Math.atan2(-dz, dx), 0);
    w.rotateZ(Math.atan2(dy, Math.hypot(dx, dz)) + Math.sin(t * 0.45) * 0.05);
    w.rotateX(Math.sin(t * 0.3) * 0.12); // a slow roll as it swims

    // shed a few motes from along the tail each frame
    const born = dust.geometry.attributes.aBorn as THREE.BufferAttribute;
    const p = dust.geometry.attributes.position as THREE.BufferAttribute;
    w.updateMatrixWorld();
    for (let k = 0; k < 3; k++) {
      const i = next.current;
      next.current = (next.current + 1) % DUST;
      tail.set(-LEN * 0.55 + Math.random() * LEN * 0.5, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 9).applyMatrix4(w.matrixWorld);
      p.setXYZ(i, tail.x, tail.y, tail.z);
      born.setX(i, t);
    }
    p.needsUpdate = true;
    born.needsUpdate = true;
  });

  return (
    <group ref={group}>
      <mesh ref={whale} geometry={geo} material={mat} frustumCulled={false} renderOrder={4} scale={1.4} />
      <primitive object={dust} />
    </group>
  );
}
