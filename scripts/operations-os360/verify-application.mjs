import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const args = process.argv.slice(2);
if (args.length > 1 || args.some(arg => !['--tests-only', '--types-only'].includes(arg))) throw new Error('Usa --tests-only, --types-only o nessun argomento');
const files = JSON.parse(readFileSync(resolve(here, 'application-tests.json'), 'utf8'));
if (!Array.isArray(files) || new Set(files).size !== files.length || files.some(file => typeof file !== 'string' || !/^src\/test\/[\w/.-]+\.test\.tsx?$/.test(file) || !existsSync(resolve(root, file)))) throw new Error('Elenco test non valido');
function run(command, argv) {
 const result = spawnSync(process.execPath, [command, ...argv], { cwd: root, stdio: 'inherit' });
 if (result.error) throw result.error;
 if (result.status !== 0 || result.signal) { console.error(`Controllo non completato: exit=${result.status}, signal=${result.signal ?? 'nessuno'}`); process.exit(result.status || 1); }
}
if (!args.includes('--types-only')) run(resolve(root, 'node_modules/vitest/vitest.mjs'), ['run', ...files, '--maxWorkers=1']);
if (!args.includes('--tests-only')) run(resolve(root, 'node_modules/typescript/bin/tsc'), ['--noEmit', '-p', resolve(here, 'typecheck-ui.json'), '--pretty', 'false']);
