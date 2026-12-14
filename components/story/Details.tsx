import { useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { withReveal } from "./reveal";
import { Repeat } from "./Repeat";
import { artTexture, MONO, SANS, SERIF } from "./textures";
import { paintings } from "./content";
import { PLAN, PASSAGE, SERVER } from "./timeline";

/**
 * Architectural and interior detail. Everything static is merged into one
 * mesh per material and everything repeated is instanced, so the extra detail
 * adds a handful of draw calls, not hundreds.
 */

type B6 = [number, number, number, number, number, number];

/** Many axis-aligned boxes as one geometry. */
function boxes(list: B6[]) {
  if (!list.length) return new THREE.BufferGeometry();
  return (
    mergeGeometries(
      list.map(([x0, x1, y0, y1, z0, z1]) => {
        const g = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
        g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
        return g;
      }),
    ) ?? new THREE.BufferGeometry()
  );
}

function canvasTex(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ── exterior ─────────────────────────────────────────────────────────────────
export function ExteriorDetails() {
  const m = useMemo(
    () => ({
      metal: withReveal(new THREE.MeshStandardMaterial({ color: "#26282c", metalness: 0.85, roughness: 0.35 }), "building"),
      glass: withReveal(new THREE.MeshPhysicalMaterial({ color: "#9fb4bf", metalness: 0, roughness: 0.05, transparent: true, opacity: 0.28, clearcoat: 1 }), "building"),
      groove: withReveal(new THREE.MeshStandardMaterial({ color: "#3b3731", roughness: 1 }), "building"),
      plant: withReveal(new THREE.MeshStandardMaterial({ color: "#b9b2a6", roughness: 0.95 }), "building"),
      unit: withReveal(new THREE.MeshStandardMaterial({ color: "#8d8f92", metalness: 0.4, roughness: 0.55 }), "building"),
      light: new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.5, 2.6) }),
      streak: new THREE.MeshBasicMaterial({
        map: canvasTex(256, 512, (ctx) => {
          for (let i = 0; i < 60; i++) {
            const x = Math.random() * 256;
            const w = 2 + Math.random() * 14;
            const g = ctx.createLinearGradient(0, 0, 0, 512);
            g.addColorStop(0, "rgba(40,34,28,0.55)");
            g.addColorStop(0.6 + Math.random() * 0.3, "rgba(40,34,28,0)");
            ctx.fillStyle = g;
            ctx.fillRect(x, 0, w, 512);
          }
        }),
        transparent: true,
        depthWrite: false,
        opacity: 0.55,
      }),
    }),
    [],
  );

  const geo = useMemo(() => {
    const mullions: B6[] = [];
    const along = (x0: number, x1: number, y0: number, y1: number, z: number, step: number) => {
      for (let x = x0 + step; x < x1 - 0.1; x += step) mullions.push([x - 0.05, x + 0.05, y0, y1, z, z + 0.08]);
      mullions.push([x0, x1, y1 - 0.06, y1, z, z + 0.09], [x0, x1, y0, y0 + 0.08, z, z + 0.09]);
    };
    along(-36.5, -10.5, 16, 19, 8, 1.6);
    along(-2.5, 17.5, 17, 19.5, 9, 1.6);
    along(-2.5, 6.5, 44, 46.5, 4, 1.5);
    along(-114, -38.5, 9.5, 12.5, 5.9, 2.2);

    // glass balustrades with steel top rails on the terraces
    const glass: B6[] = [];
    const rails: B6[] = [];
    const balustrade = (x0: number, x1: number, y: number, z: number) => {
      glass.push([x0, x1, y, y + 1.05, z - 0.03, z + 0.03]);
      rails.push([x0, x1, y + 1.05, y + 1.11, z - 0.05, z + 0.05]);
      for (let x = x0; x <= x1 + 0.01; x += 3) rails.push([x - 0.03, x + 0.03, y, y + 1.05, z - 0.06, z + 0.06]);
    };
    balustrade(-4.5, 20.5, 21, 10.25);
    balustrade(-10.5, 27.5, 29.5, 12.75);
    balustrade(-38.5, -8.5, 20.5, 9.25);

    // shadow-gap reveals along every slab edge: they read as cast joints and give depth
    const grooves: B6[] = [
      [-38.5, -6.5, 15.35, 15.45, 12, 12.03],
      [-4.5, 19.5, 16.35, 16.45, 11, 11.03],
      [-10.5, 27.5, 28.8, 28.9, 13, 13.03],
      [-10.5, 27.5, 26.7, 26.8, 13, 13.03],
      [-4.5, 20.5, 20.3, 20.4, 10.5, 10.53],
      [-30.5, -2.5, 44, 44.1, 8, 8.03],
      [-114, -38.5, 3, 3.08, 6, 6.03],
      [-114, -38.5, 18, 18.08, 6, 6.03],
      [-36.5, -2.5, 30, 30.08, 5, 5.03],
    ];

    // rooftop plant: HVAC units, ducts and vents
    const units: B6[] = [
      [-27, -24, 51, 52.6, -5, -2],
      [-21, -18, 51, 52.6, -5, -2],
      [-15, -11.5, 51, 52.2, 1, 4],
      [-9, -6, 51, 51.5, -6, 6],
      [-26, -10, 51.8, 52.2, 4.5, 5.0],
      [8.5, 11, 49, 50.4, -3, 0],
      [12, 14.5, 49, 50.4, -3, 0],
      [-100, -94, 24.6, 26, -10, -6],
      [-88, -82, 24.6, 26, -10, -6],
      [-70, -66, 24.6, 25.4, -2, 2],
    ];

    // concrete planters along the terrace edges
    const planters: B6[] = [
      [-37.5, -9.5, 16, 16.6, 10.6, 11.6],
      [-3.5, 19.5, 21, 21.5, 9.4, 10.1],
    ];

    // downlights in the soffits over the forecourt
    const soffit: [number, number, number][] = [];
    for (let x = -3.5; x <= 18.5; x += 3) for (let z = 3.5; z <= 10; z += 3) soffit.push([x, 13.97, z]);
    for (let x = -36; x <= -8; x += 3.5) for (let z = 3.5; z <= 11; z += 3.5) soffit.push([x, 12.97, z]);

    return { mullions: boxes(mullions), glass: boxes(glass), rails: boxes(rails), grooves: boxes(grooves), units: boxes(units), planters: boxes(planters), soffit };
  }, []);
  const disc = useMemo(() => new THREE.CircleGeometry(0.12, 16), []);

  return (
    <group>
      <mesh geometry={geo.mullions} material={m.metal} castShadow />
      <mesh geometry={geo.glass} material={m.glass} />
      <mesh geometry={geo.rails} material={m.metal} castShadow />
      <mesh geometry={geo.grooves} material={m.groove} />
      <mesh geometry={geo.units} material={m.unit} castShadow receiveShadow />
      <mesh geometry={geo.planters} material={m.plant} castShadow receiveShadow />
      <Repeat count={geo.soffit.length} at={(i) => geo.soffit[i]} rotX={Math.PI / 2} geometry={disc} material={m.light} />
      {/* weather streaks under the cantilevers */}
      <mesh position={[-19.5, 33, 5.04]} material={m.streak}>
        <planeGeometry args={[33, 14]} />
      </mesh>
      <mesh position={[8, 22.5, 4.04]} rotation={[0, 0, 0]} material={m.streak}>
        <planeGeometry args={[18, 7]} />
      </mesh>
      <mesh position={[-76, 12, 6.04]} material={m.streak}>
        <planeGeometry args={[75, 11]} />
      </mesh>
    </group>
  );
}

