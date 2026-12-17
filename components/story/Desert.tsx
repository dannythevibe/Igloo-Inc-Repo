import { Children, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { Environment, useGLTF, useTexture } from "@react-three/drei";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import * as THREE from "three";
import { B } from "./timeline";
import { During } from "./Stream";
import { prog, smoothstep, story, viewer } from "./store";
import { dustGeometry, dustMaterial } from "./materials";
import { puffTexture, radialTexture } from "./textures";
import { theme } from "./theme";
import { REVEAL, withReveal, worldBox } from "./reveal";
import { Warm } from "./WarmGroup";
import { intro, INTRO, introTime, ip } from "./intro";
import { Grass } from "./Grass";
import { LEAN, OFF, Q, qCount } from "./quality";
import { GuardModel, Soldier } from "./Guard";
import { Person, Stroller } from "./People";
import { Lobby } from "./Lobby";
import { Gallery } from "./Gallery";
import { Upstairs } from "./Upstairs";
import { ChristmasTree, Snow } from "./Winter";
import { season } from "./season";
import { ExteriorDetails } from "./Details";
import { Birds, Lagoon, Roadside, Skyline, Traffic } from "./Life";
import { Dream } from "./Dream";
import { StoreyBuildings } from "./City";

/**
 * The site, as one continuous space: the brutalist lab on its landscaped plot
 * (road, walkway, garden, guards), the glass entrance with sliding doors, and
 * behind them the lobby and the gallery wing. Opens with the outline-draw →
 * fill → ground-ripple → swoop intro.
 */

const T = (id: string, kind: "diff" | "nor" | "rough", res: "512" | "1k" | "2k" = "1k") => `/assets/textures/${id}_${kind}_${res}.webp`;
const MODEL = (id: string) => `/assets/models/${id}.glb`;
const HDRI = `/assets/hdri/kloofendal_48d_partly_cloudy_puresky_${Q.hdri}.hdr`;
const SUN = new THREE.Vector3(-0.55, 0.75, 0.6).normalize();
const RES = Q.texRes as "1k" | "2k";


// ── the building (after the reference photo) ─────────────────────────────────
// [x0, x1, y0, y1, z0, z1, kind]  c concrete · l liftable concrete · g glass · m dark metal
type Kind = "c" | "l" | "g" | "m";
type Box = [number, number, number, number, number, number, Kind];

function mullions(x0: number, x1: number, step: number): Box[] {
  const out: Box[] = [];
  for (let x = x0; x <= x1 + 0.01; x += step) if (Math.abs(x) > 2.8) out.push([x - 0.07, x + 0.07, 0, 12.6, 1.72, 2.08, "m"]);
  return out;
}

const BUILDING: Box[] = [
  // ground floor: glass storefront with the entrance in the middle
  [-36.5, -2.4, 0, 12.6, 1.8, 2.0, "g"],
  [2.4, 17.5, 0, 12.6, 1.8, 2.0, "g"],
  [-2.4, 2.4, 4.8, 12.6, 1.8, 2.0, "g"],
  [-2.7, -2.25, 0, 4.85, 1.65, 2.15, "m"],
  [2.25, 2.7, 0, 4.85, 1.65, 2.15, "m"],
  [-2.7, 2.7, 4.45, 4.85, 1.6, 2.2, "m"],
  ...mullions(-34, 16, 4),
  // ground-floor shell around the lobby
  // (the right-hand wall, with openings for the two lifts: see LIFT)
  [17.5, 18, 0, 13, -14.5, -8.35, "c"],
  [17.5, 18, 0, 13, -6.65, -4.95, "c"],
  [17.5, 18, 0, 13, -3.25, 2, "c"],
  [17.5, 18, 2.75, 13, -8.35, -6.65, "c"],
  [17.5, 18, 2.75, 13, -4.95, -3.25, "c"],
  [-36.5, 18, 0, 13, -15, -14.5, "c"],
  // pillars
  [-3.5, -1.5, 0, 15, 6, 9, "c"],
  [1.5, 4, 0, 15, 6, 9, "c"],
  [7.5, 9, 0, 15, 5, 8, "c"],
  [-34.5, -32.5, 0, 14, 4, 8, "c"],
  [-24.5, -22.5, 0, 14, 4, 8, "c"],
  [-14.5, -12.5, 0, 14, 4, 8, "c"],
  // lower-left terrace
  [-38.5, -6.5, 13, 16, -12, 12, "l"],
  [-36.5, -10.5, 16, 19, -10, 8, "g"],
  [-38.5, -8.5, 19, 20.5, -12, 9.5, "l"],
  [-38.5, -6.5, 16, 17.2, 11.6, 12, "c"],
  // lower-right cantilever with glazing
  [-4.5, 19.5, 14, 17, -10, 11, "l"],
  [-2.5, 17.5, 17, 19.5, -8, 9, "g"],
  [-4.5, 20.5, 19.5, 21, -10, 10.5, "l"],
  [-4.5, 19.5, 17, 18.2, 10.6, 11, "c"],
  // main mass
  [-36.5, -2.5, 13, 40, -14, 5, "c"],
  // the big mid-level cantilever and its supports
  [-10.5, 27.5, 26, 29.5, -10, 13, "l"],
  [1.5, 5.5, 17.5, 26, 4, 8, "c"],
  [9.5, 11.5, 21, 26, 2, 6, "c"],
  // vertical fins
  [-2.5, -1.3, 29.5, 50, -6, 4, "l"],
  [-0.1, 1.1, 29.5, 48, -6, 4, "l"],
  [2.3, 3.5, 29.5, 49, -6, 4, "l"],
  [4.7, 5.9, 29.5, 46, -6, 4, "l"],
  [-2.5, 11.5, 29.5, 46, -8, -5, "c"],
  [-2.5, 6.5, 44, 46.5, -6, 4, "g"],
  // upper-right block with overhang
  [7.5, 15.5, 38, 49, -5, 5, "l"],
  [7.5, 16.5, 37, 38, -5, 6, "l"],
  // upper-left block projecting forward
  [-30.5, -2.5, 38, 50, -8, 8, "l"],
  [-30.5, -2.5, 50, 51, 7.6, 8, "c"],
  // chimney
  [-27.5, -22.5, 50, 58, -4, 1, "c"],
  // gallery wing (hollow shell; the gallery is built inside it)
  [-124, -38.5, 0, 9.5, 5.5, 6, "c"],
  [-124, -38.5, 9.5, 12.5, 5.6, 5.9, "g"],
  [-124, -38.5, 12.5, 24, 5.5, 6, "c"],
  [-124, -38.5, 0, 24, -18.5, -18, "c"],
  [-124.5, -124, 0, 24, -18.5, 6, "c"],
  [-124.5, -38.5, 24, 24.6, -18.5, 6, "c"],
  [-124, -38.5, 0, 0.4, 6, 9, "c"],
  // the joint between lobby and wing, around the passage
  [-38.5, -36.5, 0, 13, -0.5, 6, "c"],
  [-38.5, -36.5, 0, 13, -18.5, -11.5, "c"],
  [-38.5, -36.5, 7.5, 13, -11.5, -0.5, "c"],
];

/**
 * All box outlines in one draw call, drawn like a live drafting pass: each edge
 * traces itself from its lower end, rippling out from the lobby and climbing as
 * it goes, with a hot tip that runs along it (and swells the line while it
 * moves). As it lands it overshoots its corners, like construction lines, and
 * pulls back; a node flashes at each corner it reaches. Edges further from the
 * camera fade back, so the drawing reads as form rather than a tangle. Thick
 * screen-space lines: plain GL lines are 1px and vanish from the drone's height.
 */
const DRAW_SPAN = 0.14; // how much of the sequence one edge takes to draw
function useOutlines(boxes: { c: THREE.Vector3; geo: THREE.BufferGeometry }[]) {
  return useMemo(() => {
    const pos: number[] = [];
    const order: number[] = [];
    const nodes: number[] = [];
    const nodeOrder: number[] = [];
    boxes.forEach((b, i) => {
      const e = new THREE.EdgesGeometry(b.geo, 20);
      const p = e.attributes.position as THREE.BufferAttribute;
      p.applyMatrix4(new THREE.Matrix4().makeTranslation(b.c.x, b.c.y, b.c.z));
      const jitter = ((i * 0.618) % 1) * 0.1;
      for (let k = 0; k < p.count; k += 2) {
        // draw from the lower end up, so walls grow out of the ground
        const [s0, s1] = p.getY(k) <= p.getY(k + 1) ? [k, k + 1] : [k + 1, k];
        const mx = (p.getX(k) + p.getX(k + 1)) / 2;
        const my = Math.min(p.getY(k), p.getY(k + 1));
        const mz = (p.getZ(k) + p.getZ(k + 1)) / 2;
        const d = Math.hypot(mx + 14, mz + 6) / 112;
        const o = Math.min(1, d) * 0.56 + Math.min(1, my / 18) * 0.22 + jitter;
        order.push(o);
        for (const j of [s0, s1]) pos.push(p.getX(j), p.getY(j), p.getZ(j));
        // nodes: where the edge starts, and where it lands
        nodes.push(p.getX(s0), p.getY(s0), p.getZ(s0), p.getX(s1), p.getY(s1), p.getZ(s1));
        nodeOrder.push(o, o + DRAW_SPAN);
      }
    });
    const g = new LineSegmentsGeometry();
    g.setPositions(pos);
    g.setAttribute("aOrder", new THREE.InstancedBufferAttribute(new Float32Array(order), 1));
    const mat = new LineMaterial({ color: "#26292e", linewidth: 1.7, transparent: true, depthWrite: false, worldUnits: false });
    mat.toneMapped = false; // the hot tips are brighter than white, so they bloom
    const uDraw = { value: 0 };
    const uOpacity = { value: 0 };
    // the building's depth from the camera, so its far side can fade back
    const uFocus = { value: 100 };
    // electric blue-white: reads against the pale day sky and the ink of night
    const uHot = { value: new THREE.Color(1.1, 2.0, 3.6) };
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uDraw = uDraw;
      sh.uniforms.uOpacity = uOpacity;
      sh.uniforms.uFocus = uFocus;
      sh.uniforms.uHot = uHot;
      sh.vertexShader = sh.vertexShader
        .replace(
          "void main() {",
          "attribute float aOrder;\nuniform float uDraw;\nuniform float uFocus;\nvarying float vGrow;\nvarying float vTip;\nvarying float vGlow;\nvarying float vAlong;\nvarying float vFar;\nvoid main() {",
        )
        .replace(
          /vec4 start = modelViewMatrix \* vec4\( instanceStart, 1\.0 \);\s*vec4 end = modelViewMatrix \* vec4\( instanceEnd, 1\.0 \);/,
          `float t = (uDraw - aOrder) / ${DRAW_SPAN.toFixed(3)};
          float grow = clamp(t, 0.0, 1.0);
          vGrow = t;
          // the tip burns while the edge is drawing and cools just after it lands
          vTip = 1.0 - smoothstep(1.0, 1.35, t);
          // the whole edge glows a moment after landing, then settles
          vGlow = smoothstep(0.0, 0.3, t) * (1.0 - smoothstep(1.0, 2.4, t));
          vAlong = clamp(position.y, 0.0, 1.0);
          // construction lines: overshoot both corners as it lands, then pull back
          vec3 edgeDir = normalize(instanceEnd - instanceStart);
          float over = 0.9 * smoothstep(0.75, 1.0, t) * (1.0 - smoothstep(1.0, 1.7, t));
          vec3 a = instanceStart - edgeDir * over;
          vec3 b = mix(instanceStart, instanceEnd, max(grow, 0.0001)) + edgeDir * over;
          vec4 start = modelViewMatrix * vec4( a, 1.0 );
          vec4 end = modelViewMatrix * vec4( b, 1.0 );
          vFar = smoothstep(uFocus - 8.0, uFocus + 22.0, -mix(start.z, end.z, 0.5));`,
        )
        // the line swells around a burning tip
        .replace("offset *= linewidth;", "offset *= linewidth * (1.0 + 1.3 * vTip * smoothstep(0.7, 1.0, vAlong) * step(0.0, vGrow));");
      sh.fragmentShader = sh.fragmentShader
        .replace(
          "void main() {",
          "uniform float uOpacity;\nuniform vec3 uHot;\nvarying float vGrow;\nvarying float vTip;\nvarying float vGlow;\nvarying float vAlong;\nvarying float vFar;\nvoid main() {",
        )
        .replace(
          "gl_FragColor = vec4( diffuseColor.rgb, alpha );",
          `if (vGrow <= 0.0) discard;
          // the tip: a hot spark at the drawing end, with a short trail behind it
          float tip = vTip * smoothstep(0.55, 1.0, vAlong);
          vec3 col = mix(diffuseColor.rgb, uHot, clamp(tip * 1.1 + vGlow * 0.28, 0.0, 1.0));
          // the far side of the building recedes
          float a = alpha * uOpacity * mix(1.0, 0.32, vFar) * (0.8 + 0.2 * tip);
          gl_FragColor = vec4( col, a );`,
        );
    };
    mat.customProgramCacheKey = () => "tos-outline-4";
    const day = new THREE.Color("#26292e");
    const night = new THREE.Color("#eef2f6");
    const mesh = new LineSegments2(g, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;

    // the corner nodes: small squares that flash as an edge reaches them, then settle
    const ng = new THREE.BufferGeometry();
    ng.setAttribute("position", new THREE.Float32BufferAttribute(nodes, 3));
    ng.setAttribute("aOrder", new THREE.Float32BufferAttribute(nodeOrder, 1));
    const nodeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      uniforms: { uDraw, uOpacity, uFocus, uHot, uColor: { value: new THREE.Color("#26292e") }, uPx: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute float aOrder;
        uniform float uDraw; uniform float uFocus; uniform float uPx;
        varying float vT; varying float vFar;
        void main() {
          vT = (uDraw - aOrder) / ${DRAW_SPAN.toFixed(3)};
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vFar = smoothstep(uFocus - 8.0, uFocus + 22.0, -mv.z);
          gl_Position = projectionMatrix * mv;
          // a pop as it lands, settling to a small square
          float pop = exp(-max(vT, 0.0) * 2.2);
          gl_PointSize = (vT > 0.0 ? 2.6 + 5.0 * pop : 0.0) * uPx * mix(1.0, 0.7, vFar);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uOpacity; uniform vec3 uHot; uniform vec3 uColor;
        varying float vT; varying float vFar;
        void main() {
          if (vT <= 0.0) discard;
          vec2 q = abs(gl_PointCoord - 0.5);
          // a square node with a hairline gap, so it reads as a drafting mark
          if (max(q.x, q.y) > 0.5) discard;
          float ring = step(0.32, max(q.x, q.y));
          float pop = exp(-vT * 2.2);
          vec3 col = mix(uColor, uHot, pop);
          float a = uOpacity * mix(1.0, 0.3, vFar) * mix(ring, 1.0, pop);
          gl_FragColor = vec4(col, a);
        }`,
    });
    const nodeMesh = new THREE.Points(ng, nodeMat);
    nodeMesh.frustumCulled = false;
    nodeMesh.renderOrder = 3;
    const focus = new THREE.Vector3(-14, 5, -6);
    const tmp = new THREE.Vector3();
    return {
      geo: g,
      mat,
      mesh,
      nodeMesh,
      set(draw: number, opacity: number, n: number, camera: THREE.Camera, dpr: number) {
        uDraw.value = draw;
        uOpacity.value = opacity;
        uFocus.value = tmp.copy(focus).applyMatrix4(camera.matrixWorldInverse).z * -1;
        nodeMat.uniforms.uPx.value = dpr;
        mesh.visible = opacity > 0.001; // gone once faded, so it isn't drawn for the rest of the visit
        nodeMesh.visible = mesh.visible;
        mat.color.lerpColors(day, night, n);
        nodeMat.uniforms.uColor.value.copy(mat.color);
      },
    };
  }, [boxes]);
}

/** Ambient occlusion baked in Blender for the lab's concrete (tools/blender/lab_ao.py): one atlas, plus each box's atlas UVs. */
// (phones get a half-size copy of the occlusion: a quarter of the memory)
const LAB_AO = { map: `/assets/lab/lab-ao${LEAN ? "-1k" : ""}.webp`, uv: "/assets/lab/lab-ao.json" };
function useLabAO() {
  const txt = useLoader(THREE.FileLoader, LAB_AO.uv) as string;
  const tex = useTexture(LAB_AO.map);
  return useMemo(() => {
    tex.channel = 1; // read through the second UV set (uv1)
    tex.colorSpace = THREE.NoColorSpace;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return { uv: JSON.parse(txt) as Record<string, number[]>, tex };
  }, [txt, tex]);
}

function Building() {
  const tex = useTiled("concrete_wall_008", RES);
  const ao = useLabAO();
  const concrete = useMemo(
    () => withReveal(weathered(new THREE.MeshStandardMaterial({ ...tex, color: "#d8d2c8", roughness: 1, normalScale: new THREE.Vector2(0.8, 0.8), aoMap: ao.tex, aoMapIntensity: 1 })), "building"),
    [tex, ao],
  );
  const glass = useMemo(() => withReveal(new THREE.MeshPhysicalMaterial({ color: "#2a3438", metalness: 0.1, roughness: 0.04, clearcoat: 1, transparent: true, opacity: 0.42, envMapIntensity: 1.4 }), "building"), []);
  const metal = useMemo(() => withReveal(new THREE.MeshStandardMaterial({ color: "#1d1f22", metalness: 0.8, roughness: 0.35 }), "building"), []);
  // at night the glazing glows with the lit rooms behind it
  useFrame(() => {
    const n = theme.night;
    glass.emissive.setRGB(1, 0.74, 0.45);
    glass.emissiveIntensity = 0.85 * n;
    glass.opacity = 0.42 + 0.3 * n;
  });

  const boxes = useMemo(
    () =>
      BUILDING.map(([x0, x1, y0, y1, z0, z1, k], i) => {
        const c = new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
        let geo = worldBox(x1 - x0, y1 - y0, z1 - z0, 4, c, k === "c" || k === "l" ? 0.07 : 0);
        // the baked occlusion's UVs, in the same (non-indexed) vertex order Blender was given
        const uv1 = ao.uv[String(i)];
        if (uv1) {
          geo = geo.index ? geo.toNonIndexed() : geo;
          if (uv1.length === geo.attributes.position.count * 2) geo.setAttribute("uv1", new THREE.Float32BufferAttribute(uv1, 2));
        }
        return { c, geo, k, seed: (i * 0.618) % 1 };
      }),
    [ao],
  );
  const outlines = useOutlines(boxes);
  const outlineMesh = outlines.mesh;
  // ?debug: hand the exact box geometry to tools/blender/lab_ao.py (for the baked occlusion)
  useEffect(() => {
    if (!location.search.includes("dumplab")) return;
    (window as unknown as { __labBoxes: unknown }).__labBoxes = boxes.map((b) => {
      const g = b.geo.index ? b.geo.toNonIndexed() : b.geo;
      return { k: b.k, c: b.c.toArray(), pos: Array.from(g.attributes.position.array as Float32Array).map((v) => Math.round(v * 1e4) / 1e4) };
    });
  }, [boxes]);
  // everything that never moves is merged into one mesh per material: a few draw calls instead of dozens
  const merged = useMemo(() => {
    const by: Record<"c" | "g" | "m", THREE.BufferGeometry[]> = { c: [], g: [], m: [] };
    boxes.forEach((b) => {
      if (b.k === "l") return;
      const g = b.geo.clone();
      g.translate(b.c.x, b.c.y, b.c.z);
      by[b.k].push(g.index ? g.toNonIndexed() : g);
    });
    // every piece of a group must carry the same attributes to merge (the baked UVs only exist on concrete)
    for (const list of Object.values(by)) {
      if (!list.every((g) => g.attributes.uv1)) list.forEach((g) => g.deleteAttribute("uv1"));
    }
    return (Object.keys(by) as ("c" | "g" | "m")[]).map((k) => ({ k, geo: mergeGeometries(by[k]) ?? new THREE.BufferGeometry() }));
  }, [boxes]);
  const groups = useRef<(THREE.Group | null)[]>([]);
  const lift = useRef(boxes.map(() => ({ y: 0, v: 0, r: 0, rv: 0 })));
  const hovered = useRef(-1);

  useFrame(({ camera, gl }, delta) => {
    const dt = Math.min(delta, 1 / 30);
    const s = introTime();
    // (drawn a little past 1, so the last edges finish their overshoot and settle)
    outlines.set(s < 0 ? 0 : ip(INTRO.wire, INTRO.fill) * 1.2, s < 0 ? 0 : 1 - ip(INTRO.ground + 0.3, INTRO.swoop + 0.6), theme.night, camera, gl.getPixelRatio());
    const liftBeat = s === Infinity || s < 0 ? 0 : Math.sin(Math.PI * Math.min(1, Math.max(0, (s - INTRO.lift) / (INTRO.ui + 1.0 - INTRO.lift))));
    boxes.forEach((b, i) => {
      if (b.k !== "l") return;
      const g = groups.current[i];
      if (!g) return;
      const L = lift.current[i];
      const target = liftBeat * (0.8 + b.seed * 2.2) + (hovered.current === i ? 1.2 : 0);
      const rTarget = liftBeat * (b.seed - 0.5) * 0.12 + (hovered.current === i ? 0.03 : 0);
      L.v += ((target - L.y) * 60 - L.v * 9) * dt;
      L.y += L.v * dt;
      L.rv += ((rTarget - L.r) * 60 - L.rv * 9) * dt;
      L.r += L.rv * dt;
      // only redraw the (otherwise frozen) shadows while a panel is actually moving
      if (Math.abs(L.v) > 0.01 || Math.abs(L.rv) > 0.002) viewer.shadowDirty = true;
      g.position.set(b.c.x, b.c.y + L.y, b.c.z);
      g.rotation.set(L.r * 0.5, 0, L.r);
    });
  });

  const shell = useRef<THREE.Group>(null);
  useFrame(() => {
    // up on the corridor floor the corridor is the whole world: the building's solid
    // masses would only poke through its walls
    if (shell.current) shell.current.visible = !viewer.upstairs;
  });
  return (
    <group
      ref={shell}
      onPointerMove={(e) => {
        const i = e.object.userData.box as number | undefined;
        if (i !== undefined && BUILDING[i][6] === "l" && story.t < B.heroHold) {
          e.stopPropagation();
          hovered.current = i;
        }
      }}
      onPointerOut={() => {
        hovered.current = -1;
      }}
    >
      {merged.map(({ k, geo }) => (
        <mesh key={k} geometry={geo} material={k === "g" ? glass : k === "m" ? metal : concrete} castShadow={k !== "g"} receiveShadow />
      ))}
      {boxes.map((b, i) => b.k !== "l" ? null : (
        <group
          key={i}
          ref={(g) => {
            groups.current[i] = g;
          }}
          position={b.c}
        >
          <mesh
            geometry={b.geo}
            material={b.k === "g" ? glass : b.k === "m" ? metal : concrete}
            castShadow={b.k !== "g"}
            receiveShadow
            userData={{ box: i }}
          />
        </group>
      ))}
      <primitive object={outlineMesh} />
      <primitive object={outlines.nodeMesh} />
    </group>
  );
}


/**
 * The lab's name in solid metal letters on the front of the big cantilever
 * (modelled in Blender: tools/blender/letters.py). Dark brushed metal by day;
 * backlit at night, with a halo on the concrete behind.
 */
function LabSign() {
  const { scene } = useGLTF("/assets/lab/lab-letters.glb");
  const glow = useMemo(radialTexture, []);
  const { geo, w } = useMemo(() => {
    let g: THREE.BufferGeometry | null = null;
    scene.traverse((o) => {
      if (!g && (o as THREE.Mesh).isMesh) g = (o as THREE.Mesh).geometry.clone();
    });
    const geo = g ?? new THREE.BufferGeometry();
    geo.computeBoundingBox();
    const bb = geo.boundingBox!;
    const k = 2.3 / (bb.max.y - bb.min.y);
    geo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -bb.min.z);
    geo.scale(k, k, k);
    return { geo, w: (bb.max.x - bb.min.x) * k };
  }, [scene]);
  const metal = useMemo(() => withReveal(new THREE.MeshStandardMaterial({ color: "#2a2d31", metalness: 0.85, roughness: 0.32, emissive: "#f4f8ff", emissiveIntensity: 0 }), "building"), []);
  const halo = useMemo(() => new THREE.MeshBasicMaterial({ map: glow, color: "#cfe0ff", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), [glow]);
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    const n = theme.night;
    metal.emissiveIntensity = 2.6 * n;
    halo.opacity = 0.28 * n;
    if (ref.current) ref.current.visible = !viewer.upstairs;
  });
  // the cantilever's front face: x -10.5…27.5, y 26…29.5, at z = 13
  return (
    <group ref={ref} position={[8.5, 26.6, 13.0]}>
      <mesh geometry={geo} material={metal} castShadow />
      <mesh material={halo} position={[0, 1.15, 0.02]} scale={[w * 1.45, 6.5, 1]}>
        <planeGeometry />
      </mesh>
    </group>
  );
}

/** Framed sliding glass doors with pull handles and the name above them. */
function Entrance() {
  const left = useRef<THREE.Group>(null);
  const right = useRef<THREE.Group>(null);
  const glass = useMemo(() => withReveal(new THREE.MeshPhysicalMaterial({ color: "#3a4a52", metalness: 0, roughness: 0.03, transparent: true, opacity: 0.35, clearcoat: 1 }), "building"), []);
  const frame = useMemo(() => withReveal(new THREE.MeshStandardMaterial({ color: "#15171a", metalness: 0.85, roughness: 0.3 }), "building"), []);
  const steel = useMemo(() => withReveal(new THREE.MeshStandardMaterial({ color: "#c9ccd1", metalness: 1, roughness: 0.18 }), "building"), []);
  const sign = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 160;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "rgba(0,0,0,0)";
    ctx.fillRect(0, 0, 1024, 160);
    ctx.fillStyle = "#f3efe6";
    ctx.font = '600 92px "Inter Tight", Inter, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("TOS  LABS", 512, 84);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);

  useFrame(({ camera }) => {
    // doors open as the visitor walks up the path; they stay open inside
    const open = story.t > B.heroHold ? smoothstep(20, 8, camera.position.z) : 0;
    if (left.current) left.current.position.x = -1.1 - open * 2.25;
    if (right.current) right.current.position.x = 1.1 + open * 2.25;
  });

  const leaf = (ref: React.RefObject<THREE.Group | null>, side: 1 | -1) => (
    <group ref={ref}>
      {/* frame */}
      <mesh position={[0, 2.2, 0]} material={frame}>
        <boxGeometry args={[2.2, 4.4, 0.06]} />
      </mesh>
      <mesh position={[0, 2.2, 0.035]} material={glass}>
        <boxGeometry args={[2.04, 4.24, 0.02]} />
      </mesh>
      {/* vertical pull handle */}
      <mesh position={[-side * 0.85, 1.2, 0.12]} material={steel}>
        <cylinderGeometry args={[0.018, 0.018, 1.3, 10]} />
      </mesh>
      {[0.6, 1.8].map((y) => (
        <mesh key={y} position={[-side * 0.85, y, 0.08]} rotation={[Math.PI / 2, 0, 0]} material={steel}>
          <cylinderGeometry args={[0.012, 0.012, 0.08, 8]} />
        </mesh>
      ))}
    </group>
  );

  return (
    <group position={[0, 0, 1.9]}>
      {leaf(left, -1)}
      {leaf(right, 1)}
      {/* name in brushed letters on the transom */}
      <mesh position={[0, 5.6, 0.12]}>
        <planeGeometry args={[4.2, 0.66]} />
        <meshBasicMaterial map={sign} transparent />
      </mesh>
      {/* threshold + entrance mat */}
      <mesh position={[0, 0.02, 0.8]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[4.6, 1.6]} />
        <meshStandardMaterial color="#1a1a1b" roughness={1} />
      </mesh>
    </group>
  );
}


// ── surface ageing (shader patches; they run before the reveal's own) ───────
const NOISE_GLSL = /* glsl */ `
  float wHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float wNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(wHash(i), wHash(i+vec2(1,0)), f.x), mix(wHash(i+vec2(0,1)), wHash(i+vec2(1,1)), f.x), f.y); }
  float wFbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++){ s += a * wNoise(p); p *= 2.03; a *= 0.5; } return s; }
`;

/**
 * Concrete that has lived through Lagos rainy seasons: rain streaks running down
 * from every ledge, broad weather stains, grime splashed up from the ground and
 * a faint green bloom of algae at the foot of the walls. World-space, so no two
 * panels look the same and nothing tiles.
 */
function weathered<T extends THREE.MeshStandardMaterial>(mat: T): T {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vAgeW;\nvarying vec3 vAgeN;")
      .replace("#include <worldpos_vertex>", `#include <worldpos_vertex>
        { vec4 aw = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            aw = instanceMatrix * aw;
          #endif
          vAgeW = (modelMatrix * aw).xyz; vAgeN = normalize(mat3(modelMatrix) * objectNormal); }`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vAgeW;\nvarying vec3 vAgeN;\n" + NOISE_GLSL)
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        {
          vec3 w = vAgeW;
          vec3 an = abs(normalize(vAgeN));
          float across = an.x > an.z ? w.z : w.x;           // the horizontal axis along this face
          bool up = an.y > 0.6;
          // broad stains
          float stain = wFbm(vec2(across, w.y) * 0.09 + w.x * 0.013);
          // streaks: thin vertical runs, strongest just under each storey line (every ~4.5 m)
          float drip = pow(wNoise(vec2(across * 2.6, w.y * 0.06)), 3.0);
          float ledge = 1.0 - fract(w.y / 4.5);
          float streak = drip * smoothstep(0.15, 1.0, ledge) * (up ? 0.0 : 1.0);
          // grime splashed up from the ground, and a green tinge where it stays damp
          float foot = 1.0 - smoothstep(0.0, 1.6 + 0.8 * wNoise(vec2(across * 0.4, 3.0)), w.y);
          vec3 age = vec3(1.0);
          age *= mix(0.86, 1.08, stain);
          age *= 1.0 - 0.32 * streak;
          age = mix(age, age * vec3(0.72, 0.78, 0.66), foot * 0.55);
          age *= up ? 0.92 : 1.0;                            // roofs and ledge tops catch the dirt
          diffuseColor.rgb *= age;
          roughnessFactor = clamp(roughnessFactor - streak * 0.18 - foot * 0.1, 0.4, 1.0);
        }`,
      );
  };
  mat.customProgramCacheKey = () => "tos-weathered-1";
  return mat;
}

