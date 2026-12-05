import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './store.js';
import { createApp } from './app.js';

const port = Number(process.env.PORT) || 8080;
const dataDir = process.env.DATA_DIR || fileURLToPath(new URL('../data', import.meta.url));
mkdirSync(dataDir, { recursive: true, mode: 0o700 });

const store = openStore(join(dataDir, 'finops.db'));
// Bound to this computer only. A container sets HOST=0.0.0.0 and limits access with its published port.
const host = process.env.HOST || '127.0.0.1';
const server = createApp(store).listen(port, host, (error) => {
  if (error) {
    console.error(error.code === 'EADDRINUSE' ? `Port ${port} is already in use. Try: PORT=${port + 1} npm start` : error.message);
    process.exit(1);
  }
  console.log(`FinOps Budget Manager running at http://127.0.0.1:${port}/  (Ctrl+C to stop)`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close();
    store.close();
    process.exit(0);
  });
}
