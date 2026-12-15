import { useEffect, useRef } from "react";

/**
 * "TOS LABS" in particles. The letters are drawn once off-screen, sampled
 * into a few thousand points, and each point springs toward its place in the
 * word. The pointer pushes them away; they drift back.
 *
 * A plain 2D canvas (no WebGL), so it never competes with the 3D scene. It
 * sleeps once everything has settled, and wakes when the pointer comes near.
 */
export function ParticleWordmark({ text = "TOS LABS", image, fit = 0.78, className = "" }: { text?: string; /** draw this picture (e.g. the TOS mark) in particles instead of the text */ image?: string; /** how much of the box the picture fills */ fit?: number; className?: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const cvs = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const host = wrap.current;
    const canvas = cvs.current;
    if (!host || !canvas) return;
    const ctx = canvas.getContext("2d")!;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let pic: HTMLImageElement | null = null;

    let W = 0;
    let H = 0;
    let dpr = 1;
    // particle state, flat arrays for speed: home, position, velocity, size, alpha
    let hx = new Float32Array(0), hy = hx, px = hx, py = hx, vx = hx, vy = hx, sz = hx, al = hx;
    let n = 0;
    const pointer = { x: -1e4, y: -1e4, on: false };
    let raf = 0;
    let awake = false;
    let visible = false;

    const build = () => {
      if (image && !pic) return; // wait for the picture
      const r = host.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = Math.max(1, Math.round(r.width));
      H = Math.max(1, Math.round(r.height));
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.width = `${W}px`;
      canvas.style.height = `${H}px`;

      // draw the word to fill the width, then read back where the ink is
      const off = document.createElement("canvas");
      off.width = W;
      off.height = H;
      const o = off.getContext("2d", { willReadFrequently: true })!;
      if (pic) {
        // the picture, centred and contained
        const k = (Math.min(W, H) * fit) / Math.max(pic.naturalWidth, pic.naturalHeight);
        const w = pic.naturalWidth * k;
        const h = pic.naturalHeight * k;
        o.drawImage(pic, (W - w) / 2, (H - h) / 2, w, h);
      } else {
      let size = H * 0.92;
      const font = (s: number) => `600 ${s}px Inter, -apple-system, "Segoe UI", system-ui, sans-serif`;
      o.font = font(size);
      const spacing = -0.02;
      const measure = () => o.measureText(text).width + spacing * size * (text.length - 1);
      size *= Math.min(1, (W * 0.98) / measure());
      o.font = font(size);
      o.textBaseline = "alphabetic";
      o.fillStyle = "#fff";
      const m = o.measureText(text);
      const textH = m.actualBoundingBoxAscent;
      let x = (W - measure()) / 2;
      const y = (H + textH) / 2;
      for (const ch of text) {
        o.fillText(ch, x, y);
        x += o.measureText(ch).width + spacing * size;
      }
      }
      const data = o.getImageData(0, 0, W, H).data;

      // grid step scales with size: ~3–6k particles on desktop, fewer on phones
      const step = Math.max(3, Math.round(Math.sqrt((W * H * 0.3) / (W < 700 ? 2200 : 5200))));
      const pts: number[] = [];
      for (let yy = 0; yy < H; yy += step)
        for (let xx = 0; xx < W; xx += step) {
          const jx = xx + (Math.random() - 0.5) * step * 0.6;
          const jy = yy + (Math.random() - 0.5) * step * 0.6;
          const i = (Math.min(H - 1, Math.max(0, Math.round(jy))) * W + Math.min(W - 1, Math.max(0, Math.round(jx)))) * 4;
          if (data[i + 3] > 128) pts.push(jx, jy);
        }
      n = pts.length / 2;
      hx = new Float32Array(n); hy = new Float32Array(n); px = new Float32Array(n); py = new Float32Array(n);
      vx = new Float32Array(n); vy = new Float32Array(n); sz = new Float32Array(n); al = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        hx[i] = pts[i * 2];
        hy[i] = pts[i * 2 + 1];
        // start scattered below and around, so the word gathers itself
        px[i] = reduce ? hx[i] : hx[i] + (Math.random() - 0.5) * W * 0.6;
        py[i] = reduce ? hy[i] : hy[i] + H * (0.4 + Math.random() * 0.9);
        sz[i] = (0.55 + Math.random() * 0.75) * Math.max(1.1, step * 0.42);
        al[i] = 0.45 + Math.random() * 0.55;
      }
      wake();
    };

    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = "#f2f4f1";
      for (let i = 0; i < n; i++) {
        ctx.globalAlpha = al[i];
        const s = sz[i];
        ctx.fillRect(px[i] - s / 2, py[i] - s / 2, s, s);
      }
      ctx.globalAlpha = 1;
    };

    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      const R = Math.max(60, Math.min(160, W * 0.09)); // pointer radius
      const R2 = R * R;
      let energy = 0;
      for (let i = 0; i < n; i++) {
        let ax = (hx[i] - px[i]) * 38; // spring home
        let ay = (hy[i] - py[i]) * 38;
        if (pointer.on) {
          const dx = px[i] - pointer.x;
          const dy = py[i] - pointer.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < R2) {
            const d = Math.sqrt(d2) || 1;
            const f = (1 - d / R) * 5200;
            ax += (dx / d) * f;
            ay += (dy / d) * f;
          }
        }
        vx[i] = (vx[i] + ax * dt) * 0.86; // damping
        vy[i] = (vy[i] + ay * dt) * 0.86;
        px[i] += vx[i] * dt;
        py[i] += vy[i] * dt;
        energy += Math.abs(vx[i]) + Math.abs(vy[i]) + Math.abs(hx[i] - px[i]) + Math.abs(hy[i] - py[i]);
      }
      draw();
      // sleep once settled and nobody's pointing at it
      if (!pointer.on && energy / Math.max(1, n) < 0.02) {
        awake = false;
        return;
      }
      raf = requestAnimationFrame(tick);
    };

    function wake() {
      if (awake || !visible) return;
      awake = true;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    }

    const toLocal = (clientX: number, clientY: number) => {
      const r = canvas.getBoundingClientRect();
      pointer.x = clientX - r.left;
      pointer.y = clientY - r.top;
      pointer.on = pointer.x > -40 && pointer.y > -40 && pointer.x < W + 40 && pointer.y < H + 40;
      if (pointer.on) wake();
    };
    const onMove = (e: PointerEvent) => toLocal(e.clientX, e.clientY);
    const onLeave = () => {
      pointer.on = false;
      wake();
    };

    // the footer only exists at the end of the story, and this sleeps once settled,
    // so it simply runs whenever the page is visible
    visible = !document.hidden;
    const onVis = () => {
      visible = !document.hidden;
      if (visible) wake();
      else {
        cancelAnimationFrame(raf);
        awake = false;
      }
    };
    document.addEventListener("visibilitychange", onVis);
    const ro = new ResizeObserver(() => build());
    ro.observe(host);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onMove, { passive: true });
    window.addEventListener("pointerup", onLeave, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    // build once the font (or the picture) is ready, so the shape is the real one
    if (image) {
      const img = new Image();
      img.onload = () => {
        pic = img;
        build();
      };
      img.src = image;
    } else document.fonts?.ready.then(build).catch(build);

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVis);
      ro.disconnect();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onMove);
      window.removeEventListener("pointerup", onLeave);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, [text, image, fit]);

  return (
    <div ref={wrap} className={className} role="img" aria-label={image ? "TOS Labs" : text}>
      <canvas ref={cvs} className="block" />
    </div>
  );
}