/** Sand without visible repeats: a second, rotated sample at another scale, blended by noise, plus drifts of colour. */
function untiled<T extends THREE.MeshStandardMaterial>(mat: T): T {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vSandW;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvSandW = (modelMatrix * vec4(transformed, 1.0)).xz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vSandW;\n" + NOISE_GLSL)
      .replace(
        "#include <map_fragment>",
        `#ifdef USE_MAP
          float pick = smoothstep(0.35, 0.65, wFbm(vSandW * 0.035));
          mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
          vec4 a = texture2D(map, vMapUv);
          vec4 b = texture2D(map, rot * vMapUv * 0.43 + 0.37);
          vec4 sampledDiffuseColor = mix(a, b, pick);
          // dunes of slightly different sand, and darker, firmer ground near the road
          float drift = wFbm(vSandW * 0.012 + 4.0);
          sampledDiffuseColor.rgb *= mix(0.88, 1.1, drift);
          sampledDiffuseColor.rgb *= mix(vec3(1.0), vec3(0.9, 0.86, 0.8), smoothstep(70.0, 46.0, abs(vSandW.y - 41.0)) * 0.6);
          diffuseColor *= sampledDiffuseColor;
        #endif`,
      );
  };
  mat.customProgramCacheKey = () => "tos-sand-1";
  return mat;
}

