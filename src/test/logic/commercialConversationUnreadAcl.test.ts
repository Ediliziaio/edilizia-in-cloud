import { afterAll, beforeAll, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const migration = 'supabase/migrations/20290808160000_conversazioni_non_lette_invoker_acl.sql';
const id = (n: number) => `73000000-0000-4000-a000-${String(n).padStart(12, '0')}`;
const C = id(1), ADMIN = id(2), STAFF = id(3), PIPE = id(4), CONTACT = id(5),
  SECRET = id(6), FOREIGN = id(7), EXTERNAL = id(8), OAUTH = id(9);
let db: PGlite;
let boundaryBefore: unknown;
let invokerMetadataBefore: unknown;
const query = <T>(sql: string, args: unknown[] = []) => db.query<T>(sql, args);
const owner = () => db.exec("RESET ROLE; SELECT set_config('request.jwt.claim.sub','',false)");
const actor = (who = STAFF, company = C) => db.exec(`RESET ROLE;
  SELECT set_config('request.jwt.claim.sub','${who}',false);
  SELECT set_config('fixture.company_id','${company}',false); SET ROLE authenticated`);
const count = async (company = C) => (await query<{ n: number }>(
  'SELECT public.conversazioni_non_lette($1) n', [company],
)).rows[0].n;
const list = (company = C) => query<{ entita_id: string; anteprima: string }>(
  'SELECT entita_id,anteprima FROM public.conversazioni_lista($1)', [company],
);
const timeline = (contact = CONTACT) => query<{ ref_id: string; testo: string }>(
  "SELECT ref_id,testo FROM public.conversazione_timeline('contatto',$1)", [contact],
);
const entries = `SELECT to_regprocedure(signature)::oid oid FROM unnest(ARRAY[
  'public.conversazioni_non_lette(uuid)','public.conversazioni_lista(uuid)',
  'public.conversazione_timeline(text,uuid)']) signature`;
const boundary = () => query(`SELECT p.oid,p.prosrc,p.proacl,p.prosecdef,p.proconfig
  FROM pg_proc p WHERE p.oid IN(${entries})
  OR p.proname IN(SELECT 'commercial_raw_rpc_'||e.oid FROM (${entries}) e)
  ORDER BY p.oid`);
const invokerMetadata = () => query(`SELECT p.oid,p.proacl,p.prosecdef,p.proconfig,p.provolatile,
  pg_get_function_arguments(p.oid) arguments,pg_get_function_result(p.oid) result
  FROM pg_proc p WHERE p.proname IN(SELECT 'commercial_rls_rpc_'||e.oid FROM (${entries}) e) ORDER BY p.oid`);

beforeAll(async () => {
  db = new PGlite();
  for (const file of [
    'src/test/fixtures/commercial-integration-database.sql',
    'src/test/fixtures/commercial-opportunity-read-models.sql',
    'src/test/fixtures/commercial-workflow-transitions.sql',
    'supabase/migrations/20290311160000_team_calendars_atomic_booking.sql',
    'supabase/migrations/20290801123100_commercial_resource_access.sql',
    'supabase/migrations/20290801123200_commercial_booking_configuration.sql',
    'supabase/migrations/20290801123300_commercial_workflow_isolation.sql',
    'supabase/migrations/20290801123400_commercial_reporting_integrity.sql',
    'supabase/migrations/20290801123500_commercial_messaging_scope.sql',
    'supabase/migrations/20290801123600_commercial_automation_data_scope.sql',
    'supabase/migrations/20290801123900_commercial_workflow_transitions.sql',
    'supabase/migrations/20290801124100_commercial_flow_execution_actor.sql',
    'src/test/fixtures/commercial-privileged-api.sql',
    'src/test/fixtures/commercial-conversation-unread-acl.sql',
  ]) await db.exec(readFileSync(file, 'utf8'));
  // Real staff-only guard, with only the platform-role predicate supplied by
  // this isolated fixture. No production identity or business record is used.
  await db.exec(`CREATE FUNCTION public.is_super_admin(p_user uuid) RETURNS boolean
    LANGUAGE sql STABLE AS $$SELECT public.has_role(p_user,'super_admin')$$`);
  await db.exec('DROP FUNCTION public.conversazioni_puo_accedere(uuid)');
  await db.exec(readFileSync('supabase/migrations/20290126130000_conversazioni_solo_staff.sql', 'utf8'));
  await db.exec(readFileSync('supabase/migrations/20290801124900_commercial_privileged_rpc_boundary.sql', 'utf8'));
  await query('INSERT INTO companies(id) VALUES($1),($2)', [C, FOREIGN]);
  await query('INSERT INTO profiles(id,company_id) VALUES($1,$4),($2,$4),($3,$4)', [ADMIN, STAFF, EXTERNAL, C]);
  await query("INSERT INTO user_roles(user_id,role) VALUES($1,'company_admin'),($2,'company_staff')", [ADMIN, STAFF]);
  await query('INSERT INTO staff_permissions(user_id,company_id) VALUES($1,$2)', [STAFF, C]);
  await query("INSERT INTO company_feature_overrides(company_id,feature_key,is_enabled)VALUES($1,'crm_advanced_access',true)", [C]);
  await query("INSERT INTO marketing_pipelines(id,company_id,name) VALUES($1,$2,'Private')", [PIPE, C]);
  await actor(ADMIN);
  await query("SELECT commercial_save_resource_access($1,'pipeline',$2,'{\"mode\":\"admin\"}')", [C, PIPE]);
  await owner();
  await query(`INSERT INTO marketing_contacts(id,company_id,email,first_name,commercial_pipeline_id)
    VALUES($1,$3,'public@example.test','Public',NULL),($2,$3,'private@example.test','Private',$4)`, [CONTACT, SECRET, C, PIPE]);
  await query("INSERT INTO marketing_contacts(id,company_id,email) VALUES($1,$2,'foreign@example.test')", [id(10), FOREIGN]);
  await query(`INSERT INTO email_inbox(id,company_id,from_email,received_at,commercial_pipeline_id,raw_text)
    VALUES($1,$3,'public@example.test',now(),NULL,'PUBLIC'),($2,$3,'private@example.test',now(),$4,'PRIVATE')`, [id(20), id(21), C, PIPE]);
  boundaryBefore = (await boundary()).rows;
  invokerMetadataBefore = (await invokerMetadata()).rows;
}, 60_000);
afterAll(async () => db?.close());

it('reproduces the real revoked-view ACL error for an otherwise authorized restricted reader', async () => {
  await actor();
  await expect(count()).rejects.toMatchObject({ code: '42501' });
  await expect(query('SELECT * FROM public.v_conversazioni_messaggi')).rejects.toMatchObject({ code: '42501' });
});

it('reproduces the same revoked-view failure through the native list and timeline entrypoints', async () => {
  await actor();
  await expect(list()).rejects.toMatchObject({ code: '42501', message: expect.stringContaining('v_conversazioni_messaggi') });
  await expect(timeline()).rejects.toMatchObject({ code: '42501', message: expect.stringContaining('v_conversazioni_messaggi') });
});

it('also reproduces the private OAuth helper failure if only the view is inlined', async () => {
  await owner();
  const native = (await query<{ definition: string; body: string; view: string }>(`SELECT
    pg_get_functiondef(p.oid) definition,p.prosrc body,
    pg_get_viewdef('public.v_conversazioni_messaggi'::regclass,true) view FROM pg_proc p
    WHERE p.proname='commercial_rls_rpc_'||'public.conversazioni_non_lette(uuid)'::regprocedure::oid`)).rows[0];
  const incompleteBody = native.body.replace('public.v_conversazioni_messaggi m', () => `(${native.view.replace(/;\s*$/, '')}) m`);
  await db.exec(native.definition.replace(native.body, () => incompleteBody));
  await query("UPDATE email_inbox SET oauth_connection_id=$1,in_reply_to='native-provider' WHERE id=$2", [OAUTH, id(20)]);
  await query("INSERT INTO email_outbox(id,company_id,origine,provider_message_id,status)VALUES($1,$2,'conversazioni','native-provider','sent')", [id(29), C]);
  await actor();
  await expect(count()).rejects.toMatchObject({ code: '42501', message: expect.stringContaining('email_risponde_a_conversazioni') });
  await owner();
  await db.exec(native.definition);
  await query('UPDATE email_inbox SET oauth_connection_id=NULL,in_reply_to=NULL WHERE id=$1', [id(20)]);
  await query('DELETE FROM email_outbox WHERE id=$1', [id(29)]);
});

it('repairs only the invoker clone and counts authorized conversations through the full native view SQL', async () => {
  await owner();
  expect((await query<{ hash: string }>("SELECT md5(pg_get_viewdef('public.v_conversazioni_messaggi'::regclass,true)) hash")).rows[0].hash)
    .toBe('1a812df95d8f7d36c2d0adc381ca8f20');
  await db.exec(readFileSync(migration, 'utf8'));
  expect((await boundary()).rows).toEqual(boundaryBefore);
  expect((await invokerMetadata()).rows).toEqual(invokerMetadataBefore);
  await actor();
  expect(await count()).toBe(1);
  const allowed = await query('SELECT id FROM public.email_inbox');
  expect(allowed.rows).toEqual([{ id: id(20) }]);
});

it('repairs native list and timeline with only authorized messages, preserving private and tenant denials', async () => {
  await actor();
  expect((await list()).rows).toEqual([{ entita_id: CONTACT, anteprima: 'PUBLIC' }]);
  expect((await timeline()).rows).toEqual([{ ref_id: id(20), testo: 'PUBLIC' }]);
  await expect(timeline(SECRET)).rejects.toMatchObject({ code: '42501' });
  await expect(list(FOREIGN)).rejects.toMatchObject({ code: '42501' });
  await expect(timeline(id(10))).rejects.toMatchObject({ code: '42501' });
  await actor(ADMIN);
  expect((await list()).rows.map(row => row.entita_id).sort()).toEqual([CONTACT, SECRET].sort());
  expect((await timeline(SECRET)).rows).toEqual([{ ref_id: id(21), testo: 'PRIVATE' }]);
});

it('preserves direct-view/helper revocation, wrapper ACL, invoker mode, and replay idempotency', async () => {
  await owner();
  const before = (await query("SELECT prosrc,proacl,prosecdef,proconfig FROM pg_proc WHERE proname='commercial_rls_rpc_'||'public.conversazioni_non_lette(uuid)'::regprocedure::oid")).rows;
  await db.exec(readFileSync(migration, 'utf8'));
  expect((await query("SELECT prosrc,proacl,prosecdef,proconfig FROM pg_proc WHERE proname='commercial_rls_rpc_'||'public.conversazioni_non_lette(uuid)'::regprocedure::oid")).rows).toEqual(before);
  await actor();
  await expect(query('SELECT * FROM public.v_conversazioni_messaggi')).rejects.toMatchObject({ code: '42501' });
  await expect(query("SELECT public.email_risponde_a_conversazioni($1,'private','{}')", [C])).rejects.toMatchObject({ code: '42501' });
});

it('retains the native admin reference count without leaking denied private conversations to staff', async () => {
  await actor(ADMIN);
  expect(await count()).toBe(2);
  await actor();
  expect(await count()).toBe(1);
});

it('matches a native view reference evaluated with actual caller RLS, with temporary fixture-only ACL restored', async () => {
  await owner();
  // Both revoked dependencies are granted only inside this rolled-back fixture
  // transaction to obtain a reference; the production migration grants nothing.
  await db.exec('BEGIN; GRANT SELECT ON public.v_conversazioni_messaggi TO authenticated; GRANT EXECUTE ON FUNCTION public.email_risponde_a_conversazioni(uuid,text,text[]) TO authenticated;');
  try {
    await actor();
    const native = (await query<{ n: number }>(`SELECT count(DISTINCT(entita_tipo,entita_id))::integer n
      FROM public.v_conversazioni_messaggi WHERE company_id=$1 AND direzione='in'`, [C])).rows[0].n;
    expect(await count()).toBe(native);
  } finally { await db.exec('ROLLBACK'); }
  await actor();
  await expect(query('SELECT * FROM public.v_conversazioni_messaggi')).rejects.toMatchObject({ code: '42501' });
});

it('follows changes to configured resource grants without storing or broadening an association', async () => {
  await actor(ADMIN);
  await query("SELECT commercial_save_resource_access($1,'pipeline',$2,$3)", [C, PIPE, JSON.stringify({
    mode: 'users', grants: [{ subject_type: 'user', subject_id: STAFF, effect: 'allow', actions: ['view', 'view_opportunities'] }],
  })]);
  await actor(); expect(await count()).toBe(2);
  await actor(ADMIN);
  await query("SELECT commercial_save_resource_access($1,'pipeline',$2,'{\"mode\":\"admin\"}')", [C, PIPE]);
  await actor(); expect(await count()).toBe(1);
});

it('rejects foreign tenants, users without an internal role, anonymous callers and unattributed service calls', async () => {
  await actor();
  await expect(count(FOREIGN)).rejects.toMatchObject({ code: '42501' });
  await actor(EXTERNAL);
  await expect(count()).rejects.toMatchObject({ code: '42501' });
  await expect(list()).rejects.toMatchObject({ code: '42501' });
  await expect(timeline()).rejects.toMatchObject({ code: '42501' });
  await owner(); await db.exec('SET ROLE anon');
  await expect(count()).rejects.toMatchObject({ code: '42501' });
  await expect(list()).rejects.toMatchObject({ code: '42501' });
  await expect(timeline()).rejects.toMatchObject({ code: '42501' });
  await owner(); await db.exec('SET ROLE service_role');
  await expect(count()).rejects.toMatchObject({ code: '42501' });
  await expect(list()).rejects.toMatchObject({ code: '42501' });
  await expect(timeline()).rejects.toMatchObject({ code: '42501' });
});

it('preserves the guarded legacy branch for an unrelated unconfigured company', async () => {
  await owner();
  await query('INSERT INTO profiles(id,company_id) VALUES($1,$2)', [id(60), FOREIGN]);
  await query("INSERT INTO user_roles(user_id,role) VALUES($1,'company_staff')", [id(60)]);
  await query('INSERT INTO staff_permissions(user_id,company_id) VALUES($1,$2)', [id(60), FOREIGN]);
  await query("INSERT INTO marketing_contacts(id,company_id,email) VALUES($1,$2,'legacy@example.test')", [id(61), FOREIGN]);
  await query("INSERT INTO email_inbox(id,company_id,from_email,received_at)VALUES($1,$2,'legacy@example.test',now())", [id(62), FOREIGN]);
  await actor(id(60), FOREIGN);
  expect(await count(FOREIGN)).toBe(1);
  await expect(count(C)).rejects.toMatchObject({ code: '42501' });
});

it('recognizes OAuth replies by provider and RFC Message-ID while excluding unrelated personal/trashed mail', async () => {
  await owner();
  await query(`UPDATE email_inbox SET oauth_connection_id=$1,in_reply_to='native-provider' WHERE id=$2`, [OAUTH, id(20)]);
  await query(`INSERT INTO email_outbox(id,company_id,origine,provider_message_id,rfc_message_id,status)
    VALUES($1,$2,'conversazioni','native-provider','<native-rfc@example.test>','sent')`, [id(30), C]);
  await actor(); expect(await count()).toBe(1);
  expect((await list()).rows).toEqual([{ entita_id: CONTACT, anteprima: 'PUBLIC' }]);
  expect((await timeline()).rows).toEqual([{ ref_id: id(20), testo: 'PUBLIC' }]);
  await owner();
  await query(`UPDATE email_inbox SET in_reply_to=NULL,references_ids=ARRAY['<native-rfc@example.test>'] WHERE id=$1`, [id(20)]);
  await actor(); expect(await count()).toBe(1);
  await owner(); await query("UPDATE email_inbox SET references_ids=ARRAY['unrelated'] WHERE id=$1", [id(20)]);
  await actor(); expect(await count()).toBe(0);
  expect((await list()).rows).toEqual([]);
  expect((await timeline()).rows).toEqual([]);
  await owner(); await query("UPDATE email_inbox SET in_reply_to='native-provider',is_personale=true WHERE id=$1", [id(20)]);
  await actor(); expect(await count()).toBe(0);
  await owner(); await query('UPDATE email_inbox SET is_personale=false,is_trashed=true WHERE id=$1', [id(20)]);
  await actor(); expect(await count()).toBe(0);
  await owner(); await query('UPDATE email_inbox SET is_trashed=false WHERE id=$1', [id(20)]);
});

it('does not use a hidden outbound email as evidence to admit its OAuth reply', async () => {
  await owner();
  await query('UPDATE email_outbox SET commercial_pipeline_id=$1 WHERE id=$2', [PIPE, id(30)]);
  await actor(); expect(await count()).toBe(0);
  expect((await list()).rows).toEqual([]);
  expect((await timeline()).rows).toEqual([]);
  await actor(ADMIN); expect(await count()).toBe(2);
  await owner(); await query('UPDATE email_outbox SET commercial_pipeline_id=NULL WHERE id=$1', [id(30)]);
});

it('counts conversation keys once across channels and respects last_read_at', async () => {
  await owner();
  await query('INSERT INTO social_identita(id,company_id,contact_id)VALUES($1,$2,$3)', [id(40), C, CONTACT]);
  await query("INSERT INTO social_messaggi(id,company_id,identita_id,direzione,piattaforma,inviato_at)VALUES($1,$2,$3,'in','instagram',now())", [id(41), C, id(40)]);
  await actor(); expect(await count()).toBe(1);
  await owner();
  await query("INSERT INTO conversazioni(company_id,entita_tipo,entita_id,last_read_at)VALUES($1,'contatto',$2,now()+interval '1 minute')", [C, CONTACT]);
  await actor(); expect(await count()).toBe(0);
});

// 29/12/2026: il permesso si controllava su ogni messaggio WhatsApp, spediti compresi, in tre letture separate.
it('reads inbound WhatsApp messages once and keeps the same count and the same denials', async () => {
  const nome = 'conversazioni_non_lette_arrivo_una_volta.sql';
  const pubblicata = readdirSync('supabase/migrations').find((f) => f.endsWith(`_${nome}`));
  const veloce = readFileSync(pubblicata ? `supabase/migrations/${pubblicata}` : `supabase/migrations-pending/${nome}`, 'utf8');
  await owner();
  await query("INSERT INTO marketing_contacts(id,company_id,email,phone) VALUES($1,$3,'wa1@example.test',NULL),($2,$3,'wa2@example.test','+39 333 1112223')", [id(70), id(71), C]);
  await query(`INSERT INTO whatsapp_messages(id,company_id,contact_id,direction,from_phone,to_phone,created_at,commercial_pipeline_id) VALUES
    ($1,$7,$5,'inbound','393330000001','390000',now(),NULL),
    ($2,$7,NULL,'inbound','393331112223','390000',now(),NULL),
    ($3,$7,$5,'outbound','390000','393330000001',now(),NULL),
    ($4,$7,$6,'inbound','393330000009','390000',now(),$8)`, [id(72), id(73), id(74), id(75), id(70), SECRET, C, PIPE]);
  const conteggi = async () => {
    await actor(); const staff = await count();
    await actor(ADMIN); const admin = await count();
    await owner(); return { staff, admin };
  };
  const metadati = (await invokerMetadata()).rows;
  const prima = await conteggi();
  expect(prima.staff).toBeGreaterThan(0);
  await db.exec(veloce);
  expect(await conteggi()).toEqual(prima);
  expect((await invokerMetadata()).rows).toEqual(metadati);
  const corpo = () => query("SELECT prosrc FROM pg_proc WHERE proname='commercial_rls_rpc_'||'public.conversazioni_non_lette(uuid)'::regprocedure::oid");
  const dopo = (await corpo()).rows;
  await db.exec(veloce);
  expect((await corpo()).rows).toEqual(dopo);
  await actor(); await expect(count(FOREIGN)).rejects.toMatchObject({ code: '42501' });
  await owner();
  await query('DELETE FROM whatsapp_messages WHERE id=$1', [id(72)]);
  expect((await conteggi()).staff).toBe(prima.staff - 1);
});

// 29/12/2026: il permesso si controllava anche sui messaggi già letti, che non possono cambiare il conteggio.
it('checks only the messages after the last reading and keeps the same count on random data', async () => {
  const nome = 'messaggi_non_letti_solo_da_leggere.sql';
  const pubblicata = readdirSync('supabase/migrations').find((f) => f.endsWith(`_${nome}`));
  const sql = readFileSync(pubblicata ? `supabase/migrations/${pubblicata}` : `supabase/migrations-pending/${nome}`, 'utf8');
  await owner();
  const metadati = (await invokerMetadata()).rows;
  const f = (await query<{ nome: string; def: string }>(`SELECT proname nome,pg_get_functiondef(oid) def FROM pg_proc
    WHERE proname='commercial_rls_rpc_'||'public.conversazioni_non_lette(uuid)'::regprocedure::oid`)).rows[0];
  await db.exec(f.def.split(`private.${f.nome}`).join('public.non_lette_prima'));
  await db.exec('GRANT EXECUTE ON FUNCTION public.non_lette_prima(uuid) TO authenticated');
  await db.exec(sql);
  await db.exec(sql);
  expect((await invokerMetadata()).rows).toEqual(metadati);

  let seme = 7;
  const caso = (n: number) => { seme = (seme * 1103515245 + 12345) % 2147483648; return Math.floor(seme / 65536) % n; };
  const CLIENTI = [id(900), id(901), id(902)], CONTATTI = [id(910), id(911), id(912), id(913), id(914)];
  const numero = (n: number) => `33300000${String(n).padStart(2, '0')}`;
  await query("INSERT INTO profiles(id,company_id) SELECT unnest($1::uuid[]),$2", [CLIENTI, C]);
  const visti = new Set<string>();
  for (let giro = 0; giro < 30; giro++) {
    await owner();
    await query("DELETE FROM whatsapp_messages WHERE company_id=$1", [C]);
    await query("DELETE FROM messaging_messages WHERE company_id=$1", [C]);
    await query("DELETE FROM messaging_conversations WHERE company_id=$1", [C]);
    await query("DELETE FROM conversazioni WHERE company_id=$1", [C]);
    await query("DELETE FROM marketing_contacts WHERE id=ANY($1::uuid[])", [CONTATTI]);
    for (const [i, c] of CLIENTI.entries())
      await query("UPDATE profiles SET customer_type=$2,phone=$3 WHERE id=$1", [c, caso(4) ? 'private' : null, caso(5) ? `+39 ${numero(i)}` : null]);
    for (const [i, c] of CONTATTI.entries())
      await query("INSERT INTO marketing_contacts(id,company_id,phone,telefono_normalized,commercial_pipeline_id) VALUES($1,$2,$3,$4,$5)",
        [c, C, `39${numero(i)}`, caso(4) ? `39${numero(i)}` : null, caso(4) ? null : PIPE]);
    for (const [tipo, elenco] of [['cliente', CLIENTI], ['contatto', CONTATTI]] as const) for (const e of elenco) {
      const letto = caso(4);
      if (letto) await query("INSERT INTO conversazioni(company_id,entita_tipo,entita_id,last_read_at) VALUES($1,$2,$3,CASE WHEN $4=1 THEN NULL ELSE now()-make_interval(hours=>$5) END)", [C, tipo, e, letto, caso(12)]);
    }
    for (let m = 0; m < 14; m++) {
      const chi = caso(5);
      await query(`INSERT INTO whatsapp_messages(id,company_id,contact_id,direction,from_phone,to_phone,created_at,commercial_pipeline_id)
        VALUES(gen_random_uuid(),$1,$2,$3,$4,'390000',now()-make_interval(hours=>$5),$6)`,
      [C, caso(3) ? CONTATTI[chi] : null, caso(4) ? 'inbound' : 'outbound', `39${numero(chi)}`, caso(12), caso(3) ? null : PIPE]);
    }
    for (let m = 0; m < 3; m++) {
      const conversazione = id(1000 + m);
      await query("INSERT INTO messaging_conversations(id,company_id,phone_number) VALUES($1,$2,$3)", [conversazione, C, `+39 ${numero(caso(5))}`]);
      await query("INSERT INTO messaging_messages(id,company_id,conversation_id,sender_type,created_at) VALUES(gen_random_uuid(),$1,$2,$3,now()-make_interval(hours=>$4))",
        [C, conversazione, caso(4) ? 'contact' : 'agent', caso(12)]);
    }
    for (const chi of [STAFF, ADMIN]) {
      await actor(chi);
      const prima = (await query<{ n: number }>('SELECT public.non_lette_prima($1) n', [C])).rows[0].n;
      expect(await count(), `giro ${giro}`).toBe(prima);
      visti.add(`${chi === ADMIN}:${prima}`);
    }
  }
  expect(visti.size).toBeGreaterThan(6);

  // Un messaggio già letto non arriva nemmeno al controllo dei permessi; a chi non è dell'azienda non si dice nulla.
  await owner();
  await query("DELETE FROM whatsapp_messages WHERE company_id=$1", [C]);
  await query("UPDATE profiles SET customer_type=NULL WHERE id=ANY($1::uuid[])", [CLIENTI]);
  await query("INSERT INTO whatsapp_messages(id,company_id,contact_id,direction,from_phone,created_at) VALUES($1,$2,$3,'inbound','391',now())", [id(950), C, CONTATTI[0]]);
  const daLeggere = async (azienda: string, letto: object) => (await query<{ v: string[] }>(
    'SELECT private.whatsapp_arrivo_da_leggere($1,$2) v', [azienda, JSON.stringify(letto)])).rows[0].v;
  await actor();
  expect(await daLeggere(C, {})).toEqual([id(950)]);
  expect(await daLeggere(C, { [`contatto:${CONTATTI[0]}`]: '2100-01-01T00:00:00Z' })).toEqual([]);
  await actor(id(60), FOREIGN);
  expect(await daLeggere(C, {})).toEqual([]);
  await owner();
  expect((await query<{ v: boolean }>("SELECT has_function_privilege('anon','private.whatsapp_arrivo_da_leggere(uuid,jsonb)','execute') v")).rows[0].v).toBe(false);
}, 120_000);
