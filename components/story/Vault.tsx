import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useFrame } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { FloorMaterial } from "./FloorMaterial";
import * as THREE from "three";
import { products } from "./content";
import { B, CARD, cardProgress, GREEN_START, helix, STORY_END } from "./timeline";
import { bump, easeInOut, prog, scrollToUnit, smoothstep, story, subscribe } from "./store";
import { cardMaterial, dustGeometry, dustMaterial } from "./materials";
import { cardTexture, greenScreenTexture, puffTexture } from "./textures";
import { TosCoin } from "./Coin";
import { Q } from "./quality";

/**
 * After the flip: the coin hangs on its looping ribbon in the dark, swings
 * through the camera, and the products spiral around a glass column. Then the
 * drop on its cord into the green terminal room, where the footer lives.
 */

const COLUMN_Z = -10;

function useFilteredProducts() {
  const filter = useSyncExternalStore(subscribe, () => story.filter);
  return useMemo(() => products.map((p, i) => ({ p, i })).filter(({ p }) => filter === "All" || p.category === filter), [filter]);
}

function glowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.4, "rgba(255,255,255,0.35)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

/** Vertical figure-eight ribbon hanging under the coin. */
function ribbonCurve(width = 0.95, drop = 2.3) {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < 160; i++) {
    const a = (i / 160) * Math.PI * 2;
    pts.push(new THREE.Vector3(width * Math.sin(2 * a) * 0.5, -1.12 - drop * (1 - Math.cos(a)), 0.25 * Math.sin(a)));
  }
  return new THREE.CatmullRomCurve3(pts, true);
}

