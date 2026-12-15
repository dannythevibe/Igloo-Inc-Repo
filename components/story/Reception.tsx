import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { B, GATE, RECEPTION, receptionYawTo } from "./timeline";
import { emit, story, subscribe } from "./store";
import { MONO, SANS, SERIF } from "./textures";

/**
 * The stop at reception. The walk halts in front of the desk; Amara, the
 * receptionist, greets the visitor, then points them to the directory board beside the desk, where
 * they choose where to go. Until then they can look around the whole lobby
 * (drag, arrow keys or the on-screen arrows). A Skip button jumps straight
 * to the board.
 */

export const greeting = [
  "Hi, welcome to TOS Labs. I'm Amara.",
  "This is where The Obsidian Studios builds and ships its products, right here in Lagos.",
  "Have a look around. When you're ready, the directory beside me will take you anywhere.",
];

type Dest = { id: string; title: string; sub: string; arrow: string };
export const DESTINATIONS: Dest[] = [
  { id: "about", title: "About", sub: "THE GALLERY · ON YOUR LEFT", arrow: "←" },
  { id: "projects", title: "Projects", sub: "UPSTAIRS · TAKE THE LIFT", arrow: "→" },
  { id: "contact", title: "Contact", sub: "GET NOTIFIED", arrow: "↓" },
];

/** How far the visitor can turn either way (the whole lobby, short of turning right round). */
const MAX_YAW = 2.7;
const BOARD_YAW = receptionYawTo(RECEPTION.board.x, RECEPTION.board.z);

function useStory<V>(select: () => V): V {
  return useSyncExternalStore(subscribe, select);
}

/** Where scroll is held now: at reception until they've chosen, then at the server-room conversation. */
export function syncGate() {
  story.gate = story.reception !== "done" ? B.lobby : story.ready ? Infinity : GATE;
}

/** Leave reception for a destination (also used by the header links). */
export function finishReception() {
  if (story.reception === "done") return;
  story.reception = "done";
  story.look.target = 0;
  syncGate();
  emit();
}

// ── the board (3D) ───────────────────────────────────────────────────────────
const W = 512;
const H = 1040;
const ROW_Y = [330, 540, 750]; // baseline of each destination's title on the canvas

