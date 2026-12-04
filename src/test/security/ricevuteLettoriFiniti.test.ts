// Corpi reali e attributi catturati in sola lettura; tabelle/ruoli/dati sintetici.
import{PGlite}from'@electric-sql/pglite';import{readFileSync}from'node:fs';
import{beforeAll,beforeEach,afterAll,it,expect}from'vitest';
const id=(n:number)=>`00000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const C=id(1),I=id(3),K=id(4),R=id(10);let db:PGlite;
const migration19=readFileSync('supabase/migrations/20290811190000_ricevute_lettori_finanziari_finiti.sql','utf8');
const migration=readFileSync('supabase/migrations/20290811130000_ricevute_saldo_prove_effettive.sql','utf8');
const metadata=JSON.parse(readFileSync('src/test/fixtures/incassi-importati/saldi-prove-live-definitions.json','utf8'))as{signature:string;definition:string;acl:string}[];
const identities=[['1436620','public.fatture_ricevute_saldi(uuid,integer)'],['1025040','public.dettaglio_pagamento_costo(uuid)'],['1376976','public.fornitore_quote_per_scadenze(uuid)']]as const;
const oids=new Map<string,string>();
function actualSql(sql:string,reverse=false){for(const [live]of identities)for(const mode of['guard','raw','rls']){const actual=oids.get(live);if(actual)sql=sql.replaceAll(`commercial_${mode}_rpc_${reverse?actual:live}(`,`commercial_${mode}_rpc_${reverse?live:actual}(`);}return sql;}
beforeAll(async()=>{
 db=new PGlite();const old=readFileSync('src/test/security/fattureRicevuteSaldi.test.ts','utf8');
 await db.exec(old.slice(old.indexOf('await db.exec(`')+15,old.indexOf('`);',old.indexOf('await db.exec(`'))).replaceAll('${id(100)}',id(100)).replaceAll('${azienda}',C));
 await db.exec(`grant usage on schema auth,private to authenticated,service_role;
 alter table rate_fornitori add column id uuid,add column company_cost_id uuid,add column numero integer,add column scadenza date;
 create table bank_reconciliations(company_id uuid,matched_amount numeric,unmatched_at timestamptz,payment_source jsonb,rata_fornitore_id uuid,fattura_ricevuta_id uuid);
 create function public.anticipi_compensati_costo(uuid,uuid,date)returns numeric language sql as $$select 0::numeric$$;
 create function private.commercial_rpc_restricted(uuid,uuid[])returns boolean language sql as $$select current_setting('test.restricted',true)='true'$$;`);
 await db.exec(`
 create type public.app_role as enum('super_admin','company_admin');
 create table public.companies(id uuid,contabilita_generale_attiva boolean);
 create function public.contabilita_puo_scrivere(uuid)returns boolean language sql as $$select false$$;
 create function public.ai_is_service_role()returns boolean language sql as $$select true$$;
 create function public.user_can_write_accountant_company(uuid)returns boolean language sql as $$select false$$;
 create function public.user_can_access_company(uuid)returns boolean language sql as $$select $1='${C}'::uuid$$;
 create function public.puo_vedere_costi(uuid,uuid)returns boolean language sql as $$select true$$;
 create function public.puo_vedere_scadenze(uuid)returns boolean language sql as $$select true$$;
 create function public.aziende_con_permesso(text)returns uuid[] language sql as $$select array['${C}'::uuid]$$;
 create function public.has_role(uuid,public.app_role)returns boolean language sql as $$select false$$;
 create function public.get_user_company_id(uuid)returns uuid language sql as $$select '${C}'::uuid$$;
 create function public.has_permission(uuid,text)returns boolean language sql as $$select true$$;
 create function public.utente_sola_lettura(uuid)returns boolean language sql as $$select false$$;
 create function public.costo_stornato_da_note(uuid)returns numeric language sql as $$select 0::numeric$$;
 create function private.puo_gestire_pagamenti_costi(uuid,boolean)returns boolean language sql as $$select false$$;
 create function private.tes_nome_conto(uuid,uuid)returns text language sql as $$select 'Synthetic'::text$$;
 alter table company_costs add column name text,add column amount numeric,add column vat_rate numeric,add column supplier_id uuid,add column due_date date;
 alter table prima_nota_entries add column id uuid default gen_random_uuid(),add column entry_date date default current_date,add column reference_number text,add column reversal_of uuid,add column account_label text,add column payment_method text,add column bank_account_id uuid,add column updated_at timestamptz default now(),add column bank_transaction_id uuid,add column created_at timestamptz default now();
 create function public.pagamento_costo_annullabile(public.prima_nota_entries)returns text language sql as $$select null::text$$;
 alter table bank_reconciliations add column id uuid default gen_random_uuid(),add column transaction_id uuid,add column created_at timestamptz default now();
 create table bank_accounts(id uuid,company_id uuid,display_name text);
 create table bank_transactions(id uuid,company_id uuid,account_id uuid,booking_date date,description text);
 `);
 // Public OIDs deliberately differ from production. Discover them before creating clones.
 for(const row of metadata.filter(r=>!r.signature.startsWith('private.')))await db.exec(row.definition);
 for(const[live,signature]of identities)oids.set(live,String((await db.query<{oid:number}>('select $1::regprocedure::oid oid',[signature])).rows[0].oid));
 expect(oids.get('1436620')).not.toBe('1436620');
 for(const row of metadata){await db.exec(actualSql(row.definition));const signature=actualSql(row.signature);await db.exec(`revoke all on function ${signature} from public,anon,authenticated,service_role`);if(row.acl.includes('authenticated='))await db.exec(`grant execute on function ${signature} to authenticated,service_role`);}
 await db.exec(actualSql(`create function public.commercial_guard_rpc_1436620(uuid,integer)returns table(id uuid,dovuto numeric,pagato numeric,residuo numeric,iva_split numeric,pagata_il date,data_saldo date,rate_pagate integer,rate_totali integer,stornata boolean,segnata_non_registrata numeric)language sql security definer as $$select * from private.commercial_raw_rpc_1436620($1,$2)$$;`));
 // Baseline sul corpo esatto: la spunta viene inizialmente considerata denaro.
 await seed();expect((await query()).pagato).toBe(1000);
 await db.exec(migration);

 await db.exec(`alter table fatture_ricevute add column contratto_subappalto_id uuid,add column sal_subappaltatore_id uuid;
 create function public.e_solo_campo()returns boolean language sql as $$select false$$;
 create function public.commercial_ancestor_access(uuid,jsonb)returns boolean language sql as $$select coalesce(current_setting('test.hidden',true),'false')<>'true'$$;
 create or replace function public.utente_bloccato()returns boolean language sql as $$select current_setting('test.blocked',true)='true'$$;
 create or replace function public.aziende_con_permesso(text)returns uuid[] language sql as $$select case when current_setting('test.costs',true)='true'and $1 in('can_view_costs','can_manage_purchasing')then array['${C}'::uuid]else '{}'::uuid[]end$$;
 create or replace function public.has_permission(uuid,text)returns boolean language sql as $$select false$$;
 create or replace function public.puo_vedere_costi(uuid,uuid)returns boolean language sql as $$select current_setting('test.costs',true)='true'$$;
 grant select on fatture_ricevute,company_costs,rate_fornitori to authenticated;
 alter table fatture_ricevute enable row level security;alter table company_costs enable row level security;alter table rate_fornitori enable row level security;
 `);
 const policies=JSON.parse(readFileSync('src/test/fixtures/incassi-importati/received-native-policies.json','utf8'))as{relname:string;polname:string;polcmd:string;polpermissive:boolean;roles:string[]|null;qual:string}[];
 for(const p of policies)await db.exec(`create policy "${p.polname}"on public.${p.relname} as ${p.polpermissive?'permissive':'restrictive'} for ${p.polcmd==='*'?'all':'select'} to ${p.roles?.join(',')||'public'} using(${p.qual})`);
 await db.exec(migration19);
},30000);
async function seed(){await db.exec(`reset role;set test.legge='si';set test.restricted='true';set test.costs='false';set test.blocked='false';set test.hidden='false';truncate fatture_ricevute,company_costs,scadenze,prima_nota_entries,rate_fornitori,note_credito_storni,private.anticipi,bank_reconciliations;
 insert into company_costs(id,company_id,is_paid,paid_date)values('${K}','${C}',true,'2026-11-20');
 insert into fatture_ricevute(id,company_id,company_cost_id,totale_documento,netto_a_pagare,pagata_il)values('${I}','${C}','${K}',1000,1000,'2026-11-20');
 insert into rate_fornitori(company_id,fattura_ricevuta_id,importo,stato,pagata_il,id,company_cost_id,numero,scadenza)values('${C}','${I}',1000,'pagata','2026-11-20','${R}','${K}',1,'2026-11-20');`);}