/** A flat band that follows the curve and slowly twists, like a lanyard. */
function ribbonGeometry(curve: THREE.CatmullRomCurve3, segments = 700, width = 0.11) {
  const frames = curve.computeFrenetFrames(segments, true);
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const dir = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const p = curve.getPointAt(u);
    const a = u * Math.PI * 4;
    const n = frames.normals[i % segments];
    const b = frames.binormals[i % segments];
    dir.copy(b).multiplyScalar(Math.cos(a)).addScaledVector(n, Math.sin(a)).multiplyScalar(width / 2);
    pos.push(p.x + dir.x, p.y + dir.y, p.z + dir.z, p.x - dir.x, p.y - dir.y, p.z - dir.z);
    uv.push(u, 0, u, 1);
    if (i < segments) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function Ribbon({ colorRef }: { colorRef: React.MutableRefObject<THREE.Color> }) {
  const geo = useMemo(() => ribbonGeometry(ribbonCurve()), []);
  const mat = useRef<THREE.MeshPhysicalMaterial>(null);
  useFrame(() => {
    if (mat.current) mat.current.emissive.copy(colorRef.current);
  });
  return (
    <mesh geometry={geo}>
      <meshPhysicalMaterial ref={mat} color="#dfe5ee" metalness={1} roughness={0.12} iridescence={1} iridescenceIOR={1.6} clearcoat={1} emissiveIntensity={1.2} side={THREE.DoubleSide} />
    </mesh>
  );
}

function Column() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const top = 7;
  const bottom = -(products.length * CARD.rise + 7);
  const count = Math.floor((top - bottom) / 0.2) * 2;
  const geo = useMemo(() => {
    // a rounded crystal: a subdivided icosahedron, gently dented, smooth-shaded
    // weld the shared corners first, otherwise the normals stay faceted
    const g = mergeVertices(new THREE.IcosahedronGeometry(1, 3).deleteAttribute("normal").deleteAttribute("uv"));
    const p = g.attributes.position as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const k = 1 + 0.18 * Math.sin(v.x * 3.1 + v.y * 2.3) * Math.cos(v.z * 2.7);
      v.multiplyScalar(k);
      v.y *= 1.6;
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    return g;
  }, []);
  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    let s = 21;
    const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    let i = 0;
    for (let y = top; y > bottom && i < count; y -= 0.2) {
      for (let k = 0; k < 2 && i < count; k++, i++) {
        const a = y * 1.7 + k * Math.PI + r() * 0.6;
        const rad = 0.25 + r() * 0.35;
        o.position.set(Math.cos(a) * rad, y, Math.sin(a) * rad);
        o.rotation.set(r() * 6, r() * 6, r() * 6);
        const sc = 0.16 + r() * 0.3;
        o.scale.set(sc * (0.7 + r()), sc * (0.6 + r() * 0.8), sc * (0.7 + r()));
        o.updateMatrix();
        ref.current?.setMatrixAt(i, o.matrix);
      }
    }
    if (ref.current) {
      ref.current.count = i;
      ref.current.instanceMatrix.needsUpdate = true;
    }
  }, [count, bottom]);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.rotation.y = clock.elapsedTime * 0.12;
  });
  return (
    <instancedMesh ref={ref} args={[geo, undefined, count]} frustumCulled={false}>
      <meshPhysicalMaterial color="#dcd8ec" metalness={0.6} roughness={0.05} iridescence={1} iridescenceIOR={1.8} iridescenceThicknessMinimum={120} iridescenceThicknessMaximum={820} clearcoat={1} clearcoatRoughness={0.03} envMapIntensity={1.6} />
    </instancedMesh>
  );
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
  // the glass the image sits in: bevelled edges catch the coloured lights
  const slab = useMemo(() => new THREE.MeshPhysicalMaterial({ color: "#e6ecf5", metalness: 0, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05, transparent: true, opacity: 0.22, envMapIntensity: 1.6, iridescence: 0.4 }), []);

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
          <RoundedBox args={[2.72, 1.74, 0.1]} radius={0.085} smoothness={4} material={slab} />
          <mesh material={it.mat} position={[0, 0, 0.052]}>
            <planeGeometry args={[2.6, 1.625]} />
          </mesh>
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
  const ribbon = useRef<THREE.Group>(null);
  const ribbonColor = useRef(new THREE.Color("#2a6dff"));
  const projects = useRef<THREE.Group>(null);
  const glow = useMemo(glowTexture, []);
  const puff = useMemo(puffTexture, []);
  const sparks = useMemo(() => points("#9fe7ff", 500, new THREE.Vector3(14, 10, 10), new THREE.Vector3(0, -1, 0), 0.28, 0.8, new THREE.Vector3(0.03, 0.08, 0), 0.3, true, 2), []);
  const gold = useMemo(() => points("#ffcf7a", 260, new THREE.Vector3(12, 9, 8), new THREE.Vector3(0, -1.5, 0), 0.22, 0.8, new THREE.Vector3(-0.02, 0.05, 0), 0.4, true, 4), []);
  const warm = useMemo(() => points("#d9b58a", 4000, new THREE.Vector3(18, 9, 10), new THREE.Vector3(0, -0.5, -3), 0.22, 0.0, new THREE.Vector3(1.4, 0.1, 0.2), 0.5, false, 6), []);
  const swarmA = useMemo(() => points("#ff5fb8", 1600, new THREE.Vector3(4, products.length * CARD.rise + 12, 4), new THREE.Vector3(0, -(products.length * CARD.rise) / 2, COLUMN_Z), 0.18, 0.9, new THREE.Vector3(0, -0.25, 0), 0.55, true, 8), []);
  const swarmB = useMemo(() => points("#55e6ff", 1600, new THREE.Vector3(4, products.length * CARD.rise + 12, 4), new THREE.Vector3(0, -(products.length * CARD.rise) / 2, COLUMN_Z), 0.18, 0.9, new THREE.Vector3(0, 0.2, 0), 0.6, true, 9), []);
  const warmPuffs = useRef<THREE.Group>(null);
  const haze = useRef<THREE.SpriteMaterial>(null);

  useFrame(({ clock }) => {
    const time = clock.elapsedTime;
    const t = story.t;
    for (const s of [sparks, gold, warm, swarmA, swarmB]) s.mat.uniforms.uTime.value = time;

    // ribbon colour drifts from electric blue to copper, as in the reference
    ribbonColor.current.set("#1f5cff").lerp(new THREE.Color("#ff6a2a"), smoothstep(B.vaultStart + 0.8, B.dust, t)).multiplyScalar(0.6 + 0.4 * Math.sin(time * 1.5) ** 2);

    const c = coin.current;
    if (c) {
      const face = easeInOut(prog(t, B.vaultStart, B.coinFace));
      const pass = easeInOut(prog(t, B.dust + 0.35, B.pass + 0.55));
      c.position.set(Math.sin(time * 0.5) * 0.05, Math.sin(time * 0.8) * 0.06 + pass * 0.6, pass * 5.6);
      c.rotation.set(pass * 1.3, (1 - face) * (Math.PI / 2) + Math.sin(time * 0.45) * 0.22 * face, Math.sin(time * 0.3) * 0.05);
      c.visible = t < B.pass + 0.55;
    }
    const arrive = smoothstep(B.vaultStart, B.vaultStart + 0.8, t);
    const unspool = smoothstep(B.vaultStart + 0.15, B.vaultStart + 1.2, t);
    sparks.mat.uniforms.uOpacity.value = 0.8 * arrive;
    gold.mat.uniforms.uOpacity.value = 0.8 * arrive;
    if (haze.current) haze.current.opacity = 0.85 * arrive;
    const r = ribbon.current;
    if (r && c) {
      r.position.copy(c.position);
      const tight = smoothstep(B.coinFace, B.dust + 0.2, t);
      r.scale.set((1 - tight * 0.45) * Math.max(0.001, unspool), (1 + tight * 0.15) * Math.max(0.001, unspool), 1);
      r.rotation.y = Math.sin(time * 0.35) * 0.4;
      r.visible = c.visible;
    }
    // warm dust blooms behind the coin
    const dustAmt = bump(t, B.dust, 0.55);
    warm.mat.uniforms.uOpacity.value = dustAmt * 0.85;
    warmPuffs.current?.children.forEach((s, i) => {
      const m = (s as THREE.Sprite).material as THREE.SpriteMaterial;
      m.opacity = dustAmt * 0.22;
      m.rotation = time * 0.04 * (i % 2 ? 1 : -1);
      s.position.x = ((i * 2.7 + time * 0.6) % 22) - 11;
    });
    if (projects.current) projects.current.visible = t > B.pass - 0.5;
  });

  return (
    <group visible={visible}>

      {/* teal haze behind everything */}
      <sprite position={[0, -0.5, -14]} scale={[40, 26, 1]}>
        <spriteMaterial ref={haze} map={glow} color="#1a4d52" transparent opacity={0} depthWrite={false} />
      </sprite>

      {/* real refraction costs a full extra render, so only while this scene is live */}
      <TosCoin ref={coin} glass={visible && Q.glass} />
      <group ref={ribbon}>
        <Ribbon colorRef={ribbonColor} />
      </group>

      <points geometry={sparks.geo} material={sparks.mat} frustumCulled={false} />
      <points geometry={gold.geo} material={gold.mat} frustumCulled={false} />
      <points geometry={warm.geo} material={warm.mat} frustumCulled={false} />
      <group ref={warmPuffs}>
        {Array.from({ length: 10 }, (_, i) => (
          <sprite key={i} position={[i * 2 - 10, -1 + (i % 3) * 0.8, -4 - (i % 4)]} scale={[7, 5, 1]}>
            <spriteMaterial map={puff} color="#c9a273" transparent opacity={0} depthWrite={false} />
          </sprite>
        ))}
      </group>

      <group ref={projects}>
        <group position={[0, 0, COLUMN_Z]}>
          <Column />
        </group>
        <points geometry={swarmA.geo} material={swarmA.mat} frustumCulled={false} />
        <points geometry={swarmB.geo} material={swarmB.mat} frustumCulled={false} />
        <Cards />
      </group>
    </group>
  );
}

// ── the green terminal room (the footer will be built here) ──────────────────
export function GreenRoom({ visible }: { visible: boolean }) {
  const screens = useMemo(() => Array.from({ length: 6 }, (_, i) => greenScreenTexture(70 + i)), []);
  const coin = useRef<THREE.Group>(null);
  const cord = useRef<THREE.Mesh>(null);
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
    if (coin.current) {
      coin.current.position.y = 9 - u * 7.3;
      coin.current.rotation.y = time * 0.5;
    }
    if (cord.current && coin.current) {
      const top = 30;
      const bottom = coin.current.position.y + 0.85;
      cord.current.position.y = (top + bottom) / 2;
      cord.current.scale.y = top - bottom;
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
      <TosCoin ref={coin} scale={0.7} />
      <mesh ref={cord}>
        <cylinderGeometry args={[0.018, 0.018, 1, 8]} />
        <meshPhysicalMaterial color="#c9d2de" metalness={1} roughness={0.15} iridescence={1} emissive="#1f8a4a" emissiveIntensity={0.6} />
      </mesh>
      <points geometry={motes.geo} material={motes.mat} frustumCulled={false} />
    </group>
  );
}
