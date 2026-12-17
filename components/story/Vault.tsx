import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useFrame } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";
import { FloorMaterial } from "./FloorMaterial";
import * as THREE from "three";
import { products } from "./content";
import { B, CARD, cardProgress, GREEN_START, helix, STORY_END } from "./timeline";
import { easeInOut, prog, scrollToUnit, smoothstep, story, subscribe } from "./store";
import { cardMaterial, dustGeometry, dustMaterial } from "./materials";
import { cardTexture, greenScreenTexture } from "./textures";
import { TosCoin } from "./Coin";
import { Q } from "./quality";

/**
 * After the flip: the coin hangs in the dark, then shrinks into the corner and
 * rides along while the products turn around a thick steel pillar. Then the
 * drop on its cord into the green terminal room, where the footer lives.
 */

const COLUMN_Z = -10;

function useFilteredProducts() {
  const filter = useSyncExternalStore(subscribe, () => story.filter);
  return useMemo(() => products.map((p, i) => ({ p, i })).filter(({ p }) => filter === "All" || p.category === filter), [filter]);
}

/** Brushed-steel grain: fine vertical streaks, used as bump + roughness. */
function brushedTexture() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 64;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, 512, 64);
  let s = 7;
  const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 1400; i++) {
    const v = 90 + r() * 80;
    ctx.fillStyle = `rgba(${v},${v},${v},${0.25 + r() * 0.35})`;
    ctx.fillRect(r() * 512, 0, 0.6 + r() * 1.4, 64);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 1);
  return t;
}

const PILLAR_R = 0.62;

/** The spine the projects turn around: one thick, machined steel pillar. */
function Pillar() {
  const top = 7;
  const bottom = -(products.length * CARD.rise + 7);
  const h = top - bottom;
  const brushed = useMemo(brushedTexture, []);
  const steel = useMemo(() => {
    const t = brushed.clone();
    t.repeat.set(3, h / 2);
    t.needsUpdate = true;
    return new THREE.MeshPhysicalMaterial({ color: "#d4d7db", metalness: 0.85, roughness: 0.42, roughnessMap: t, bumpMap: t, bumpScale: 0.6, clearcoat: 0.25, clearcoatRoughness: 0.5, envMapIntensity: 1.8 });
  }, [brushed, h]);
  const dark = useMemo(() => new THREE.MeshStandardMaterial({ color: "#3a3c40", metalness: 1, roughness: 0.45 }), []);
  const collar = useMemo(() => new THREE.MeshPhysicalMaterial({ color: "#d6d8db", metalness: 1, roughness: 0.18, clearcoat: 0.6 }), []);
  // one machined collar at each project's height, plus a few in the dark above and below
  const levels = useMemo(() => {
    const out: number[] = [];
    for (let y = 3; y > bottom + 2; y -= CARD.rise) out.push(y);
    return out;
  }, [bottom]);
  return (
    <group>
      <mesh material={steel} position={[0, (top + bottom) / 2, 0]}>
        <cylinderGeometry args={[PILLAR_R, PILLAR_R, h, 72, 1, true]} />
      </mesh>
      {levels.map((y, i) => (
        <group key={i} position={[0, y - CARD.rise / 2, 0]}>
          {/* shadow gap, then a raised collar with a bolt ring */}
          <mesh material={dark}>
            <cylinderGeometry args={[PILLAR_R - 0.015, PILLAR_R - 0.015, 0.05, 72, 1, true]} />
          </mesh>
          <mesh material={collar} position={[0, 0.09, 0]}>
            <cylinderGeometry args={[PILLAR_R + 0.05, PILLAR_R + 0.05, 0.12, 72]} />
          </mesh>
          {Array.from({ length: 12 }, (_, k) => {
            const a = (k / 12) * Math.PI * 2;
            return (
              <mesh key={k} material={dark} position={[Math.cos(a) * (PILLAR_R + 0.052), 0.09, Math.sin(a) * (PILLAR_R + 0.052)]} rotation={[0, -a, Math.PI / 2]}>
                <cylinderGeometry args={[0.018, 0.018, 0.012, 10]} />
              </mesh>
            );
          })}
        </group>
      ))}
    </group>
  );
}

