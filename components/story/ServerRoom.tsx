import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { FloorMaterial } from "./FloorMaterial";
import * as THREE from "three";
import { presenter } from "./content";
import { B, coinFlip, GATE, PASSAGE, SERVER, type FlipState } from "./timeline";
import { Passage } from "./Passage";
import { ServerDetails } from "./Details";
import { prog, smoothstep, story } from "./store";
import { dustGeometry, dustMaterial, rackMaterial } from "./materials";
import { tileTexture } from "./textures";
import { TosCoin } from "./Coin";
import { Q } from "./quality";

/**
 * Server room: an aisle of racks with blinking status lights, ending in a
 * clearing where the founder waits, then flips the coin.
 */

const RACK = { w: 0.7, h: 2.3, d: 0.75, step: 0.74 };
const ROW_X = 1.55;
const PZ = SERVER.presenterZ;

type Slot = { pos: THREE.Vector3; rotY: number };

function rackSlots(): Slot[] {
  const slots: Slot[] = [];
  for (let z = 0; z > -SERVER.aisle; z -= RACK.step) {
    slots.push({ pos: new THREE.Vector3(-ROW_X, RACK.h / 2, z), rotY: Math.PI / 2 });
    slots.push({ pos: new THREE.Vector3(ROW_X, RACK.h / 2, z), rotY: -Math.PI / 2 });
  }
  // an arc of racks behind the presenter
  for (let a = -1.25; a <= 1.25; a += 0.19) {
    const r = 4.3;
    slots.push({ pos: new THREE.Vector3(Math.sin(a) * r, RACK.h / 2, PZ - Math.cos(a) * r), rotY: -a });
  }
  return slots;
}

function Racks() {
  const slots = useMemo(rackSlots, []);
  const bodyRef = useRef<THREE.InstancedMesh>(null);
  const faceRef = useRef<THREE.InstancedMesh>(null);
  const faceMat = useMemo(rackMaterial, []);
  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    slots.forEach((s, i) => {
      o.position.copy(s.pos);
      o.rotation.set(0, s.rotY, 0);
      o.updateMatrix();
      bodyRef.current?.setMatrixAt(i, o.matrix);
      // the face sits on the side that looks into the aisle (+z after rotation)
      o.translateZ(RACK.d / 2 + 0.002);
      o.updateMatrix();
      faceRef.current?.setMatrixAt(i, o.matrix);
    });
    bodyRef.current && (bodyRef.current.instanceMatrix.needsUpdate = true);
    faceRef.current && (faceRef.current.instanceMatrix.needsUpdate = true);
  }, [slots]);
  useFrame(({ clock }) => {
    faceMat.uniforms.uTime.value = clock.elapsedTime;
  });
  return (
    <>
      <instancedMesh ref={bodyRef} args={[undefined, undefined, slots.length]} frustumCulled={false}>
        <boxGeometry args={[RACK.w, RACK.h, RACK.d]} />
        <meshStandardMaterial color="#232830" metalness={0.6} roughness={0.45} />
      </instancedMesh>
      <instancedMesh ref={faceRef} args={[undefined, faceMat, slots.length]} frustumCulled={false}>
        <planeGeometry args={[RACK.w - 0.04, RACK.h - 0.06]} />
      </instancedMesh>
    </>
  );
}

function Cables() {
  const curves = useMemo(() => {
    const out: THREE.TubeGeometry[] = [];
    let s = 11;
    const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i < 26; i++) {
      const side = i % 2 ? 1 : -1;
      const z0 = -r() * SERVER.aisle;
      const z1 = z0 - 1.5 - r() * 3;
      const a = new THREE.Vector3(side * (0.6 + r() * 0.6), 3.05, z0);
      const b = new THREE.Vector3(-side * (0.6 + r() * 0.6), 3.05, z1);
      const mid = a.clone().lerp(b, 0.5);
      mid.y -= 0.25 + r() * 0.6;
      out.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([a, mid, b]), 24, 0.012 + r() * 0.012, 6));
    }
    return out;
  }, []);
  return (
    <>
      {curves.map((g, i) => (
        <mesh key={i} geometry={g}>
          <meshStandardMaterial color={i % 5 === 0 ? "#2b5bd7" : "#111317"} roughness={0.6} />
        </mesh>
      ))}
    </>
  );
}

