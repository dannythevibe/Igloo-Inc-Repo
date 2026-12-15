import { useEffect, useRef, useState } from "react";
import { B } from "./timeline";
import { story, subscribe } from "./store";
import { syncGate } from "./Reception";
import { Hand3D } from "./Hand3D";

/**
 * The lift rides itself.
 *
 * Going up: once the visitor has stepped in and turned to the panel, scroll is
 * held, the panel comes up on screen, a hand reaches in and presses "Server
 * room", and the lift closes, rides up and opens on its own. Going down, the
 * same thing in reverse: step back in from the corridor and it takes you to
 * the lobby. Scrolling is ignored while it rides; header links and the
 * reception board, which glide through the lift, don't stop to ride it.
 */

const IN = B.liftIn + 0.2; // in the car at the ground floor, facing the panel
const OUT = B.liftArrive + 0.15; // in the car at the top, doors open
const PANEL_MS = 650; // the panel arrives
const REACH_MS = 950; // the hand reaches the button
const PRESS_MS = 260; // and presses
const RIDE_MS = 3800;

type Dir = "up" | "down";
type Phase = "idle" | "panel" | "reach" | "press" | "ride";

/** Hold the visitor's own scrolling (wheel, touch, keys) while the lift has them. */
function useHoldInput(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const stop = (e: Event) => e.preventDefault();
    const keys = (e: KeyboardEvent) => {
      if ([" ", "PageDown", "PageUp", "ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) e.preventDefault();
    };
    window.addEventListener("wheel", stop, { passive: false });
    window.addEventListener("touchmove", stop, { passive: false });
    window.addEventListener("keydown", keys);
    return () => {
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchmove", stop);
      window.removeEventListener("keydown", keys);
    };
  }, [on]);
}

/** Eased programmatic scroll between two units; resolves when it lands. */
function ride(from: number, to: number, ms: number, onDone: () => void) {
  const t0 = performance.now();
  const step = (now: number) => {
    const u = Math.min(1, (now - t0) / ms);
    // a lift's motion: a soft start, a steady run, a soft stop
    const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    window.scrollTo(0, (from + (to - from) * e) * window.innerHeight);
    if (u < 1) requestAnimationFrame(step);
    else onDone();
  };
  requestAnimationFrame(step);
}

