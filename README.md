# TOS Labs

Landing site for **TOS Labs**, the research and release arm of **The Obsidian Studios**, a software studio in Lagos, Nigeria. Tools, experiments and full products from the studio, each with its own home.

## Stack

- [Vite](https://vite.dev/) + React 19 + TypeScript
- Three.js via React Three Fiber + drei, with @react-three/postprocessing
- Tailwind CSS v4 (via `@tailwindcss/postcss`)
- [Motion](https://motion.dev/) for reveal animations
- [lucide-react](https://lucide.dev/) icons
- Cloudflare Workers (static assets) for hosting

## Project structure

```
├── index.html                  # Vite entry HTML
├── src/
│   ├── main.tsx                # Mounts <Experience /> into #root
│   └── index.css               # Fonts, Tailwind, Originkit theme imports
├── components/
│   ├── story/                  # The current site: a scroll-driven 3D story
│   │   ├── Experience.tsx      # Canvas + overlays + scroll spacer
│   │   ├── content.ts          # ← paintings (About), dialogue, products, studio/footer links
│   │   ├── timeline.ts         # Scroll beats, camera paths, section positions
│   │   ├── Desert.tsx          # Exterior: building, entrance, site, guards, sky, intro
│   │   ├── Lobby.tsx           # Lobby, reception desk, lounge
│   │   ├── Gallery.tsx         # Gallery wing with the About paintings
│   │   ├── ServerRoom.tsx      # Projects: founder, conversation, coin flip
│   │   ├── Vault.tsx           # Coin on ribbon, product spiral, green room (footer)
│   │   ├── Details.tsx         # Architectural / interior detail (merged + instanced)
│   │   ├── Lights.tsx          # One fixed light rig for every scene (no recompiles)
│   │   ├── Chrome.tsx          # Header + mobile menu, hero counters, reception card, footer
│   │   ├── Overlays.tsx        # Loader, gallery reading card, conversation, product UI
│   │   ├── Guard.tsx / Coin.tsx / Passage.tsx / Grass.tsx / Repeat.tsx
│   │   ├── materials.ts, textures.ts, reveal.ts, quality.ts, store.ts, intro.ts
│   ├── lab/                    # Previous dome version (not mounted)
│   ├── AboutBento.tsx          # Previous 2D About section (not mounted)
│   └── originkit/              # Previous 2D particle hero (not mounted)
├── app/                        # Originkit Tailwind theme (breakpoints, fonts, keyframes)
├── public/originkit/hero-20/   # Hero images and icons
├── worker.js                   # Cloudflare Worker: serves ./dist
└── wrangler.toml               # Worker config
```

Custom breakpoints from the Originkit theme: `ipad:` (768px), `desktop-sm:` (1280px), `full-hd:` (1920px), `ultrawide:` (2560px), and others in `app/originkit-section-theme.css`.

## Local development

```bash
npm install
npm run dev
```

Opens at `http://localhost:3000`.

## Build & deploy

```bash
npm run build                # outputs to ./dist
npx wrangler deploy          # deploys the "tos-labs" Worker serving ./dist
```

## Legacy folders

`apps/web/`, `active theory/`, `igloo-sections-backup/` and `server.js` are earlier experiments and are not part of the Vite build.

## TOSL ID (accounts)

One account for every TOS Labs product. Sign-in page: `/id`. Dashboard: `/account`.

- **Identity** is Neon Auth (Managed Better Auth): email and password, Google, Apple, sessions, password reset. No passwords touch our code.
- **Product accounts** (which products a user has added, their settings on each) live in your Neon Postgres, behind a small API in `worker.js` (`/api/me`, `/api/me/products/:slug`). Every request is checked against Neon Auth's public keys.
- **The dashboard** (`src/account/`) shows every product, opens any of them, manages your account on each, your sign-in methods, your devices, and deleting the TOSL ID.
- Without configuration the site still runs: `/id` says TOSL ID isn't open yet and `/account` shows a labelled **preview** with sample data.

### Switching it on

1. In the [Neon Console](https://console.neon.tech), create a project (AWS region) and enable **Auth**.
2. Copy the **Auth URL**:
   - put it in `.env` as `VITE_NEON_AUTH_URL` (see `.env.example`);
   - put it in `wrangler.toml` as `NEON_AUTH_BASE_URL`.
3. Copy the project's **connection string** and store it as a Worker secret: `npx wrangler secret put DATABASE_URL`. The API creates its table on first use.
4. In Neon Auth, add your site's origin(s) as **trusted domains** (localhost is allowed by default).
5. **Google**: works straight away in development on Neon's shared credentials. For production, create a Google OAuth client and register `<Auth URL>/callback/google` as the redirect URI.
6. **Apple**: always needs your own: a Services ID, a `.p8` key, your Team ID and Key ID, and the return URL `<Auth URL>/callback/apple`. Apple only accepts HTTPS, so test it on the deployed site, not localhost.
7. `npm run build`, then `npx wrangler deploy`.

### Opening a product as the user

"Open" sends the user to the product's `url` (set in `shared/catalog.ts`) with a short-lived TOSL ID token in the URL fragment: `#tosl_token=…`. A product verifies it the same way `worker.js` does (EdDSA, issuer and audience = the Auth URL's origin, JWKS at `<Auth URL>/.well-known/jwks.json`).
