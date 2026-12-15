import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Logo } from "../../components/brand/Logo";
import { startTheme, subscribeTheme, theme, toggleTheme } from "../../components/story/theme";
import { catalog, type CatalogItem } from "../../shared/catalog";
import { go } from "../auth/client";
import { useAccount, type ProductAccount, type Session } from "./useAccount";

/**
 * TOSL ID: the account home. One place to see every TOS Labs product, open
 * any of them, manage your account on each, and look after the ID itself.
 *
 * Visual language: Apple's account pages. A soft grey canvas, white cards
 * with hairline edges, grouped lists, the system type, one blue for actions.
 * No gradients, no glow; colour only where it means something.
 */

type Section = "overview" | "products" | "security" | "devices" | "privacy";
const NAV: { id: Section; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "products", label: "Products" },
  { id: "security", label: "Sign-In & Security" },
  { id: "devices", label: "Devices" },
  { id: "privacy", label: "Privacy" },
];

// the TOS Labs face (see src/index.css)
const FONT = '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif';

const VARS =
  "[--bg:#f5f5f7] [--card:#ffffff] [--fill:#f5f5f7] [--ink:#1d1d1f] [--sub:#6e6e73] [--faint:#86868b] [--line:rgba(0,0,0,0.08)] [--blue:#0071e3] [--blue-ink:#0066cc] [--red:#d70015] [--green:#34c759] [--scrim:rgba(0,0,0,0.32)] " +
  "in-data-[theme=night]:[--bg:#000000] in-data-[theme=night]:[--card:#1c1c1e] in-data-[theme=night]:[--fill:#2c2c2e] in-data-[theme=night]:[--ink:#f5f5f7] in-data-[theme=night]:[--sub:#a1a1a6] in-data-[theme=night]:[--faint:#8e8e93] in-data-[theme=night]:[--line:rgba(255,255,255,0.1)] in-data-[theme=night]:[--blue:#0a84ff] in-data-[theme=night]:[--blue-ink:#2997ff] in-data-[theme=night]:[--red:#ff453a] in-data-[theme=night]:[--green:#30d158] in-data-[theme=night]:[--scrim:rgba(0,0,0,0.6)]";

function useNight() {
  return useSyncExternalStore(subscribeTheme, () => theme.isNight);
}

const fmtDate = (iso?: string | Date | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) : "—");
function ago(iso?: string | null) {
  if (!iso) return "Never";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 90) return "Just now";
  if (s < 3600) return `${Math.round(s / 60)} minutes ago`;
  if (s < 86400) return `${Math.round(s / 3600)} hours ago`;
  const d = Math.round(s / 86400);
  return d === 1 ? "Yesterday" : d < 30 ? `${d} days ago` : fmtDate(iso);
}
const initials = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

function device(ua = "") {
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows PC" : /Linux/.test(ua) ? "Linux" : "Device";
  const br = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return { os, browser: br, mobile: /iPhone|Android|Mobile/.test(ua) };
}

// ── small pieces ─────────────────────────────────────────────────────────────
/** An app icon: a squircle in the product's own colour, its initial in white. */
function AppIcon({ item, size = 56 }: { item: CatalogItem; size?: number }) {
  // placeholder names ("Product Two") show their number; real names their initial
  const NUM: Record<string, string> = { One: "1", Two: "2", Three: "3", Four: "4", Five: "5", Six: "6", Seven: "7", Eight: "8", Nine: "9", Ten: "10" };
  const m = item.name.match(/^Product (\w+)$/);
  const mark = m ? (NUM[m[1]] ?? m[1][0]) : item.name[0];
  return (
    <div
      aria-hidden
      className="grid shrink-0 place-items-center text-white shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.08)]"
      style={{ width: size, height: size, borderRadius: size * 0.2237, background: item.color, fontSize: size * 0.44, fontWeight: 600, letterSpacing: "-0.02em" }}
    >
      {mark}
    </div>
  );
}

