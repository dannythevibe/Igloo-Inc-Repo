import { useEffect, useState, useSyncExternalStore } from "react";
import { Logo } from "../brand/Logo";
import { ParticleWordmark } from "./ParticleWordmark";
import { season, subscribeSeason, toggleWinter } from "./season";
import { footer, products, stats, studio } from "./content";
import { activeScene, B, GATE, STORY_END } from "./timeline";
import { emit, smoothstep, story, subscribe } from "./store";
import { intro, INTRO, introTime } from "./intro";
import { Moon, Sun, Snowflake } from "lucide-react";
import { destinationUnits, finishReception, setJump } from "./Reception";
import { subscribeTheme, theme, toggleTheme } from "./theme";

/** Re-render when day/night flips. */
export function useNight() {
  return useSyncExternalStore(subscribeTheme, () => theme.isNight);
}

/** The day/night toggle (light/dark mode). */
function ThemeToggle({ className = "" }: { className?: string }) {
  const night = useNight();
  return (
    <button
      onClick={toggleTheme}
      aria-label={night ? "Switch to day" : "Switch to night"}
      title={night ? "Switch to day" : "Switch to night"}
      className={`relative grid size-9 cursor-pointer place-items-center rounded-xl border border-current/20 transition-colors hover:bg-current/10 ${className}`}
    >
      <Sun className={`absolute size-4 transition-all duration-500 ${night ? "rotate-90 scale-50 opacity-0" : "rotate-0 scale-100 opacity-100"}`} strokeWidth={1.6} />
      <Moon className={`absolute size-4 transition-all duration-500 ${night ? "rotate-0 scale-100 opacity-100" : "-rotate-90 scale-50 opacity-0"}`} strokeWidth={1.6} />
    </button>
  );
}

/** The holiday switch: snow and the lobby tree, on or off (only shown in season). */
function WinterToggle({ className = "" }: { className?: string }) {
  const on = useSyncExternalStore(subscribeSeason, () => season.on);
  if (!season.available) return null;
  return (
    <button
      onClick={toggleWinter}
      aria-label={on ? "Turn off the snow" : "Turn on the snow"}
      aria-pressed={on}
      title={on ? "Turn off the snow" : "Turn on the snow"}
      className={`relative grid size-9 cursor-pointer place-items-center rounded-xl border border-current/20 transition-colors hover:bg-current/10 ${className}`}
    >
      <Snowflake className={`size-4 transition-opacity duration-300 ${on ? "opacity-100" : "opacity-45"}`} strokeWidth={1.6} />
      {!on && <span aria-hidden className="absolute h-px w-5 rotate-45 bg-current opacity-70" />}
    </button>
  );
}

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
  // going past reception counts as having chosen there
  if (unit > B.lobby + 0.01) finishReception();
  if (unit > GATE) {
    story.ready = true;
    story.gate = Infinity;
  }
  // a jump that passes through the lift doesn't stop to ride it
  story.noLiftUntil = performance.now() + 2500;
  emit();
  window.scrollTo({ top: unit * window.innerHeight, behavior: "smooth" });
}

// where the directory board at reception leads
destinationUnits.about = B.galleryStart - 0.2;
destinationUnits.projects = B.serverStart + 0.4;
destinationUnits.contact = STORY_END + 0.5;
setJump((u) => jumpTo(u));

/** Go to the TOSL ID page (/id) without a full page load. */
export function openTOSLID(e?: { preventDefault(): void; metaKey?: boolean; ctrlKey?: boolean }, mode: "create" | "signin" = "create") {
  if (e?.metaKey || e?.ctrlKey) return; // let new-tab clicks through
  e?.preventDefault();
  window.history.pushState({}, "", mode === "signin" ? "/id?mode=signin" : "/id");
  window.dispatchEvent(new PopStateEvent("popstate"));
}