beforeEach(seed);afterAll(async()=>db?.close());
async function query(){return(await db.query<{pagato:number;residuo:number;pagata_il:string|null}>('select pagato::float8,residuo::float8,pagata_il::text from private.fatture_ricevute_calcola_saldi($1,2026,$2)',[C,I])).rows[0];}
async function publicQuery(){return(await db.query<{pagato:number;residuo:number;pagata_il:string|null}>('select pagato::float8,residuo::float8,pagata_il::text from public.fatture_ricevute_saldi($1,2026)',[C])).rows[0];}
async function pn(n:number){await db.query("insert into prima_nota_entries(company_id,cost_id,direction,amount)values($1,$2,'uscita',$3)",[C,K,n]);}

it('restricted senza Costi ottiene soltanto saldo autorizzato, con prova PN nascosta',async()=>{
 await pn(300);await db.exec('set role authenticated');
 expect((await db.query('select * from company_costs')).rows).toHaveLength(0);
 await expect(db.query('select * from prima_nota_entries')).rejects.toThrow(/permission denied/);
 expect(await publicQuery()).toEqual({pagato:300,residuo:700,pagata_il:null});
 await expect(db.query('select * from private.fatture_ricevute_calcola_saldi($1,2026,$2)',[C,I])).rejects.toThrow(/permission denied/);
 await expect(db.query('select private.costo_pagamento_autorizzato($1,$2)',[C,K])).rejects.toThrow(/Costo non disponibile/);
});
it('prova bancaria e NC sono conservate, annullo riapre senza scritture',async()=>{
 await db.query("insert into bank_reconciliations(company_id,matched_amount,payment_source,rata_fornitore_id,fattura_ricevuta_id)values($1,300,'{\"tipo\":\"quota_fornitore\"}',$2,$3)",[C,R,I]);
 await db.query('insert into note_credito_storni values($1,$2,200)',[C,I]);await db.exec('set role authenticated');
 expect(await publicQuery()).toMatchObject({pagato:300,residuo:500});
 await db.exec('reset role;update bank_reconciliations set unmatched_at=now();set role authenticated');expect(await publicQuery()).toMatchObject({pagato:0,residuo:800});
});
it('spunta senza prova resta da verificare e non conferma pagamento',async()=>{await db.exec('set role authenticated');expect(await publicQuery()).toEqual({pagato:0,residuo:1000,pagata_il:null});});
it('azienda estranea, ID forgiati, revoca e blocco sono negati',async()=>{
 await db.exec('set role authenticated');await expect(db.query('select *from private.ricevute_saldi_autorizzati($1,2026,$2)',[C,[id(99)]])).rejects.toThrow(/Fattura non disponibile/);
 await expect(db.query('select *from private.ricevute_saldi_autorizzati($1,2026,$2)',[id(99),[I]])).rejects.toThrow(/Non puoi/);
 await db.exec("set test.legge='no'");await expect(publicQuery()).rejects.toThrow(/Non puoi/);
 await db.exec("set test.legge='si';set test.blocked='true'");await expect(publicQuery()).rejects.toThrow(/bloccato|negato|Non puoi/);
});
it('costi autorizzati conservano dettaglio e quote, restrizione nativa si applica',async()=>{
 await db.query("insert into bank_reconciliations(company_id,matched_amount,payment_source,rata_fornitore_id,fattura_ricevuta_id)values($1,300,'{\"tipo\":\"quota_fornitore\"}',$2,$3)",[C,R,I]);await db.exec("set test.costs='true';set role authenticated");
 const d=(await db.query<{x:{pagato:number;residuo:number}}>('select public.dettaglio_pagamento_costo($1)x',[K])).rows[0].x;expect(d).toMatchObject({pagato:300,residuo:700});
 expect((await db.query('select *from public.fornitore_quote_per_scadenze($1)',[C])).rows.length).toBeGreaterThan(0);
 await db.exec("set test.hidden='true'");await expect(db.query('select public.dettaglio_pagamento_costo($1)',[K])).rejects.toThrow(/Costo non disponibile/);
 expect((await db.query('select *from public.fornitore_quote_per_scadenze($1)',[C])).rows).toEqual([]);
});
it('deriva RLS futura blocca le facade prima di elevare',async()=>{
 await db.exec('alter policy "Permesso costi: legge"on company_costs using(true);set role authenticated');
 await expect(publicQuery()).rejects.toThrow(/EIC_RECEIVED_READER_POLICY_DRIFT relation=company_costs policy=2 attribute=qual actual_md5=[a-f0-9]{32} expected_md5=6fc7fd0f5922d2c10989b604b4004847/);await db.exec('reset role');
 const p=JSON.parse(readFileSync('src/test/fixtures/incassi-importati/received-native-policies.json','utf8')).find((p:{polname:string})=>p.polname==='Permesso costi: legge');await db.exec(`alter policy "Permesso costi: legge"on company_costs using(${p.qual})`);
});
it('reapply preserva ACL dei helper storici e rifiuta grant aggiuntivi',async()=>{
 const raw=actualSql('private.commercial_raw_rpc_1436620(uuid,integer)');const acl=(await db.query<{a:string}>('select proacl::text a from pg_proc where oid=$1::regprocedure',[raw])).rows[0].a;
 await db.exec(migration19);expect((await db.query<{a:string}>('select proacl::text a from pg_proc where oid=$1::regprocedure',[raw])).rows[0].a).toBe(acl);
 await db.exec('grant execute on function private.ricevute_reader_policy_contract()to authenticated');await expect(db.exec(migration19)).rejects.toThrow(/helper_acl/);await db.exec('rollback;revoke all on function private.ricevute_reader_policy_contract()from authenticated');
});
it('ruoli anonimi e servizio non impersonano il comando finito',async()=>{
 for(const role of['anon','service_role']){await db.exec(`set role ${role}`);await expect(db.query('select *from private.ricevute_saldi_autorizzati($1,2026,$2)',[C,[I]])).rejects.toThrow(/permission denied/);await db.exec('reset role');}
});
it('deriva dei corpi sorgente e ACL non viene sovrascritta',async()=>{
 const signature=actualSql('private.commercial_raw_rpc_1025040(uuid)');
 await db.exec(`grant execute on function ${signature}to authenticated`);await expect(db.exec(migration19)).rejects.toThrow(/dependency_acl/);await db.exec(`rollback;revoke all on function ${signature}from authenticated`);
 await db.exec('alter function private.ricevute_saldi_autorizzati(uuid,integer,uuid[])volatile');await expect(db.exec(migration19)).rejects.toThrow(/helper/);await db.exec('rollback;alter function private.ricevute_saldi_autorizzati(uuid,integer,uuid[])stable');
});
it('owner tecnico alternativo e OID diversi conservano accesso e isolamento',async()=>{
 await db.exec('create role received_qa_owner nologin bypassrls;grant usage,create on schema public,private,auth to received_qa_owner;grant all on all tables in schema public,private to received_qa_owner;grant execute on all functions in schema public,private,auth to received_qa_owner');
 const funcs=(await db.query<{s:string}>("select oid::regprocedure::text s from pg_proc where pronamespace='private'::regnamespace or oid in('public.fatture_ricevute_saldi(uuid,integer)'::regprocedure,'public.dettaglio_pagamento_costo(uuid)'::regprocedure,'public.fornitore_quote_per_scadenze(uuid)'::regprocedure)")).rows.map(r=>r.s);
 try{
  // Granting EXECUTE to the new owner before ALTER does not leave client access.
  for(const s of funcs)await db.exec(`alter function ${s}owner to received_qa_owner`);
  await db.exec(migration19);await db.exec('set role authenticated');expect(await publicQuery()).toMatchObject({pagato:0,residuo:1000});await db.exec('reset role');
  await db.exec('grant received_qa_owner to authenticated');await expect(db.exec(migration19)).rejects.toThrow(/owner/);await db.exec('rollback;revoke received_qa_owner from authenticated');
 }finally{await db.exec('rollback;reset role;revoke received_qa_owner from authenticated');for(const s of funcs)await db.exec(`alter function ${s}owner to postgres`);await db.exec('drop owned by received_qa_owner;drop role received_qa_owner');}
});
it('grant postgres di piattaforma richiede esattamente defaultACL e owner dimostrati',async()=>{
 await db.exec('create role supabase_admin nologin superuser bypassrls;grant usage,create on schema public,private,auth to supabase_admin');
 const funcs=(await db.query<{s:string}>("select oid::regprocedure::text s from pg_proc where pronamespace='private'::regnamespace or oid in('public.fatture_ricevute_saldi(uuid,integer)'::regprocedure,'public.dettaglio_pagamento_costo(uuid)'::regprocedure,'public.fornitore_quote_per_scadenze(uuid)'::regprocedure)")).rows.map(r=>r.s);
 const target=actualSql('private.commercial_rls_rpc_1436620(uuid,integer)');
 try{
  for(const s of funcs)await db.exec(`alter function ${s}owner to supabase_admin`);
  await db.exec(`grant execute on function ${target}to postgres`);
  await expect(db.exec(migration19)).rejects.toThrow(/acl/);await db.exec('rollback');
  await db.exec('alter default privileges for role supabase_admin in schema public grant execute on functions to postgres');
  const before=(await db.query<{a:string}>('select proacl::text a from pg_proc where oid=$1::regprocedure',[target])).rows[0].a;
  await db.exec(migration19);expect((await db.query<{a:string}>('select proacl::text a from pg_proc where oid=$1::regprocedure',[target])).rows[0].a).toBe(before);
  await db.exec(`grant execute on function ${target}to postgres with grant option`);await expect(db.exec(migration19)).rejects.toThrow(/acl/);await db.exec(`rollback;revoke grant option for execute on function ${target}from postgres`);
 }finally{await db.exec('rollback;reset role');for(const s of funcs)await db.exec(`alter function ${s}owner to postgres`);await db.exec('drop owned by supabase_admin;drop role supabase_admin');}
});