function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-[18px] bg-[var(--card)] ring-1 ring-[var(--line)] ${className}`}>{children}</div>;
}

/** Apple-style grouped list. */
function Group({ title, footer, children }: { title?: string; footer?: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-8">
      {title && <h3 className="mb-2 px-1 text-[13px] font-semibold uppercase tracking-[0.04em] text-[var(--sub)]">{title}</h3>}
      <Card className="divide-y divide-[var(--line)] overflow-hidden">{children}</Card>
      {footer && <p className="mt-2 px-1 text-[13px] leading-relaxed text-[var(--sub)]">{footer}</p>}
    </section>
  );
}

function Row({ label, value, children, onClick }: { label: ReactNode; value?: ReactNode; children?: ReactNode; onClick?: () => void }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag onClick={onClick} className={`flex min-h-[52px] w-full items-center justify-between gap-4 px-5 py-3 text-left ${onClick ? "cursor-pointer transition-colors hover:bg-[var(--fill)]" : ""}`}>
      <span className="text-[15px] text-[var(--ink)]">{label}</span>
      <span className="flex min-w-0 items-center gap-3 text-[15px] text-[var(--sub)]">
        {value !== undefined && <span className="truncate">{value}</span>}
        {children}
        {onClick && (
          <svg viewBox="0 0 8 14" className="h-3 w-2 shrink-0 text-[var(--faint)]" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
            <path d="M1 1l6 6-6 6" />
          </svg>
        )}
      </span>
    </Tag>
  );
}

function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative h-[31px] w-[51px] shrink-0 cursor-pointer rounded-full transition-colors duration-200 ${on ? "bg-[var(--green)]" : "bg-[var(--fill)] ring-1 ring-[var(--line)] ring-inset"}`}
    >
      <span className={`absolute top-[2px] left-[2px] size-[27px] rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.18),0_0_0_0.5px_rgba(0,0,0,0.04)] transition-transform duration-200 ${on ? "translate-x-[20px]" : ""}`} />
    </button>
  );
}

function Button({ children, onClick, kind = "primary", disabled, className = "" }: { children: ReactNode; onClick?: () => void; kind?: "primary" | "secondary" | "quiet" | "danger"; disabled?: boolean; className?: string }) {
  const k = {
    primary: "bg-[var(--blue)] text-white hover:brightness-110",
    secondary: "bg-[var(--fill)] text-[var(--blue-ink)] hover:brightness-95 in-data-[theme=night]:hover:brightness-125",
    quiet: "text-[var(--blue-ink)] hover:underline underline-offset-4",
    danger: "bg-[var(--red)] text-white hover:brightness-110",
  }[kind];
  return (
    <button onClick={onClick} disabled={disabled} className={`inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-[10px] px-4 text-[14px] font-medium transition disabled:cursor-default disabled:opacity-50 ${k} ${className}`}>
      {children}
    </button>
  );
}

function StatusPill({ status }: { status: string }) {
  return <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--sub)]">{status}</span>;
}

function Avatar({ name, size = 36 }: { name?: string; size?: number }) {
  return (
    <span className="grid shrink-0 place-items-center rounded-full bg-[#8e8e93] font-medium text-white in-data-[theme=night]:bg-[#636366]" style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {initials(name)}
    </span>
  );
}

/** A centred sheet over a dimmed page. */
function Sheet({ open, onClose, children, label }: { open: boolean; onClose: () => void; children: ReactNode; label: string }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    document.documentElement.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", k);
      document.documentElement.style.overflow = "";
    };
  }, [open, onClose]);
  return (
    <div className={`fixed inset-0 z-50 flex items-end justify-center transition-opacity duration-200 ipad:items-center ${open ? "opacity-100" : "pointer-events-none opacity-0"}`} aria-hidden={!open}>
      <div className="absolute inset-0 bg-[var(--scrim)] backdrop-blur-[2px]" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={`relative max-h-[92dvh] w-full overflow-y-auto rounded-t-[22px] bg-[var(--bg)] p-6 shadow-[0_24px_80px_rgba(0,0,0,0.25)] transition-transform duration-300 ease-out ipad:max-w-[520px] ipad:rounded-[22px] ${open ? "translate-y-0" : "translate-y-6"}`}
      >
        <button onClick={onClose} aria-label="Close" className="absolute top-4 right-4 grid size-8 cursor-pointer place-items-center rounded-[9px] bg-[var(--fill)] text-[var(--sub)] transition hover:text-[var(--ink)]">
          <svg viewBox="0 0 12 12" className="size-3" stroke="currentColor" strokeWidth={1.8} aria-hidden>
            <path d="M1 1l10 10M11 1L1 11" />
          </svg>
        </button>
        {children}
      </div>
    </div>
  );
}