/** Stand-in for the founder until the background-removed video is supplied. */
function PlaceholderFigure({ armUp }: { armUp: React.MutableRefObject<number> }) {
  const body = useRef<THREE.Group>(null);
  const arm = useRef<THREE.Group>(null);
  const suit = "#14161b";
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (body.current) body.current.scale.y = 1 + Math.sin(t * 1.4) * 0.006;
    if (arm.current) arm.current.rotation.x = -armUp.current * 1.9;
  });
  return (
    <group ref={body}>
      {[-0.1, 0.1].map((x) => (
        <mesh key={x} position={[x, 0.46, 0]}>
          <cylinderGeometry args={[0.085, 0.075, 0.9, 16]} />
          <meshStandardMaterial color={suit} roughness={0.7} />
        </mesh>
      ))}
      {[-0.1, 0.1].map((x) => (
        <mesh key={`s${x}`} position={[x, 0.03, 0.05]}>
          <boxGeometry args={[0.11, 0.06, 0.28]} />
          <meshStandardMaterial color="#060607" roughness={0.3} />
        </mesh>
      ))}
      <mesh position={[0, 1.22, 0]}>
        <cylinderGeometry args={[0.25, 0.19, 0.66, 24]} />
        <meshStandardMaterial color={suit} roughness={0.65} />
      </mesh>
      <mesh position={[0, 1.4, 0.2]} rotation={[0.25, 0, 0]}>
        <planeGeometry args={[0.12, 0.24]} />
        <meshStandardMaterial color="#e9e7e2" side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 1.58, 0]}>
        <cylinderGeometry args={[0.05, 0.055, 0.1, 12]} />
        <meshStandardMaterial color="#3a2a22" />
      </mesh>
      <mesh position={[0, 1.71, 0.01]} scale={[0.9, 1.1, 0.95]}>
        <sphereGeometry args={[0.11, 24, 18]} />
        <meshStandardMaterial color="#3a2a22" roughness={0.6} />
      </mesh>
      {/* left arm */}
      <mesh position={[-0.3, 1.18, 0]} rotation={[0, 0, 0.08]}>
        <capsuleGeometry args={[0.06, 0.55, 4, 12]} />
        <meshStandardMaterial color={suit} roughness={0.65} />
      </mesh>
      {/* right arm pivots at the shoulder for the flip */}
      <group ref={arm} position={[0.3, 1.48, 0]}>
        <mesh position={[0, -0.3, 0]} rotation={[0, 0, -0.08]}>
          <capsuleGeometry args={[0.06, 0.55, 4, 12]} />
          <meshStandardMaterial color={suit} roughness={0.65} />
        </mesh>
      </group>
    </group>
  );
}

