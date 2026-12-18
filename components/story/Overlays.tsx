import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { prefetch } from "./prefetch";
import { categories, dialogue, paintings, products, readyLabel } from "./content";
import { activeScene, B, cardProgress, GATE, paintingSpot, PROJECTS_END, readingPainting, STORY_END, transitionAt, type SceneId } from "./timeline";
import { emit, smoothstep, story, subscribe } from "./store";
import { useProgress } from "@react-three/drei";
import { intro, INTRO, introTime } from "./intro";
import { Footer, Header, HeroInfo } from "./Chrome";
import { ReceptionUI } from "./Reception";
import { LiftUI } from "./Lift";
import { Logo } from "../brand/Logo";

/** Re-render only when the selected value changes. */
function useStory<V>(select: () => V): V {
  return useSyncExternalStore(subscribe, select);
}

/** Drive an element's style from scroll without re-rendering React. */
function useStoryStyle<E extends HTMLElement>(apply: (el: E, t: number) => void) {
  const ref = useRef<E>(null);
  useEffect(
    () =>
      subscribe((t) => {
        if (ref.current) apply(ref.current, t);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  return ref;
}

const fade = (el: HTMLElement, o: number) => {
  el.style.opacity = String(o);
  el.style.visibility = o < 0.01 ? "hidden" : "visible";
};

/** Slow, eased programmatic scroll (used for the coin flip). */
function glideTo(unit: number, ms: number) {
  const from = window.scrollY;
  const to = unit * window.innerHeight;
  const start = performance.now();
  const step = (now: number) => {
    const u = Math.min(1, (now - start) / ms);
    const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    window.scrollTo(0, from + (to - from) * e);
    if (u < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function useIntroClock() {
  const [s, setS] = useState(-1);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      setS(introTime());
      if (introTime() < INTRO.done) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return s;
}

/**
 * The 0 → 100 progress (drawn as the logo filling up), and it is honest: up to 97 it is the share
 * of the whole site's bytes that have arrived (every model, texture, painting and video, see
 * prefetch.ts), then the opening shot getting ready on the graphics card. It only reaches 100,
 * and the loader only lifts, once all of that is done, however long a slow connection takes.
 * It eases towards the real figure so it reads as a smooth count, and never goes backwards.
 */
function useLoadCount() {
  const [n, setN] = useState(0);
  useEffect(() => {
    let raf = 0;
    let shown = 0;
    let real = 0;
    const tick = () => {
      const started = introTime() >= 0;
      const bytes = prefetch.total ? prefetch.loaded / prefetch.total : 1;
      const scene = useProgress.getState().progress / 100;
      // downloads 0..95, the opening shot's own files decoded 95..97, compiled and started: 100
      const now = started ? 100 : Math.min(prefetch.done ? 97 : 95, bytes * 95 + (prefetch.done && intro.assets ? 2 : scene * 2));
      real = Math.max(real, now);
      shown += (real - shown) * (started ? 0.3 : 0.12);
      if (started && 100 - shown < 0.5) shown = 100;
      setN(Math.floor(shown));
      if (shown < 100) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return n;
}

/** The loader: the TOS Labs mark, filling up from the bottom as the site loads. */
function Loader() {
  const n = useLoadCount();
  const s = useIntroClock();
  // fade out once the fill has reached the top (and the intro has begun)
  const gone = n >= 100 && s >= 0.15;
  return (
    <div
      className={`pointer-events-none fixed inset-0 z-[60] flex items-center justify-center bg-[#c4c3bf] transition-opacity duration-500 in-data-[theme=night]:bg-[#0c0d11] ${gone ? "opacity-0" : "opacity-100"}`}
      aria-hidden={gone}
      role="progressbar"
      aria-label="Loading TOS Labs"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={n}
    >
      <div className="relative size-[84px] text-[#1b1a18] ipad:size-[96px] in-data-[theme=night]:text-[#f1ece3]">
        {/* the empty mark */}
        <Logo className="absolute inset-0 size-full opacity-[0.14]" />
        {/* and the same mark, revealed from the bottom up */}
        <div className="absolute inset-0" style={{ clipPath: `inset(${100 - Math.max(2, n)}% 0 0 0)` }}>
          <Logo className="absolute inset-0 size-full" />
        </div>
        {/* the figure under the mark, so a long wait on a slow connection visibly moves */}
        <p className="absolute top-full left-1/2 mt-4 -translate-x-1/2 font-mono text-[11px] tracking-[0.2em] tabular-nums opacity-55">{n}%</p>
      </div>
    </div>
  );
}

/** A thin rounded frame around the viewport, as in the reference. */
function Frame() {
  const s = useIntroClock();
  const o = s === Infinity ? 1 : Math.min(1, Math.max(0, (s - INTRO.frame) / 0.6));
  const ref = useStoryStyle<HTMLDivElement>((el, t) => {
    el.style.opacity = String(o * (1 - smoothstep(0.1, 0.6, t)));
  });
  return <div ref={ref} className="pointer-events-none fixed inset-3 z-30 rounded-[18px] border border-white/40 ipad:inset-5" />;
}

function Transition() {
  const ref = useStoryStyle<HTMLDivElement>((el, t) => {
    const { color, opacity } = transitionAt(t);
    el.style.background = color;
    el.style.opacity = opacity.toFixed(3);
  });
  return <div ref={ref} className="pointer-events-none fixed inset-0 z-20" />;
}

/** While the camera faces a painting, its full text sits beside it. */
function GalleryCard() {
  const i = useStory(() => readingPainting(story.t));
  if (i < 0) return null;
  const p = paintings[i];
  const right = paintingSpot(i).side > 0;
  return (
    <div
      key={i}
      className={`pointer-events-none fixed inset-x-4 bottom-6 z-30 animate-[card-in_500ms_cubic-bezier(0.22,1,0.36,1)_both] ipad:inset-x-auto ipad:top-1/2 ipad:bottom-auto ipad:w-[380px] ipad:-translate-y-1/2 ${right ? "ipad:right-10" : "ipad:left-10"}`}
    >
      <div className="rounded-sm border border-black/10 bg-[#f3efe8]/92 p-6 text-[#1b1712] shadow-2xl backdrop-blur-md ipad:p-8 in-data-[theme=night]:border-white/10 in-data-[theme=night]:bg-[#121317]/90 in-data-[theme=night]:text-[#f1ece3]">
        <p className="font-mono text-[10px] uppercase tracking-[0.25em] opacity-60">{p.kicker}</p>
        <h2 className="mt-2 font-instrument-serif text-[34px] leading-[1.04] ipad:text-[42px]">{p.title}</h2>
        <div className="mt-4 space-y-3 font-tight text-[15px] leading-relaxed opacity-80">
          {p.body.map((b) => (
            <p key={b}>{b}</p>
          ))}
        </div>
        <p className="mt-5 font-mono text-[10px] uppercase tracking-[0.2em] opacity-45">
          {i + 1} / {paintings.length} · keep scrolling
        </p>
      </div>
    </div>
  );
}

function Conversation() {
  const arrived = useStory(() => story.t > GATE - 0.2 && story.t < B.vaultStart && !story.ready);
  const [line, setLine] = useState(0);
  const [typed, setTyped] = useState("");

  useEffect(() => {
    if (!arrived) {
      setLine(0);
      setTyped("");
      return;
    }
    let i = 0;
    let n = 0;
    let timer = 0;
    const tick = () => {
      const full = dialogue[i];
      n++;
      setLine(i);
      setTyped(full.slice(0, n));
      if (n < full.length) timer = window.setTimeout(tick, 28);
      else if (i < dialogue.length - 1) {
        timer = window.setTimeout(() => {
          i++;
          n = 0;
          tick();
        }, 900);
      }
    };
    timer = window.setTimeout(tick, 500);
    return () => window.clearTimeout(timer);
  }, [arrived]);

  if (!arrived) return null;
  const done = line === dialogue.length - 1 && typed === dialogue[dialogue.length - 1];
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 flex flex-col items-center gap-5 px-5 pb-10 text-[#eef3ff]">
      <div className="w-full max-w-[620px] rounded-xl border border-white/10 bg-[#05080e]/70 p-5 backdrop-blur-md ipad:p-6">
        <p className="mb-2 font-mono text-[10px] uppercase tracking-[0.25em] text-[#8fb6ff]">Daniel Iwayemi · Founder</p>
        <p className="min-h-[56px] font-instrument-serif text-[26px] leading-[1.15] ipad:text-[30px]">
          {typed}
          <span className="ml-0.5 inline-block w-[2px] animate-pulse bg-white/70">&nbsp;</span>
        </p>
      </div>
      <button
        disabled={!done}
        onClick={() => {
          story.ready = true;
          story.gate = Infinity;
          emit();
          glideTo(B.vaultStart + 0.4, 3200);
        }}
        className={`cursor-pointer rounded-xl bg-[#eef3ff] px-7 py-3.5 font-lato text-[15px] font-bold text-[#05080e] shadow-[0_0_40px_rgba(120,170,255,0.35)] transition-all duration-500 ${done ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-2 opacity-0"}`}
      >
        {readyLabel}
      </button>
    </div>
  );
}

function ProjectsUI() {
  const show = useStory(() => story.t > B.projects - 0.4 && story.t < PROJECTS_END + 0.2);
  const filter = useStory(() => story.filter);
  const active = useStory(() => Math.round(cardProgress(story.t)));
  if (!show) return null;
  const list = products.filter((p) => filter === "All" || p.category === filter);
  const p = list[Math.min(active, list.length - 1)];
  const setFilter = (c: string) => {
    story.filter = c;
    emit();
    window.scrollTo({ top: B.projects * window.innerHeight, behavior: "smooth" });
  };
  return (
    <>
      <div className="fixed bottom-24 left-6 z-30 hidden font-mono text-[11px] uppercase tracking-[0.15em] text-[#e9e6f5] ipad:block ipad:left-10">
        <p className="mb-3 opacity-60">What are you looking for?</p>
        <ul className="space-y-1.5">
          {["All", ...categories].map((c) => (
            <li key={c}>
              <button onClick={() => setFilter(c)} className={`cursor-pointer transition-opacity ${filter === c ? "text-[#b9a2ff] opacity-100" : "opacity-55 hover:opacity-100"}`}>
                → {c}
              </button>
            </li>
          ))}
        </ul>
      </div>
      {p && (
        <div className="fixed bottom-8 left-1/2 z-30 -translate-x-1/2">
          {p.href && p.href !== "#" ? (
            <a href={p.href} target="_blank" rel="noopener noreferrer" className="rounded-xl border border-white/15 bg-black/40 px-5 py-2.5 font-mono text-[11px] uppercase tracking-[0.18em] text-white backdrop-blur-md hover:bg-black/60">
              {p.status} · Open {p.name} ↗
            </a>
          ) : (
            <span className="rounded-xl border border-white/15 bg-black/40 px-5 py-2.5 font-mono text-[11px] uppercase tracking-[0.18em] text-white/80 backdrop-blur-md">
              {p.status} · {p.name}
            </span>
          )}
        </div>
      )}
    </>
  );
}

function Progress() {
  const ref = useStoryStyle<HTMLDivElement>((el, t) => {
    el.style.transform = `scaleY(${Math.min(1, t / STORY_END)})`;
  });
  return (
    <div className="pointer-events-none fixed top-1/2 right-3 z-30 hidden h-32 w-px -translate-y-1/2 bg-white/15 ipad:block">
      <div ref={ref} className="h-full w-full origin-top bg-white/60 mix-blend-difference" />
    </div>
  );
}

/** Same content for screen readers and search engines. */
function AccessibleContent() {
  return (
    <div className="sr-only">
      <h1>TOS Labs, a lab by The Obsidian Studios</h1>
      <section aria-label="About">
        {paintings.map((p) => (
          <article key={p.title}>
            <h2>{p.title}</h2>
            {p.body.map((b) => (
              <p key={b}>{b}</p>
            ))}
          </article>
        ))}
      </section>
      <section aria-label="Products">
        <ul>
          {products.map((p) => (
            <li key={p.name}>
              <a href={p.href}>{p.name}</a> ({p.category}, {p.status})
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function Overlays() {
  return (
    <>
      <Transition />
      <Loader />
      <Frame />
      <Header />
      <HeroInfo />
      <ReceptionUI />
      <GalleryCard />
      <LiftUI />
      <Conversation />
      <ProjectsUI />
      <Progress />
      <Footer />
      <AccessibleContent />
    </>
  );
}
