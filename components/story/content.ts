/**
 * Everything the visitor reads. Edit here; the scenes and scroll length adapt.
 */

// ── Hallway paintings (the About section) ────────────────────────────────────
export type Painting = {
  kicker: string;
  title: string;
  body: string[];
  /** Palette for the generated artwork on the canvas. */
  palette: [string, string, string];
};

export const paintings: Painting[] = [
  {
    kicker: "I · THE LAB",
    title: "TOS Labs",
    body: [
      "TOS Labs is the research and release arm of The Obsidian Studios, a software studio in Nigeria.",
      "This is where we ship what we make: tools, experiments and full products, each with its own home.",
    ],
    palette: ["#1a1410", "#c9a227", "#e8dcc0"],
  },
  {
    kicker: "II · ORIGIN",
    title: "Born out of real client work",
    body: [
      "The Obsidian Studios builds custom web apps, mobile apps and websites for clients.",
      "Along the way we kept building tools that make the work easier, so we gave them a home.",
    ],
    palette: ["#14181c", "#5f86a8", "#d8d2c4"],
  },
  {
    kicker: "III · THE PROMISE",
    title: "Every product gets a home",
    body: [
      "A standalone site for every product.",
      "A public status for every release.",
      "A direct feedback line on each one.",
    ],
    palette: ["#18120e", "#b5562b", "#ead9c2"],
  },
  {
    kicker: "IV · METHOD",
    title: "How we work",
    body: [
      "Fast iterations. Adversarial testing. Delivery to real production URLs, not proofs of concept left in notebooks.",
    ],
    palette: ["#101412", "#4f8a6e", "#dfe3d6"],
  },
  {
    kicker: "V · THE FOUNDER",
    title: "Daniel Iwayemi",
    body: [
      "Founder & Lead Developer, The Obsidian Studios & TOS Labs.",
      "A software engineer and product architect who cares about clean craft, execution speed and real-world utility.",
    ],
    palette: ["#121212", "#8a8a8a", "#efece4"],
  },
  {
    kicker: "VI · WHERE",
    title: "Lagos, Nigeria",
    body: ["Crafted in West Africa, shipped to the world."],
    palette: ["#1c120a", "#d98c3a", "#f1e2c8"],
  },
];

// ── Server room conversation ─────────────────────────────────────────────────
export const dialogue: string[] = [
  "You made it. Welcome to the lab.",
  "Everything we've built lives past this room.",
  "This is where you get to see the projects.",
  "Are you ready?",
];
export const readyLabel = "I'm ready";

/**
 * Presenter video. Leave `src` empty to show the placeholder figure.
 * Expected format: an MP4 where the top half is the colour video and the bottom
 * half is the alpha matte (white = keep), so transparency works in every browser.
 */
export const presenter = {
  src: "/assets/presenter/founder.mp4",
  /** Per-frame position of the left palm (metres), plus the video plane's size: made with the video. */
  track: "/assets/presenter/founder-hand.json",
  /** Height of the person in metres inside the scene. */
  height: 1.85,
};

// ── Studio + footer ──────────────────────────────────────────────────────────
export const studio = { name: "The Obsidian Studios", url: "https://theobsidianstudios.space", city: "Lagos, Nigeria" };
/** Replace "#" with real profile links. */
export const footer = {
  social: [
    { label: "X / Twitter", href: "#" },
    { label: "Instagram", href: "#" },
    { label: "LinkedIn", href: "#" },
    { label: "GitHub", href: "#" },
  ],
};

// ── Guards ───────────────────────────────────────────────────────────────────
/** Optional rigged GLB (walk + idle) to replace the code-built guards. */
export const guards = { model: "" };

// ── Products ─────────────────────────────────────────────────────────────────
export type ProductStatus = "Live" | "Beta" | "In the lab";
export type Product = {
  name: string;
  status: ProductStatus;
  category: string;
  href: string;
  /** Accent used for the generated card art until real screenshots are added. */
  color: string;
  /** Optional screenshot/video path under /public. */
  media?: string;
};

export const categories = ["Tools", "Apps", "Websites", "Experiments", "AI"];

export const products: Product[] = [
  { name: "Thaddeus", status: "Beta", category: "AI", href: "#", color: "#3b6cff" },
  { name: "Product Two", status: "Live", category: "Tools", href: "#", color: "#ff6a2b" },
  { name: "Product Three", status: "In the lab", category: "Experiments", href: "#", color: "#19c28a" },
  { name: "Product Four", status: "Live", category: "Apps", href: "#", color: "#d6b13a" },
  { name: "Product Five", status: "Beta", category: "Websites", href: "#", color: "#b14bff" },
  { name: "Product Six", status: "In the lab", category: "Tools", href: "#", color: "#41c6e8" },
];

/**
 * The studio's numbers on the hero counters: every project, not just the
 * six featured in the projects section. TODO: keep in step with reality.
 */
export const stats = { projects: 21, live: 7, beta: 6, lab: 8 };