// ── ground, road, walkway, garden ────────────────────────────────────────────
const SITE = { road: [37, 45] as const, walkW: 2.6, lawnZ: [11.5, 34] as const, half: 46 };

function groundHeight(x: number, z: number) {
  const inSite = Math.max(Math.abs(x + 30) / 100, z > 0 ? (z - 55) / 25 + 1 : -z / 40);
  const site = smoothstep(1, 1.6, inSite);
  let h = 0.35 * Math.sin(x * 0.05 + z * 0.03) + 0.2 * Math.sin(x * 0.13 - z * 0.08);
  h += smoothstep(140, 380, Math.hypot(x, z)) * (6 * Math.sin(x * 0.017 + 1.3) * Math.sin(z * 0.02) + 6);
  // behind the lab the land runs down a beach into the lagoon (Life.tsx)
  const beach = smoothstep(-150, -232, z);
  return h * site * (1 - beach) + (0.6 - 3.4 * smoothstep(-185, -232, z)) * beach;
}

function useTiled(id: string, res: "512" | "1k" | "2k" = LEAN ? "512" : "1k") {
  const t = useTexture({ map: T(id, "diff", res), normalMap: T(id, "nor", res), roughnessMap: T(id, "rough", res) });
  useLayoutEffect(() => {
    t.map.colorSpace = THREE.SRGBColorSpace;
    Object.values(t).forEach((x) => {
      x.wrapS = x.wrapT = THREE.RepeatWrapping;
      x.anisotropy = 8;
      x.needsUpdate = true;
    });
  }, [t]);
  return t;
}

