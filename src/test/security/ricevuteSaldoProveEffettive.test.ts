// Corpi reali e attributi catturati in sola lettura; tabelle/ruoli/dati sintetici.
import{createHash}from'node:crypto';
import{PGlite}from'@electric-sql/pglite';import{readFileSync}from'node:fs';
import{beforeAll,beforeEach,afterAll,it,expect}from'vitest';
const id=(n:number)=>`00000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const C=id(1),I=id(3),K=id(4),R=id(10);let db:PGlite;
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
},30000);
async function seed(){await db.exec(`reset role;set test.legge='si';set test.restricted='false';truncate fatture_ricevute,company_costs,scadenze,prima_nota_entries,rate_fornitori,note_credito_storni,private.anticipi,bank_reconciliations;
 insert into company_costs(id,company_id,is_paid,paid_date)values('${K}','${C}',true,'2026-11-20');
 insert into fatture_ricevute(id,company_id,company_cost_id,totale_documento,netto_a_pagare,pagata_il)values('${I}','${C}','${K}',1000,1000,'2026-11-20');
 insert into rate_fornitori(company_id,fattura_ricevuta_id,importo,stato,pagata_il,id,company_cost_id,numero,scadenza)values('${C}','${I}',1000,'pagata','2026-11-20','${R}','${K}',1,'2026-11-20');`);}
beforeEach(seed);afterAll(async()=>db?.close());
async function query(){return(await db.query<{pagato:number;residuo:number;pagata_il:string|null}>('select pagato::float8,residuo::float8,pagata_il::text from private.fatture_ricevute_calcola_saldi($1,2026,$2)',[C,I])).rows[0];}
async function publicQuery(){return(await db.query<{pagato:number;residuo:number;pagata_il:string|null}>('select pagato::float8,residuo::float8,pagata_il::text from public.fatture_ricevute_saldi($1,2026)',[C])).rows[0];}
async function pn(n:number){await db.query("insert into prima_nota_entries(company_id,cost_id,direction,amount)values($1,$2,'uscita',$3)",[C,K,n]);}
it('senza prova entrambe le fonti riaprono il residuo senza scrivere un pagamento',async()=>{expect(await query()).toEqual({pagato:0,residuo:1000,pagata_il:null});expect(await publicQuery()).toEqual(await query());expect((await db.query<{n:number}>('select count(*)::int n from prima_nota_entries')).rows[0].n).toBe(0);});
it('pagamento reale parziale e nota credito conservano il denaro effettivo',async()=>{await pn(200);await db.query('insert into note_credito_storni values($1,$2,200)',[C,I]);expect(await query()).toEqual({pagato:200,residuo:600,pagata_il:null});expect(await publicQuery()).toEqual(await query());});
it('saldo reale confermato e storno riaprono senza dipendere dalla spunta',async()=>{await pn(1000);expect((await publicQuery()).residuo).toBe(0);await db.query("insert into prima_nota_entries(company_id,cost_id,direction,amount)values($1,$2,'entrata',400)",[C,K]);expect(await query()).toMatchObject({pagato:600,residuo:400,pagata_il:null});expect(await publicQuery()).toEqual(await query());});
it('quota bancaria vera viene contata una volta e annullandola si riapre',async()=>{await db.query("insert into bank_reconciliations(company_id,matched_amount,payment_source,rata_fornitore_id,fattura_ricevuta_id)values($1,300,'{\"tipo\":\"quota_fornitore\"}',$2,$3)",[C,R,I]);expect(await query()).toMatchObject({pagato:300,residuo:700});expect(await publicQuery()).toEqual(await query());await db.exec('update bank_reconciliations set unmatched_at=now()');expect(await query()).toMatchObject({pagato:0,residuo:1000});});
it('utente reale autorizzato mantiene il percorso e quello ristretto resta protetto senza grant aggiuntivi',async()=>{await db.exec('set role authenticated');expect(await publicQuery()).toMatchObject({pagato:0,residuo:1000});await expect(db.query('select * from private.fatture_ricevute_calcola_saldi($1,2026,$2)',[C,I])).rejects.toThrow(/permission denied/);await db.exec("set test.restricted='true'");await expect(publicQuery()).rejects.toThrow(/permission denied/);});
it('azienda estranea e permesso revocato non vedono i saldi',async()=>{await db.exec('set role authenticated');await expect(db.query('select * from public.fatture_ricevute_saldi($1,2026)',[id(99)])).rejects.toThrow(/Non puoi/);await db.exec("set test.legge='no'");await expect(publicQuery()).rejects.toThrow(/Non puoi/);});
it('ACL restano identiche e doppia applicazione è innocua',async()=>{await db.exec(migration);for(const row of metadata){const signature=row.signature.startsWith('fatture_ricevute')?'public.'+row.signature:row.signature;expect((await db.query<{acl:string}>('select proacl::text acl from pg_proc where oid=$1::regprocedure',[actualSql(signature)])).rows[0].acl).toBe(row.acl);}});
it('un costo condiviso o annullato resta indeterminato e non genera pagamenti',async()=>{await db.query('insert into fatture_ricevute(id,company_id,company_cost_id,totale_documento,netto_a_pagare)values($1,$2,$3,500,500)',[id(99),C,K]);await pn(200);expect(await query()).toMatchObject({pagato:null,residuo:null});await db.exec('update company_costs set annullato_il=now()');expect(await query()).toMatchObject({pagato:null,residuo:null});});
it('eccedenze reali restano visibili e non sono tagliate al dovuto',async()=>{await pn(1200);expect(await query()).toMatchObject({pagato:1200,residuo:0});expect(await publicQuery()).toEqual(await query());});
it('ogni dipendenza alterata blocca la migrazione prima della modifica',async()=>{
 for(const row of metadata){
  // Inserisce un commento nel corpo mantenendo una definizione valida.
  const at=row.definition.lastIndexOf('$function$');
  await db.exec(actualSql(row.definition.slice(0,at)+'\n-- dependency altered\n'+row.definition.slice(at)));
  await expect(db.exec(migration)).rejects.toThrow(/EIC_SALDI_GUARD signature=.* attribute=body normalized_md5=[a-f0-9]{32}/);await db.exec('rollback');
  await db.exec(actualSql(row.definition));await db.exec(migration);
 }
});
it('owner privilegiato diverso e OID locali conservano hash e tutti gli accessi client',async()=>{
 const signatures=metadata.map(row=>actualSql(row.signature.startsWith('fatture_ricevute')?'public.'+row.signature:row.signature));
 const projection='private.fatture_ricevute_netto_originario(uuid,integer,uuid)';
 const access=async()=>Promise.all(signatures.map(async signature=>(await db.query('select has_function_privilege(\'anon\',$1,\'EXECUTE\') a,has_function_privilege(\'authenticated\',$1,\'EXECUTE\') u,has_function_privilege(\'service_role\',$1,\'EXECUTE\') s',[signature])).rows[0]));
 const before=await access();
 await db.exec('create role eic_saldi_qa_owner nologin bypassrls;grant usage,create on schema public,private to eic_saldi_qa_owner');
 try{
  for(const signature of[...signatures,projection])await db.exec(`alter function ${signature} owner to eic_saldi_qa_owner`);
  await db.exec(migration);await db.exec(migration);
  expect(await access()).toEqual(before);
  expect((await db.query<{owner:string}>('select pg_get_userbyid(proowner) owner from pg_proc where oid=$1::regprocedure',[projection])).rows[0].owner).toBe('eic_saldi_qa_owner');
  // Bypass-RLS is not sufficient if a client can become that owner.
  await db.exec('grant eic_saldi_qa_owner to authenticated');
  await expect(db.exec(migration)).rejects.toThrow(/attribute=owner_privileges/);await db.exec('rollback');
  await db.exec('revoke eic_saldi_qa_owner from authenticated');
  // A new helper must remain owner-only under either technical owner.
  await db.exec(`grant execute on function ${projection} to authenticated`);
  await expect(db.exec(migration)).rejects.toThrow(/netto_originario.* attribute=acl/);await db.exec('rollback');
  await db.exec(`revoke all on function ${projection} from authenticated`);
  await db.exec(migration);
 }finally{
  await db.exec('rollback;revoke eic_saldi_qa_owner from authenticated');
  for(const signature of[...signatures,projection])await db.exec(`alter function ${signature} owner to postgres`);
  await db.exec('drop owned by eic_saldi_qa_owner;drop role eic_saldi_qa_owner');
 }
 expect(await access()).toEqual(before);
});
it('owner non privilegiato e accessi client aggiunti restano rifiutati con diagnostica finita',async()=>{
 const authoritative='public.fatture_ricevute_saldi(uuid,integer)';
 await db.exec('create role eic_saldi_qa_untrusted nologin;grant usage,create on schema public to eic_saldi_qa_untrusted');
 try{
  await db.exec(`alter function ${authoritative} owner to eic_saldi_qa_untrusted`);
  await expect(db.exec(migration)).rejects.toThrow(/signature=public.fatture_ricevute_saldi.* attribute=owner_privileges/);await db.exec('rollback');
 }finally{
  await db.exec('rollback');await db.exec(`alter function ${authoritative} owner to postgres`);
  await db.exec('drop owned by eic_saldi_qa_untrusted;drop role eic_saldi_qa_untrusted');
 }
 const helper='private.fornitore_quote_banca(uuid,uuid,uuid)';
 await db.exec(`grant execute on function ${helper} to authenticated`);
 try{await expect(db.exec(migration)).rejects.toThrow(/fornitore_quote_banca.* attribute=acl/);await db.exec('rollback');}
 finally{await db.exec('rollback');await db.exec(`revoke all on function ${helper} from authenticated`);}
 await db.exec(migration);
});
it('scadenza marcata pagata senza paid_amount o scrittura non è denaro versato',async()=>{await db.query("insert into scadenze values($1,$2,$3,'uscita','pagata',1000,0)",[id(88),C,K]);expect(await query()).toMatchObject({pagato:0,residuo:1000});expect(await publicQuery()).toEqual(await query());});
it('rollback ripristina i corpi originali e consente una nuova applicazione verificata',async()=>{await db.exec(readFileSync('src/test/fixtures/incassi-importati/saldi-prove-rollback.sql','utf8'));for(const row of metadata){const signature=row.signature.startsWith('fatture_ricevute')?'public.'+row.signature:row.signature;expect(createHash('md5').update(actualSql((await db.query<{body:string}>('select prosrc body from pg_proc where oid=$1::regprocedure',[actualSql(signature)])).rows[0].body,true)).digest('hex')).toBe((row as unknown as{body_md5:string}).body_md5);}await db.exec(migration);expect(await query()).toMatchObject({pagato:0,residuo:1000});});
it('dovuto è netto della nota di credito anche quando il pagamento reale eccede',async()=>{await pn(900);await db.query('insert into note_credito_storni values($1,$2,200)',[C,I]);const p=(await db.query<{dovuto:number;pagato:number;residuo:number}>('select dovuto::float8,pagato::float8,residuo::float8 from private.fatture_ricevute_calcola_saldi($1,2026,$2)',[C,I])).rows[0];expect(p).toEqual({dovuto:800,pagato:900,residuo:0});expect((await db.query<{dovuto:number}>('select dovuto::float8 from public.fatture_ricevute_saldi($1,2026)',[C])).rows[0].dovuto).toBe(800);});

it('dettaglio costo conserva lo stesso parziale con NC senza sottrarre due volte',async()=>{await pn(200);await db.query('insert into note_credito_storni values($1,$2,200)',[C,I]);const d=(await db.query<{x:{totale:number;pagato:number;residuo:number}}>(actualSql('select private.commercial_raw_rpc_1025040($1)x'),[K])).rows[0].x;expect(d).toMatchObject({totale:800,pagato:200,residuo:600});});
it('rettifica scadenzario conserva il netto prima NC, anche se la NC supera il totale',async()=>{
 for(const nc of[200,1200]){await db.exec('truncate note_credito_storni,bank_reconciliations');await db.query('insert into note_credito_storni values($1,$2,$3)',[C,I,nc]);await db.query("insert into bank_reconciliations(company_id,matched_amount,payment_source,fattura_ricevuta_id)values($1,100,'{\"tipo\":\"quota_fornitore\"}',$2)",[C,I]);
 const q=(await db.query<{delta:number}>(actualSql('select rettifica_totale::float8 delta from private.commercial_raw_rpc_1376976($1)'),[C])).rows[0];expect(q.delta).toBe(0);
 const source=(await db.query<{dovuto:number}>('select dovuto::float8 from private.fatture_ricevute_netto_originario($1,2026,$2)',[C,I])).rows[0];expect(source.dovuto).toBe(1000);
 }
});

it('riconosce solo il grant tecnico postgres dimostrato dalle default ACL ufficiali, senza riscriverlo',async()=>{
 const signatures=metadata.map(row=>actualSql(row.signature.startsWith('fatture_ricevute')?'public.'+row.signature:row.signature));
 const projection='private.fatture_ricevute_netto_originario(uuid,integer,uuid)';
 const target='public.fatture_ricevute_saldi(uuid,integer)';
 await db.exec('create role supabase_admin nologin superuser bypassrls;create role eic_saldi_grantor nologin;grant usage,create on schema public,private to supabase_admin');
 const guardRejects=async(pattern:RegExp)=>{await expect(db.exec(migration)).rejects.toThrow(pattern);await db.exec('rollback');};
 try{
  for(const signature of[...signatures,projection])await db.exec(`alter function ${signature} owner to supabase_admin`);
  await db.exec(`alter default privileges for role supabase_admin in schema public grant execute on functions to postgres;grant execute on function ${target} to postgres`);
  const acl=(await db.query<{acl:string}>('select proacl::text acl from pg_proc where oid=$1::regprocedure',[target])).rows[0].acl;
  await db.exec(migration);await db.exec(migration);
  expect((await db.query<{acl:string}>('select proacl::text acl from pg_proc where oid=$1::regprocedure',[target])).rows[0].acl).toBe(acl);
  // Il client non deve poter assumere il destinatario tecnico del grant.
  await db.exec('grant postgres to authenticated');await guardRejects(/attribute=acl/);await db.exec('revoke postgres from authenticated');
  await db.exec(`grant execute on function ${target} to postgres with grant option`);await guardRejects(/attribute=acl/);
  await db.exec(`revoke grant option for execute on function ${target} from postgres`);
  // Nessun owner non privilegiato viene ammesso perché il suo nome è noto.
  await db.exec('alter role supabase_admin nosuperuser nobypassrls');await guardRejects(/attribute=owner_privileges/);
  await db.exec('alter role supabase_admin superuser bypassrls');
  // Anche con identici grantee, un grantor estraneo resta una deriva.
  await db.query('update pg_proc set proacl=$2::aclitem[] where oid=$1::regprocedure',[target,acl.replaceAll('/supabase_admin','/eic_saldi_grantor')]);
  await guardRejects(/attribute=acl/);await db.query('update pg_proc set proacl=$2::aclitem[] where oid=$1::regprocedure',[target,acl]);
  await db.exec(`grant execute on function ${target} to anon`);await guardRejects(/attribute=acl/);await db.exec(`revoke execute on function ${target} from anon`);
  await db.exec('alter default privileges for role supabase_admin in schema public revoke execute on functions from postgres');
  await guardRejects(/attribute=acl/);
  await db.exec('alter default privileges for role supabase_admin in schema public grant execute on functions to postgres');
  await db.exec(migration);
 }finally{
  await db.exec('rollback;revoke postgres from authenticated;alter role supabase_admin superuser bypassrls');
  for(const signature of[...signatures,projection])await db.exec(`alter function ${signature} owner to postgres`);
  await db.exec('drop owned by supabase_admin;drop role supabase_admin;drop owned by eic_saldi_grantor;drop role eic_saldi_grantor');
 }
 await db.exec(migration);
});
