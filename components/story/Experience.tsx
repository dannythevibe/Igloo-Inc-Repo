import "./fastTextures";
import { Suspense, useEffect, useState } from "react";
import { PerformanceMonitor } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import * as THREE from "three";
import { Scene } from "./Scene";
import { Overlays } from "./Overlays";
import { TOTAL_UNITS } from "./timeline";
import { startStoryLoop, story } from "./store";
import { budgetDpr, OFF } from "./quality";
import { intro, INTRO, introTime } from "./intro";
import { startTheme } from "./theme";
import { syncGate } from "./Reception";
import { startPrefetch } from "./prefetch";

// download every file the story uses, from the first moment (the loader waits for all of it)
if (typeof window !== "undefined") startPrefetch();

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
  const [dpr, setDpr] = useState<number>(budgetDpr);
  const [canvasKey, setCanvasKey] = useState(0);
  useEffect(() => {
    const onResize = () => setDpr((d) => Math.min(d, budgetDpr()));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  useEffect(() => {
    // automated screenshot runs set this flag to skip the conversation gate
    if ((window as unknown as { __tosUnlock?: boolean }).__tosUnlock) {
      story.ready = true;
      story.reception = "done";
    }
    // scroll is held at reception (until they choose), then at the server-room conversation
    syncGate();
    startStoryLoop();
    startTheme();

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
      <div className="fixed inset-0 z-0 bg-[#c4c3bf] transition-colors duration-1000 in-data-[theme=night]:bg-[#0c0d11]">
        <Canvas key={canvasKey} flat shadows={OFF.has("shadows") ? false : { type: OFF.has("pcf") ? THREE.BasicShadowMap : THREE.PCFShadowMap }} dpr={dpr} camera={{ fov: 52, near: 0.05, far: 2000, position: [26, 1.7, 56] }} gl={{ antialias: false, powerPreference: "high-performance" }} onCreated={({ gl, scene, camera }) => {
            if (location.search.includes("debug")) Object.assign(window, { __gl: gl, __tosScene: scene, __tosCamera: camera });
            // three checks every shader for errors by reading its log, which forces the
            // browser to finish compiling right then and freezes the page for seconds.
            // Skipping it lets shaders compile in the background.
            gl.debug.checkShaderErrors = import.meta.env.DEV;
            // if the GPU resets (an overloaded laptop, a driver hiccup), the browser drops
            // every texture and shader: rebuild the whole scene rather than limp on half-drawn
            gl.domElement.addEventListener("webglcontextlost", (e) => e.preventDefault(), false);
            gl.domElement.addEventListener("webglcontextrestored", () => {
              intro.skipped = true; // don't replay the intro
              setCanvasKey((k) => k + 1);
            });
            (window as unknown as { __tosGL: unknown }).__tosGL = gl;
          }}>
          {/* resolution only ever steps down (twice at most): stepping back up and down
              again rebuilds every buffer and shows as a hitch */}
          <PerformanceMonitor
            flipflops={2}
            onDecline={() => setDpr((d) => Math.max(0.6, +(d * 0.85).toFixed(2)))}
            onFallback={() => setDpr((d) => Math.max(0.6, +(d * 0.85).toFixed(2)))}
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