/** Clone a texture set with its own repeat (texture repeat is per texture object). */
export function repeated(t: Record<string, THREE.Texture>, rx: number, ry: number) {
  const out: Record<string, THREE.Texture> = {};
  for (const [k, v] of Object.entries(t)) {
    const c = v.clone();
    c.wrapS = c.wrapT = THREE.RepeatWrapping;
    c.repeat.set(rx, ry);
    c.needsUpdate = true;
    out[k] = c;
  }
  return out as { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture };
}

function Ground() {
  const base = useTiled("coast_sand_01");
  const sand = useMemo(() => repeated(base, 160, 160), [base]);
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(1000, 1000, 180, 180);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setY(i, groundHeight(p.getX(i), p.getZ(i)) - 0.02);
    g.computeVertexNormals();
    return g;
  }, []);
  const mat = useMemo(() => withReveal(untiled(new THREE.MeshStandardMaterial({ ...sand, color: "#e3cfad", roughness: 1 })), "ground"), [sand]);
  return <mesh geometry={geo} material={mat} receiveShadow />;
}

function Plane({ w, d, x, z, y, mat }: { w: number; d: number; x: number; z: number; y: number; mat: THREE.Material }) {
  return (
    <mesh position={[x, y, z]} rotation={[-Math.PI / 2, 0, 0]} material={mat} receiveShadow>
      <planeGeometry args={[w, d]} />
    </mesh>
  );
}