function Toast({ text }: { text: string }) {
  return (
    <div className={`pointer-events-none fixed inset-x-0 bottom-6 z-[60] flex justify-center px-4 transition-all duration-300 ${text ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0"}`} role="status">
      <span className="rounded-full bg-[#1d1d1f] px-4 py-2.5 text-[14px] text-white shadow-[0_8px_30px_rgba(0,0,0,0.25)] in-data-[theme=night]:bg-[#f5f5f7] in-data-[theme=night]:text-[#1d1d1f]">{text}</span>
    </div>
  );
}

// ── the page ─────────────────────────────────────────────────────────────────
export default function Dashboard() {
  const a = useAccount();
  const night = useNight();
  const [section, setSection] = useState<Section>(() => (location.hash.slice(1) as Section) || "overview");
  const [manage, setManage] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [menu, setMenu] = useState(false);
  const toastTimer = useRef(0);

  useEffect(() => {
    startTheme();
    document.title = "TOSL ID · TOS Labs";
    return () => void (document.title = "TOS Labs");
  }, []);
  useEffect(() => {
    history.replaceState(null, "", `${location.pathname}${location.search}#${section}`);
    window.scrollTo({ top: 0 });
  }, [section]);

  const say = (t: string) => {
    setToast(t);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2600);
  };
  const attempt = async (fn: () => Promise<unknown>, done?: string) => {
    try {
      await fn();
      if (done) say(done);
    } catch (e) {
      say(e instanceof Error ? e.message : "Something went wrong.");
    }
  };

  if (a.status === "loading" || a.status === "signed-out")
    return (
      <div className={`${VARS} grid min-h-dvh place-items-center bg-[var(--bg)]`} style={{ fontFamily: FONT }}>
        <span className="size-6 animate-spin rounded-full border-2 border-[var(--faint)] border-t-transparent" aria-label="Loading" />
      </div>
    );

  const first = a.user?.name?.split(" ")[0] || "there";
  const mine = catalog.filter((c) => a.joined(c.slug));
  const managing = manage ? catalog.find((c) => c.slug === manage) : undefined;

  return (
    <div className={`${VARS} min-h-dvh bg-[var(--bg)] text-[var(--ink)] antialiased`} style={{ fontFamily: FONT }}>
      {/* top bar: translucent, hairline below */}
      <header className="sticky top-0 z-40 border-b border-[var(--line)] bg-[var(--bg)]/80 backdrop-blur-xl backdrop-saturate-150">
        <div className="mx-auto flex h-14 max-w-[1120px] items-center justify-between px-5 ipad:px-8">
          <a href="/" className="flex items-center gap-2 text-[15px] font-semibold tracking-[-0.01em]">
            <Logo className="size-[20px]" />
            TOSL ID
          </a>
          <div className="flex items-center gap-1.5">
            <button onClick={toggleTheme} aria-label={night ? "Switch to light" : "Switch to dark"} className="grid size-9 cursor-pointer place-items-center rounded-[10px] text-[var(--sub)] transition hover:bg-[var(--fill)] hover:text-[var(--ink)]">
              {night ? (
                <svg viewBox="0 0 24 24" className="size-[17px]" fill="none" stroke="currentColor" strokeWidth={1.7} aria-hidden>
                  <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" className="size-[17px]" fill="none" stroke="currentColor" strokeWidth={1.7} aria-hidden>
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
                </svg>
              )}
            </button>
            <div className="relative">
              <button onClick={() => setMenu((m) => !m)} aria-label="Account menu" aria-expanded={menu} className="cursor-pointer rounded-full p-0.5 transition hover:opacity-85">
                <Avatar name={a.user?.name} size={32} />
              </button>
              {menu && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMenu(false)} />
                  <div className="absolute top-11 right-0 z-50 w-[260px] overflow-hidden rounded-[14px] bg-[var(--card)] shadow-[0_12px_40px_rgba(0,0,0,0.16)] ring-1 ring-[var(--line)]">
                    <div className="flex items-center gap-3 px-4 py-4">
                      <Avatar name={a.user?.name} size={40} />
                      <div className="min-w-0">
                        <p className="truncate text-[15px] font-semibold">{a.user?.name}</p>
                        <p className="truncate text-[13px] text-[var(--sub)]">{a.user?.email}</p>
                      </div>
                    </div>
                    <div className="border-t border-[var(--line)] py-1.5">
                      <button onClick={() => (setMenu(false), setSection("security"))} className="w-full cursor-pointer px-4 py-2 text-left text-[14px] hover:bg-[var(--fill)]">
                        Account settings
                      </button>
                      <button onClick={() => go("/")} className="w-full cursor-pointer px-4 py-2 text-left text-[14px] hover:bg-[var(--fill)]">
                        TOS Labs home
                      </button>
                      <button onClick={a.signOut} className="w-full cursor-pointer px-4 py-2 text-left text-[14px] text-[var(--red)] hover:bg-[var(--fill)]">
                        Sign out
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      {a.preview && (
        <div className="border-b border-[var(--line)] bg-[var(--card)]">
          <p className="mx-auto max-w-[1120px] px-5 py-2.5 text-[13px] text-[var(--sub)] ipad:px-8">
            <span className="font-semibold text-[var(--ink)]">Preview.</span> This is sample data so you can see the design. Nothing here is saved. Connect Neon Auth to go live.
          </p>
        </div>
      )}

      <div className="mx-auto grid max-w-[1120px] gap-8 px-5 pt-8 pb-24 ipad:px-8 desktop-sm:grid-cols-[220px_1fr] desktop-sm:gap-14 desktop-sm:pt-12">
        {/* navigation: a sidebar on desktop, a scrolling row on phones */}
        <nav aria-label="TOSL ID" className="-mx-5 flex gap-1 overflow-x-auto px-5 [scrollbar-width:none] [mask-image:linear-gradient(to_right,#000_85%,transparent)] desktop-sm:[mask-image:none] desktop-sm:sticky desktop-sm:top-24 desktop-sm:mx-0 desktop-sm:flex-col desktop-sm:self-start desktop-sm:px-0">
          <div className="mb-6 hidden items-center gap-3 desktop-sm:flex">
            <Avatar name={a.user?.name} size={44} />
            <div className="min-w-0">
              <p className="truncate text-[15px] font-semibold">{a.user?.name}</p>
              <p className="truncate text-[13px] text-[var(--sub)]">{a.user?.email}</p>
            </div>
          </div>
          {NAV.map((n) => (
            <button
              key={n.id}
              onClick={() => setSection(n.id)}
              aria-current={section === n.id ? "page" : undefined}
              className={`shrink-0 cursor-pointer rounded-[10px] px-3.5 py-2 text-left text-[15px] whitespace-nowrap transition-colors ${
                section === n.id ? "bg-[var(--card)] font-medium text-[var(--ink)] ring-1 ring-[var(--line)] desktop-sm:bg-[var(--fill)] desktop-sm:ring-0" : "text-[var(--sub)] hover:text-[var(--ink)]"
              }`}
            >
              {n.label}
            </button>
          ))}
        </nav>

        <main className="min-w-0">
          {a.error && !a.preview && (
            <Card className="mb-6 px-5 py-4 text-[14px] text-[var(--sub)]">
              {a.error}{" "}
              <button onClick={a.reload} className="cursor-pointer font-medium text-[var(--blue-ink)]">
                Try again
              </button>
            </Card>
          )}

          {section === "overview" && (
            <>
              <h1 className="text-[34px] leading-[1.1] font-semibold tracking-[-0.022em] ipad:text-[40px]">Hello, {first}.</h1>
              <p className="mt-2 text-[17px] text-[var(--sub)]">One TOSL ID for everything TOS Labs makes.</p>

              <div className="mt-8 grid gap-3 ipad:grid-cols-3">
                <Stat label="Products" value={`${mine.length}`} note={`of ${catalog.length} available`} />
                <Stat label="Signed in on" value={`${a.sessions.length || 1}`} note={a.sessions.length === 1 ? "device" : "devices"} />
                <Stat label="Member since" value={a.user?.createdAt ? new Date(a.user.createdAt).toLocaleDateString(undefined, { month: "short", year: "numeric" }) : "—"} note={a.user?.emailVerified ? "Email verified" : "Email not verified"} />
              </div>

              <div className="mt-10 mb-3 flex items-end justify-between">
                <h2 className="text-[22px] font-semibold tracking-[-0.015em]">Your products</h2>
                <Button kind="quiet" onClick={() => setSection("products")}>
                  See all
                </Button>
              </div>
              {mine.length ? (
                <div className="grid gap-3 ipad:grid-cols-2">
                  {mine.map((c) => (
                    <ProductTile key={c.slug} item={c} account={a.joined(c.slug)} onOpen={() => attempt(async () => (await a.open(c.slug)) || say(`${c.name} isn't open to the public yet.`))} onManage={() => setManage(c.slug)} onJoin={() => {}} />
                  ))}
                </div>
              ) : (
                <Card className="px-6 py-10 text-center">
                  <p className="text-[17px] font-medium">You haven't added any products yet.</p>
                  <p className="mt-1 text-[15px] text-[var(--sub)]">Your TOSL ID works on every one of them.</p>
                  <Button className="mt-5" onClick={() => setSection("products")}>
                    Browse products
                  </Button>
                </Card>
              )}
            </>
          )}

          {section === "products" && (
            <>
              <Heading title="Products" sub="Every product TOS Labs makes. Add one to use it with your TOSL ID." />
              <div className="grid gap-3 ipad:grid-cols-2">
                {catalog.map((c) => (
                  <ProductTile
                    key={c.slug}
                    item={c}
                    account={a.joined(c.slug)}
                    onOpen={() => attempt(async () => (await a.open(c.slug)) || say(`${c.name} isn't open to the public yet.`))}
                    onManage={() => setManage(c.slug)}
                    onJoin={() => attempt(() => a.join(c.slug), `${c.name} added to your TOSL ID`)}
                  />
                ))}
              </div>
            </>
          )}

          {section === "security" && <Security a={a} attempt={attempt} />}

          {section === "devices" && (
            <>
              <Heading title="Devices" sub="Where you're signed in with your TOSL ID. Sign out of any device you don't recognise." />
              <Group footer={a.sessions.length > 1 ? undefined : "This is the only device signed in."}>
                {a.sessions.map((d) => (
                  <DeviceRow key={d.token} d={d} current={d.token === a.currentToken} onSignOut={() => attempt(() => a.signOutDevice(d.token), "Signed out")} />
                ))}
              </Group>
              {a.sessions.length > 1 && (
                <Button kind="secondary" onClick={() => attempt(a.signOutOthers, "Signed out of other devices")}>
                  Sign out of all other devices
                </Button>
              )}
            </>
          )}

          {section === "privacy" && <Privacy a={a} attempt={attempt} />}
        </main>
      </div>

      {/* managing one product */}
      <Sheet open={!!managing} onClose={() => setManage(null)} label={managing ? `Manage ${managing.name}` : "Manage"}>
        {managing && (
          <ManageProduct
            item={managing}
            account={a.joined(managing.slug)}
            onOpen={() => attempt(async () => (await a.open(managing.slug)) || say(`${managing.name} isn't open to the public yet.`))}
            onJoin={() => attempt(() => a.join(managing.slug), `${managing.name} added`)}
            onChange={(s) => attempt(() => a.updateSettings(managing.slug, s))}
            onLeave={() =>
              attempt(async () => {
                await a.leave(managing.slug);
                setManage(null);
              }, `${managing.name} removed from your TOSL ID`)
            }
          />
        )}
      </Sheet>
      <Toast text={toast} />
    </div>
  );
}