/** A calm, deep backdrop: graphite at the top, near-black below, with one soft pool of light behind the pillar. */
function Backdrop() {
  const ref = useRef<THREE.Mesh>(null);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
        uniforms: { uTop: { value: new THREE.Color("#25272c") }, uMid: { value: new THREE.Color("#111215") }, uLow: { value: new THREE.Color("#050506") }, uPool: { value: new THREE.Color("#3a3631") } },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uTop, uMid, uLow, uPool;
          varying vec3 vDir;
          float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
          void main() {
            vec3 d = normalize(vDir);
            vec3 col = d.y > 0.0 ? mix(uMid, uTop, smoothstep(0.0, 0.8, d.y)) : mix(uMid, uLow, smoothstep(0.0, 0.6, -d.y));
            // soft light pool straight ahead, behind the pillar
            float pool = pow(max(dot(d, normalize(vec3(0.0, 0.05, -1.0))), 0.0), 18.0);
            col += uPool * pool * 0.9;
            // dither so the gradient never bands
            col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
            gl_FragColor = vec4(col, 1.0);
          }`,
      }),
    [],
  );
  useFrame(({ camera }) => {
    if (!ref.current) return;
    ref.current.position.copy(camera.position);
    ref.current.visible = story.t < B.greenStart + 0.8; // the green room keeps its own dark
  });
  return (
    <mesh ref={ref} material={mat} renderOrder={-10} frustumCulled={false}>
      <sphereGeometry args={[50, 48, 24]} />
    </mesh>
  );
}

/**
 * Cover glass shows only a faint reflection of the room (`strength`), nothing of the scene's own
 * lights. The strength is applied in the shader: a material lit by the scene's environment has
 * its envMapIntensity replaced by the scene's (three r163+), so setting it there does nothing,
 * and at full strength the studio's softboxes laid a hard-edged haze over every picture.
 */
function reflectionOnly<T extends THREE.MeshStandardMaterial>(m: T, strength = 0.18) {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      "#include <lights_fragment_end>",
      `#include <lights_fragment_end>\nreflectedLight.directDiffuse = vec3( 0.0 );\nreflectedLight.directSpecular = vec3( 0.0 );\nreflectedLight.indirectDiffuse = vec3( 0.0 );\nreflectedLight.indirectSpecular *= ${strength.toFixed(3)};`,
    );
  };
  m.customProgramCacheKey = () => "tos-cover-glass";
  return m;
}

