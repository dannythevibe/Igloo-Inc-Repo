import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { activeScene, B, CARD, cardProgress, coinFlip, PLAN, SERVER, type FlipState } from "./timeline";
import { smoothstep, story, viewer } from "./store";
import { Q } from "./quality";

/**
 * One light rig for the whole site. The number and type of lights never
 * changes; each scene just moves, recolours and dims them. Changing the light
 * count forces every material to recompile (the stutter you feel when walking
 * from room to room), so keeping it fixed is what keeps the walk smooth.
 *
 *   1 ambient · 1 hemisphere · 1 sun (shadows) · 1 spot · 6 points
 */

const POINTS = 6;
const SUN = new THREE.Vector3(-0.55, 0.75, 0.6).normalize();
const PZ = SERVER.presenterZ;
const G = PLAN.gallery;

type P = { pos: [number, number, number]; color: string; intensity: number; distance: number; decay?: number };

export function LightRig() {
  const ambient = useRef<THREE.AmbientLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const sun = useRef<THREE.DirectionalLight>(null);
  const spot = useRef<THREE.SpotLight>(null);
  const pts = useRef<(THREE.PointLight | null)[]>([]);
  const { scene } = useThree();
  const flip = useMemo<FlipState>(() => ({ pos: new THREE.Vector3(), rotX: 0, rotY: 0, scale: 0.09, dark: 0 }), []);
  const tmp = useMemo(() => new THREE.Color(), []);

  useLayoutEffect(() => {
    const s = sun.current;
    const sp = spot.current;
    if (s) {
      s.target.position.set(-40, 10, 0);
      scene.add(s.target);
    }
    if (sp) scene.add(sp.target);
    return () => {
      if (s) scene.remove(s.target);
      if (sp) scene.remove(sp.target);
    };
  }, [scene]);

  useFrame(({ camera }) => {
    const t = story.t;
    const sc = activeScene(t);
    const cam = camera.position;
    const set: P[] = [];
    let amb = { i: 0, c: "#ffffff" };
    let hem = { i: 0, sky: "#ffffff", ground: "#000000" };
    let sunI = 0;
    let spotOn = { i: 0, pos: [0, 0, 0] as [number, number, number], target: [0, 0, 0] as [number, number, number], color: "#ffffff" };

    if (sc === "desert") {
      sunI = 3.0;
      // weights: in the lobby vs. in the gallery wing
      const inside = viewer.inside ? 1 : 0;
      const gw = inside * (1 - smoothstep(-40, -33, cam.x));
      const lw = inside * (1 - gw);
      hem = { i: 0.35, sky: "#dfe6ee", ground: "#b49a74" };
      amb = { i: 0.15 * lw + 0.42 * gw, c: "#fff1df" };
      // lobby: reception, lounge, the bright side, and the mouth of the gallery
      set.push({ pos: [0, 3.9, -8.5], color: "#ffd8a8", intensity: 16 * lw, distance: 14, decay: 1.7 });
      set.push({ pos: [-24, 6, -5], color: "#ffe2bf", intensity: 14 * lw, distance: 18, decay: 1.6 });
      set.push({ pos: [8, 7, -4], color: "#ffe9cf", intensity: 10 * lw + 4 * (1 - inside) * smoothstep(40, 10, cam.z), distance: 18, decay: 1.6 });
      // gallery: three soft lights travel with the visitor
      for (let i = 0; i < 3; i++) {
        const x = Math.min(G.x1 - 2, cam.x - 4 - i * 10);
        set.push({ pos: [x, 8.5, G.axisZ + (i % 2 ? 4 : -4)], color: "#ffe8cc", intensity: 26 * gw, distance: 22, decay: 1.6 });
      }
    } else if (sc === "server") {
      coinFlip(t, flip);
      const room = 1 - flip.dark;
      amb = { i: 0.38 * room, c: "#c9d6ee" };
      hem = { i: 0.45 * room, sky: "#dfe8ff", ground: "#20262f" };
      spotOn = { i: 70 * room, pos: [1.4, 3.4, PZ + 4], target: [0, 1.3, PZ], color: "#f1f4ff" };
      set.push({ pos: [0, 2.4, PZ - 2], color: "#4d86ff", intensity: 16 * room, distance: 9 });
      for (let i = 0; i < 3; i++) {
        const z = Math.max(PZ + 2, Math.min(-2, cam.z - 2 - i * 7));
        set.push({ pos: [0, 2.9, z], color: "#e4ecff", intensity: 10 * room, distance: 10, decay: 1.5 });
      }
      // the coin scene's light arrives with the coin, so the hand-off has no jump
      const k = flip.scale;
      const s = k * k * 4 * flip.dark;
      set.push({ pos: [flip.pos.x + 3 * k, flip.pos.y + 2 * k, flip.pos.z + 4 * k], color: "#9fd8ff", intensity: 18 * s, distance: 20 });
      set.push({ pos: [flip.pos.x - 3 * k, flip.pos.y - k, flip.pos.z + 3 * k], color: "#ff9a5a", intensity: 10 * s, distance: 16 });
    } else {
      // the coin, the products, then down into the green room
      const green = smoothstep(B.greenStart - 0.4, B.greenStart + 0.6, t);
      const y = -cardProgress(t) * CARD.rise;
      amb = { i: 0.15 * (1 - green) + 0.1 * green, c: green > 0.5 ? "#7dffb0" : "#ffffff" };
      set.push({ pos: [3, 2, 4], color: "#9fd8ff", intensity: 18 * (1 - green), distance: 20 });
      set.push({ pos: [-3, -1, 3], color: "#ff9a5a", intensity: 10 * (1 - green), distance: 16 });
      set.push({ pos: [0, y, -8], color: "#c58bff", intensity: 12 * (t > B.pass - 0.5 ? 1 : 0) * (1 - green), distance: 10 });
      set.push({ pos: [0, B.greenY + 4, 2], color: "#4dff8a", intensity: 16 * green, distance: 18 });
    }

    ambient.current?.color.set(amb.c);
    if (ambient.current) ambient.current.intensity = amb.i;
    if (hemi.current) {
      hemi.current.intensity = hem.i;
      hemi.current.color.set(hem.sky);
      hemi.current.groundColor.set(hem.ground);
    }
    if (sun.current) sun.current.intensity = sunI;
    const sp = spot.current;
    if (sp) {
      sp.intensity = spotOn.i;
      sp.position.set(...spotOn.pos);
      sp.target.position.set(...spotOn.target);
      sp.target.updateMatrixWorld();
      sp.color.set(spotOn.color);
    }
    for (let i = 0; i < POINTS; i++) {
      const l = pts.current[i];
      if (!l) continue;
      const p = set[i];
      if (!p) {
        l.intensity = 0;
        continue;
      }
      l.position.set(...p.pos);
      l.color.copy(tmp.set(p.color));
      l.intensity = p.intensity;
      l.distance = p.distance;
      l.decay = p.decay ?? 2;
    }
  });

  return (
    <>
      <ambientLight ref={ambient} intensity={0} />
      <hemisphereLight ref={hemi} intensity={0} />
      <directionalLight
        ref={sun}
        position={SUN.clone().multiplyScalar(170).add(new THREE.Vector3(-40, 0, 0)).toArray()}
        intensity={0}
        color="#fff1dc"
        castShadow
        shadow-mapSize={[Q.shadowMap, Q.shadowMap]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.06}
        shadow-camera-left={-110}
        shadow-camera-right={110}
        shadow-camera-top={80}
        shadow-camera-bottom={-70}
        shadow-camera-far={420}
      />
      <spotLight ref={spot} angle={0.5} penumbra={0.8} distance={16} intensity={0} />
      {Array.from({ length: POINTS }, (_, i) => (
        <pointLight
          key={i}
          ref={(l) => {
            pts.current[i] = l;
          }}
          intensity={0}
        />
      ))}
    </>
  );
}


