import { useEffect, useState, useSyncExternalStore } from "react";
import { footer, products, studio } from "./content";
import { activeScene, B, GATE, STORY_END } from "./timeline";
import { emit, smoothstep, story, subscribe } from "./store";
import { intro, INTRO, introTime } from "./intro";

/**
 * Site chrome: the header (with a hamburger menu on mobile), the hero labels
 * and rolling counters, the directions card at reception, and the footer.
 */

function useStory<V>(select: () => V): V {
  return useSyncExternalStore(subscribe, select);
}

function useIntroSeconds() {
  const [s, setS] = useState(-1);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const v = introTime();
      setS(v);
      if (v < INTRO.done) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return s;
}

/** Where each section begins on the scroll. */
export const SECTIONS = [
  { label: "Home", unit: 0 },
  { label: "About", unit: B.galleryStart - 0.2 },
  { label: "Projects", unit: B.serverStart + 0.4 },
  { label: "Contact", unit: STORY_END + 0.5 },
] as const;

/** Jump to a section: skips the intro if it's still running and opens the conversation gate when jumping past it. */
export function jumpTo(unit: number) {
  if (intro.start >= 0 && introTime() < INTRO.done) intro.skipped = true;
  document.documentElement.style.overflow = "";
  if (unit > GATE) {
    story.ready = true;
    story.gate = Infinity;
  }
  emit();
  window.scrollTo({ top: unit * window.innerHeight, behavior: "smooth" });
}

const Shard = ({ className = "" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
    <polygon points="6 3 18 3 22 9 12 22 2 9" />
  </svg>
);

// ── header ───────────────────────────────────────────────────────────────────
export function Header() {
  const [open, setOpen] = useState(false);
  const scene = useStory(() => activeScene(story.t));
  const section = useStory(() => {
    const t = story.t;
    if (t >= STORY_END - 0.2) return "Contact";
    if (t >= B.serverStart) return "Projects";
    if (t >= B.galleryStart - 0.4) return "About";
    return "Home";
  });
  const dark = scene === "desert" && section !== "About";
  const tone = open ? "text-[#f1ece3]" : dark ? "text-[#16171a]" : "text-[#f1ece3]";

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const go = (unit: number) => {
    setOpen(false);
    jumpTo(unit);
  };

  return (
    <>
      <header className={`fixed inset-x-0 top-0 z-50 transition-colors duration-500 ${tone}`}>
        <div className="flex h-16 items-center justify-between px-5 ipad:h-[72px] ipad:px-10">
          <button onClick={() => go(0)} className="flex cursor-pointer items-center gap-2 font-sans text-[16px] font-semibold tracking-tight">
            <Shard className="size-4" />
            TOS Labs
          </button>
          <nav aria-label="Main" className="hidden items-center gap-1 desktop-sm:flex">
            {SECTIONS.slice(1).map((s) => (
              <button
                key={s.label}
                onClick={() => go(s.unit)}
                className={`relative cursor-pointer rounded-full px-4 py-2 font-tight text-[14px] transition-opacity ${section === s.label ? "opacity-100" : "opacity-65 hover:opacity-100"}`}
              >
                {s.label}
                {section === s.label && <span className="absolute inset-x-4 -bottom-0.5 h-px bg-current" />}
              </button>
            ))}
            <button
              onClick={() => go(SECTIONS[3].unit)}
              className={`ml-3 cursor-pointer rounded-full border px-4 py-2 font-lato text-[13px] font-bold transition-colors ${dark ? "border-black/15 hover:bg-black/5" : "border-white/25 hover:bg-white/10"}`}
            >
              Get notified
            </button>
          </nav>
          <button
            onClick={() => setOpen((o) => !o)}
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            className="relative size-10 cursor-pointer desktop-sm:hidden"
          >
            <span className={`absolute left-2 right-2 h-[1.5px] bg-current transition-transform duration-300 ${open ? "top-1/2 rotate-45" : "top-[14px]"}`} />
            <span className={`absolute left-2 right-2 top-1/2 h-[1.5px] bg-current transition-opacity duration-200 ${open ? "opacity-0" : "opacity-100"}`} />
            <span className={`absolute left-2 right-2 h-[1.5px] bg-current transition-transform duration-300 ${open ? "top-1/2 -rotate-45" : "bottom-[13px]"}`} />
          </button>
        </div>
      </header>

      {/* mobile menu */}
      <div
        className={`fixed inset-0 z-40 flex flex-col justify-between bg-[#0d0e10]/96 px-6 pt-24 pb-10 text-[#f1ece3] backdrop-blur-xl transition-all duration-500 desktop-sm:hidden ${
          open ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
        }`}
        aria-hidden={!open}
      >
        <nav aria-label="Mobile" className="flex flex-col gap-2">
          {SECTIONS.map((s, i) => (
            <button
              key={s.label}
              onClick={() => go(s.unit)}
              style={{ transitionDelay: open ? `${80 + i * 60}ms` : "0ms" }}
              className={`flex cursor-pointer items-baseline justify-between border-b border-white/10 py-4 text-left transition-all duration-500 ${open ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"}`}
            >
              <span className="font-instrument-serif text-[44px] leading-none">{s.label}</span>
              <span className="font-mono text-[11px] tracking-[0.2em] opacity-50">0{i + 1}</span>
            </button>
          ))}
        </nav>
        <div className="font-mono text-[11px] uppercase leading-relaxed tracking-[0.18em] opacity-60">
          <p>A subsidiary of {studio.name}</p>
          <p>{studio.city}</p>
        </div>
      </div>
    </>
  );
}

// ── hero labels + counters ───────────────────────────────────────────────────
function useCount(target: number, start: boolean, ms = 1600) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!start) {
      setV(0);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const u = Math.min(1, (now - t0) / ms);
      setV(Math.round(target * (1 - Math.pow(1 - u, 3))));
      if (u < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, start, ms]);
  return v;
}