function Site() {
  const asphalt = useTiled("asphalt_02");
  const pavers = useTiled("concrete_pavers_02");
  const lawn = useTiled("aerial_grass_rock");
  const kerbTex = useTiled("concrete_wall_008", RES);
  const [r0, r1] = SITE.road;
  const roadW = 260;
  const walkZ0 = 10.5;
  const walkZ1 = r0 - 2.6;

  const mats = useMemo(() => {
    const std = (t: ReturnType<typeof repeated>, color: string, rough = 1) => withReveal(new THREE.MeshStandardMaterial({ ...t, color, roughness: rough }), "ground");
    return {
      road: std(repeated(asphalt, roadW / 5, (r1 - r0) / 5), "#8d8d8d"),
      walk: std(repeated(pavers, SITE.walkW, (walkZ1 - walkZ0) / 2), "#ddd8ce"),
      sidewalk: std(repeated(pavers, roadW / 2, 1.3), "#ddd8ce"),
      court: std(repeated(pavers, 40, 4.5), "#ddd8ce"),
      grassBed: std(repeated(lawn, 6, 4), "#6f8a3c"),
      kerb: std(repeated(kerbTex, 1, 1), "#cfcac0"),
      paint: withReveal(new THREE.MeshStandardMaterial({ color: "#f2efe6", roughness: 0.7 }), "ground"),
    };
  }, [asphalt, pavers, lawn, kerbTex, r0, r1, walkZ1]);

  const dashes = useMemo(() => Array.from({ length: 26 }, (_, i) => -roadW / 2 + 5 + i * 10), []);

  return (
    <group>
      {/* a short stretch of road */}
      <Plane w={roadW} d={r1 - r0} x={0} z={(r0 + r1) / 2} y={0.02} mat={mats.road} />
      {dashes.map((x) => (
        <Plane key={x} w={3} d={0.15} x={x} z={(r0 + r1) / 2} y={0.035} mat={mats.paint} />
      ))}
      {[-2.4, -1.4, -0.4, 0.6, 1.6].map((x) => (
        <Plane key={`z${x}`} w={0.55} d={r1 - r0 - 1.2} x={x + 0.27} z={(r0 + r1) / 2} y={0.036} mat={mats.paint} />
      ))}
      <Plane w={roadW} d={0.12} x={0} z={r0 + 0.4} y={0.035} mat={mats.paint} />
      <Plane w={roadW} d={0.12} x={0} z={r1 - 0.4} y={0.035} mat={mats.paint} />
      <Plane w={roadW} d={2.6} x={0} z={r0 - 1.3} y={0.16} mat={mats.sidewalk} />
      <Plane w={roadW} d={2.6} x={0} z={r1 + 1.3} y={0.16} mat={mats.sidewalk} />
      {[r0, r1].map((z) => (
        <mesh key={z} position={[0, 0.08, z]} material={mats.kerb} receiveShadow>
          <boxGeometry args={[roadW, 0.16, 0.25]} />
        </mesh>
      ))}
      {/* forecourt under the portico, and the walkway out to the street */}
      <Plane w={SITE.half * 2 + 40} d={walkZ0 - 2} x={-20} z={(walkZ0 + 2) / 2} y={0.04} mat={mats.court} />
      <Plane w={SITE.walkW * 2} d={walkZ1 - walkZ0} x={0} z={(walkZ0 + walkZ1) / 2} y={0.05} mat={mats.walk} />
      {/* lawns with concrete edging */}
      {[-1, 1].map((side) => {
        const x0 = side * (SITE.walkW + 0.3);
        const x1 = side * SITE.half;
        const cx = (x0 + x1) / 2;
        const w = Math.abs(x1 - x0);
        const zc = (SITE.lawnZ[0] + SITE.lawnZ[1]) / 2;
        const d = SITE.lawnZ[1] - SITE.lawnZ[0];
        return (
          <group key={side}>
            <Plane w={w} d={d} x={cx} z={zc} y={0.03} mat={mats.grassBed} />
            <mesh position={[side * (SITE.walkW + 0.15), 0.18, zc]} material={mats.kerb} castShadow receiveShadow>
              <boxGeometry args={[0.3, 0.36, d]} />
            </mesh>
            <mesh position={[cx, 0.18, SITE.lawnZ[1]]} material={mats.kerb} castShadow receiveShadow>
              <boxGeometry args={[w, 0.36, 0.3]} />
            </mesh>
            <mesh position={[cx, 0.18, SITE.lawnZ[0]]} material={mats.kerb} castShadow receiveShadow>
              <boxGeometry args={[w, 0.36, 0.3]} />
            </mesh>
          </group>
        );
      })}
      <ExteriorOnly>
        {!OFF.has("grass") && <Grass
          sunDir={SUN}
          count={qCount(30000, "grass")}
          areas={[
            { x0: -SITE.half + 0.4, x1: -(SITE.walkW + 0.7), z0: SITE.lawnZ[0] + 0.4, z1: SITE.lawnZ[1] - 0.4 },
            { x0: SITE.walkW + 0.7, x1: SITE.half - 0.4, z0: SITE.lawnZ[0] + 0.4, z1: SITE.lawnZ[1] - 0.4 },
          ]}
        />}
      </ExteriorOnly>
      <Bollards z0={SITE.lawnZ[0] + 1} z1={SITE.lawnZ[1] - 1} />
      <StreetLamps z={r0 - 2.2} />
    </group>
  );
}

/** Hides its children once the camera is inside the building. */
function ExteriorOnly({ children }: { children: React.ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    if (ref.current) ref.current.visible = !viewer.inside;
  });
  return <group ref={ref}>{children}</group>;
}

function Bollards({ z0, z1 }: { z0: number; z1: number }) {
  const zs = useMemo(() => {
    const out: number[] = [];
    for (let z = z0; z <= z1; z += 4) out.push(z);
    return out;
  }, [z0, z1]);
  const body = useMemo(() => new THREE.MeshStandardMaterial({ color: "#2a2a2c", metalness: 0.6, roughness: 0.4 }), []);
  return (
    <group>
      {zs.flatMap((z) =>
        [-1, 1].map((s) => (
          <group key={`${z}${s}`} position={[s * (SITE.walkW + 0.6), 0, z]}>
            <mesh position={[0, 0.45, 0]} material={body}>
              <boxGeometry args={[0.18, 0.9, 0.18]} />
            </mesh>
            <mesh position={[-s * 0.092, 0.78, 0]}>
              <boxGeometry args={[0.01, 0.14, 0.12]} />
              <meshBasicMaterial color={[4, 3.3, 2.2]} />
            </mesh>
          </group>
        )),
      )}
    </group>
  );
}

