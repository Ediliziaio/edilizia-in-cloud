// Pubblicazione coordinata: solo metadata pubblici e due segreti del motore.
// Nessun output del provider/CLI viene inoltrato ai log (può contenere valori).
import { appendFile, chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';

export const WORKER = 'eic-planimetria-motore';
export const PROJECT = 'rsbrguhkodgnqfomrevo';
const execute = promisify(execFile);
const required = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'PLANIMETRIE_MOTORE_SEGRETO', 'SUPABASE_ACCESS_TOKEN'];
const label = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

function nonempty(env, names) {
  const missing = names.filter(name => typeof env[name] !== 'string' || !env[name].trim());
  if (missing.length) throw Error('Configurazione GitHub mancante: ' + missing.join(', ') + '.');
  if (names.some(name => /[\r\n\0]/.test(env[name]))) throw Error('Configurazione non valida: valori su una sola riga richiesti.');
}
export function validateConfig(env) {
  nonempty(env, required);
  validateCloudflare(env);
  validateSecret(env.PLANIMETRIE_MOTORE_SEGRETO);
}
function validateCloudflare(env) {
  nonempty(env, ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID']);
  if (!/^[a-f0-9]{32}$/i.test(env.CLOUDFLARE_ACCOUNT_ID)) throw Error('CLOUDFLARE_ACCOUNT_ID non valido.');
}
function validateSecret(value) {
  if (typeof value !== 'string' || value.length < 32 || /[\r\n\0]/.test(value)) throw Error('PLANIMETRIE_MOTORE_SEGRETO non valido: almeno 32 caratteri su una sola riga.');
}
export function workerURL(metadata) {
  const subdomain = metadata?.result?.subdomain;
  if (metadata?.success !== true || !label.test(subdomain ?? '')) throw Error('Sottodominio Workers pubblico non disponibile o non valido.');
  return `https://${WORKER}.${subdomain}.workers.dev`;
}
export function validateWorkerURL(value) {
  let url;
  try { url = new URL(value); } catch { throw Error('URL pubblico del motore non valido.'); }
  const match = url.hostname.match(/^eic-planimetria-motore\.([a-z0-9-]+)\.workers\.dev$/);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.pathname !== '/' || url.search || url.hash || !match || !label.test(match[1])) throw Error('URL pubblico del motore non valido.');
  return url.origin;
}
export async function discoverWorkerURL(env, fetchImpl = fetch) {
  validateCloudflare(env);
  let response;
  try {
    response = await fetchImpl(`https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/workers/subdomain`, {
      method: 'GET', headers: { Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`, Accept: 'application/json' },
      redirect: 'error', signal: AbortSignal.timeout(15000),
    });
  } catch { throw Error('Lettura del sottodominio Cloudflare non riuscita.'); }
  if (!response.ok) throw Error('Lettura del sottodominio Cloudflare rifiutata (HTTP ' + response.status + ').');
  let body;
  try { body = await response.json(); } catch { throw Error('Metadata Cloudflare non validi.'); }
  return workerURL(body);
}
export async function checkIngress(url, { fetchImpl = fetch, attempts = 6, pause = () => new Promise(resolve => setTimeout(resolve, 5000)) } = {}) {
  const origin = validateWorkerURL(url);
  for (let index = 0; index < attempts; index++) {
    try {
      const response = await fetchImpl(origin + '/health', { method: 'GET', redirect: 'error', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(15000) });
      const body = response.ok ? await response.json() : null;
      if (body?.ok === true && body?.configurato === true && body?.componente === 'ingresso') return;
    } catch { /* Solo errore sanitizzato sotto: mai body o errori del provider. */ }
    if (index + 1 < attempts) await pause();
  }
  throw Error('Ingresso HTTP del motore non confermato configurato; Supabase non aggiornato. Non è stato eseguito un render Blender.');
}
// godotenv usato dalla CLI: le stringhe tra doppi apici preservano i caratteri
// letterali dopo escaping di slash/apici/dollari; nessuna espansione di env.
export function secretsEnv(secret, url) {
  validateSecret(secret);
  const quote = value => '"' + value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\$/g, '\\$') + '"';
  return `PLANIMETRIE_MOTORE_SEGRETO=${quote(secret)}\nPLANIMETRIE_MOTORE_URL=${quote(validateWorkerURL(url))}\n`;
}
export async function syncSupabase(env, { run = execute, temporaryParent = env.MOTORE_SYNC_DIR ?? env.RUNNER_TEMP ?? tmpdir() } = {}) {
  nonempty(env, ['SUPABASE_ACCESS_TOKEN', 'PLANIMETRIE_MOTORE_SEGRETO', 'PLANIMETRIE_MOTORE_URL']);
  const content = secretsEnv(env.PLANIMETRIE_MOTORE_SEGRETO, env.PLANIMETRIE_MOTORE_URL);
  const directory = await mkdtemp(join(temporaryParent, 'planimetria-supabase-'));
  try {
    await chmod(directory, 0o700);
    const file = join(directory, 'motore.env');
    await writeFile(file, content, { mode: 0o600, flag: 'wx' });
    // Solo token Supabase nell'env del figlio; il segreto HMAC resta nel file.
    const childEnv = Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'RUNNER_TEMP', 'CI', 'NO_COLOR'].flatMap(name => env[name] ? [[name, env[name]]] : []));
    childEnv.SUPABASE_ACCESS_TOKEN = env.SUPABASE_ACCESS_TOKEN;
    try {
      await run('supabase', ['secrets', 'set', '--env-file', file, '--project-ref', PROJECT, '--yes'], { env: childEnv, timeout: 120000, maxBuffer: 1024 * 1024, windowsHide: true });
    } catch { throw Error('Sincronizzazione dei due segreti del motore in Supabase non riuscita. Nessun valore è stato scritto nei log.'); }
  } finally { await rm(directory, { recursive: true, force: true }); }
}

export async function main(mode, env = process.env, log = console.log) {
  if (mode === 'validate') { validateConfig(env); log('Configurazione richiesta presente; nessun servizio modificato.'); return; }
  if (mode === 'health') {
    const url = await discoverWorkerURL(env);
    await checkIngress(url);
    if (env.GITHUB_OUTPUT) await appendFile(env.GITHUB_OUTPUT, `url=${url}\n`);
    log('URL pubblico Worker: ' + url);
    log('Ingresso HTTP configurato. Questo controllo non avvia né certifica un render Blender.');
    return;
  }
  if (mode === 'sync') { await syncSupabase(env); log('Sincronizzati soltanto PLANIMETRIE_MOTORE_SEGRETO e PLANIMETRIE_MOTORE_URL in Supabase.'); return; }
  throw Error('Azione richiesta: validate, health oppure sync.');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2]).catch(error => { console.error(error.message); process.exitCode = 1; });
}
