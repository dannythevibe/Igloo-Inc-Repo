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