function boardTexture() {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#15161a";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#efe9de";
  ctx.font = `600 32px ${MONO}`;
  ctx.fillText("TOS LABS", 48, 110);
  ctx.font = `500 21px ${MONO}`;
  ctx.globalAlpha = 0.55;
  ctx.fillText("DIRECTORY · TAP TO GO", 48, 148);
  ctx.globalAlpha = 1;
  DESTINATIONS.forEach((d, i) => {
    const y = ROW_Y[i];
    ctx.fillStyle = "rgba(239,233,222,0.18)";
    ctx.fillRect(48, y - 92, 416, 2);
    ctx.fillStyle = "#efe9de";
    ctx.font = `400 76px ${SERIF}`;
    ctx.fillText(d.title, 48, y);
    ctx.font = `500 21px ${MONO}`;
    ctx.globalAlpha = 0.62;
    ctx.fillText(d.sub, 48, y + 44);
    ctx.globalAlpha = 1;
    ctx.font = `300 70px ${SANS}`;
    ctx.fillText(d.arrow, 396, y - 4);
  });
  ctx.fillStyle = "rgba(239,233,222,0.18)";
  ctx.fillRect(48, ROW_Y[2] + 118, 416, 2);
  ctx.fillStyle = "#d9b26a";
  ctx.fillRect(48, 960, 64, 5);
  ctx.font = `500 19px ${MONO}`;
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = "#efe9de";
  ctx.fillText("RECEPTION · AMARA", 130, 968);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The directory board, standing beside the reception desk and facing the visitor. Its rows are buttons. */
export function DirectoryBoard({ onChoose }: { onChoose: (id: string) => void }) {
  const tex = useMemo(boardTexture, []);
  const m = useMemo(
    () => ({
      body: new THREE.MeshStandardMaterial({ color: "#1b1c20", roughness: 0.35, metalness: 0.55 }),
      edge: new THREE.MeshStandardMaterial({ color: "#a88a52", roughness: 0.25, metalness: 1 }),
      screen: new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: new THREE.Color("#ffffff"), emissiveIntensity: 0.9, roughness: 0.3 }),
      glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.55, 0.44, 0.26), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
      hit: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    }),
    [tex],
  );
  const [hover, setHover] = useState(-1);
  const glows = useRef<(THREE.Mesh | null)[]>([]);
  const screenW = 1.18;
  const screenH = (screenW * H) / W;
  const rowCentre = (i: number) => screenH / 2 - ((ROW_Y[i] - 20) / H) * screenH;
  const rowH = (200 / H) * screenH;

  useFrame(({ clock }) => {
    const board = story.reception === "board";
    glows.current.forEach((g, i) => {
      if (!g) return;
      // in the choosing phase each row pulses in turn; the one under the pointer lights fully
      const pulse = board ? 0.05 + 0.12 * Math.max(0, Math.sin(clock.elapsedTime * 2.4 - i * 0.9)) : 0;
      (g.material as THREE.MeshBasicMaterial).opacity = hover === i ? 0.4 : pulse;
    });
  });

  const choose = (i: number) => (e: ThreeEvent<MouseEvent>) => {
    // a drag to look around isn't a tap
    if (e.delta > 8) return;
    e.stopPropagation();
    onChoose(DESTINATIONS[i].id);
  };

  const { x, z } = RECEPTION.board;
  const facing = Math.atan2(RECEPTION.cam.x - x, RECEPTION.cam.z - z);
  return (
    <group position={[x, 0, z]} rotation={[0, facing, 0]}>
      {/* plinth, body, brass edge */}
      <mesh position={[0, 0.04, 0]} material={m.body} receiveShadow>
        <boxGeometry args={[1.5, 0.08, 0.5]} />
      </mesh>
      <mesh position={[0, 0.08 + 1.36, 0]} material={m.body} castShadow>
        <boxGeometry args={[1.36, 2.72, 0.18]} />
      </mesh>
      <mesh position={[0, 0.08 + 1.36, 0.092]} material={m.edge}>
        <boxGeometry args={[1.3, 2.66, 0.004]} />
      </mesh>
      <group position={[0, 0.08 + 1.36, 0.096]}>
        <mesh material={m.screen}>
          <planeGeometry args={[screenW, screenH]} />
        </mesh>
        {DESTINATIONS.map((d, i) => (
          <group key={d.id} position={[0, rowCentre(i), 0.002]}>
            <mesh
              ref={(g) => {
                glows.current[i] = g;
              }}
              material={m.glow}
            >
              <planeGeometry args={[screenW * 0.92, rowH]} />
            </mesh>
            <mesh
              material={m.hit}
              onClick={choose(i)}
              onPointerOver={(e) => {
                e.stopPropagation();
                setHover(i);
                document.body.style.cursor = "pointer";
              }}
              onPointerOut={() => {
                setHover(-1);
                document.body.style.cursor = "";
              }}
            >
              <planeGeometry args={[screenW, rowH]} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}

// ── the greeting, the controls (DOM) ─────────────────────────────────────────
export function ReceptionUI() {
  const here = useStory(() => story.reception !== "done" && Math.abs(story.t - B.lobby) < 0.04);
  const phase = useStory(() => story.reception);
  const [line, setLine] = useState(0);
  const [typed, setTyped] = useState("");

  // arriving: she starts talking
  useEffect(() => {
    if (here && story.reception === "away") {
      story.reception = "talk";
      story.look.target = 0;
      setLine(0);
      emit();
    }
  }, [here]);

  // type each line (and say it), then move on; after the last, turn to the board
  useEffect(() => {
    if (!here || phase !== "talk") return;
    const text = greeting[line];
    let i = 0;
    setTyped("");
    const type = window.setInterval(() => {
      i++;
      setTyped(text.slice(0, i));
      if (i >= text.length) window.clearInterval(type);
    }, 28);
    // long enough to be read (or heard)
    const hold = Math.max(2600, text.length * 55);
    const next = window.setTimeout(() => {
      if (line < greeting.length - 1) setLine((l) => l + 1);
      else toBoard();
    }, hold);
    return () => {
      window.clearInterval(type);
      window.clearTimeout(next);
    };
  }, [here, phase, line]);

  // look around: drag anywhere, or the arrow keys
  useEffect(() => {
    if (!here) return;
    let down: { x: number; yaw: number } | null = null;
    const onDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest("button")) return;
      down = { x: e.clientX, yaw: story.look.target };
    };
    const onMove = (e: PointerEvent) => {
      if (!down) return;
      const k = (Math.PI * 1.1) / window.innerWidth; // a full-width drag turns about 200°
      story.look.target = THREE.MathUtils.clamp(down.yaw + (e.clientX - down.x) * k, -MAX_YAW, MAX_YAW);
    };
    const onUp = () => (down = null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") turn(0.45);
      if (e.key === "ArrowRight") turn(-0.45);
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("keydown", onKey);
    };
  }, [here]);

  if (!here) return null;
  const talking = phase === "talk";
  return (
    <>
      {/* look left / right */}
      <div className="pointer-events-none fixed inset-x-3 top-1/2 z-30 flex -translate-y-1/2 justify-between ipad:inset-x-6">
        {[
          { d: 0.6, label: "Look left", Icon: ChevronLeft },
          { d: -0.6, label: "Look right", Icon: ChevronRight },
        ].map(({ d, label, Icon }) => (
          <button
            key={label}
            onClick={() => turn(d)}
            aria-label={label}
            className="pointer-events-auto grid size-11 cursor-pointer place-items-center rounded-xl border border-white/25 bg-black/35 text-white backdrop-blur-md transition-colors hover:bg-black/55"
          >
            <Icon className="size-5" strokeWidth={1.6} />
          </button>
        ))}
      </div>

      {/* what she says / what to do */}
      <div className="fixed inset-x-4 bottom-6 z-30 mx-auto max-w-[620px] animate-[card-in_500ms_cubic-bezier(0.22,1,0.36,1)_both] ipad:bottom-10">
        <div className="rounded-sm border border-white/12 bg-[#121317]/88 px-5 py-4 text-[#f1ece3] shadow-2xl backdrop-blur-md ipad:px-6 ipad:py-5">
          <div className="flex items-center justify-between gap-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.25em] opacity-60">{talking ? "Amara · Reception" : "Directory"}</p>
            <div className="flex items-center gap-1">
              {talking && (
                <button onClick={toBoard} className="cursor-pointer rounded-lg border border-white/20 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.2em] transition-colors hover:bg-white/10">
                  Skip
                </button>
              )}
            </div>
          </div>
          {talking ? (
            <p className="mt-2 min-h-[2.6em] font-instrument-serif text-[22px] leading-[1.25] ipad:text-[26px]" aria-live="polite">
              {typed}
              <span className="ml-0.5 inline-block h-[0.9em] w-px translate-y-[0.1em] animate-pulse bg-current" />
            </p>
          ) : (
            <>
              <p className="mt-2 font-instrument-serif text-[22px] leading-[1.25] ipad:text-[26px]">Tap where you'd like to go on the board.</p>
              {/* the same choices, for keyboards and screen readers */}
              <div className="sr-only">
                {DESTINATIONS.map((d) => (
                  <button key={d.id} onClick={() => goTo(d.id)}>
                    {d.title}
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="mt-3 flex items-center justify-between gap-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] opacity-45">Drag, or use ← →, to look around</p>
            <button
              onClick={() => (talking ? toBoard() : (story.look.target = Math.abs(story.look.target - BOARD_YAW) < 0.2 ? 0 : BOARD_YAW))}
              className="shrink-0 cursor-pointer rounded-lg border border-white/20 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.18em] transition-colors hover:bg-white/10"
            >
              {talking ? "View the board" : "Face the board"}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

function turn(d: number) {
  story.look.target = THREE.MathUtils.clamp(story.look.target + d, -MAX_YAW, MAX_YAW);
}

function toBoard() {
  story.reception = "board";
  // turn to face the board
  story.look.target = BOARD_YAW;
  emit();
}

/** Where each destination on the board leads. Set by Chrome (to avoid an import cycle). */
export const destinationUnits: Record<string, number> = {};
let jump: (unit: number) => void = () => {};
export function setJump(fn: (unit: number) => void) {
  jump = fn;
}

export function goTo(id: string) {
  finishReception();
  if (id === "projects") {
    // step across to the lift (no flying through the gallery on the way), then ride up
    const from = B.liftOpen - 0.4;
    story.raw = story.t = from;
    window.scrollTo({ top: from * window.innerHeight, behavior: "auto" });
    story.noLiftUntil = performance.now() + 4700;
    glide(from, B.corridor + 0.3, 4200);
    return;
  }
  const u = destinationUnits[id];
  if (u !== undefined) jump(u);
}

/** An eased scroll between two units over `ms`. */
function glide(from: number, to: number, ms: number) {
  const t0 = performance.now();
  const step = (now: number) => {
    const u = Math.min(1, (now - t0) / ms);
    const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    window.scrollTo(0, (from + (to - from) * e) * window.innerHeight);
    if (u < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
