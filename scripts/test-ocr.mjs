/** Stessa suite OCR ripetibile in locale e nella pubblicazione di produzione. */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
const root = fileURLToPath(new URL('../', import.meta.url));
const files = JSON.parse(readFileSync(join(root, 'scripts/ocr-benchmark/test-manifest.json'), 'utf8'));
if (!Array.isArray(files) || !files.length || files.some(file => typeof file !== 'string' || !/^src\/test\/(logic|security|ui)\/[a-zA-Z0-9]+\.test\.tsx?$/.test(file) || !existsSync(join(root, file)))) throw new Error('Manifest delle verifiche OCR non valido o incompleto.');
const require = createRequire(import.meta.url);
const vitest = join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs');
const result = spawnSync(process.execPath, [vitest, 'run', '--maxWorkers=2', ...process.argv.slice(2), ...files], { cwd: root, stdio: 'inherit' });
if (result.error || result.signal) throw result.error ?? new Error(`Verifiche OCR interrotte: ${result.signal}`);
process.exit(result.status ?? 1);
