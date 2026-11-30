import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateConfig, workerURL, validateWorkerURL, discoverWorkerURL, checkIngress, secretsEnv, syncSupabase, PROJECT, main } from './deploy-sync.mjs';
const url = 'https://eic-planimetria-motore.example-account.workers.dev';
const env = { CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32), CLOUDFLARE_API_TOKEN: 'fixture-cloudflare-token', PLANIMETRIE_MOTORE_SEGRETO: 'fixture-hmac-secret-'.repeat(4), SUPABASE_ACCESS_TOKEN: 'fixture-supabase-token', PLANIMETRIE_MOTORE_URL: url, PATH: '/fixture/bin', HOME: '/fixture/home' };

test('quattro segreti richiesti, account esatto e HMAC su una sola riga', () => {
  validateConfig(env);
  for (const key of ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN', 'PLANIMETRIE_MOTORE_SEGRETO', 'SUPABASE_ACCESS_TOKEN']) assert.throws(() => validateConfig({ ...env, [key]: '' }), new RegExp(key));
  assert.throws(() => validateConfig({ ...env, CLOUDFLARE_ACCOUNT_ID: '../elsewhere' }), /ACCOUNT_ID non valido/);
  assert.throws(() => validateConfig({ ...env, PLANIMETRIE_MOTORE_SEGRETO: 'short' }), /almeno 32/);
  assert.throws(() => validateConfig({ ...env, PLANIMETRIE_MOTORE_SEGRETO: 'a'.repeat(32) + '\nINJECT=yes' }), /una sola riga/);
});
test('URL derivato solo da metadata CF validi, nessun host/path arbitrario', () => {
  assert.equal(workerURL({ success: true, result: { subdomain: 'example-account' } }), url);
  for (const subdomain of ['', '../host', 'hello.workers.dev', '-hello', 'x-','UPPER', 'x'.repeat(64)]) assert.throws(() => workerURL({ success: true, result: { subdomain } }));
  assert.throws(() => workerURL({ success: false, result: { subdomain: 'example-account' } }));
  for (const bad of ['http://eic-planimetria-motore.example-account.workers.dev', url + '/render', url + '?token=x', url + '#x', url.replace('https://', 'https://user:pass@'), 'https://other.example-account.workers.dev', url + ':8443', 'https://eic-planimetria-motore.example-account.workers.dev.attacker.test']) assert.throws(() => validateWorkerURL(bad));
});
test('lettura metadata CF: GET previsto, token solo in header, redirect vietato', async () => {
  assert.equal(await discoverWorkerURL(env, async (target, options) => {
    assert.equal(target, 'https://api.cloudflare.com/client/v4/accounts/' + env.CLOUDFLARE_ACCOUNT_ID + '/workers/subdomain');
    assert.equal(options.method, 'GET'); assert.equal(options.headers.Authorization, 'Bearer ' + env.CLOUDFLARE_API_TOKEN); assert.equal(options.redirect, 'error');
    assert.ok(!target.includes(env.CLOUDFLARE_API_TOKEN));
    return { ok: true, json: async () => ({ success: true, result: { subdomain: 'example-account' } }) };
  }), url);
});
test('errori CF non riportano body o eccezioni contenenti token', async () => {
  await assert.rejects(discoverWorkerURL(env, async () => { throw Error(env.CLOUDFLARE_API_TOKEN); }), error => !error.message.includes(env.CLOUDFLARE_API_TOKEN));
  await assert.rejects(discoverWorkerURL(env, async () => ({ ok: false, status: 403, json: async () => ({ error: env.CLOUDFLARE_API_TOKEN }) })), /HTTP 403/);
});
test('health accetta solo ingresso configurato, senza segreti o avvio calcolo', async () => {
  let count = 0;
  await checkIngress(url, { fetchImpl: async (target, options) => { count++; assert.equal(target, url + '/health'); assert.equal(options.method, 'GET'); assert.equal(options.headers, undefined); assert.equal(options.credentials, 'omit'); assert.equal(options.redirect, 'error'); return { ok: true, json: async () => ({ ok: true, configurato: true, componente: 'ingresso' }) }; } });
  assert.equal(count, 1);
});
test('health distingue ingresso da Blender, retry limitato e errore esplicito', async () => {
  let count = 0, pauses = 0;
  await assert.rejects(checkIngress(url, { attempts: 2, pause: async () => { pauses++; }, fetchImpl: async () => { count++; return { ok: true, json: async () => ({ ok: true, configurato: true, componente: 'blender' }) }; } }), /Supabase non aggiornato.*non.*render Blender/i);
  assert.equal(count, 2); assert.equal(pauses, 1);
});
test('env file contiene esattamente due valori e conserva le sequenze letterali', () => {
  const secret = 'a'.repeat(32) + '$HOME # value "quoted" \\literal';
  const content = secretsEnv(secret, url);
  assert.equal(content, 'PLANIMETRIE_MOTORE_SEGRETO="' + 'a'.repeat(32) + '\\$HOME # value \\"quoted\\" \\\\literal"\nPLANIMETRIE_MOTORE_URL="' + url + '"\n');
  assert.deepEqual(content.trim().split('\n').map(line => line.slice(0, line.indexOf('='))), ['PLANIMETRIE_MOTORE_SEGRETO', 'PLANIMETRIE_MOTORE_URL']);
  assert.ok(!content.includes(env.CLOUDFLARE_API_TOKEN)); assert.ok(!content.includes(env.SUPABASE_ACCESS_TOKEN));
});
for (const fails of [false, true]) test('CLI usa file 0600, solo due segreti, argv senza valori e cleanup ' + (fails ? 'su errore' : 'su successo'), async () => {
  const parent = await mkdtemp(join(tmpdir(), 'planimetria-sync-test-'));
  try {
    const promise = syncSupabase(env, { temporaryParent: parent, run: async (command, args, options) => {
      assert.equal(command, 'supabase'); assert.deepEqual(args.slice(0, 3), ['secrets', 'set', '--env-file']); assert.deepEqual(args.slice(4), ['--project-ref', PROJECT, '--yes']);
      assert.equal((await stat(args[3])).mode & 0o777, 0o600); assert.equal((await stat(join(args[3], '..'))).mode & 0o777, 0o700);
      assert.equal(await readFile(args[3], 'utf8'), secretsEnv(env.PLANIMETRIE_MOTORE_SEGRETO, url));
      for (const value of [env.CLOUDFLARE_API_TOKEN, env.SUPABASE_ACCESS_TOKEN, env.PLANIMETRIE_MOTORE_SEGRETO]) assert.ok(!args.join(' ').includes(value));
      assert.equal(options.env.SUPABASE_ACCESS_TOKEN, env.SUPABASE_ACCESS_TOKEN); assert.equal(options.env.CLOUDFLARE_API_TOKEN, undefined); assert.equal(options.env.PLANIMETRIE_MOTORE_SEGRETO, undefined);
      if (fails) throw Error('Provider echoed ' + env.PLANIMETRIE_MOTORE_SEGRETO);
    } });
    if (fails) await assert.rejects(promise, error => /non riuscita/.test(error.message) && !error.message.includes(env.PLANIMETRIE_MOTORE_SEGRETO)); else await promise;
    assert.deepEqual(await readdir(parent), []);
  } finally { await rm(parent, { recursive: true, force: true }); }
});
test('validate non chiama provider né stampa valori', async () => {
  const logs=[];await main('validate',env,message=>logs.push(message));
  assert.deepEqual(logs,['Configurazione richiesta presente; nessun servizio modificato.']);
});
test('workflow pubblica, verifica ingresso e poi sincronizza senza attivare flag frontend', async () => {
  const source=await readFile(new URL('../../.github/workflows/planimetria-motore.yml',import.meta.url),'utf8');
  assert.match(source,/SUPABASE_ACCESS_TOKEN: \$\{\{ secrets.SUPABASE_ACCESS_TOKEN \}\}/);
  assert.match(source,/uses: supabase\/setup-cli@v1[\s\S]*?version: 2\.109\.1/);
  const deploy=source.indexOf('wrangler deploy --secrets-file'),health=source.indexOf('deploy-sync.mjs health'),sync=source.indexOf('deploy-sync.mjs sync');assert.ok(deploy>=0&&health>deploy&&sync>health);
  assert.match(source,/trap 'rm -rf "\$motore_sync_dir"' EXIT/);assert.match(source,/umask 077/);
  assert.ok(!source.includes('VITE_PLANIMETRIE_MOTORE_ONLINE=1'));
});
