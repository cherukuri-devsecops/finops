// Builds the browser-only version into ./dist-pages for GitHub Pages: no server, data stays in the browser.
import { build } from 'esbuild';
import { cp, rm, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const path = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const out = (p) => path(`dist-pages/${p}`);

const swap = {
  name: 'pages',
  setup(b) {
    b.onResolve({ filter: /^\/shared\// }, (args) => ({ path: path(args.path.slice(1)) }));
    b.onResolve({ filter: /^\.\/api\.js$/ }, (args) => (args.importer === path('public/js/app.js') ? { path: path('pages/api.js') } : undefined));
  },
};

// GitHub Pages cannot send headers, so the security policy goes in the page. It blocks requests to other sites.
const POLICY = "default-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; form-action 'none'";

function replace(text, from, to) {
  if (!text.includes(from)) throw new Error(`index.html no longer contains: ${from}`);
  return text.replace(from, to);
}

await rm(path('dist-pages'), { recursive: true, force: true });
await mkdir(out('js'), { recursive: true });
let html = await readFile(path('public/index.html'), 'utf8');
html = replace(html, '<meta charset="utf-8">', `<meta charset="utf-8">\n  <meta http-equiv="Content-Security-Policy" content="${POLICY}">`);
html = replace(html, 'Your statements stay on this computer.', 'Your statements are read in this browser and are not uploaded.');
html = replace(html, 'Data is stored in a database on this computer. Download a backup now and then.',
  'Data is stored only in this browser, unencrypted. Clearing browser data deletes it, so download a backup often.');
await writeFile(out('index.html'), html);
await build({ entryPoints: [path('public/js/app.js')], outfile: out('js/app.js'), bundle: true, format: 'esm', minify: true, target: 'es2022', platform: 'browser', plugins: [swap],
  // PDF.js only loads these when running under Node.
  external: ['fs', 'http', 'https', 'url', 'canvas', 'zlib'] });
await build({ entryPoints: [path('public/styles.css')], outfile: out('styles.css'), minify: true, target: ['chrome123', 'safari17', 'firefox120'] });
await cp(path('node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs'), out('js/pdf.worker.min.mjs'));
await writeFile(out('.nojekyll'), '');
console.log('Built dist-pages/');
