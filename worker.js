import { neon } from "@neondatabase/serverless";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { catalogSlugs } from "./shared/catalog";

/**
 * The TOS Labs site and the TOSL ID API, on one Cloudflare Worker.
 *
 *  - Everything that isn't /api/* is the static site (dist/), with single-page
 *    routes (/id, /account) falling back to the app shell.
 *  - /api/* is the TOSL ID backend: a signed-in user's accounts on each product.
 *
 * Identity itself (sign-up, sign-in, Google, Apple, sessions, passwords) is
 * Neon Auth (Managed Better Auth); this Worker never sees a password. Each API
 * request carries the user's short-lived TOSL ID token (a JWT from Neon Auth),
 * which is verified here against Neon Auth's public keys.
 *
 * Configuration (see README / .env.example):
 *   NEON_AUTH_BASE_URL  [vars]    the branch's Neon Auth URL
 *   DATABASE_URL        [secret]  the Neon Postgres connection string
 *                                 (wrangler secret put DATABASE_URL)
 */

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });

const fail = (status, error) => json({ error }, status);

// ── auth ─────────────────────────────────────────────────────────────────────
let jwks = null;
let jwksFor = "";

/** Verify the bearer token; returns the user's id, email and name, or null. */
async function authenticate(request, env) {
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token || !env.NEON_AUTH_BASE_URL) return null;
  if (!jwks || jwksFor !== env.NEON_AUTH_BASE_URL) {
    jwks = createRemoteJWKSet(new URL(`${env.NEON_AUTH_BASE_URL.replace(/\/$/, "")}/.well-known/jwks.json`));
    jwksFor = env.NEON_AUTH_BASE_URL;
  }
  const origin = new URL(env.NEON_AUTH_BASE_URL).origin;
  try {
    const { payload } = await jwtVerify(token, jwks, { algorithms: ["EdDSA"], issuer: origin, audience: origin });
    if (!payload.sub) return null;
    return { id: String(payload.sub), email: payload.email ? String(payload.email) : "", name: payload.name ? String(payload.name) : "" };
  } catch {
    return null;
  }
}

// ── database ─────────────────────────────────────────────────────────────────
let schemaReady = null;

/** The app's own tables (users themselves live in Neon Auth's neon_auth schema). */
function ensureSchema(sql) {
  schemaReady ??= (async () => {
    await sql`
      create table if not exists tosl_product_accounts (
        user_id        text        not null,
        product        text        not null,
        created_at     timestamptz not null default now(),
        last_opened_at timestamptz,
        settings       jsonb       not null default '{}'::jsonb,
        primary key (user_id, product)
      )`;
    await sql`create index if not exists tosl_product_accounts_user on tosl_product_accounts (user_id)`;
  })().catch((e) => {
    schemaReady = null; // try again on the next request
    throw e;
  });
  return schemaReady;
}

const row = (r) => ({
  product: r.product,
  createdAt: r.created_at,
  lastOpenedAt: r.last_opened_at,
  settings: r.settings || {},
});

/** Settings a user can change on a product account; anything else is ignored. */
function cleanSettings(input) {
  const out = {};
  if (!input || typeof input !== "object") return out;
  for (const key of ["updates", "beta", "analytics"]) if (typeof input[key] === "boolean") out[key] = input[key];
  return out;
}

// ── routes ───────────────────────────────────────────────────────────────────
async function api(request, env, url) {
  if (!env.DATABASE_URL || !env.NEON_AUTH_BASE_URL) return fail(503, "TOSL ID isn't configured on this server yet.");

  // state-changing requests must come from this site (the token already proves who; this blocks other origins)
  const origin = request.headers.get("origin");
  if (request.method !== "GET" && origin && origin !== url.origin) return fail(403, "Cross-origin request refused.");

  const user = await authenticate(request, env);
  if (!user) return fail(401, "Sign in to continue.");

  const sql = neon(env.DATABASE_URL);
  await ensureSchema(sql);
  const parts = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);

  // GET /api/me → who you are, and your product accounts
  if (parts.length === 1 && parts[0] === "me" && request.method === "GET") {
    const rows = await sql`select * from tosl_product_accounts where user_id = ${user.id} order by created_at`;
    return json({ user, products: rows.map(row) });
  }

  // /api/me/products/:slug[/open]
  if (parts[0] === "me" && parts[1] === "products" && parts[2]) {
    const slug = parts[2];
    if (!catalogSlugs.has(slug)) return fail(404, "No such product.");
    const body = request.method === "GET" || request.method === "DELETE" ? {} : await request.json().catch(() => ({}));

    // PUT → create (or keep) your account on that product
    if (parts.length === 3 && request.method === "PUT") {
      const settings = { updates: true, beta: false, analytics: true, ...cleanSettings(body.settings) };
      const [r] = await sql`
        insert into tosl_product_accounts (user_id, product, settings)
        values (${user.id}, ${slug}, ${JSON.stringify(settings)}::jsonb)
        on conflict (user_id, product) do update set product = excluded.product
        returning *`;
      return json({ product: row(r) }, 201);
    }
    // PATCH → change settings on that product
    if (parts.length === 3 && request.method === "PATCH") {
      const patch = cleanSettings(body.settings);
      const [r] = await sql`
        update tosl_product_accounts set settings = settings || ${JSON.stringify(patch)}::jsonb
        where user_id = ${user.id} and product = ${slug}
        returning *`;
      return r ? json({ product: row(r) }) : fail(404, "You don't have an account on this product.");
    }
    // DELETE → remove your account (and its data) from that product
    if (parts.length === 3 && request.method === "DELETE") {
      await sql`delete from tosl_product_accounts where user_id = ${user.id} and product = ${slug}`;
      return json({ ok: true });
    }
    // POST …/open → note the visit
    if (parts.length === 4 && parts[3] === "open" && request.method === "POST") {
      const [r] = await sql`
        update tosl_product_accounts set last_opened_at = now()
        where user_id = ${user.id} and product = ${slug}
        returning *`;
      return r ? json({ product: row(r) }) : fail(404, "You don't have an account on this product.");
    }
  }

  // DELETE /api/me → erase everything this app holds about you. The identity itself
  // is then deleted by Neon Auth (the dashboard calls deleteUser right after).
  if (parts.length === 1 && parts[0] === "me" && request.method === "DELETE") {
    await sql`delete from tosl_product_accounts where user_id = ${user.id}`;
    return json({ ok: true });
  }

  return fail(404, "Not found.");
}