export function LiftUI() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [dir, setDir] = useState<Dir>("up");
  const [floor, setFloor] = useState<"G" | "2">("G");
  const phaseRef = useRef<Phase>("idle");
  // the hand is set up (model, shaders) in the background once the visitor reaches the gallery,
  // long before the lift, and then kept: so the first press never waits on it
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (near) return;
    return subscribe((t) => {
      if (t > B.galleryStart) setNear(true);
    });
  }, [near]);
  phaseRef.current = phase;
  useHoldInput(phase !== "idle");

  // watch for the visitor stepping into the car (either way)
  useEffect(() => {
    let last = story.raw;
    let raf = 0;
    const timers: number[] = [];
    const start = (d: Dir) => {
      const vh = window.innerHeight;
      if (d === "up") {
        story.gate = IN;
        window.scrollTo(0, IN * vh);
      } else {
        story.floor = OUT;
        window.scrollTo(0, OUT * vh);
      }
      setDir(d);
      setFloor(d === "up" ? "G" : "2");
      setPhase("panel");
      timers.push(window.setTimeout(() => setPhase("reach"), PANEL_MS));
      timers.push(window.setTimeout(() => setPhase("press"), PANEL_MS + REACH_MS));
      timers.push(
        window.setTimeout(() => {
          setPhase("ride");
          story.auto = true;
          story.floor = -Infinity;
          syncGate();
          const [from, to] = d === "up" ? [IN, OUT + 0.03] : [OUT, IN - 0.03];
          // the floor display changes halfway up (or down) the shaft
          timers.push(window.setTimeout(() => setFloor(d === "up" ? "2" : "G"), RIDE_MS * 0.55));
          ride(from, to, RIDE_MS, () => {
            story.auto = false;
            last = to;
            setPhase("idle");
          });
        }, PANEL_MS + REACH_MS + PRESS_MS + 380),
      );
    };
    const watch = () => {
      raf = requestAnimationFrame(watch);
      const raw = story.raw;
      if (phaseRef.current === "idle" && !story.auto && performance.now() > story.noLiftUntil && Math.abs(raw - last) < 0.6) {
        if (last < IN && raw >= IN && raw < OUT) start("up");
        else if (last > OUT && raw <= OUT && raw > IN) start("down");
      }
      if (phaseRef.current === "idle") last = raw;
    };
    raf = requestAnimationFrame(watch);
    return () => {
      cancelAnimationFrame(raf);
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  const on = phase !== "idle";
  const target = dir === "up" ? "2" : "G";
  const pressed = phase === "press" || phase === "ride";
  const handIn = phase === "reach" || phase === "press";
  return (
    <div aria-live="polite" className={`pointer-events-none fixed inset-0 z-30 transition-opacity duration-500 ${on && phase !== "ride" ? "opacity-100" : "opacity-0"}`}>
      {/* the car's panel, brought up close */}
      <div
        className={`absolute right-[7vw] top-1/2 w-[248px] -translate-y-1/2 rounded-xl border border-white/10 bg-gradient-to-b from-[#1a1d22] to-[#0b0d10] p-5 shadow-[0_30px_80px_rgba(0,0,0,0.6)] transition-all duration-700 max-ipad:right-1/2 max-ipad:translate-x-1/2 ${on ? "translate-y-[-50%] opacity-100" : "translate-y-[-44%] opacity-0"}`}
      >
        {/* floor display */}
        <div className="mb-5 flex items-center justify-between rounded-lg border border-white/5 bg-[#04060a] px-4 py-3">
          <span className="font-mono text-[10px] uppercase tracking-[0.25em] text-[#6b7789]">TOS Labs · Lift</span>
          <span className="flex items-center gap-2 font-mono text-[22px] font-semibold text-[#8fc2ff]">
            {phase === "ride" && <span className={`text-[13px] ${dir === "up" ? "" : "rotate-180"} inline-block animate-pulse`}>▲</span>}
            {floor}
          </span>
        </div>
        {(["2", "G"] as const).map((f) => {
          const lit = pressed && f === target;
          return (
            <div key={f} className="flex items-center gap-4 py-2.5">
              <span
                data-lift-target={f === target ? "" : undefined}
                className={`relative grid h-12 w-12 place-items-center rounded-full border bg-gradient-to-b from-[#2a2e35] to-[#121418] font-mono text-[15px] font-semibold transition-all duration-200 ${lit ? "border-[#5aa2ff] text-[#cfe3ff] shadow-[0_0_22px_rgba(90,162,255,0.65),inset_0_0_10px_rgba(90,162,255,0.35)]" : "border-white/15 text-[#9aa6b6]"} ${phase === "press" && f === target ? "scale-95" : ""}`}
              >
                {f}
                {lit && <span className="absolute inset-0 animate-ping rounded-full border border-[#5aa2ff]/60" />}
              </span>
              <span className="leading-tight">
                <span className={`block text-[14px] font-semibold ${lit ? "text-white" : "text-[#c9d3e0]"}`}>{f === "2" ? "Server room" : "Lobby"}</span>
                <span className="block font-mono text-[10px] uppercase tracking-[0.2em] text-[#6b7789]">{f === "2" ? "Level 2 · Projects" : "Ground · Gallery"}</span>
              </span>
            </div>
          );
        })}
      </div>
      {/* the visitor's hand, in 3D, reaching in to press the button (its fingertip lands on the lit one).
          Outside the panel: the panel is moved with a transform, which would trap a full-screen canvas inside it */}
      {near && <Hand3D active={phase !== "idle" && phase !== "ride"} shown={handIn} pressing={phase === "press"} target="[data-lift-target]" />}
    </div>
  );
}