function Cards() {
  const list = useFilteredProducts();
  const items = useMemo(
    () =>
      list.map(({ p, i }) => {
        const tex = cardTexture(p, i, products.length);
        if (p.media) {
          new THREE.TextureLoader().load(p.media, (t) => {
            t.colorSpace = THREE.SRGBColorSpace;
            mat.uniforms.map.value = t;
          });
        }
        const mat = cardMaterial(tex);
        return { p, mat, glitch: 0 };
      }),
    [list],
  );
  helix.count = Math.max(1, items.length);
  const group = useRef<THREE.Group>(null);
  const lastActive = useRef(-1);
  // each product is a real display, held out from the pillar on a machined arm:
  // a dark anodised aluminium body, the picture under cover glass, the arm and its clamp in steel
  const hw = useMemo(() => {
    const reach = CARD.radius - PILLAR_R; // from the pillar's surface to the display's back
    return {
      body: new THREE.MeshPhysicalMaterial({ color: "#2b2d31", metalness: 0.9, roughness: 0.34, clearcoat: 0.3, clearcoatRoughness: 0.3, envMapIntensity: 1.2 }),
      bezel: new THREE.MeshStandardMaterial({ color: "#060607", metalness: 0.2, roughness: 0.5 }),
      // the cover glass: black, so it adds only what it reflects (the studio's softboxes) over the picture
      // (one faint reflection, as a screen's glass gives: a clearcoat on top doubled it into a haze)
      glass: reflectionOnly(new THREE.MeshStandardMaterial({ color: "#000000", metalness: 0, roughness: 0.05, envMapIntensity: 0.6, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })),
      steel: new THREE.MeshPhysicalMaterial({ color: "#d4d7db", metalness: 1, roughness: 0.22, clearcoat: 0.4, envMapIntensity: 1.5 }),
      // the arm runs from the display's back to a clamp on the pillar; geometry in the display's space (-z: toward the pillar)
      arm: new THREE.CylinderGeometry(0.028, 0.028, reach - 0.24, 24).rotateX(Math.PI / 2).translate(0, 0, -0.12 - (reach - 0.24) / 2),
      joint: new THREE.SphereGeometry(0.055, 24, 16).translate(0, 0, -0.14),
      plate: new THREE.CylinderGeometry(0.16, 0.16, 0.03, 32).rotateX(Math.PI / 2).translate(0, 0, -0.075),
      clamp: new THREE.CylinderGeometry(0.075, 0.075, 0.2, 24).rotateX(Math.PI / 2).translate(0, 0, -reach + 0.05),
      clampRing: new THREE.TorusGeometry(0.08, 0.012, 10, 32).translate(0, 0, -reach + 0.13),
    };
  }, []);

  useFrame(({ clock }) => {
    const t = story.t;
    const k = cardProgress(t);
    const active = Math.round(k);
    if (active !== lastActive.current) {
      if (items[active]) items[active].glitch = 1;
      lastActive.current = active;
    }
    const rise = (1 - smoothstep(B.pass - 0.3, B.projects, t)) * 6;
    group.current?.children.forEach((m, i) => {
      const it = items[i];
      if (!it) return;
      const th = (i - k) * CARD.angle;
      m.position.set(Math.sin(th) * CARD.radius, -i * CARD.rise - rise, COLUMN_Z + Math.cos(th) * CARD.radius);
      m.rotation.set(0, th, 0);
      it.glitch *= 0.93;
      it.mat.uniforms.uTime.value = clock.elapsedTime;
      it.mat.uniforms.uGlitch.value = it.glitch;
      it.mat.uniforms.uDim.value = Math.min(1, Math.abs(i - k) * 0.9);
    });
  });

  return (
    <group ref={group}>
      {items.map((it, i) => (
        <group
          key={it.p.name + i}
          onClick={(e) => {
            e.stopPropagation();
            const k = Math.round(cardProgress(story.t));
            if (i === k) {
              if (it.p.href && it.p.href !== "#") window.open(it.p.href, "_blank", "noopener");
            } else scrollToUnit(B.projects + i * B.projectStep);
          }}
          onPointerOver={() => (document.body.style.cursor = "pointer")}
          onPointerOut={() => (document.body.style.cursor = "")}
        >
          {/* the display: aluminium body, black bezel, the picture, the cover glass over it */}
          <RoundedBox args={[2.8, 1.82, 0.09]} radius={0.06} smoothness={4} material={hw.body} position={[0, 0, -0.03]} />
          <mesh material={hw.bezel} position={[0, 0, 0.0155]}>
            <planeGeometry args={[2.7, 1.72]} />
          </mesh>
          <mesh material={it.mat} position={[0, 0, 0.017]}>
            <planeGeometry args={[2.6, 1.625]} />
          </mesh>
          <mesh material={hw.glass} position={[0, 0, 0.02]} renderOrder={3}>
            <planeGeometry args={[2.7, 1.72]} />
          </mesh>
          {/* its arm back to the pillar */}
          <mesh geometry={hw.plate} material={hw.steel} />
          <mesh geometry={hw.joint} material={hw.steel} />
          <mesh geometry={hw.arm} material={hw.steel} />
          <mesh geometry={hw.clamp} material={hw.steel} />
          <mesh geometry={hw.clampRing} material={hw.steel} />
        </group>
      ))}
    </group>
  );
}

function points(color: string, count: number, box: THREE.Vector3, center: THREE.Vector3, size: number, opacity: number, wind: THREE.Vector3, turb: number, additive = true, seed = 1) {
  return { geo: dustGeometry(count, box, center, seed), mat: dustMaterial({ color, size, opacity, box, center, wind, turbulence: turb, additive }) };
}