// ── sections ─────────────────────────────────────────────────────────────────
function Heading({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="mb-7">
      <h1 className="text-[34px] leading-[1.1] font-semibold tracking-[-0.022em]">{title}</h1>
      <p className="mt-2 max-w-[560px] text-[17px] leading-relaxed text-[var(--sub)]">{sub}</p>
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <Card className="px-5 py-4">
      <p className="text-[13px] text-[var(--sub)]">{label}</p>
      <p className="mt-1 text-[28px] font-semibold tracking-[-0.02em] tabular-nums">{value}</p>
      <p className="text-[13px] text-[var(--faint)]">{note}</p>
    </Card>
  );
}

function ProductTile({ item, account, onOpen, onManage, onJoin }: { item: CatalogItem; account?: ProductAccount; onOpen: () => void; onManage: () => void; onJoin: () => void }) {
  return (
    <Card className="flex gap-4 p-5">
      <AppIcon item={item} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h3 className="truncate text-[17px] font-semibold tracking-[-0.01em]">{item.name}</h3>
          <StatusPill status={item.status} />
        </div>
        <p className="mt-0.5 text-[13px] text-[var(--sub)]">{item.category}</p>
        <p className="mt-2 line-clamp-2 text-[14px] leading-snug text-[var(--sub)]">{item.blurb}</p>
        <div className="mt-4 flex items-center gap-2">
          {account ? (
            <>
              <Button onClick={onOpen} className="h-8 px-4 text-[13px]">
                Open
              </Button>
              <Button kind="secondary" onClick={onManage} className="h-8 px-4 text-[13px]">
                Manage
              </Button>
              <span className="ml-auto hidden text-right text-[12px] leading-tight whitespace-nowrap text-[var(--faint)] ipad:inline">Opened<br />{ago(account.lastOpenedAt).toLowerCase()}</span>
            </>
          ) : (
            <>
              <Button kind="secondary" onClick={onJoin} className="h-8 px-5 text-[13px] font-semibold tracking-[0.02em]">
                GET
              </Button>
              <Button kind="quiet" onClick={onManage} className="h-8 px-2 text-[13px]">
                Details
              </Button>
            </>
          )}
        </div>
      </div>
    </Card>
  );
}

