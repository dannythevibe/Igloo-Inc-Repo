import { products, type Product } from "../components/story/content";

/**
 * Every product a TOSL ID opens. Shared by the dashboard (what to show) and the
 * Worker API (which product slugs are real), so the two can never disagree.
 *
 * Add a product in components/story/content.ts; give it a `url` here once it
 * has a home. `url` is where "Open" sends a signed-in user.
 */
export type CatalogItem = Product & {
  slug: string;
  /** One line for the dashboard. */
  blurb: string;
  /** Where the product lives. Empty until it launches. */
  url: string;
};

const EXTRA: Record<string, { blurb: string; url?: string }> = {
  thaddeus: { blurb: "An assistant that works the way your team does." },
  "product-two": { blurb: "Everyday tools, made quiet and fast." },
  "product-three": { blurb: "An experiment from the lab." },
  "product-four": { blurb: "An app for the things you do every day." },
  "product-five": { blurb: "Websites, built and run for you." },
  "product-six": { blurb: "A new tool, still taking shape." },
};

export const slugOf = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export const catalog: CatalogItem[] = products.map((p) => {
  const slug = slugOf(p.name);
  const extra = EXTRA[slug] ?? { blurb: `${p.category} · ${p.status}` };
  return { ...p, slug, blurb: extra.blurb, url: extra.url ?? (p.href && p.href !== "#" ? p.href : "") };
});

export const catalogSlugs = new Set(catalog.map((c) => c.slug));