function StreetLamps({ z }: { z: number }) {
  const xs = [-55, -25, 25, 55];
  const pole = useMemo(() => new THREE.MeshStandardMaterial({ color: "#3a3a3d", metalness: 0.7, roughness: 0.35 }), []);
  const head = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1), side: THREE.DoubleSide }), []);
  const pool = useMemo(
    () => new THREE.MeshBasicMaterial({ map: radialTexture(), color: new THREE.Color(0.55, 0.4, 0.22), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
    [],
  );
  useFrame(() => {
    const n = theme.night;
    // a pale lens by day; a bright warm lamp (which blooms) at night
    head.color.setRGB(1.1 + 8 * n, 1.05 + 6.6 * n, 1 + 4.8 * n);
    // kept dark until the site has drawn itself in
    pool.opacity = n * ip(INTRO.ground, INTRO.swoop);
  });
  return (
    <group>
      {xs.map((x) => (
        <group key={x} position={[x, 0, z]}>
          <mesh position={[0, 4.5, 0]} material={pole} castShadow>
            <cylinderGeometry args={[0.08, 0.12, 9, 10]} />
          </mesh>
          <mesh position={[0, 8.95, 1.1]} material={pole}>
            <boxGeometry args={[0.35, 0.12, 2.4]} />
          </mesh>
          <mesh position={[0, 8.87, 2.0]} rotation={[Math.PI / 2, 0, 0]} material={head}>
            <planeGeometry args={[0.28, 0.7]} />
          </mesh>
          {/* the pool of light it throws on the pavement and road */}
          <mesh position={[0, 0.2, 2.4]} rotation={[-Math.PI / 2, 0, 0]} material={pool}>
            <planeGeometry args={[13, 13]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

// ── vegetation + rocks (photo-scanned, CC0 from Poly Haven) ──────────────────
type Placement = { id: string; p: [number, number, number]; s: number; r: number };

function placements(): Placement[] {
  const out: Placement[] = [];
  let seed = 41;
  const r = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  for (const [x, z] of [
    [-34, 18],
    [-20, 28],
    [-40, 30],
    [24, 17],
    [38, 27],
    [16, 30],
  ])
    out.push({ id: "quiver_tree_02", p: [x, 0, z], s: 1.6 + r() * 0.6, r: r() * 6 });
  for (let z = 13; z < 33; z += 3.2)
    for (const side of [-1, 1]) {
      const ids = ["shrub_02", "shrub_03", "shrub_04"];
      // set well back from the walkway kerb, so nothing spills onto the paving
      out.push({ id: ids[Math.floor(r() * 3)], p: [side * (SITE.walkW + 2.8 + r() * 0.5), 0, z + r()], s: 0.85 + r() * 0.3, r: r() * 6 });
    }
  for (let x = -40; x <= 40; x += 5) if (Math.abs(x) > 7) out.push({ id: "fern_02", p: [x + r(), 0, SITE.lawnZ[0] + 1.9 + r() * 0.4], s: 1.1 + r() * 0.3, r: r() * 6 });
  for (const [x, z, s] of [
    [-12, 22, 0.9],
    [-30, 13.5, 1.1],
    [11, 24, 1.0],
    [33, 32, 0.8],
  ])
    out.push({ id: "namaqualand_boulder_03", p: [x, 0, z], s, r: r() * 6 });
  // greenery spilling over the terrace planters
  for (let x = -36.5; x <= -10.5; x += 2.2) out.push({ id: "shrub_03", p: [x + r() * 0.6, 16.55, 11.1], s: 0.75 + r() * 0.3, r: r() * 6 });
  for (let x = -2.5; x <= 18.5; x += 2.4) out.push({ id: "shrub_02", p: [x + r() * 0.6, 21.45, 9.75], s: 0.6 + r() * 0.25, r: r() * 6 });
  return out;
}

function scatterRocks(): Placement[] {
  const out: Placement[] = [];
  let seed = 77;
  const r = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  const ids = ["rock_07", "rock_09", "stone_01"];
  for (let i = 0; i < qCount(30); i++) {
    const x = (r() - 0.5) * 260;
    const z = r() > 0.5 ? 55 + r() * 70 : -40 - r() * 90;
    if (x < -125 && z < 10) continue;
    out.push({ id: ids[i % 3], p: [x, groundHeight(x, z), z], s: 0.6 + r() * r() * 2.5, r: r() * 6 });
  }
  return out;
}

/**
 * Every copy of a model drawn in one call per model part (instancing), growing
 * in as the ground ripple reaches it during the intro.
 */
function InstancedModel({ id, list }: { id: string; list: Placement[] }) {
  const { scene } = useGLTF(MODEL(id));
  const tall = id === "quiver_tree_02" || id.includes("boulder");
  const parts = useMemo(() => {
    const out: { geo: THREE.BufferGeometry; mat: THREE.Material | THREE.Material[]; local: THREE.Matrix4 }[] = [];
    scene.updateMatrixWorld(true);
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) out.push({ geo: m.geometry, mat: m.material, local: m.matrixWorld.clone() });
    });
    return out;
  }, [scene]);
  const refs = useRef<(THREE.InstancedMesh | null)[]>([]);
  const settled = useRef(false);
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3(), e: new THREE.Euler() }), []);
  const dists = useMemo(() => list.map((pl) => Math.hypot(pl.p[0], pl.p[2])), [list]);

  useFrame(() => {
    const R = REVEAL.uGroundR.value;
    if (settled.current && R > 1000) return; // static after the intro: no per-frame work
    let all = true;
    list.forEach((pl, i) => {
      const k = Math.max(0.001, smoothstep(dists[i] - 2, dists[i] + 8, R));
      if (k < 1) all = false;
      tmp.p.set(...pl.p);
      tmp.q.setFromEuler(tmp.e.set(0, pl.r, 0));
      tmp.s.setScalar(pl.s * k);
      tmp.m.compose(tmp.p, tmp.q, tmp.s);
      parts.forEach((part, j) => {
        const mesh = refs.current[j];
        if (!mesh) return;
        mesh.setMatrixAt(i, new THREE.Matrix4().multiplyMatrices(tmp.m, part.local));
      });
    });
    refs.current.forEach((m) => {
      if (m) {
        m.instanceMatrix.needsUpdate = true;
        m.computeBoundingSphere();
      }
    });
    if (all && R > 1000) settled.current = true;
  });

  return (
    <>
      {parts.map((part, j) => (
        <instancedMesh
          key={j}
          ref={(m) => {
            refs.current[j] = m;
          }}
          args={[part.geo, part.mat, list.length]}
          castShadow={tall}
          receiveShadow
        />
      ))}
    </>
  );
}

function Vegetation() {
  const groups = useMemo(() => {
    const by = new Map<string, Placement[]>();
    for (const pl of [...placements(), ...scatterRocks()]) {
      if (!by.has(pl.id)) by.set(pl.id, []);
      by.get(pl.id)!.push(pl);
    }
    return [...by.entries()];
  }, []);
  return (
    <ExteriorOnly>
      {groups.map(([id, list]) => (
        <InstancedModel key={id} id={id} list={list} />
      ))}
    </ExteriorOnly>
  );
}

// ── people: guards on the paving, passers-by in the distance ────────────────
function Walker({ path, speed, phase, still, outfit = "guard", facing = 0 }: { path: [number, number][]; speed: number; phase: number; still?: boolean; outfit?: "guard" | "suit"; facing?: number }) {
  const ref = useRef<THREE.Group>(null);
  const curve = useMemo(() => (path.length > 1 ? new THREE.CatmullRomCurve3(path.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, "centripetal") : null), [path]);
  const len = useMemo(() => curve?.getLength() ?? 1, [curve]);
  const p = useMemo(() => new THREE.Vector3(), []);
  const tan = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ clock }) => {
    const g = ref.current;
    if (!g) return;
    const k = smoothstep(4, 14, REVEAL.uGroundR.value - Math.hypot(path[0][0], path[0][1]));
    g.scale.setScalar(Math.max(0.001, k));
    if (still || !curve) {
      g.position.set(path[0][0], 0.04, path[0][1]);
      g.rotation.y = facing;
      return;
    }
    const u = ((clock.elapsedTime * speed) / len + phase) % 1;
    curve.getPointAt(u, p);
    curve.getTangentAt(u, tan);
    g.position.set(p.x, 0.16, p.z);
    g.rotation.y = Math.atan2(tan.x, tan.z);
  });
  return (
    <group ref={ref}>
      {outfit === "guard" ? <Soldier walking={!still} speed={speed} /> : <GuardModel walk={still ? 0 : 1} stance={still ? 1 : 0} pace={speed / 1.4} outfit={outfit} />}
    </group>
  );
}

