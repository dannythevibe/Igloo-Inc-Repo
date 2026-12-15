import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { activeScene, B, CARD, cardProgress, coinFlip, CORRIDOR, LIFT, PLAN, SERVER, type FlipState } from "./timeline";
import { smoothstep, story, viewer } from "./store";
import { OFF, Q } from "./quality";
import { UPLIGHTS } from "./Cave";
import { theme } from "./theme";

/**
 * One light rig for the whole site. The number and type of lights never
 * changes; each scene just moves, recolours and dims them. Changing the light
 * count forces every material to recompile (the stutter you feel when walking
 * from room to room), so keeping it fixed is what keeps the walk smooth.
 *
 *   1 ambient · 1 hemisphere · 1 sun (shadows) · 1 spot · 6 points
 */

const POINTS = OFF.has("points") ? 3 : 6;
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
  const DAY_SUN = useMemo(() => new THREE.Color("#fff1dc"), []);
  const MOON = useMemo(() => new THREE.Color("#8ea6dc"), []);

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
    let spotOn = { i: 0, pos: [0, 0, 0] as [number, number, number], target: [0, 0, 0] as [number, number, number], color: "#ffffff", distance: 16, angle: 0.5 };
    const n = theme.night;

    if (sc === "desert") {
      // by night the sun becomes a cool, faint moon (same direction, so the frozen shadows still hold)
      sunI = 3.0 + (0.5 - 3.0) * n;
      // weights: in the lobby vs. in the gallery wing
      const inside = viewer.inside ? 1 : 0;
      // up in the lift or on the corridor floor
      const uw = inside * smoothstep(2.4, 6, cam.y);
      const inCar = inside && cam.x > LIFT.carX0 + 0.1;
      const gw = inside * (1 - smoothstep(-40, -33, cam.x)) * (1 - uw);
      const lw = Math.max(0, inside * (1 - gw) - uw);
      hem = n < 0.5 ? { i: 0.35 - 0.46 * n, sky: "#dfe6ee", ground: "#b49a74" } : { i: 0.12 + 0.02 * (1 - n), sky: "#3a4c74", ground: "#1c1915" };
      amb = { i: 0.15 * lw + 0.42 * gw + 0.3 * uw + 0.05 * n * (1 - inside), c: n > 0.5 && !inside ? "#8a9ccc" : "#fff1df" };
      // up in the corridor the sun and sky don't belong: let its own warm light lead
      sunI *= 1 - 0.85 * uw;
      hem.i *= 1 - 0.6 * uw;
      if (inside) {
        // lobby: reception, lounge, the bright side, and the mouth of the gallery
        set.push({ pos: [0, 3.9, -8.5], color: "#ffd8a8", intensity: 16 * lw, distance: 14, decay: 1.7 });
        set.push({ pos: [-24, 6, -5], color: "#ffe2bf", intensity: 14 * lw, distance: 18, decay: 1.6 });
      } else {
        // outside at night: the lit entrance and the glow spilling onto the forecourt and lawns
        set.push({ pos: [0, 5.2, 7.5], color: "#ffc985", intensity: 60 * n, distance: 26, decay: 1.6 });
        set.push({ pos: [-20, 7, 16], color: "#ffd59e", intensity: 34 * n, distance: 30, decay: 1.5 });
        // the facade washed from below
        spotOn = { i: 900 * n, pos: [-8, 0.6, 22], target: [-8, 26, -2], color: "#ffd8a6", distance: 70, angle: 0.75 };
      }
      if (inCar) {
        // the lift car's ceiling light, riding with the visitor
        set.push({ pos: [cam.x, cam.y + 0.95, cam.z], color: "#fff0dc", intensity: 7, distance: 5, decay: 1.5 });
      } else {
        set.push({ pos: [8, 7, -4], color: "#ffe9cf", intensity: 10 * lw + 4 * (1 - inside) * smoothstep(40, 10, cam.z), distance: 18, decay: 1.6 });
      }
      if (uw > 0.5) {
        // the corridor: three ceiling lights travel ahead of the visitor
        for (let i = 0; i < 3; i++) {
          const x = THREE.MathUtils.clamp(cam.x - 1.5 - i * 5, CORRIDOR.x0 + 1, CORRIDOR.x1 - 1);
          set.push({ pos: [x, CORRIDOR.y + CORRIDOR.h - 0.3, CORRIDOR.z], color: "#ffd9b0", intensity: 14 * uw, distance: 9, decay: 1.6 });
        }
      } else {
        // gallery: three soft lights travel with the visitor
        for (let i = 0; i < 3; i++) {
          const x = Math.min(G.x1 - 2, cam.x - 4 - i * 10);
          set.push({ pos: [x, 8.5, G.axisZ + (i % 2 ? 4 : -4)], color: "#ffe8cc", intensity: 26 * gw, distance: 22, decay: 1.6 });
        }
      }
    } else if (sc === "server") {
      coinFlip(t, flip);
      const room = 1 - flip.dark;
      // cool, low fill so the racks' own lights and the screen carry the room
      amb = { i: 0.26 * room, c: "#c4d2ec" };
      hem = { i: 0.36 * room, sky: "#d6e2ff", ground: "#1a1f27" };
      // a warm key on the presenter from the front right
      spotOn = { i: 80 * room, pos: [1.5, 3.3, PZ + 4], target: [0, 1.3, PZ], color: "#ffeedd", distance: 16, angle: 0.5 };
      // the curved screen's glow: from just in front of it, rimming him from behind and washing the desk and floor
      set.push({ pos: [0, 1.6, PZ - 1.15], color: "#8cbcff", intensity: 15 * room, distance: 7, decay: 1.4 });
      // walking the aisle, three ceiling lights travel ahead; nearing the cavern, two of them
      // hand over (fade out, then in) to the warm uplights grazing the rock
      const near = smoothstep(PZ + 13, PZ + 7, cam.z);
      for (let i = 0; i < 3; i++) {
        const z = Math.max(PZ + 2, Math.min(-2, cam.z - 2 - i * 7));
        const up = i > 0 ? UPLIGHTS[i - 1] : null;
        if (up && near > 0.5) set.push({ pos: [up[0], up[1] + 0.25, PZ + up[2]], color: "#ffa95e", intensity: 22 * (near * 2 - 1) * room, distance: 9, decay: 1.4 });
        else set.push({ pos: [0, 2.9, z], color: "#e4ecff", intensity: 10 * room * (up ? 1 - near * 2 : 1), distance: 10, decay: 1.5 });
      }
      // the last two slots: accents in the room, then (as the room falls dark) the coin's own lights
      const k = flip.scale;
      const s = k * k * 4 * flip.dark;
      if (flip.dark < 0.05) {
        const a = 1 - flip.dark / 0.05;
        set.push({ pos: [-1.7, 2.1, PZ + 2.3], color: "#ffbf85", intensity: 7 * a, distance: 7, decay: 1.6 });
        set.push({ pos: [0, 0.35, PZ + 4.5], color: "#4fcfff", intensity: 5 * a, distance: 6, decay: 1.6 });
      } else {
        set.push({ pos: [flip.pos.x + 3 * k, flip.pos.y + 2 * k, flip.pos.z + 4 * k], color: "#9fd8ff", intensity: 18 * s, distance: 20 });
        set.push({ pos: [flip.pos.x - 3 * k, flip.pos.y - k, flip.pos.z + 3 * k], color: "#ff9a5a", intensity: 10 * s, distance: 16 });
      }
    } else {
      // the coin, the products, then down into the green room
      const green = smoothstep(B.greenStart - 0.4, B.greenStart + 0.6, t);
      const y = -cardProgress(t) * CARD.rise;
      amb = { i: 0.15 * (1 - green) + 0.1 * green, c: green > 0.5 ? "#7dffb0" : "#ffffff" };
      // the coin's coloured key lights give way to plain white light on the steel pillar
      const proj = smoothstep(B.pass - 0.5, B.projects, t);
      set.push({ pos: [3, 2, 4], color: "#9fd8ff", intensity: 18 * (1 - green) * (1 - proj * 0.85), distance: 20 });
      set.push({ pos: [-3, -1, 3], color: "#ff9a5a", intensity: 10 * (1 - green) * (1 - proj), distance: 16 });
      set.push({ pos: [2.6, y + 1.6, -5.4], color: "#fff2e2", intensity: 22 * proj * (1 - green), distance: 14 });
      set.push({ pos: [0, B.greenY + 4, 2], color: "#4dff8a", intensity: 16 * green, distance: 18 });
    }

    ambient.current?.color.set(amb.c);
    if (ambient.current) ambient.current.intensity = amb.i;
    if (hemi.current) {
      hemi.current.intensity = hem.i;
      hemi.current.color.set(hem.sky);
      hemi.current.groundColor.set(hem.ground);
    }
    if (sun.current) {
      sun.current.intensity = sunI;
      sun.current.color.copy(DAY_SUN).lerp(MOON, sc === "desert" ? n : 0);
    }
    const sp = spot.current;
    if (sp) {
      sp.intensity = spotOn.i;
      sp.distance = spotOn.distance;
      sp.angle = spotOn.angle;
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
        shadow-radius={3.5}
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