it('history senza promozione InitPlan è verificata puntualmente e vincola tutte le14 policy presenti',async()=>{
 const history=JSON.parse(readFileSync('src/test/fixtures/incassi-importati/received-three-history-policies.json','utf8'))as{polname:string;qual:string;hash:string}[];
 const live=JSON.parse(readFileSync('src/test/fixtures/incassi-importati/received-native-policies.json','utf8'))as{polname:string;qual:string}[];
 const legacy=readFileSync('supabase/migrations/20260213173519_be5a6b01-674d-4564-9006-180473c20899.sql','utf8');
 const bulk=readFileSync('supabase/migrations/20270527100000_rls_perf_initplan_bulk_wrap_auth_uid.sql','utf8');
 try{
  // DDL originale e trasformazione UID originali; nessun qual inventato nel test.
  await db.exec(legacy.slice(legacy.indexOf('-- RLS Policies'),legacy.indexOf('-- Trigger for updated_at')));
  const at=bulk.indexOf('DO $migration$');await db.exec(bulk.slice(at,bulk.indexOf('$migration$;',at)+12));
  for(const p of history){const actual=(await db.query<{qual:string;hash:string}>('select pg_get_expr(polqual,polrelid)qual,md5(pg_get_expr(polqual,polrelid))hash from pg_policy where polrelid=\'public.company_costs\'::regclass and polname=$1',[p.polname])).rows[0];expect(actual).toEqual({qual:p.qual,hash:p.hash});}
  const initplan=readFileSync('supabase/migrations/20280906110000_policy_che_chiamavano_una_funzione_per_ogni_riga.sql','utf8');
  const initAt=initplan.indexOf('create or replace function public.espressione_initplan');await db.exec(initplan.slice(initAt,initplan.indexOf('$fn$;',initAt)+5));
  for(const h of history){
   const promoted=(await db.query<{qual:string}>('select public.espressione_initplan($1)qual',[h.qual])).rows[0].qual;
   await db.exec(`alter policy "${h.polname}"on company_costs using(${promoted})`);
   expect((await db.query<{qual:string}>('select pg_get_expr(polqual,polrelid)qual from pg_policy where polrelid=\'public.company_costs\'::regclass and polname=$1',[h.polname])).rows[0].qual).toBe(live.find(p=>p.polname===h.polname)!.qual);
   await db.exec(`alter policy "${h.polname}"on company_costs using(${h.qual})`);
  }
  // Il vecchio corpo non è sufficiente: si installa la nuova guardia sulla
  // precisa variante storica, mantenendo le altre undici policy invariate.
  await db.exec('drop function private.ricevute_reader_policy_contract()');
  await db.exec(migration19);await db.exec(migration19);
  await db.exec('select private.ricevute_reader_policy_contract()');
  await pn(300);await db.exec('set role authenticated');expect(await publicQuery()).toEqual({pagato:300,residuo:700,pagata_il:null});await db.exec('reset role');
  const first=live.find(p=>p.polname===history[0].polname)!;
  await db.exec(`alter policy "${first.polname}"on company_costs using(${first.qual})`);
  await expect(db.exec('select private.ricevute_reader_policy_contract()')).rejects.toThrow(/relation=company_costs policy=1 attribute=qual actual_md5=7c89da2c463e5eec48bc4b2c835df2d3 expected_md5=aa901c4c3abdf56a924e34002ecd68ed/);
 }finally{
  await db.exec('reset role;drop function private.ricevute_reader_policy_contract()');
  for(const h of history){const p=live.find(p=>p.polname===h.polname)!;await db.exec(`alter policy "${p.polname}"on company_costs using(${p.qual})`);}
  await db.exec(migration19);
 }
});
