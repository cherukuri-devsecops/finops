// Builds the web interface into ./dist, which nginx serves directly.
import { build } from 'esbuild';
import { cp, rm, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const path = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));

// The browser imports shared modules as "/shared/..."; point the bundler at the folder.
const shared = {
  name: 'shared',
  setup: (b) => b.onResolve({ filter: /^\/shared\// }, (args) => ({ path: path(args.path.slice(1)) })),
};

await rm(path('dist'), { recursive: true, force: true });
await mkdir(path('dist/js'), { recursive: true });
await cp(path('public/index.html'), path('dist/index.html'));
await build({ entryPoints: [path('public/js/app.js')], outfile: path('dist/js/app.js'), bundle: true, format: 'esm', minify: true, target: 'es2022', plugins: [shared] });
await build({ entryPoints: [path('public/styles.css')], outfile: path('dist/styles.css'), minify: true, target: ['chrome123', 'safari17', 'firefox120'] });
console.log('Built dist/');
