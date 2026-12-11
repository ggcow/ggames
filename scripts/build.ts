// Construit dist/ : copie les fichiers statiques de site/ et compile le client TypeScript.
// Utilisé par `npm run build` et automatiquement par `wrangler dev` (voir wrangler.jsonc).

import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

const OUT = 'dist';

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync('site', OUT, { recursive: true });

await build({
  entryPoints: ['src/client/main.ts'],
  outfile: `${OUT}/app.js`,
  bundle: true,
  format: 'esm',
  // Safari iOS 15+ (WebView de WeChat sur iPhone) et Chromium 100+ (WeChat Android).
  target: ['es2020', 'safari15', 'chrome100'],
  minify: true,
  sourcemap: true,
  logLevel: 'warning',
});

// Chaque livraison change l'URL des fichiers compilés : un client qui a gardé l'ancien HTML ou l'ancien
// app.js ne peut pas continuer sur une version périmée.
const version = (file: string): string =>
  createHash('sha256')
    .update(readFileSync(`${OUT}/${file}`))
    .digest('hex')
    .slice(0, 10);
const js = version('app.js');
const css = version('style.css');
const index = readFileSync(`${OUT}/index.html`, 'utf8')
  .replace('/app.js', `/app.js?v=${js}`)
  .replace('/style.css', `/style.css?v=${css}`);
writeFileSync(`${OUT}/index.html`, index);