export function Vault({ visible }: { visible: boolean }) {
  const coin = useRef<THREE.Group>(null);
  const projects = useRef<THREE.Group>(null);
  // a few slow, pale motes for depth; nothing coloured
  const motes = useMemo(() => points("#d8d2c8", 420, new THREE.Vector3(16, products.length * CARD.rise + 14, 14), new THREE.Vector3(0, -(products.length * CARD.rise) / 2, -6), 0.07, 0.35, new THREE.Vector3(0, 0.04, 0), 0.2, true, 8), []);
  const follow = useMemo(() => ({ pos: new THREE.Vector3(), q: new THREE.Quaternion(), fwd: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3(), tmp: new THREE.Vector3(), started: false }), []);

  useFrame(({ clock, camera, size }, dt) => {
    const time = clock.elapsedTime;
    const t = story.t;
    motes.mat.uniforms.uTime.value = time;
    motes.mat.uniforms.uOpacity.value = 0.35 * smoothstep(B.vaultStart, B.vaultStart + 0.8, t);

    const c = coin.current;
    if (c) {
      // where the coin hangs on its own, at the start of the scene
      const face = easeInOut(prog(t, B.vaultStart, B.coinFace));
      const hx = Math.sin(time * 0.5) * 0.05;
      const hy = Math.sin(time * 0.8) * 0.06;
      // ...and where it rides along with you: small, up in the corner, a step behind
      const cam = camera as THREE.PerspectiveCamera;
      const dist = 3.2;
      const halfH = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * dist;
      const halfW = halfH * (size.width / size.height);
      follow.fwd.set(0, 0, -1).applyQuaternion(cam.quaternion);
      follow.right.set(1, 0, 0).applyQuaternion(cam.quaternion);
      follow.up.set(0, 1, 0).applyQuaternion(cam.quaternion);
      follow.tmp
        .copy(cam.position)
        .addScaledVector(follow.fwd, dist)
        .addScaledVector(follow.right, halfW * 0.78)
        .addScaledVector(follow.up, halfH * 0.6 + Math.sin(time * 0.9) * 0.03);
      const k = 1 - Math.exp(-Math.min(dt, 0.1) * 4); // trails slightly behind the scroll
      if (!follow.started) follow.pos.copy(follow.tmp);
      follow.started = true;
      follow.pos.lerp(follow.tmp, k);

      const ride = easeInOut(prog(t, B.dust + 0.3, B.projects));
      c.position.set(hx, hy, 0).lerp(follow.pos, ride);
      c.scale.setScalar(THREE.MathUtils.lerp(1, 0.13, ride));
      // facing: turns from edge-on to face, then idly spins while riding along
      c.rotation.set(0, (1 - face) * (Math.PI / 2) + Math.sin(time * 0.45) * 0.22 * face + ride * time * 0.6, Math.sin(time * 0.3) * 0.05);
      if (ride > 0) {
        // ease into facing the camera, so it reads the same from wherever you are
        follow.q.copy(cam.quaternion).multiply(c.quaternion);
        c.quaternion.slerp(follow.q, ride);
      }
      // hands over to the green room's own coin
      c.visible = t < B.greenStart + 0.4;
    }
    if (projects.current) projects.current.visible = t > B.pass - 0.5;
  });

  return (
    <group visible={visible}>
      <Backdrop />
      {/* real refraction costs a full extra render, so only while this scene is live */}
      <TosCoin ref={coin} glass={visible && Q.glass} />
      <points geometry={motes.geo} material={motes.mat} frustumCulled={false} />

      <group ref={projects}>
        <group position={[0, 0, COLUMN_Z]}>
          <Pillar />
        </group>
        <Cards />
      </group>
    </group>
  );
}

// ── the green terminal room (the footer will be built here) ──────────────────
const CORD_TOP = 30;
/** The coin's radius here (the coin model is radius 1, plus its rim). */
const COIN_R = 0.7;
/** The ferrule and ring between the cable's end and the coin's rim. */
const BAIL = 0.16;

