import { Suspense, useEffect, useState } from "react";
import { PerformanceMonitor } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import * as THREE from "three";
import { Scene } from "./Scene";
import { Overlays } from "./Overlays";
import { GATE, TOTAL_UNITS } from "./timeline";
import { startStoryLoop, story } from "./store";
import { Q } from "./quality";
import { intro, INTRO, introTime } from "./intro";

/**
 * TOS Labs story site.
 *   1. Desert hero: the brutalist lab in blowing sand.
 *   2. Hallway: first-person walk past the About paintings.
 *   3. Server room: the founder, a conversation, the coin flip.
 *   4. The coin on its ribbon → the products spiralling round the column →
 *      the cage → the drop into the green room.
 * Scroll drives everything (see timeline.ts).
 */
export function Experience() {
  // resolution adapts to the device: it steps down when frames drop and back up when there is headroom
  const [dpr, setDpr] = useState<number>(Q.dpr);
  useEffect(() => {
    // automated screenshot runs set this flag to skip the conversation gate
    if ((window as unknown as { __tosUnlock?: boolean }).__tosUnlock) story.ready = true;
    if (!story.ready) story.gate = GATE;
    startStoryLoop();

    // hold the page still during the intro; any scroll, swipe, tap or key skips it
    window.scrollTo(0, 0);
    const root = document.documentElement;
    root.style.overflow = "hidden";
    const skip = () => {
      if (intro.start >= 0 && introTime() < INTRO.done) intro.skipped = true;
    };
    const events = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
    events.forEach((e) => window.addEventListener(e, skip, { passive: true }));
    const id = window.setInterval(() => {
      if (introTime() >= INTRO.done) {
        root.style.overflow = "";
        window.clearInterval(id);
        events.forEach((e) => window.removeEventListener(e, skip));
      }
    }, 100);
    return () => {
      window.clearInterval(id);
      root.style.overflow = "";
      events.forEach((e) => window.removeEventListener(e, skip));
    };
  }, []);

  return (
    <>
      <div className="fixed inset-0 z-0 bg-[#c4c3bf]">
        <Canvas flat shadows={{ type: THREE.PCFShadowMap }} dpr={[1, dpr]} camera={{ fov: 52, near: 0.05, far: 2000, position: [26, 1.7, 56] }} gl={{ antialias: false, powerPreference: "high-performance" }}>
          <PerformanceMonitor
            flipflops={4}
            onDecline={() => setDpr((d) => Math.max(0.85, +(d - 0.2).toFixed(2)))}
            onIncline={() => setDpr((d) => Math.min(Q.dpr, +(d + 0.15).toFixed(2)))}
            onFallback={() => setDpr(0.85)}
          />
          <Suspense fallback={null}>
            <Scene />
          </Suspense>
        </Canvas>
      </div>
      <Overlays />
      <div aria-hidden style={{ height: `${TOTAL_UNITS * 100}vh` }} />
    </>
  );
}