// ── lobby ────────────────────────────────────────────────────────────────────
export function LobbyDetails() {
  const directory = useMemo(
    () =>
      canvasTex(512, 1200, (ctx) => {
        ctx.fillStyle = "#17181b";
        ctx.fillRect(0, 0, 512, 1200);
        ctx.fillStyle = "#efe9de";
        ctx.font = `600 30px ${MONO}`;
        ctx.fillText("TOS LABS", 48, 110);
        ctx.font = `500 20px ${MONO}`;
        ctx.globalAlpha = 0.55;
        ctx.fillText("DIRECTORY", 48, 146);
        ctx.globalAlpha = 1;
        const row = (y: number, arrow: string, title: string, sub: string) => {
          ctx.fillStyle = "rgba(239,233,222,0.15)";
          ctx.fillRect(48, y - 70, 416, 1);
          ctx.fillStyle = "#efe9de";
          ctx.font = `400 64px ${SERIF}`;
          ctx.fillText(title, 48, y);
          ctx.font = `500 20px ${MONO}`;
          ctx.globalAlpha = 0.6;
          ctx.fillText(sub, 48, y + 40);
          ctx.globalAlpha = 1;
          ctx.font = `400 64px ${SANS}`;
          ctx.fillText(arrow, 400, y);
        };
        row(330, "←", "About", "THE GALLERY");
        row(560, "←", "Projects", "THE SERVER ROOM");
        row(790, "↑", "Reception", "ASK US ANYTHING");
        ctx.fillStyle = "#d9b26a";
        ctx.fillRect(48, 1080, 60, 4);
      }),
    [],
  );
  const logo = useMemo(
    () =>
      canvasTex(1024, 256, (ctx) => {
        ctx.clearRect(0, 0, 1024, 256);
        ctx.fillStyle = "#f6e7c8";
        ctx.font = `600 120px ${SANS}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("TOS LABS", 512, 132);
      }),
    [],
  );
  const art = useMemo(() => [artTexture(paintings[4], 7), artTexture(paintings[1], 11)], []);
  const m = useMemo(
    () => ({
      dark: new THREE.MeshStandardMaterial({ color: "#1a1b1e", roughness: 0.4, metalness: 0.4 }),
      groove: new THREE.MeshStandardMaterial({ color: "#8f897f", roughness: 1 }),
      cove: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 2.9, 2) }),
      shade: new THREE.MeshStandardMaterial({ color: "#fff1dc", emissive: "#ffd9a0", emissiveIntensity: 1.4 }),
      brass: new THREE.MeshStandardMaterial({ color: "#a88a52", metalness: 1, roughness: 0.25 }),
      table: new THREE.MeshStandardMaterial({ color: "#2b2a28", roughness: 0.3, metalness: 0.2 }),
      book: new THREE.MeshStandardMaterial({ color: "#7c3f2a", roughness: 0.8 }),
    }),
    [],
  );
  const grooves = useMemo(() => {
    const list: B6[] = [];
    // panel joints on the right-hand and back walls
    for (let z = -13.4; z < 1.4; z += 1.6) list.push([17.46, 17.5, 0, 12.6, z, z + 0.03]);
    for (let x = -35.5; x < 17; x += 1.6) if (x < -11 || x > 11) list.push([x, x + 0.03, 0, 12.6, -14.38, -14.34]);
    return boxes(list);
  }, []);
  return (
    <group>
      {/* the directory totem by the entrance */}
      <group position={[-6.2, 0, -4.2]} rotation={[0, 0.35, 0]}>
        <mesh position={[0, 1.15, 0]} material={m.dark} castShadow>
          <boxGeometry args={[0.95, 2.3, 0.16]} />
        </mesh>
        <mesh position={[0, 1.2, 0.082]}>
          <planeGeometry args={[0.85, 2.0]} />
          <meshStandardMaterial map={directory} emissiveMap={directory} emissive="#ffffff" emissiveIntensity={0.55} roughness={0.4} />
        </mesh>
      </group>
      {/* the name, lit, inside the glowing frame on the feature wall */}
      <mesh position={[0, 2.45, -14.14]}>
        <planeGeometry args={[4.4, 1.1]} />
        <meshBasicMaterial map={logo} transparent color={new THREE.Color(1.6, 1.4, 1.1)} />
      </mesh>
      {/* cove light along the dropped ceiling */}
      <mesh position={[0, 4.62, -5.47]} material={m.cove}>
        <boxGeometry args={[22, 0.03, 0.03]} />
      </mesh>
      <mesh geometry={grooves} material={m.groove} />
      {/* lounge: side tables, table lamps, books */}
      {[-28.6, -19.4].map((x) => (
        <group key={x} position={[x, 0, -7.4]}>
          <mesh position={[0, 0.27, 0]} material={m.table} castShadow>
            <cylinderGeometry args={[0.32, 0.32, 0.54, 24]} />
          </mesh>
          <mesh position={[0, 0.6, 0]} material={m.brass}>
            <cylinderGeometry args={[0.05, 0.08, 0.12, 16]} />
          </mesh>
          <mesh position={[0, 0.82, 0]} material={m.shade}>
            <cylinderGeometry args={[0.13, 0.18, 0.24, 20, 1, true]} />
          </mesh>
        </group>
      ))}
      {[0, 1, 2].map((i) => (
        <mesh key={i} position={[-24.3 + i * 0.05, 0.47 + i * 0.035, -5]} rotation={[0, 0.2 * i, 0]} material={m.book}>
          <boxGeometry args={[0.32, 0.035, 0.24]} />
        </mesh>
      ))}
      {/* two canvases over the lounge */}
      {art.map((t, i) => (
        <group key={i} position={[-29 + i * 9, 4.2, -14.36]}>
          <mesh position={[0, 0, 0]}>
            <boxGeometry args={[2.3, 2.9, 0.06]} />
            <meshStandardMaterial color="#6e5a36" metalness={0.8} roughness={0.4} />
          </mesh>
          <mesh position={[0, 0, 0.035]}>
            <planeGeometry args={[2.05, 2.65]} />
            <meshStandardMaterial map={t} roughness={0.6} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

// ── gallery ──────────────────────────────────────────────────────────────────
export function GalleryDetails() {
  const G = PLAN.gallery;
  const m = useMemo(
    () => ({
      gap: new THREE.MeshStandardMaterial({ color: "#2a2724", roughness: 1 }),
      joint: new THREE.MeshStandardMaterial({ color: "#4e4a44", roughness: 0.6 }),
      track: new THREE.MeshStandardMaterial({ color: "#1d1e20", metalness: 0.7, roughness: 0.35 }),
      lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.6, 3) }),
      bronze: new THREE.MeshStandardMaterial({ color: "#7a5a32", metalness: 1, roughness: 0.28 }),
      marble: new THREE.MeshStandardMaterial({ color: "#e9e4db", roughness: 0.22 }),
      plinth: new THREE.MeshStandardMaterial({ color: "#d8d2c7", roughness: 0.85 }),
    }),
    [],
  );
  const geo = useMemo(() => {
    const len = G.x1 - G.x0;
    const static_: B6[] = [
      // shadow gap at the foot of both long walls
      [G.x0, G.x1, 0, 0.07, G.z1 - 0.06, G.z1],
      [G.x0, G.x1, 0, 0.07, G.z0, G.z0 + 0.06],
      // lighting tracks along both sides of the ceiling
      [G.x0 + 1, G.x1 - 1, 8.7, 8.78, G.z1 - 1.4, G.z1 - 1.32],
      [G.x0 + 1, G.x1 - 1, 10.7, 10.78, G.z0 + 1.32, G.z0 + 1.4],
    ];
    const joints: B6[] = [];
    for (let x = G.x1 - 6; x > G.x0; x -= 6) joints.push([x, x + 0.025, 0.012, 0.016, G.z0, G.z1]);
    const heads: [number, number, number][] = [];
    for (let x = G.x1 - 4; x > G.x0 + 2; x -= 4.75) {
      heads.push([x, 8.55, G.z1 - 1.36]);
      heads.push([x, 10.55, G.z0 + 1.36]);
    }
    void len;
    return { static: boxes(static_), joints: boxes(joints), heads };
  }, [G]);
  const head = useMemo(() => new THREE.CylinderGeometry(0.07, 0.09, 0.26, 12), []);
  return (
    <group>
      <mesh geometry={geo.static} material={m.track} />
      <mesh geometry={geo.joints} material={m.joint} />
      <Repeat count={geo.heads.length} at={(i) => geo.heads[i]} geometry={head} material={m.lamp} />
      {/* sculptures on plinths, set between the paintings */}
      <group position={[-57.5, 0, 0.2]}>
        <mesh position={[0, 0.5, 0]} material={m.plinth} castShadow receiveShadow>
          <boxGeometry args={[1.1, 1, 1.1]} />
        </mesh>
        <mesh position={[0, 1.75, 0]} material={m.bronze} castShadow>
          <torusKnotGeometry args={[0.42, 0.13, 160, 20, 2, 3]} />
        </mesh>
      </group>
      <group position={[-76.5, 0, -12.2]}>
        <mesh position={[0, 0.45, 0]} material={m.plinth} castShadow receiveShadow>
          <boxGeometry args={[1, 0.9, 1]} />
        </mesh>
        <mesh position={[0, 1.75, 0]} rotation={[0, 0.6, 0]} material={m.marble} castShadow>
          <cylinderGeometry args={[0.18, 0.32, 1.7, 5]} />
        </mesh>
      </group>
    </group>
  );
}

// ── server room ──────────────────────────────────────────────────────────────
export function ServerDetails() {
  const PZ = SERVER.presenterZ;
  const m = useMemo(
    () => ({
      steel: new THREE.MeshStandardMaterial({ color: "#3a3f47", metalness: 0.8, roughness: 0.4 }),
      pipe: new THREE.MeshStandardMaterial({ color: "#a0261d", roughness: 0.45, metalness: 0.3 }),
      handle: new THREE.MeshStandardMaterial({ color: "#9aa1ab", metalness: 1, roughness: 0.25 }),
      sign: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 2.2, 0.8) }),
      plate: new THREE.MeshStandardMaterial({ color: "#14171c", roughness: 0.5 }),
    }),
    [],
  );
  const geo = useMemo(() => {
    const ladders: B6[] = [];
    // cable ladders crossing over the aisle
    for (let z = -2; z > -24; z -= 4) {
      ladders.push([-2.2, 2.2, 2.78, 2.82, z - 0.22, z - 0.18], [-2.2, 2.2, 2.78, 2.82, z + 0.18, z + 0.22]);
      for (let x = -2; x <= 2; x += 0.4) ladders.push([x - 0.02, x + 0.02, 2.78, 2.82, z - 0.2, z + 0.2]);
    }
    // hanging rods
    for (let z = -2; z > -24; z -= 4) for (const x of [-2.1, 2.1]) ladders.push([x - 0.015, x + 0.015, 2.82, 3.2, z - 0.015, z + 0.015]);
    // a handle on every rack in both rows
    const handles: B6[] = [];
    for (let z = 0; z > -SERVER.aisle; z -= 0.74) {
      handles.push([-1.17, -1.13, 0.9, 1.4, z + 0.22, z + 0.25]);
      handles.push([1.13, 1.17, 0.9, 1.4, z + 0.22, z + 0.25]);
    }
    return { ladders: boxes(ladders), handles: boxes(handles) };
  }, []);
  return (
    <group>
      <mesh geometry={geo.ladders} material={m.steel} />
      <mesh geometry={geo.handles} material={m.handle} />
      {/* sprinkler main along the ceiling */}
      <mesh position={[0.9, 3.05, -12]} rotation={[Math.PI / 2, 0, 0]} material={m.pipe}>
        <cylinderGeometry args={[0.05, 0.05, 28, 12]} />
      </mesh>
      {/* aisle sign and exit sign */}
      <mesh position={[0, 2.55, -1.5]} material={m.plate}>
        <boxGeometry args={[1.3, 0.32, 0.04]} />
      </mesh>
      <mesh position={[-1.4, 2.65, PASSAGE.doorZ - 0.1]} material={m.sign}>
        <boxGeometry args={[0.36, 0.14, 0.03]} />
      </mesh>
      <mesh position={[1.25, 0.3, PZ + 5]} material={m.pipe}>
        <cylinderGeometry args={[0.09, 0.09, 0.6, 16]} />
      </mesh>
    </group>
  );
}