function ManageProduct({ item, account, onOpen, onJoin, onChange, onLeave }: { item: CatalogItem; account?: ProductAccount; onOpen: () => void; onJoin: () => void; onChange: (s: ProductAccount["settings"]) => void; onLeave: () => void }) {
  const [confirm, setConfirm] = useState(false);
  useEffect(() => setConfirm(false), [item.slug]);
  return (
    <div>
      <div className="flex flex-col items-center pt-4 text-center">
        <AppIcon item={item} size={84} />
        <h2 className="mt-4 text-[24px] font-semibold tracking-[-0.018em]">{item.name}</h2>
        <p className="mt-1 text-[14px] text-[var(--sub)]">
          {item.category} · {item.status}
        </p>
        <p className="mt-3 max-w-[360px] text-[15px] leading-relaxed text-[var(--sub)]">{item.blurb}</p>
        <div className="mt-5">{account ? <Button onClick={onOpen}>Open {item.name}</Button> : <Button onClick={onJoin}>Add to my TOSL ID</Button>}</div>
      </div>

      {account && (
        <div className="mt-8">
          <Group title="Your account">
            <Row label="Added" value={fmtDate(account.createdAt)} />
            <Row label="Last opened" value={ago(account.lastOpenedAt)} />
            <Row label="Signed in with" value="TOSL ID" />
          </Group>
          <Group title="Preferences" footer="These apply to this product only.">
            <Row label="Product news by email">
              <Toggle label="Product news by email" on={!!account.settings.updates} onChange={(v) => onChange({ updates: v })} />
            </Row>
            <Row label="Early features">
              <Toggle label="Early features" on={!!account.settings.beta} onChange={(v) => onChange({ beta: v })} />
            </Row>
            <Row label="Share usage to improve it">
              <Toggle label="Share usage to improve it" on={!!account.settings.analytics} onChange={(v) => onChange({ analytics: v })} />
            </Row>
          </Group>
          <Group footer={`Removes your ${item.name} account and everything it holds. Your TOSL ID and other products stay.`}>
            {confirm ? (
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <span className="text-[15px]">Remove {item.name}?</span>
                <span className="flex gap-2">
                  <Button kind="secondary" onClick={() => setConfirm(false)} className="h-8 text-[13px]">
                    Cancel
                  </Button>
                  <Button kind="danger" onClick={onLeave} className="h-8 text-[13px]">
                    Remove
                  </Button>
                </span>
              </div>
            ) : (
              <button onClick={() => setConfirm(true)} className="min-h-[52px] w-full cursor-pointer px-5 text-left text-[15px] text-[var(--red)] transition-colors hover:bg-[var(--fill)]">
                Remove {item.name} from my TOSL ID
              </button>
            )}
          </Group>
        </div>
      )}
    </div>
  );
}