function People() {
  return (
    <ExteriorOnly>
      {/* two guards posted at the entrance */}
      <Walker path={[[-4.4, 4.6]]} speed={0} phase={0} still facing={0.1} />
      <Walker path={[[4.4, 4.6]]} speed={0} phase={0} still facing={-0.1} />
      {/* people going about their day on the pavements (they load after the scene appears) */}
      <Suspense fallback={null}>
        <Warm>
        <group position={[0, 0.16, 0]}>
          <Stroller avatar="male_adult_03" motion="m_walk_neutral_01" path={[[-42, 35.4], [42, 35.4], [42, 36.0], [-42, 36.0]]} speed={1.25} phase={0.15} />
          <Stroller avatar="female_adult_09" motion="f_walk_neutral_01" path={[[-42, 35.9], [42, 35.9], [42, 35.3], [-42, 35.3]]} speed={1.15} phase={0.62} height={1.66} />
          <Stroller avatar="male_adult_08" motion="m_walk_neutral_01" path={[[-60, 46.5], [60, 46.5], [60, 47.2], [-60, 47.2]]} speed={1.35} phase={0.4} />
          <Stroller avatar="female_adult_15" motion="f_walk_neutral_01" path={[[42, 34.9], [-42, 34.9], [-42, 35.5], [42, 35.5]]} speed={1.1} phase={0.33} height={1.64} />
          <Stroller avatar="male_adult_14" motion="m_walk_neutral_01" path={[[60, 47.6], [-60, 47.6], [-60, 47.0], [60, 47.0]]} speed={1.3} phase={0.8} />
          <Stroller avatar="female_adult_09" motion="f_walk_neutral_01" path={[[-60, 47.3], [60, 47.3], [60, 46.8], [-60, 46.8]]} speed={1.2} phase={0.05} height={1.68} />
          <group position={[-24.2, 0, 35.1]} rotation={[0, Math.PI * 0.85, 0]}>
            <Person avatar="male_adult_14" motion="m_cell_phone_talk_01" />
          </group>
          {/* two friends catching up by the gate */}
          <group position={[4.3, 0, 34.6]} rotation={[0, -Math.PI / 2 + 0.3, 0]}>
            <Person avatar="male_adult_08" motion="m_gestic_talk_neutral_01" />
          </group>
          <group position={[5.5, 0, 34.9]} rotation={[0, Math.PI / 2 + 0.2, 0]}>
            <Person avatar="female_adult_15" motion="f_idle_neutral_01" height={1.65} />
          </group>
        </group>
        </Warm>
      </Suspense>
    </ExteriorOnly>
  );
}

// ── sky, clouds, air ─────────────────────────────────────────────────────────
function Sky({ active }: { active: boolean }) {
  const hdr = useLoader(HDRLoader, HDRI);
  const mat = useMemo(() => {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    return new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { map: { value: hdr }, uMix: { value: 0 }, uFlat: { value: new THREE.Color("#c4c3bf") }, uNight: { value: 0 } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
      fragmentShader: `uniform sampler2D map; uniform float uMix; uniform vec3 uFlat; uniform float uNight; varying vec3 vDir;
        float hash(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        void main(){
          vec3 d = normalize(vDir);
          vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.14159265 + 0.5);
          vec3 day = texture2D(map, uv).rgb * 0.85;
          // night: deep blue overhead, a faint glow on the horizon, the clouds barely there
          float up = clamp(d.y, 0.0, 1.0);
          vec3 night = mix(vec3(0.075, 0.09, 0.14), vec3(0.006, 0.012, 0.03), pow(up, 0.45));
          night += day * vec3(0.03, 0.035, 0.05);
          // stars
          vec3 cell = floor(d * 260.0);
          float h = hash(cell);
          float star = step(0.9965, h) * smoothstep(0.42, 0.0, length(fract(d * 260.0) - 0.5)) * smoothstep(0.02, 0.25, d.y);
          night += star * (0.6 + 1.4 * hash(cell + 7.0)) * vec3(0.9, 0.95, 1.0);
          // the moon, with a soft halo
          vec3 moonDir = normalize(vec3(0.42, 0.36, -0.83));
          float m = dot(d, moonDir);
          night += smoothstep(0.99955, 0.9997, m) * vec3(2.6, 2.5, 2.2) + pow(max(m, 0.0), 300.0) * vec3(0.12, 0.14, 0.2);
          vec3 sky = mix(day, night, uNight);
          gl_FragColor = vec4(mix(uFlat, sky, uMix), 1.0);
          #include <colorspace_fragment>
        }`,
    });
  }, [hdr]);
  const { scene } = useThree();
  useFrame(() => {
    const n = theme.night;
    mat.uniforms.uMix.value = ip(INTRO.swoop - 0.4, INTRO.swoop + 1.2);
    mat.uniforms.uNight.value = n;
    // the backdrop behind the intro's outlines: pale stone by day, ink by night
    (mat.uniforms.uFlat.value as THREE.Color).setRGB(0.553 - 0.548 * n, 0.549 - 0.543 * n, 0.522 - 0.513 * n);
    // the photographed sky lights the scene less at night
    if (active) scene.environmentIntensity = 0.9 - 0.72 * n;
  });
  return (
    <>
      {active && <Environment map={hdr} environmentIntensity={0.9} />}
      <mesh material={mat} scale={1500} frustumCulled={false}>
        <sphereGeometry args={[1, 48, 24]} />
      </mesh>
    </>
  );
}

/** Drifting banks of soft cloud in front of the photographed sky, for depth and motion. */
function SkyClouds() {
  const tex = useMemo(puffTexture, []);
  const group = useRef<THREE.Group>(null);
  const banks = useMemo(() => {
    let s = 13;
    const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    return Array.from({ length: Math.round(18 * Q.clouds) }, () => ({
      p: new THREE.Vector3((r() - 0.5) * 900, 70 + r() * 110, -250 - r() * 350),
      s: 90 + r() * 160,
      o: 0.25 + r() * 0.3,
      v: 1 + r() * 2,
      rot: r() * 6,
    }));
  }, []);
  useFrame(({ clock }) => {
    const g = group.current;
    if (!g) return;
    const on = ip(INTRO.swoop - 0.2, INTRO.swoop + 1.4);
    g.visible = !viewer.inside && on > 0.01;
    g.children.forEach((c, i) => {
      const b = banks[i];
      c.position.x = ((b.p.x + clock.elapsedTime * b.v + 450) % 900) - 450;
      const m = (c as THREE.Sprite).material as THREE.SpriteMaterial;
      m.opacity = b.o * on * (1 - 0.55 * theme.night);
      m.color.setRGB(0.98 - 0.8 * theme.night, 0.97 - 0.77 * theme.night, 0.95 - 0.68 * theme.night);
    });
  });
  return (
    <group ref={group}>
      {banks.map((b, i) => (
        <sprite key={i} position={b.p} scale={[b.s, b.s * 0.42, 1]}>
          <spriteMaterial map={tex} color="#fbf8f2" transparent depthWrite={false} fog={false} rotation={b.rot * 0.05} />
        </sprite>
      ))}
    </group>
  );
}