function Counter({ value, label, start, delay = 0 }: { value: number; label: string; start: boolean; delay?: number }) {
  const [go, setGo] = useState(false);
  useEffect(() => {
    if (!start) return setGo(false);
    const id = window.setTimeout(() => setGo(true), delay);
    return () => window.clearTimeout(id);
  }, [start, delay]);
  const v = useCount(value, go);
  return (
    <div className="flex flex-col items-end">
      <span className="font-mono text-[30px] leading-none tabular-nums ipad:text-[40px]">{String(v).padStart(2, "0")}</span>
      <span className="mt-1.5 font-mono text-[10px] uppercase tracking-[0.2em] opacity-60">{label}</span>
    </div>
  );
}

export function HeroInfo() {
  const s = useIntroSeconds();
  const ui = s >= INTRO.ui;
  const visible = useStory(() => story.t < 0.45);
  const live = products.filter((p) => p.status === "Live").length;
  const beta = products.filter((p) => p.status === "Beta").length;
  const lab = products.filter((p) => p.status === "In the lab").length;
  return (
    <div
      className={`pointer-events-none fixed inset-x-0 bottom-0 z-30 flex items-end justify-between gap-6 p-5 text-[#16171a] transition-all duration-700 ipad:p-10 ${
        ui && visible ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"
      }`}
    >
      <div>
        <p className="font-mono text-[10px] uppercase tracking-[0.25em] opacity-70 ipad:text-[11px]">A Subsidiary of The Obsidian Studios</p>
        <h1 className="mt-2 font-instrument-serif text-[56px] leading-[0.9] tracking-[-1.5px] ipad:text-[96px] full-hd:text-[124px]">TOS Labs</h1>
      </div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-4 ipad:flex ipad:gap-10">
        <Counter value={products.length} label="Projects" start={ui && visible} />
        <Counter value={live} label="Live" start={ui && visible} delay={120} />
        <Counter value={beta} label="In beta" start={ui && visible} delay={240} />
        <Counter value={lab} label="In the lab" start={ui && visible} delay={360} />
      </div>
    </div>
  );
}

// ── reception: directions ────────────────────────────────────────────────────
export function ReceptionCard() {
  const show = useStory(() => story.t > B.lobby - 0.05 && story.t < B.galleryStart - 0.9);
  if (!show) return null;
  return (
    <div className="fixed inset-x-4 bottom-6 z-30 animate-[card-in_500ms_cubic-bezier(0.22,1,0.36,1)_both] ipad:inset-x-auto ipad:right-10 ipad:bottom-10 ipad:w-[380px]">
      <div className="rounded-sm border border-black/10 bg-[#f3efe8]/92 p-6 text-[#1b1712] shadow-2xl backdrop-blur-md">
        <p className="font-mono text-[10px] uppercase tracking-[0.25em] opacity-60">Reception · Directions</p>
        <p className="mt-2 font-instrument-serif text-[28px] leading-[1.1]">Welcome to TOS Labs. Where would you like to go?</p>
        <div className="mt-5 flex flex-col gap-2">
          <button onClick={() => jumpTo(SECTIONS[1].unit)} className="group flex cursor-pointer items-center justify-between rounded-sm border border-black/10 bg-white/60 px-4 py-3 text-left transition-colors hover:bg-white">
            <span>
              <span className="block font-lato text-[14px] font-bold">About us</span>
              <span className="block font-mono text-[10px] uppercase tracking-[0.18em] opacity-55">The Gallery · on your left</span>
            </span>
            <span className="transition-transform group-hover:-translate-x-1">←</span>
          </button>
          <button onClick={() => jumpTo(SECTIONS[2].unit)} className="group flex cursor-pointer items-center justify-between rounded-sm border border-black/10 bg-white/60 px-4 py-3 text-left transition-colors hover:bg-white">
            <span>
              <span className="block font-lato text-[14px] font-bold">Our projects</span>
              <span className="block font-mono text-[10px] uppercase tracking-[0.18em] opacity-55">The Server Room · past the gallery</span>
            </span>
            <span className="transition-transform group-hover:translate-x-1">→</span>
          </button>
        </div>
        <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.2em] opacity-45">Or keep scrolling to take the tour</p>
      </div>
    </div>
  );
}