type A = ReturnType<typeof useAccount>;
type Attempt = (fn: () => Promise<unknown>, done?: string) => Promise<void>;

const PROVIDER: Record<string, string> = { google: "Google", apple: "Apple", credential: "Email and password", github: "GitHub", microsoft: "Microsoft" };

function Security({ a, attempt }: { a: A; attempt: Attempt }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(a.user?.name ?? "");
  const [pw, setPw] = useState<null | { current: string; next: string }>(null);
  const field = "h-9 w-full rounded-[9px] bg-[var(--fill)] px-3 text-[15px] text-[var(--ink)] outline-none ring-1 ring-transparent focus:ring-[var(--blue)]";
  return (
    <>
      <Heading title="Sign-In & Security" sub="Your name, how you sign in, and your password." />
      <Group title="Personal information">
        {editing ? (
          <div className="flex items-center gap-3 px-5 py-2.5">
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} className={field} aria-label="Name" />
            <Button
              className="h-8 text-[13px]"
              onClick={() =>
                attempt(async () => {
                  await a.rename(name.trim());
                  setEditing(false);
                }, "Name saved")
              }
              disabled={name.trim().length < 2}
            >
              Save
            </Button>
          </div>
        ) : (
          <Row label="Name" value={a.user?.name} onClick={() => (setName(a.user?.name ?? ""), setEditing(true))} />
        )}
        <Row label="Email" value={a.user?.email}>
          {a.user?.emailVerified && <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--sub)]">Verified</span>}
        </Row>
      </Group>

      <Group title="Signed in with" footer="These are the ways you can sign in to your TOSL ID.">
        {(a.linked.length ? a.linked : [{ providerId: "credential" }]).map((l) => (
          <Row key={l.providerId + (l.accountId ?? "")} label={PROVIDER[l.providerId] ?? l.providerId} value="Connected" />
        ))}
      </Group>

      {a.hasPassword && (
        <Group title="Password" footer={pw ? "Changing your password signs you out of every other device." : undefined}>
          {pw ? (
            <div className="grid gap-2.5 px-5 py-4">
              <input type="password" autoComplete="current-password" placeholder="Current password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} className={field} />
              <input type="password" autoComplete="new-password" placeholder="New password (8+ characters, letters and numbers)" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} className={field} />
              <div className="mt-1 flex justify-end gap-2">
                <Button kind="secondary" className="h-8 text-[13px]" onClick={() => setPw(null)}>
                  Cancel
                </Button>
                <Button
                  className="h-8 text-[13px]"
                  disabled={!pw.current || pw.next.length < 8 || !/[A-Za-z]/.test(pw.next) || !/\d/.test(pw.next)}
                  onClick={() =>
                    attempt(async () => {
                      await a.changePassword(pw.current, pw.next);
                      setPw(null);
                    }, "Password changed")
                  }
                >
                  Change password
                </Button>
              </div>
            </div>
          ) : (
            <Row label="Change password" onClick={() => setPw({ current: "", next: "" })} />
          )}
        </Group>
      )}
    </>
  );
}