/** A web of lines and points around the building, drawn on with the outlines. */
function Plexus() {
  const { geo, points, mat, pmat } = useMemo(() => {
    let s = 9;
    const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < qCount(150); i++) pts.push(new THREE.Vector3((r() - 0.5) * 260 - 20, r() * 90, (r() - 0.5) * 200));
    const pos: number[] = [];
    const order: number[] = [];
    pts.forEach((a, i) => {
      let n = 0;
      for (let j = i + 1; j < pts.length && n < 3; j++)
        if (a.distanceTo(pts[j]) < 34) {
          const o = r();
          pos.push(a.x, a.y, a.z, pts[j].x, pts[j].y, pts[j].z);
          order.push(o, o);
          n++;
        }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("aOrder", new THREE.Float32BufferAttribute(order, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uDraw: { value: 0 }, uOpacity: { value: 0 } },
      vertexShader: `attribute float aOrder; varying float vO; void main(){ vO = aOrder; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform float uDraw; uniform float uOpacity; varying float vO; void main(){ if (vO > uDraw) discard; gl_FragColor = vec4(vec3(1.0), uOpacity); }`,
    });
    return {
      geo: g,
      points: new THREE.BufferGeometry().setFromPoints(pts),
      mat,
      pmat: new THREE.PointsMaterial({ color: "#ffffff", size: 1.2, transparent: true, opacity: 0, depthWrite: false }),
    };
  }, []);
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const o = ip(INTRO.wire, INTRO.fill) * (1 - ip(INTRO.swoop, INTRO.swoop + 1.0));
    mat.uniforms.uDraw.value = ip(INTRO.wire, INTRO.ground);
    mat.uniforms.uOpacity.value = o * (0.32 + Math.sin(clock.elapsedTime * 7) * 0.04);
    pmat.opacity = o * 0.8;
    if (ref.current) ref.current.visible = o > 0.005;
  });
  return (
    <group ref={ref}>
      <lineSegments geometry={geo} material={mat} frustumCulled={false} />
      <points geometry={points} material={pmat} />
    </group>
  );
}

function Air() {
  const motes = useMemo(() => {
    const box = new THREE.Vector3(140, 28, 120);
    const center = new THREE.Vector3(-10, 12, 25);
    return { geo: dustGeometry(qCount(1800), box, center, 3), mat: dustMaterial({ color: "#f2e4c8", size: 0.45, opacity: 0.35, box, center, wind: new THREE.Vector3(2.4, 0.2, 0.4), turbulence: 1.1 }) };
  }, []);
  // sand drifting across the open ground behind the site
  const drift = useMemo(() => {
    const box = new THREE.Vector3(260, 1.8, 100);
    const center = new THREE.Vector3(-20, 0.7, -110);
    return { geo: dustGeometry(qCount(3000), box, center, 7), mat: dustMaterial({ color: "#d9be93", size: 0.35, opacity: 0.6, box, center, wind: new THREE.Vector3(9, 0.1, 1.2), turbulence: 0.3 }) };
  }, []);
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const on = ip(INTRO.swoop, INTRO.swoop + 1.5);
    for (const m of [motes.mat, drift.mat]) m.uniforms.uTime.value = clock.elapsedTime;
    motes.mat.uniforms.uOpacity.value = 0.35 * on * (1 + prog(story.t, B.heroHold, B.doors) * 0.6);
    drift.mat.uniforms.uOpacity.value = 0.6 * on;
    if (ref.current) ref.current.visible = !viewer.inside;
  });
  return (
    <group ref={ref}>
      <points geometry={motes.geo} material={motes.mat} frustumCulled={false} />
      <points geometry={drift.geo} material={drift.mat} frustumCulled={false} />
    </group>
  );
}

/**
 * Mounts its children only once the intro has played, so they never compete
 * with it. Then one at a time, so the rooms are never all built in the same frame.
 */
function AfterStart({ children }: { children: ReactNode }) {
  const list = Children.toArray(children);
  const [n, setN] = useState(0);
  const next = useRef(0);
  useFrame(() => {
    const now = performance.now();
    if (n >= list.length || introTime() < INTRO.done || now < next.current) return;
    next.current = now + 450;
    setN((k) => Math.min(list.length, k + 1));
  });
  return <group>{list.slice(0, n)}</group>;
}

// ── intro driver, camera tracking, frozen shadows ────────────────────────────
function Director() {
  const { gl, camera } = useThree();
  useEffect(() => {
    // everything inside this Suspense boundary has loaded; the show starts once
    // its shaders are compiled (see Precompile in Scene.tsx)
    intro.assets = true;
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    return () => {
      gl.shadowMap.autoUpdate = true;
    };
  }, [gl]);
  useFrame(() => {
    const s = introTime();
    const top = 60;
    viewer.z = camera.position.z;
    viewer.inside = camera.position.z < 1.4 && story.t > B.heroHold;
    viewer.upstairs = viewer.inside && camera.position.y > 6;
    if (s < 0) {
      REVEAL.uRevealY.value = 999;
      REVEAL.uGroundR.value = 0;
      return;
    }
    const filling = ip(INTRO.fill, INTRO.ground + 0.2);
    REVEAL.uRevealY.value = s === Infinity ? -10 : s < INTRO.fill ? 999 : top - (top + 2) * filling;
    REVEAL.uWhite.value = 1 - ip(INTRO.ground, INTRO.swoop + 0.6);
    REVEAL.uGroundR.value = s === Infinity ? 5000 : 2 + 900 * Math.pow(ip(INTRO.ground, INTRO.swoop + 1.6), 2.2);
    // shadows are static after the intro: only redraw them while things are moving
    // a refresh asked for while upstairs (building hidden) waits until we're back down
    // and never during the intro itself (one redraw once it ends), so it plays smoothly
    if (viewer.shadowDirty && !viewer.upstairs && (s >= INTRO.done || s < 0)) {
      gl.shadowMap.needsUpdate = true;
      viewer.shadowDirty = false;
    }

  });
  return null;
}

/** Scroll units: the street is behind you once you're well into the gallery; the ground floor and upstairs once you're in the server room. */
const OUTSIDE_UNTIL = B.galleryStart + 0.8;
const INDOORS_UNTIL = B.serverStart + 1.2;

export function Desert({ visible }: { visible: boolean }) {
  return (
    <group visible={visible}>
      {/* only what the opening shot needs blocks the loader… */}
      <Suspense fallback={null}>
        <Sky active={visible} />
        <Building />
        <Entrance />
        <Suspense fallback={null}>
          <Warm><LabSign /></Warm>
        </Suspense>
        <ExteriorDetails />
        <Ground />
        <Site />
        {!OFF.has("skyclouds") && <SkyClouds />}
        {/* Lagos across the water: the lagoon, the city's towers and a bridge (Life.tsx) */}
        <Lagoon />
        <Skyline />
        {/* the neighbourhood either side of the plot: Lagos storey buildings, poles and wires (City.tsx) */}
        {!OFF.has("city") && <StoreyBuildings />}
        {/* …and the dream over it: a whale of light swimming through the sky (Dream.tsx) */}
        {!OFF.has("dream") && <Dream />}
        {!OFF.has("air") && <Air />}
        {!OFF.has("plexus") && <Plexus />}
        <Director />
        {/* the holidays: snow falling around you outside (season.ts) */}
        {season.available && <Snow />}
      </Suspense>
      {/* …everything else streams in behind the intro, each part on its own */}
      {/* streamed in after the intro, in the order you reach them */}
      {/* (each part is held in memory only around its stretch of the story: the street while
          you're outside, the ground floor and upstairs until you're in the server room; see Stream.tsx) */}
      <AfterStart>
        <During to={INDOORS_UNTIL}>
          <Suspense fallback={null}>
            {!OFF.has("lobby") && <Warm><Lobby /></Warm>}
          </Suspense>
        </During>
        <During to={OUTSIDE_UNTIL}>
          <Suspense fallback={null}>
            {!OFF.has("people") && <Warm><People /></Warm>}
          </Suspense>
        </During>
        <During to={OUTSIDE_UNTIL}>
          <Suspense fallback={null}>
            {!OFF.has("traffic") && <Warm><Traffic /><Birds /><Roadside /></Warm>}
          </Suspense>
        </During>
        <During to={OUTSIDE_UNTIL}>
          <Suspense fallback={null}>
            {!OFF.has("vegetation") && <Warm><Vegetation /></Warm>}
          </Suspense>
        </During>
        <During to={INDOORS_UNTIL}>
          <Suspense fallback={null}>
            {!OFF.has("gallery") && <Warm><Gallery /></Warm>}
          </Suspense>
        </During>
        {/* the lift on the right and the corridor of project rooms upstairs */}
        <During to={INDOORS_UNTIL}>{!OFF.has("upstairs") && <Warm><Upstairs /></Warm>}</During>
        {season.available && <During to={OUTSIDE_UNTIL}><Warm><ChristmasTree /></Warm></During>}
      </AfterStart>
    </group>
  );
}
