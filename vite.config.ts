import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';

/**
 * `virtual:asset-manifest`: every file the 3D site can load from public/ (path and size in bytes),
 * read when the site is built. The loader downloads the ones this device will use before the
 * visitor is let in (see components/story/prefetch.ts), so it always matches what's deployed.
 */
function assetManifest(): Plugin {
  const id = 'virtual:asset-manifest';
  const pub = path.resolve(__dirname, 'public');
  const roots = ['assets', 'draco'];
  // not part of the 3D site: notes, the favicons and app icons, and the first hand-built vehicles
  // (replaced by assets/vehicles/real/, no longer loaded anywhere)
  const skip = /\.(md|txt)$|^assets\/brand\/(?!tos-mark-white\.png|tos-mark\.svg)|^assets\/vehicles\/[^/]+\.glb$/;
  const list = () => {
    const out: [string, number][] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(path.join(pub, dir), { withFileTypes: true })) {
        const rel = `${dir}/${e.name}`;
        if (e.isDirectory()) walk(rel);
        else if (!skip.test(rel)) out.push([`/${rel}`, fs.statSync(path.join(pub, rel)).size]);
      }
    };
    roots.forEach(walk);
    return out.sort((a, b) => a[0].localeCompare(b[0]));
  };
  return {
    name: 'asset-manifest',
    resolveId: (s) => (s === id ? '\0' + id : null),
    load: (s) => (s === '\0' + id ? `export default ${JSON.stringify(list())};` : null),
  };
}

export default defineConfig({
  plugins: [react(), assetManifest()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './'),
    },
  },
  build: {
    cssMinify: false,
  },
  server: {
    port: 3000,
    open: true,
  },
});