// ── header ───────────────────────────────────────────────────────────────────
export function Header() {
  const [open, setOpen] = useState(false);
  const section = useStory(() => {
    const t = story.t;
    if (t >= STORY_END - 0.2) return "Contact";
    if (t >= B.serverStart) return "Projects";
    if (t >= B.galleryStart - 0.4) return "About";
    return "Home";
  });
  const tone = "text-white"; // the header reads white everywhere, day or night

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
            <Logo className="size-[22px]" />
            TOS Labs
          </button>
          <nav aria-label="Main" className="hidden items-center gap-1 desktop-sm:flex">
            {SECTIONS.slice(1).map((s) => (
              <button
                key={s.label}
                onClick={() => go(s.unit)}
                className={`relative cursor-pointer rounded-xl px-4 py-2 font-tight text-[14px] transition-opacity ${section === s.label ? "opacity-100" : "opacity-65 hover:opacity-100"}`}
              >
                {s.label}
                {section === s.label && <span className="absolute inset-x-4 -bottom-0.5 h-px bg-current" />}
              </button>
            ))}
            <WinterToggle className="ml-2" />
            <ThemeToggle className="ml-2" />
            <a
              href="/id?mode=signin"
              onClick={(e) => openTOSLID(e, "signin")}
              className="ml-3 rounded-xl border border-white/40 px-4 py-2 font-lato text-[13px] font-bold text-white transition-colors hover:bg-white/10"
            >
              Sign in
            </a>
          </nav>
          <div className="flex items-center gap-2 desktop-sm:hidden">
          <a
            href="/id?mode=signin"
            onClick={(e) => openTOSLID(e, "signin")}
            className={`rounded-xl border border-white/40 px-3.5 py-2 font-lato text-[12px] font-bold text-white transition-opacity ${open ? "pointer-events-none opacity-0" : "opacity-100"}`}
          >
            Sign in
          </a>
          <WinterToggle />
          <ThemeToggle />
          <button
            onClick={() => setOpen((o) => !o)}
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            className="relative size-10 cursor-pointer"
          >
            <span className={`absolute left-2 right-2 h-[1.5px] bg-current transition-transform duration-300 ${open ? "top-1/2 rotate-45" : "top-[14px]"}`} />
            <span className={`absolute left-2 right-2 top-1/2 h-[1.5px] bg-current transition-opacity duration-200 ${open ? "opacity-0" : "opacity-100"}`} />
            <span className={`absolute left-2 right-2 h-[1.5px] bg-current transition-transform duration-300 ${open ? "top-1/2 -rotate-45" : "bottom-[13px]"}`} />
          </button>
          </div>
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
          <a
            href="/id"
            onClick={(e) => {
              setOpen(false);
              openTOSLID(e);
            }}
            style={{ transitionDelay: open ? `${80 + SECTIONS.length * 60}ms` : "0ms" }}
            className={`mt-6 flex items-center justify-between rounded-xl border border-white/20 px-5 py-3.5 transition-all duration-500 ${open ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"}`}
          >
            <span className="font-lato text-[15px] font-bold">Sign in or create a TOSL ID</span>
            <span aria-hidden>→</span>
          </a>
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
  return (
    <div
      className={`pointer-events-none fixed inset-x-0 bottom-0 z-30 flex items-end justify-between gap-6 p-5 text-[#16171a] transition-all duration-700 in-data-[theme=night]:text-[#f1ece3] ipad:p-10 ${
        ui && visible ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"
      }`}
    >
      <div>
        <p className="font-mono text-[10px] uppercase tracking-[0.25em] opacity-70 ipad:text-[11px]">A Subsidiary of The Obsidian Studios</p>
        <h1 className="mt-2 font-instrument-serif text-[56px] leading-[0.9] tracking-[-1.5px] ipad:text-[96px] full-hd:text-[124px]">TOS Labs</h1>
        <a
          href="/id"
          onClick={(e) => openTOSLID(e)}
          className="pointer-events-auto mt-4 inline-flex items-center rounded-xl bg-[#16171a] px-7 py-3 font-lato text-[13px] font-bold text-[#f1ece3] transition-opacity hover:opacity-85 in-data-[theme=night]:bg-[#f1ece3] in-data-[theme=night]:text-[#16171a] ipad:mt-5"
        >
          Get Started
        </a>
      </div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-4 ipad:flex ipad:gap-10">
        <Counter value={stats.projects} label="Projects" start={ui && visible} />
        <Counter value={stats.live} label="Live" start={ui && visible} delay={120} />
        <Counter value={stats.beta} label="In beta" start={ui && visible} delay={240} />
        <Counter value={stats.lab} label="In the lab" start={ui && visible} delay={360} />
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
      className="flex w-full max-w-[420px] items-center gap-2 rounded-2xl border border-white/15 bg-white/5 p-1.5 pl-5 focus-within:border-white/35"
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
      <button type="submit" className="cursor-pointer rounded-xl bg-[#e9fff1] px-5 py-2.5 font-lato text-[13px] font-bold text-[#06140c] transition-transform hover:-translate-y-0.5">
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
      className={`fixed inset-0 z-30 overflow-y-auto bg-gradient-to-b from-[#010703]/35 via-[#010703]/55 to-[#010703]/75 text-[#eaf7ee] backdrop-blur-xl backdrop-saturate-[1.2] ${o < 0.9 ? "pointer-events-none" : ""}`}
    >
      <div className="mx-auto flex min-h-full max-w-[1240px] flex-col justify-between px-5 pt-28 pb-8 ipad:px-10">
        <div className="grid gap-12 desktop-sm:grid-cols-[1.2fr_1fr]">
          <div>
            <h2 className="font-instrument-serif text-[52px] leading-[0.98] tracking-[-1px] ipad:text-[84px]">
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
          {/* the wordmark in particles: it gathers itself, and scatters from the pointer */}
          <ParticleWordmark className="h-[19vw] w-full touch-pan-y desktop-sm:h-[13.5vw]" />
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
