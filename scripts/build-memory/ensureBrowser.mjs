import { createRequire } from 'node:module';
import { dirname,resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
const require=createRequire(import.meta.url);
// Use the browser version pinned by this install. npx from the repository
// can reject unrelated npm override metadata and can select a newer release.
const cli=resolve(dirname(require.resolve('playwright/package.json')),'cli.js');
for(const target of ['chromium-headless-shell','chromium']) {
 const r=spawnSync(process.execPath,[cli,'install',target],{stdio:'inherit'});
 if(!r.error&&r.status===0)process.exit(0);
}
throw new Error('Chromium non disponibile: installazione del browser del lock non riuscita.');