/** A braided steel cable: diagonal strands, wrapping round (one texture repeat ≈ one twist). */
function braidTexture() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const x = c.getContext("2d")!;
  x.fillStyle = "#5c636b";
  x.fillRect(0, 0, 64, 64);
  for (let k = -2; k < 6; k++) {
    const g = x.createLinearGradient(0, 0, 16, 0);
    g.addColorStop(0, "#2a2f35");
    g.addColorStop(0.5, "#e8edf2");
    g.addColorStop(1, "#2a2f35");
    x.fillStyle = g;
    x.save();
    x.translate(k * 16, 0);
    x.transform(1, 0, -0.5, 1, 0, 0);
    x.fillRect(0, 0, 14, 64);
    x.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
export function GreenRoom({ visible }: { visible: boolean }) {
  const screens = useMemo(() => Array.from({ length: 6 }, (_, i) => greenScreenTexture(70 + i)), []);
  const coin = useRef<THREE.Group>(null);
  const cord = useRef<THREE.Mesh>(null);
  const swing = useRef<THREE.Group>(null);
  const bail = useRef<THREE.Group>(null);
  const cordTex = useMemo(braidTexture, []);
  const motes = useMemo(() => points("#5dff9e", 1200, new THREE.Vector3(16, 11, 16), new THREE.Vector3(0, 5, 0), 0.14, 0.7, new THREE.Vector3(0, -0.4, 0), 0.4, true, 14), []);
  const walls = useMemo(() => {
    const out: { pos: [number, number, number]; rot: number; tex: number }[] = [];
    const W = 8;
    let n = 0;
    for (const [rot, ox, oz] of [
      [0, 0, -W],
      [Math.PI / 2, -W, 0],
      [-Math.PI / 2, W, 0],
    ] as [number, number, number][]) {
      for (let col = -2; col <= 2; col++)
        for (let row = 0; row < 3; row++) {
          const along = col * 2.9;
          const x = ox + (rot === 0 ? along : 0);
          const z = oz + (rot === 0 ? 0 : along);
          out.push({ pos: [x, 1.4 + row * 1.9, z], rot, tex: n++ % screens.length });
        }
    }
    return out;
  }, [screens.length]);

  useFrame(({ clock }) => {
    const time = clock.elapsedTime;
    motes.mat.uniforms.uTime.value = time;
    screens.forEach((s, i) => (s.offset.y = (time * (0.05 + i * 0.01)) % 1));
    const u = easeInOut(prog(story.t, GREEN_START, STORY_END - 0.6));
    // the coin hangs on a braided cable from far overhead: it's lowered as you arrive,
    // and the whole thing swings gently, pendulum-like, from the top
    const y = 9 - u * 7.3;
    const len = CORD_TOP - (y + COIN_R + BAIL);
    if (swing.current) {
      swing.current.rotation.z = Math.sin(time * 0.55) * 0.012;
      swing.current.rotation.x = Math.sin(time * 0.43 + 1) * 0.008;
    }
    if (coin.current) {
      coin.current.position.y = -(len + BAIL + COIN_R);
      coin.current.rotation.y = time * 0.5;
    }
    if (bail.current) {
      bail.current.position.y = -(len + BAIL * 0.5);
      bail.current.rotation.y = time * 0.5; // turns with the coin
    }
    // the cord only exists in the green room: from up in the projects it would hang under the coin
    if (cord.current) {
      cord.current.visible = story.t > GREEN_START - 0.2;
      cord.current.position.y = -len / 2;
      cord.current.scale.y = len;
      cordTex.repeat.set(1, len * 9);
    }
  });

  return (
    <group visible={visible}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[20, 20]} />
        <FloorMaterial color="#06140c" mirror={0.6} />
      </mesh>
      {walls.map((w, i) => (
        <mesh key={i} position={w.pos} rotation={[0, w.rot, 0]}>
          <planeGeometry args={[2.7, 1.7]} />
          <meshBasicMaterial map={screens[w.tex]} color={[1.8, 1.8, 1.8]} />
        </mesh>
      ))}
      <group ref={swing} position={[0, CORD_TOP, 0]}>
        <TosCoin ref={coin} scale={COIN_R} />
        <mesh ref={cord}>
          <cylinderGeometry args={[0.026, 0.026, 1, 16, 1, true]} />
          <meshStandardMaterial map={cordTex} bumpMap={cordTex} bumpScale={0.6} color="#d6dde6" metalness={0.9} roughness={0.32} emissive="#1f8a4a" emissiveIntensity={0.35} />
        </mesh>
        {/* where the cable meets the coin: a crimped ferrule and a ring through the coin's rim */}
        <group ref={bail}>
          <mesh position={[0, BAIL * 0.35, 0]}>
            <cylinderGeometry args={[0.045, 0.04, BAIL * 0.5, 20]} />
            <meshStandardMaterial color="#b9c2cc" metalness={1} roughness={0.22} />
          </mesh>
          <mesh position={[0, -BAIL * 0.15, 0]} rotation={[0, Math.PI / 2, 0]}>
            <torusGeometry args={[0.07, 0.016, 12, 32]} />
            <meshStandardMaterial color="#b9c2cc" metalness={1} roughness={0.22} />
          </mesh>
        </group>
      </group>
      <points geometry={motes.geo} material={motes.mat} frustumCulled={false} />
    </group>
  );
}
