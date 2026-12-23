// Prova vera del cambio email: esegue admin-manage-login contro auth e database del laboratorio.
// Rete solo verso 127.0.0.1. Alla fine rimette l'email di partenza e toglie le proprie righe di registro.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { nativeToken, nativeSession } from '../../dev/operations-os360-local/native-runtime.mjs';

const runtime = JSON.parse(readFileSync('work/operations-os360/native/runtime-private.json', 'utf8'));
const sql = (q) => execFileSync('docker', ['--context', 'colima', 'exec', runtime.databaseContainer, 'psql', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-U', 'supabase_admin', '-d', 'postgres', '-c', q], { encoding: 'utf8' }).trim();
const PORTA = 8791, U = 'd3b00000-0000-4000-a000-000000000083', VECCHIA = 'persona_83@example.invalid', NUOVA = 'corretta_83@example.invalid';
const inizio = sql('select now()');
const SA = sql("select u.id||'|'||u.email from auth.users u join user_roles r on r.user_id=u.id where r.role='super_admin' and u.id='d2000000-0000-4000-a000-000000001920'").split('|');
const attore = runtime.actors.find((a) => a.id === SA[0]);
const sessione = await nativeSession(runtime, attore.key);
const semplice = await nativeSession(runtime, runtime.actors.find((a) => a.id !== SA[0]).key);
const token = (s) => s.access_token ?? s.session?.access_token;
const edge = spawn('deno', ['run', '--no-lock', '--allow-env', '--allow-net=127.0.0.1', 'supabase/functions/admin-manage-login/index.ts'], {
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { PATH: process.env.PATH, HOME: process.env.HOME, DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${PORTA}`, SUPABASE_URL: 'http://127.0.0.1:8086/__os360', SUPABASE_ANON_KEY: nativeToken(runtime, 'anon'), SUPABASE_SERVICE_ROLE_KEY: nativeToken(runtime, 'service_role'), SUPER_ADMIN_EMAIL_ALLOWLIST: SA[1] },
});
let log = ''; edge.stdout.on('data', (d) => { log += d; }); edge.stderr.on('data', (d) => { log += d; });
const chiama = async (body, t = token(sessione)) => {
  const r = await fetch(`http://127.0.0.1:${PORTA}/`, { method: 'POST', headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'change_email', ...body }) });
  return [r.status, await r.json()];
};
const stato = () => sql(`select u.email||'|'||p.email||'|'||coalesce((select string_agg(i.identity_data->>'email',',') from auth.identities i where i.user_id=u.id),'-') from auth.users u join profiles p on p.id=u.id where u.id='${U}'`);
const prima = stato();
try {
  for (let i = 0; i < 60 && !/Listening/i.test(log); i++) await new Promise((r) => setTimeout(r, 250));
  const prova = async (nome, body, atteso, t) => { const [s, j] = await chiama(body, t); assert.equal(s, atteso, `${nome}: ${s} ${JSON.stringify(j)}`); console.log('ok', nome, '→', s, j.error ?? ''); };
  await prova('chi non è superadmin', { user_id: U, email: VECCHIA, new_email: NUOVA }, 403, token(semplice));
  await prova('email attuale superata', { user_id: U, email: 'altra@example.invalid', new_email: NUOVA }, 409);
  await prova('email di un altro', { user_id: U, email: VECCHIA, new_email: 'persona_11@example.invalid' }, 409);
  await prova('email scritta male', { user_id: U, email: VECCHIA, new_email: 'non-valida' }, 400);
  await prova('utente inesistente', { user_id: '00000000-0000-4000-a000-000000000999', email: VECCHIA, new_email: NUOVA }, 404);
  await prova('un superadmin', { user_id: SA[0], email: SA[1], new_email: NUOVA }, 403);
  assert.equal(stato(), prima, 'i rifiuti non cambiano niente');
  await prova('cambio riuscito', { user_id: U, email: VECCHIA, new_email: NUOVA.toUpperCase() }, 200);
  const [a, p, ids] = stato().split('|');
  assert.equal(a, NUOVA); assert.equal(p, NUOVA); assert.ok(ids === '-' || ids === NUOVA, ids);
  console.log('ok accesso, profilo e identità:', stato());
  assert.equal(sql(`select count(*) from admin_audit_log where action='manage_login:change_email' and target_id='${U}' and created_at>='${inizio}'`), '1');
  await prova('strada vecchia, solo per indirizzo', { email: NUOVA, new_email: VECCHIA }, 200);
  const soloEmail = (v) => v.split('|').slice(0, 2).join('|'); // chi non aveva un'identità se la vede creare da auth
  assert.equal(soloEmail(stato()), soloEmail(prima), 'email rimessa');
  console.log('PROVE SUPERATE');
} catch (e) { console.error(log.slice(-1500)); throw e; } finally {
  edge.kill();
  if (stato() !== prima) sql(`update auth.users set email='${VECCHIA}' where id='${U}'; update auth.identities set identity_data=jsonb_set(identity_data,'{email}',to_jsonb('${VECCHIA}'::text)) where user_id='${U}'; update profiles set email='${VECCHIA}' where id='${U}'`);
  if (prima.endsWith('|-')) sql(`delete from auth.identities where user_id='${U}'`);
  sql(`delete from admin_audit_log where action='manage_login:change_email' and target_id='${U}' and created_at>='${inizio}'`);
}