// ── footer ───────────────────────────────────────────────────────────────────
function Newsletter() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  if (sent)
    return <p className="font-tight text-[15px] text-[#b6ffd1]">Thanks. We'll tell you the moment something ships.</p>;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!/^\S+@\S+\.\S+$/.test(email)) return;
        // TODO: connect to the mailing list provider; for now this only confirms on screen
        setSent(true);
      }}
      className="flex w-full max-w-[420px] items-center gap-2 rounded-full border border-white/15 bg-white/5 p-1.5 pl-5 focus-within:border-white/35"
    >
      <label htmlFor="notify" className="sr-only">
        Email address
      </label>
      <input
        id="notify"
        type="email"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="you@company.com"
        className="min-w-0 flex-1 bg-transparent font-tight text-[15px] text-white placeholder:text-white/35 focus:outline-none"
      />
      <button type="submit" className="cursor-pointer rounded-full bg-[#e9fff1] px-5 py-2.5 font-lato text-[13px] font-bold text-[#06140c] transition-transform hover:-translate-y-0.5">
        Notify me
      </button>
    </form>
  );
}

export function Footer() {
  const o = useStory(() => Math.round(smoothstep(STORY_END - 0.7, STORY_END - 0.05, story.t) * 50) / 50);
  if (o <= 0) return null;
  const statusDot = (s: string) => (s === "Live" ? "bg-[#3ddc84]" : s === "Beta" ? "bg-[#ffb020]" : "bg-white/40");
  return (
    <footer
      style={{ opacity: o }}
      className={`fixed inset-0 z-30 overflow-y-auto bg-gradient-to-b from-[#010703]/30 via-[#010703]/75 to-[#010703]/95 text-[#eaf7ee] ${o < 0.9 ? "pointer-events-none" : ""}`}
    >
      <div className="mx-auto flex min-h-full max-w-[1240px] flex-col justify-between px-5 pt-28 pb-8 ipad:px-10">
        <div className="grid gap-12 desktop-sm:grid-cols-[1.2fr_1fr]">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-[#7dffb0]">// End of the tour</p>
            <h2 className="mt-4 font-instrument-serif text-[52px] leading-[0.98] tracking-[-1px] ipad:text-[84px]">
              Let's build
              <br />
              something real.
            </h2>
            <p className="mt-5 max-w-[460px] font-tight text-[16px] leading-relaxed text-white/65">
              Get a note when something new ships from the lab, or bring us the thing you need built.
            </p>
            <div className="mt-7">
              <Newsletter />
            </div>
            <a
              href={studio.url}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-5 inline-flex items-center gap-2 font-lato text-[14px] font-bold text-white/85 hover:text-white"
            >
              Work with {studio.name} ↗
            </a>
          </div>

          <div className="grid grid-cols-2 gap-8 ipad:grid-cols-3">
            <div>
              <p className="mb-4 font-mono text-[10px] uppercase tracking-[0.25em] text-white/45">Explore</p>
              <ul className="space-y-2.5 font-tight text-[15px]">
                {SECTIONS.map((s) => (
                  <li key={s.label}>
                    <button onClick={() => jumpTo(s.unit)} className="cursor-pointer text-white/75 hover:text-white">
                      {s.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="mb-4 font-mono text-[10px] uppercase tracking-[0.25em] text-white/45">Projects</p>
              <ul className="space-y-2.5 font-tight text-[15px]">
                {products.map((p) => (
                  <li key={p.name} className="flex items-center gap-2">
                    <span className={`size-1.5 shrink-0 rounded-full ${statusDot(p.status)}`} />
                    {p.href && p.href !== "#" ? (
                      <a href={p.href} target="_blank" rel="noopener noreferrer" className="text-white/75 hover:text-white">
                        {p.name}
                      </a>
                    ) : (
                      <span className="text-white/75">{p.name}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
            <div className="col-span-2 ipad:col-span-1">
              <p className="mb-4 font-mono text-[10px] uppercase tracking-[0.25em] text-white/45">Elsewhere</p>
              <ul className="space-y-2.5 font-tight text-[15px]">
                {footer.social.map((s) => (
                  <li key={s.label}>
                    <a href={s.href} target={s.href === "#" ? undefined : "_blank"} rel="noopener noreferrer" className="text-white/75 hover:text-white">
                      {s.label} ↗
                    </a>
                  </li>
                ))}
              </ul>
              <p className="mt-6 font-mono text-[10px] uppercase leading-relaxed tracking-[0.2em] text-white/45">
                {studio.city}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-16">
          <p aria-hidden className="select-none font-instrument-serif text-[22vw] leading-[0.8] tracking-[-0.04em] text-white/[0.07] desktop-sm:text-[17vw]">
            TOS Labs
          </p>
          <div className="mt-6 flex flex-col gap-3 border-t border-white/10 pt-5 font-mono text-[10px] uppercase tracking-[0.2em] text-white/45 ipad:flex-row ipad:items-center ipad:justify-between">
            <span>
              © {new Date().getFullYear()} TOS Labs · A subsidiary of {studio.name}
            </span>
            <button onClick={() => jumpTo(0)} className="cursor-pointer self-start text-white/70 hover:text-white ipad:self-auto">
              Back to the top ↑
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