// ── edge rules ───────────────────────────────────────────────────────────────
/** Sent with every page and file. HSTS makes browsers use HTTPS on their own for two years. */
const SECURITY_HEADERS = {
  "strict-transport-security": "max-age=63072000",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "SAMEORIGIN",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), interest-cohort=()",
};

function withHeaders(res, extra = {}) {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries({ ...SECURITY_HEADERS, ...extra })) out.headers.set(k, v);
  return out;
}

/** Each page's own search listing (the app shell ships the home page's). */
const PAGES = {
  "/id": {
    title: "Sign in with TOSL ID | TOS Labs",
    description: "TOSL ID is one account for every TOS Labs product. Sign in or create yours to use the tools, apps and experiments from The Obsidian Studios.",
  },
  "/account": { title: "Your TOSL ID | TOS Labs", description: "Manage your TOSL ID and your TOS Labs product accounts." },
};

function pageMeta(res, url) {
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const meta = PAGES[path.startsWith("/account") ? "/account" : path];
  if (!meta) return res;
  const href = `https://${url.hostname}${path}`;
  const set = (attr) => ({ element: (el) => el.setAttribute(attr, attr === "href" ? href : el.getAttribute(attr)) });
  return new HTMLRewriter()
    .on("title", { element: (el) => el.setInnerContent(meta.title) })
    .on('meta[name="description"], meta[property="og:description"], meta[name="twitter:description"]', {
      element: (el) => el.setAttribute("content", meta.description),
    })
    .on('meta[property="og:title"], meta[name="twitter:title"]', { element: (el) => el.setAttribute("content", meta.title) })
    .on('meta[property="og:url"]', { element: (el) => el.setAttribute("content", href) })
    .on('link[rel="canonical"]', set("href"))
    .transform(res);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";

    // always HTTPS, on every address the site answers on
    if (url.protocol === "http:" && !local) {
      url.protocol = "https:";
      return Response.redirect(url.toString(), 301);
    }
    // one address for search engines: www (and workers.dev) forward to the main domain,
    // once CANONICAL_HOST is set in wrangler.toml
    const canonical = env.CANONICAL_HOST;
    if (canonical && !local && url.hostname !== canonical && !url.pathname.startsWith("/api")) {
      url.hostname = canonical;
      return Response.redirect(url.toString(), 301);
    }

    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      try {
        return withHeaders(await api(request, env, url));
      } catch (e) {
        console.error("api error", e);
        return withHeaders(fail(500, "Something went wrong on our side. Please try again."));
      }
    }

    // private pages stay out of search results
    const extra = url.pathname.startsWith("/account") ? { "x-robots-tag": "noindex, nofollow" } : {};

    const res = await env.ASSETS.fetch(request);
    // Single-page routes (e.g. /id, /account) have no file of their own:
    // serve the app shell for page navigations that would otherwise 404.
    if (res.status === 404 && request.method === "GET") {
      const isPage = !url.pathname.includes(".") && (request.headers.get("accept") || "").includes("text/html");
      if (isPage) {
        const shell = await env.ASSETS.fetch(new Request(new URL("/", url), { headers: request.headers }));
        return withHeaders(pageMeta(new Response(shell.body, { status: 200, headers: shell.headers }), url), extra);
      }
    }
    return withHeaders(res, extra);
  },
};
