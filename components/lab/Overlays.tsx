import { useEffect, useRef, useSyncExternalStore } from "react";
import { products } from "./products";
import { ABOUT_PAGES } from "./textures";
import { activeProduct, aboutPage, blurAt, OUTRO_END, PROJECTS_END, T } from "./timeline";
import { lab, smoothstep, subscribe } from "./store";

/** Re-render only when the selected value changes. */
function useLab<V>(select: (t: number) => V): V {
  return useSyncExternalStore(subscribe, () => select(lab.t));
}

/** Drive an element's style straight from scroll without re-rendering React. */
function useLabStyle<E extends HTMLElement>(apply: (el: E, t: number) => void) {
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

const fade = (el: HTMLElement, o: number, y = 0) => {
  el.style.opacity = String(o);
  el.style.transform = `translate3d(0, ${y}px, 0)`;
  el.style.visibility = o < 0.01 ? "hidden" : "visible";
};

export const scrollToUnit = (u: number) => window.scrollTo({ top: u * window.innerHeight, behavior: "smooth" });

const Shard = ({ className = "" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
    <polygon points="6 3 18 3 22 9 12 22 2 9" />
  </svg>
);

function Nav() {
  const inside = useLab((t) => t > T.door - 0.15);
  const tone = inside ? "text-[#f5f5f2]" : "text-[#121212]";
  const links: [string, number][] = [
    ["About", T.aboutStart + 0.2],
    ["Products", T.projects],
    ["Contact", OUTRO_END],
  ];
  return (
    <nav className={`fixed inset-x-0 top-0 z-40 flex h-16 items-center justify-between px-5 transition-colors duration-500 ipad:px-10 ${tone}`}>
      <button onClick={() => scrollToUnit(0)} className="flex cursor-pointer items-center gap-2 font-sans text-[17px] font-semibold tracking-tight">
        <Shard className="size-4" />
        TOS Labs
      </button>
      <ul className="hidden items-center gap-7 font-tight text-[15px] ipad:flex">
        {links.map(([label, u]) => (
          <li key={label}>
            <button onClick={() => scrollToUnit(u)} className="cursor-pointer opacity-70 transition-opacity hover:opacity-100">
              {label}
            </button>
          </li>
        ))}
      </ul>
      <button
        onClick={() => scrollToUnit(OUTRO_END)}
        className={`cursor-pointer rounded-[10px] border px-4 py-2 font-lato text-[13px] font-bold transition-colors ${
          inside ? "border-white/20 bg-white/5 hover:bg-white/10" : "border-black/10 bg-black/[0.02] hover:bg-black/[0.05]"
        }`}
      >
        Get notified
      </button>
    </nav>
  );
}

function Hero() {
  const ref = useLabStyle<HTMLDivElement>((el, t) => {
    const o = 1 - smoothstep(0.15, 0.7, t);
    fade(el, o, -t * 120);
    el.style.filter = `blur(${(1 - o) * 8}px)`;
  });
  const cue = useLabStyle<HTMLDivElement>((el, t) => fade(el, 1 - smoothstep(0.05, 0.3, t)));
  return (
    <>
      <div ref={ref} className="pointer-events-none fixed inset-x-0 top-[13vh] z-30 flex flex-col items-center px-6 text-center text-[#121212]">
        <span className="mb-5 inline-flex items-center gap-2 border border-dashed border-black/15 px-4 py-2 font-lato text-[13px] font-bold">
          <Shard className="size-3.5" />A lab by The Obsidian Studios
        </span>
        <h1 className="font-instrument-serif text-[52px] leading-[1.02] tracking-[-1.5px] ipad:text-[84px] full-hd:text-[104px]">
          Build, Break,
          <br />
          and Ship.
        </h1>
        <p className="mt-4 max-w-[440px] font-tight text-[16px] leading-[26px] text-[#121212]/60 ipad:text-[18px]">
          Tools, experiments and full products from The Obsidian Studios, each with its own home.
        </p>
        <div className="pointer-events-auto mt-7 flex gap-3">
          <button
            onClick={() => scrollToUnit(T.aboutStart + 0.2)}
            className="cursor-pointer rounded-[12px] bg-[#292929] px-6 py-3 font-lato text-[15px] font-bold text-white shadow-lg transition-transform hover:-translate-y-0.5"
          >
            Enter the lab →
          </button>
          <button
            onClick={() => scrollToUnit(T.projects)}
            className="cursor-pointer rounded-[10px] border border-black/10 bg-white/40 px-5 py-3 font-lato text-[14px] font-bold backdrop-blur-sm transition-colors hover:bg-white/70"
          >
            See the products
          </button>
        </div>
      </div>
      <div ref={cue} className="pointer-events-none fixed inset-x-0 bottom-7 z-30 flex flex-col items-center gap-2 text-[#121212]/60">
        <span className="font-mono text-[11px] uppercase tracking-[0.2em]">Scroll to enter the lab</span>
        <span className="relative h-8 w-px overflow-hidden bg-black/15">
          <span className="absolute inset-x-0 top-0 h-3 animate-[bounce_1.8s_infinite] bg-black/50" />
        </span>
      </div>
    </>
  );
}

function AboutHint() {
  const page = useLab(aboutPage);
  const ref = useLabStyle<HTMLDivElement>((el, t) =>
    fade(el, smoothstep(T.bootEnd - 0.1, T.bootEnd + 0.2, t) * (1 - smoothstep(T.aboutEnd - 0.2, T.aboutEnd + 0.1, t))),
  );
  return (
    <div ref={ref} className="pointer-events-none fixed bottom-6 left-1/2 z-30 -translate-x-1/2 font-mono text-[11px] uppercase tracking-[0.2em] text-white/70">
      {page + 1} / {ABOUT_PAGES.length} · keep scrolling
    </div>
  );
}

function ProductCard() {
  const idx = useLab(activeProduct);
  const ref = useLabStyle<HTMLDivElement>((el, t) =>
    fade(el, smoothstep(T.projects - 0.25, T.projects + 0.1, t) * (1 - smoothstep(PROJECTS_END, PROJECTS_END + 0.3, t)), 0),
  );
  const p = products[Math.max(0, idx)];
  return (
    <div ref={ref} className="fixed bottom-5 left-5 right-5 z-30 ipad:right-auto ipad:bottom-10 ipad:left-10 ipad:w-[380px]">
      <div key={idx} className="animate-[card-in_500ms_cubic-bezier(0.22,1,0.36,1)_both] rounded-2xl border border-white/10 bg-black/55 p-6 text-[#f5f5f2] backdrop-blur-md">
        <div className="mb-3 flex items-center justify-between font-mono text-[11px] uppercase tracking-[0.15em] text-white/50">
          <span>
            {String(Math.max(0, idx) + 1).padStart(2, "0")} / {String(products.length).padStart(2, "0")}
          </span>
          <span className="inline-flex items-center gap-1.5 text-white/80">
            <span className="size-1.5 rounded-full" style={{ background: p.color }} />
            {p.status}
          </span>
        </div>
        <h3 className="font-instrument-serif text-[40px] leading-none">{p.name}</h3>
        <p className="mt-3 font-tight text-[15px] leading-relaxed text-white/70">{p.pitch}</p>
        <a href={p.href} className="mt-5 inline-flex items-center gap-1.5 font-lato text-[14px] font-bold hover:opacity-70">
          Visit {p.name} →
        </a>
      </div>
    </div>
  );
}

function Outro() {
  const ref = useLabStyle<HTMLDivElement>((el, t) => fade(el, smoothstep(PROJECTS_END + 0.6, OUTRO_END - 0.1, t), 0));
  return (
    <div ref={ref} className="fixed inset-0 z-30 flex flex-col items-center justify-center bg-black/35 px-6 text-center text-[#f5f5f2]">
      <Shard className="mb-6 size-6 opacity-80" />
      <h2 className="font-instrument-serif text-[46px] leading-[1.05] ipad:text-[72px]">
        Got something
        <br />
        that needs building?
      </h2>
      <p className="mt-4 max-w-[420px] font-tight text-[16px] text-white/70">
        The Obsidian Studios builds web apps, mobile apps and websites. The lab is where the rest of it ships.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <a
          href="https://theobsidianstudios.space"
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-[12px] bg-[#f5f5f2] px-6 py-3 font-lato text-[15px] font-bold text-[#121212] transition-transform hover:-translate-y-0.5"
        >
          Work with the studio ↗
        </a>
        <button
          onClick={() => scrollToUnit(0)}
          className="cursor-pointer rounded-[10px] border border-white/20 bg-white/5 px-5 py-3 font-lato text-[14px] font-bold hover:bg-white/10"
        >
          Back outside
        </button>
      </div>
      <p className="absolute bottom-6 font-mono text-[11px] uppercase tracking-[0.2em] text-white/40">
        © {new Date().getFullYear()} The Obsidian Studios · Lagos, NG
      </p>
    </div>
  );
}

function BlurLayer() {
  const ref = useLabStyle<HTMLDivElement>((el, t) => {
    const b = blurAt(t);
    const v = b < 0.2 ? "none" : `blur(${b.toFixed(1)}px)`;
    el.style.backdropFilter = v;
    el.style.setProperty("-webkit-backdrop-filter", v);
    // a soft bright wash as we pass through the doorway
    el.style.background = `rgba(245,245,242,${(Math.min(1, b / 18) * 0.35).toFixed(3)})`;
  });
  return <div ref={ref} className="pointer-events-none fixed inset-0 z-20" />;
}

function Progress() {
  const ref = useLabStyle<HTMLDivElement>((el, t) => {
    el.style.transform = `scaleY(${Math.min(1, t / OUTRO_END)})`;
  });
  return (
    <div className="pointer-events-none fixed top-1/2 right-3 z-30 hidden h-32 w-px -translate-y-1/2 bg-black/10 ipad:block">
      <div ref={ref} className="h-full w-full origin-top bg-[#888]" />
    </div>
  );
}

/** Same content as the 3D scene, for screen readers and search engines. */
function AccessibleContent() {
  return (
    <div className="sr-only">
      <section aria-label="About TOS Labs">
        {ABOUT_PAGES.map((p) => (
          <article key={p.kicker}>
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
              <a href={p.href}>{p.name}</a>: {p.pitch} ({p.status})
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
      <BlurLayer />
      <Nav />
      <Hero />
      <AboutHint />
      <ProductCard />
      <Outro />
      <Progress />
      <AccessibleContent />
    </>
  );
}
