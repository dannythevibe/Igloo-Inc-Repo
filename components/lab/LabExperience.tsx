import { Suspense, useEffect } from "react";
import { Canvas } from "@react-three/fiber";
import { Scene } from "./Scene";
import { Overlays } from "./Overlays";
import { TOTAL_UNITS } from "./timeline";
import { startLabLoop } from "./store";

/**
 * TOS Labs landing experience.
 *
 * A fixed full-screen WebGL canvas sits behind a tall scroll spacer. Scroll
 * position drives the whole story (see timeline.ts):
 *   hero outside the lab → blur through the door → PC boots and shows About →
 *   the coin rolls off the desk and around the product screens → outro.
 */
export function LabExperience() {
  useEffect(() => {
    startLabLoop();
  }, []);

  return (
    <>
      <div className="fixed inset-0 z-0">
        <Canvas
          dpr={[1, 1.75]}
          camera={{ fov: 40, near: 0.03, far: 200, position: [0, 4.2, 25] }}
          gl={{ antialias: true, powerPreference: "high-performance" }}
        >
          <Suspense fallback={null}>
            <Scene />
          </Suspense>
        </Canvas>
      </div>
      <Overlays />
      {/* scroll spacer: its height sets how long the story is */}
      <div aria-hidden style={{ height: `${TOTAL_UNITS * 100}vh` }} />
    </>
  );
}