/** Background-removed video: top half colour, bottom half alpha matte. */
function PresenterVideo({ src }: { src: string }) {
  const video = useMemo(() => {
    const v = document.createElement("video");
    v.src = src;
    v.loop = true;
    v.muted = true;
    v.playsInline = true;
    v.crossOrigin = "anonymous";
    return v;
  }, [src]);
  useEffect(() => {
    video.play().catch(() => {});
    return () => video.pause();
  }, [video]);
  const mat = useMemo(() => {
    const tex = new THREE.VideoTexture(video);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.ShaderMaterial({
      transparent: true,
      uniforms: { map: { value: tex } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform sampler2D map; varying vec2 vUv;
        void main(){
          vec3 c = texture2D(map, vec2(vUv.x, 0.5 + vUv.y * 0.5)).rgb;
          float a = texture2D(map, vec2(vUv.x, vUv.y * 0.5)).r;
          // cool rim from the racks behind
          c += vec3(0.05, 0.1, 0.22) * pow(1.0 - a, 2.0);
          gl_FragColor = vec4(c, a);
          #include <colorspace_fragment>
        }`,
    });
  }, [video]);
  const h = presenter.height * 1.1;
  return (
    <mesh position={[0, h / 2, 0]} material={mat}>
      <planeGeometry args={[h * 0.5625 * 2 * 0.5, h]} />
    </mesh>
  );
}

export function ServerRoom({ visible }: { visible: boolean }) {
  const tile = useMemo(() => {
    const t = tileTexture();
    t.repeat.set(2, 24);
    return t;
  }, []);
  const coin = useRef<THREE.Group>(null);
  const armUp = useRef(0);
  const haze = useMemo(() => {
    const box = new THREE.Vector3(8, 4, 40);
    const center = new THREE.Vector3(0, 2, -16);
    return { geo: dustGeometry(1400, box, center, 9), mat: dustMaterial({ color: "#8fb6ff", size: 0.07, opacity: 0.45, box, center, wind: new THREE.Vector3(0.02, 0.05, 0.04), turbulence: 0.2, additive: true }) };
  }, []);

  const { scene } = useThree();
  const flip = useMemo<FlipState>(() => ({ pos: new THREE.Vector3(), rotX: 0, rotY: 0, scale: 0.09, dark: 0 }), []);
  const room = useRef<THREE.Group>(null);
  const baseBg = useMemo(() => new THREE.Color("#0a0f17"), []);
  const vaultBg = useMemo(() => new THREE.Color("#040607"), []);

  useFrame(({ clock }) => {
    haze.mat.uniforms.uTime.value = clock.elapsedTime;
    const t = story.t;
    // arm comes up just before the release, then settles
    armUp.current = smoothstep(GATE - 0.05, GATE + 0.15, t) * (1 - smoothstep(GATE + 0.4, GATE + 1.0, t) * 0.6);
    const c = coin.current;
    if (c) {
      const flying = t > GATE + 0.1;
      c.visible = flying;
      coinFlip(t, flip);
      c.position.copy(flip.pos);
      c.rotation.set(flip.rotX, flip.rotY, 0);
      c.scale.setScalar(flip.scale);
    }
    haze.mat.uniforms.uOpacity.value = 0.45 * (1 - flip.dark);
    // the room falls away into the coin scene's darkness, leaving only the coin
    if (visible) {
      const d = flip.dark;
      if (scene.background instanceof THREE.Color) scene.background.lerpColors(baseBg, vaultBg, d);
      if (scene.fog instanceof THREE.Fog) {
        scene.fog.color.lerpColors(baseBg, vaultBg, d);
        scene.fog.near = THREE.MathUtils.lerp(10, 1.35, d);
        scene.fog.far = THREE.MathUtils.lerp(55, 2.2, d);
      }
      if (room.current) room.current.visible = d < 0.995;
    }
  });

  return (
    <group visible={visible}>
      <group ref={room}>
      {/* lighting comes from the shared rig (Lights.tsx) */}

      {/* floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -18]}>
        <planeGeometry args={[12, 48]} />
        <FloorMaterial map={tile} color="#8a94a3" />
      </mesh>
      {/* ceiling + light strip */}
      <mesh position={[0, 3.2, -18]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[12, 48]} />
        <meshStandardMaterial color="#07090c" side={THREE.DoubleSide} />
      </mesh>
      {Array.from({ length: 9 }, (_, i) => (
        <mesh key={i} position={[0, 3.15, -i * 3]}>
          <boxGeometry args={[0.6, 0.03, 2.2]} />
          <meshBasicMaterial color={[3.2, 3.6, 4.6]} />
        </mesh>
      ))}
      {/* cable trays */}
      {[-1.0, 1.0].map((x) => (
        <mesh key={x} position={[x, 3.0, -12]}>
          <boxGeometry args={[0.35, 0.06, 26]} />
          <meshStandardMaterial color="#1a1e24" metalness={0.8} roughness={0.4} />
        </mesh>
      ))}

      <group position={[0, 0, PASSAGE.doorZ + PASSAGE.len]}>
        <Passage open={() => smoothstep(B.serverStart + 0.02, B.serverStart + 0.35, story.t)} />
      </group>
      <Racks />
      <ServerDetails />
      <Cables />

      {/* the clearing */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, PZ]}>
        <ringGeometry args={[1.05, 1.12, 96]} />
        <meshBasicMaterial color={[1, 2, 5]} />
      </mesh>
      <group position={[0, 0, PZ]}>{presenter.src ? <PresenterVideo src={presenter.src} /> : <PlaceholderFigure armUp={armUp} />}</group>

      </group>
      <TosCoin ref={coin} scale={0.09} visible={false} glass={visible && Q.glass} />

      <points geometry={haze.geo} material={haze.mat} frustumCulled={false} />
    </group>
  );
}