function DeviceRow({ d, current, onSignOut }: { d: Session; current: boolean; onSignOut: () => void }) {
  const info = device(d.userAgent ?? "");
  return (
    <div className="flex items-center gap-4 px-5 py-3.5">
      <span className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-[var(--fill)] text-[var(--sub)]">
        {info.mobile ? (
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden>
            <rect x="7" y="2.5" width="10" height="19" rx="2.5" />
            <path d="M11 18.5h2" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden>
            <rect x="3" y="4.5" width="18" height="12" rx="1.8" />
            <path d="M8 20h8M12 16.5V20" />
          </svg>
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-[15px]">
          {info.os} · {info.browser}
          {current && <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--sub)]">This device</span>}
        </p>
        <p className="mt-0.5 truncate text-[13px] text-[var(--sub)]">
          {current ? "Active now" : `Last active ${ago(d.updatedAt ?? d.createdAt).toLowerCase()}`}
          {d.ipAddress ? ` · ${d.ipAddress}` : ""}
        </p>
      </div>
      {!current && (
        <Button kind="quiet" onClick={onSignOut} className="h-8 px-2 text-[14px]">
          Sign out
        </Button>
      )}
    </div>
  );
}

function Privacy({ a, attempt }: { a: A; attempt: Attempt }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Heading title="Privacy" sub="What your TOSL ID holds, and how to remove it." />
      <Group title="Your data" footer="TOS Labs keeps only what each product needs to work for you. We never sell it.">
        <Row label="Products with your data" value={`${a.products.length}`} />
        <Row label="Signed-in devices" value={`${a.sessions.length}`} />
      </Group>
      <Group footer="Deleting your TOSL ID removes your account on every TOS Labs product and everything they hold. It can't be undone.">
        <button onClick={() => setOpen(true)} className="min-h-[52px] w-full cursor-pointer px-5 text-left text-[15px] text-[var(--red)] transition-colors hover:bg-[var(--fill)]">
          Delete TOSL ID…
        </button>
      </Group>

      <Sheet open={open} onClose={() => (setOpen(false), setTyped(""), setPassword(""))} label="Delete TOSL ID">
        <div className="pt-2">
          <h2 className="text-[22px] font-semibold tracking-[-0.015em]">Delete your TOSL ID?</h2>
          <p className="mt-3 text-[15px] leading-relaxed text-[var(--sub)]">
            This permanently removes <span className="font-medium text-[var(--ink)]">{a.user?.email}</span>, your account on all {a.products.length} of your products, and everything they hold. You'll be signed out everywhere.
          </p>
          {a.hasPassword && (
            <input
              type="password"
              autoComplete="current-password"
              placeholder="Your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-5 h-11 w-full rounded-[10px] bg-[var(--card)] px-3.5 text-[15px] outline-none ring-1 ring-[var(--line)] focus:ring-[var(--blue)]"
            />
          )}
          <label className="mt-4 block text-[13px] text-[var(--sub)]">
            Type <span className="font-semibold text-[var(--ink)]">delete</span> to confirm
            <input value={typed} onChange={(e) => setTyped(e.target.value)} className="mt-1.5 h-11 w-full rounded-[10px] bg-[var(--card)] px-3.5 text-[15px] text-[var(--ink)] outline-none ring-1 ring-[var(--line)] focus:ring-[var(--blue)]" />
          </label>
          <div className="mt-6 flex justify-end gap-2">
            <Button kind="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              kind="danger"
              disabled={busy || typed.trim().toLowerCase() !== "delete" || (a.hasPassword && !password)}
              onClick={async () => {
                setBusy(true);
                await attempt(() => a.deleteEverything(password || undefined));
                setBusy(false);
              }}
            >
              {busy ? "Deleting…" : "Delete TOSL ID"}
            </Button>
          </div>
        </div>
      </Sheet>
    </>
  );
}
