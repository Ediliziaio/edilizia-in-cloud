import{PGlite}from'@electric-sql/pglite';import{readFileSync}from'node:fs';import{beforeAll,beforeEach,afterAll,it,expect}from'vitest';
const C='10000000-0000-4000-a000-000000000001',O='10000000-0000-4000-a000-000000000002',I='30000000-0000-4000-a000-000000000001';let db:PGlite;
const views=JSON.parse(readFileSync('src/test/fixtures/incassi-importati/views-live-metadata.json','utf8'))as{signature:string;definition:string;patched_definition:string;body_md5:string;acl:string}[];
const migration=readFileSync('supabase/migrations/20290811150000_importate_incassi_proiezione_canonica.sql','utf8');
beforeAll(async()=>{db=new PGlite();await db.exec(readFileSync('src/test/fixtures/incassi-importati/views-schema.sql','utf8'));
 for(const row of views){await db.exec('create view public.'+row.signature+' with(security_invoker=true)as '+row.definition);await db.exec('grant all on public.'+row.signature+' to authenticated,service_role');expect((await db.query<{hash:string}>('select md5(pg_get_viewdef($1::regclass,true))hash',['public.'+row.signature])).rows[0].hash).toBe(row.body_md5);}
 await db.exec(migration);
},30000);
beforeEach(async()=>{await db.exec(`reset role;truncate invoices,invoice_payments;insert into invoices(id,company_id,total,paid_amount,status,document_type,external_provider,invoice_number,issue_date,due_date)values('${I}','${C}',1000,0,'issued','invoice','fattureincloud','QA','2026-01-01','2026-01-30');`);});afterAll(async()=>db?.close());
async function read(view='documenti_fiscali_elenco_con_importate'){return(await db.query<{pagato:number;stato:string;data:string|null;verifica:boolean}>('select importo_pagato::float8 pagato,stato,pagato_at::date::text data,incasso_esterno_da_verificare verifica from public.'+view+' where id=$1',[I])).rows[0];}
it('FIC locale aggiorna dettaglio e lista anche se paid_amount resta0 e replay non raddoppia',async()=>{await db.query('insert into invoice_payments values(gen_random_uuid(),$1,$2,300,$3)',[C,I,'2026-01-03']);expect(await read()).toEqual({pagato:300,stato:'parzialmente_pagata',data:'2026-01-03',verifica:true});expect(await read('documenti_fiscali_elenco_operativo')).toEqual(await read());expect(await read()).toEqual(await read());expect((await db.query<{n:number}>('select paid_amount::float8 n from invoices where id=$1',[I])).rows[0].n).toBe(0);});
it('XML speculare e provider confermato non sommano lo stesso denaro due volte',async()=>{await db.exec("update invoices set external_provider='xml_import',paid_amount=300,payment_date='2026-01-03'");await db.query('insert into invoice_payments values(gen_random_uuid(),$1,$2,300,$3)',[C,I,'2026-01-03']);expect(await read()).toEqual({pagato:300,stato:'parzialmente_pagata',data:'2026-01-03',verifica:false});});
it('storico dichiarato pagato senza movimenti resta pagato e senza data inventata',async()=>{await db.exec("update invoices set status='paid',paid_amount=0,payment_date='2026-01-04'");expect(await read()).toEqual({pagato:0,stato:'pagata',data:null,verifica:false});});
it('fonte superiore resta una sola fonte e conserva data provider positiva',async()=>{await db.exec("update invoices set paid_amount=500,payment_date='2026-01-05'");await db.query('insert into invoice_payments values(gen_random_uuid(),$1,$2,300,$3)',[C,I,'2026-01-03']);expect(await read()).toEqual({pagato:500,stato:'parzialmente_pagata',data:'2026-01-05',verifica:false});});
it('RLS e scoping della somma impediscono importi e fatture di altre aziende',async()=>{await db.query('insert into invoice_payments values(gen_random_uuid(),$1,$2,9000,$3)',[O,I,'2026-01-03']);await db.query("insert into invoices(id,company_id,total,paid_amount,status,document_type,external_provider)values(gen_random_uuid(),$1,9000,9000,'paid','invoice','xml_import')",[O]);await db.exec('set role authenticated');expect((await read()).pagato).toBe(0);expect((await db.query<{n:number}>('select count(*)::int n from documenti_fiscali_elenco_con_importate')).rows[0].n).toBe(1);});
it('attributi e ACL sono immutati e il flag è aggiunto come ultima colonna',async()=>{for(const row of views){const r=(await db.query<{acl:string;options:string[];last:string}>('select relacl::text acl,reloptions options,(select attname from pg_attribute where attrelid=c.oid and attnum>0 and not attisdropped order by attnum desc limit 1)last from pg_class c where oid=$1::regclass',['public.'+row.signature])).rows[0];expect(r.acl).toBe(row.acl);expect(r.options).toEqual(['security_invoker=true']);expect(r.last).toBe('incasso_esterno_da_verificare');}});

it('riesecuzione non cambia fonte e una formula alterata viene rifiutata',async()=>{await db.exec(migration);const changed=views[0].patched_definition.replace("WHEN i.status = 'paid'::text", "WHEN i.status = 'unexpected'::text");await db.exec('create or replace view public.documenti_fiscali_elenco_con_importate with(security_invoker=true)as '+changed);await expect(db.exec(migration)).rejects.toThrow(/EIC_IMPORTATE_PROJECTION_GUARD/);await db.exec('rollback');await db.exec('create or replace view public.documenti_fiscali_elenco_con_importate with(security_invoker=true)as '+views[0].patched_definition);});

it('nota totale certa precede flag paid, conserva incassato e credito; parziale non riapre lo storico',async()=>{
 await db.exec("update invoices set status='paid',paid_amount=300");
 await db.query("insert into invoices(id,company_id,total,paid_amount,status,document_type,external_provider,credited_invoice_id)values(gen_random_uuid(),$1,1000,0,'issued','credit_note','xml_import',$2)",[C,I]);
 expect(await read()).toMatchObject({pagato:300,stato:'stornata'});expect((await db.query<{n:number}>('select totale_da_pagare::float8 n from documenti_fiscali_elenco_con_importate where id=$1',[I])).rows[0].n).toBe(0);
 await db.query('update invoices set total=200 where credited_invoice_id=$1',[I]);expect(await read()).toMatchObject({pagato:300,stato:'pagata'});
});

it('owner privilegiato alternativo è portabile ma ACL e membership client non vengono allargati',async()=>{
 await db.exec('create role qa_imported_view_owner nologin bypassrls;alter view documenti_fiscali_elenco_con_importate owner to qa_imported_view_owner;alter view documenti_fiscali_elenco_operativo owner to qa_imported_view_owner');await db.exec(migration);
 await db.exec('grant select on documenti_fiscali_elenco_con_importate to anon');await expect(db.exec(migration)).rejects.toThrow(/attribute=acl/);await db.exec('rollback;revoke select on documenti_fiscali_elenco_con_importate from anon');
 await db.exec('grant qa_imported_view_owner to authenticated');await expect(db.exec(migration)).rejects.toThrow(/owner_privileges/);await db.exec('rollback;revoke qa_imported_view_owner from authenticated');
});

it('grant postgres da default ACL Supabase è preservato solo con origine e privilegi esatti',async()=>{
 const names=['documenti_fiscali_elenco_con_importate','documenti_fiscali_elenco_operativo'];
 const prior=await Promise.all(names.map(async name=>({name,...(await db.query<{owner:string;acl:string}>('select pg_get_userbyid(relowner)owner,relacl::text acl from pg_class where oid=$1::regclass',['public.'+name])).rows[0]})));
 const target='public.documenti_fiscali_elenco_con_importate';
 await db.exec('create role supabase_admin nologin superuser bypassrls;create role qa_extra_grantor nologin;grant usage,create on schema public to supabase_admin');
 const rejects=async(pattern:RegExp)=>{await expect(db.exec(migration)).rejects.toThrow(pattern);await db.exec('rollback');};
 try{
  for(const name of names)await db.exec(`alter view public.${name} owner to supabase_admin;grant all on public.${name} to postgres`);
  await db.exec('alter default privileges for role supabase_admin in schema public grant all on tables to postgres');
  const acl=(await db.query<{acl:string}>('select relacl::text acl from pg_class where oid=$1::regclass',[target])).rows[0].acl;
  await db.exec(migration);await db.exec(migration);
  expect((await db.query<{acl:string}>('select relacl::text acl from pg_class where oid=$1::regclass',[target])).rows[0].acl).toBe(acl);
  await db.exec('grant postgres to authenticated');await rejects(/attribute=acl/);await db.exec('revoke postgres from authenticated');
  await db.exec(`grant select on ${target} to postgres with grant option`);await rejects(/attribute=acl/);await db.exec(`revoke grant option for select on ${target} from postgres`);
  await db.exec('alter role supabase_admin nosuperuser nobypassrls');await rejects(/owner_privileges/);await db.exec('alter role supabase_admin superuser bypassrls');
  await db.query('update pg_class set relacl=$2::aclitem[]where oid=$1::regclass',[target,acl.replaceAll('/supabase_admin','/qa_extra_grantor')]);await rejects(/attribute=acl/);await db.query('update pg_class set relacl=$2::aclitem[]where oid=$1::regclass',[target,acl]);
  await db.exec(`grant select on ${target} to anon`);await rejects(/attribute=acl/);await db.exec(`revoke select on ${target} from anon`);
  await db.exec('alter default privileges for role supabase_admin in schema public revoke maintain on tables from postgres');await rejects(/attribute=acl/);await db.exec('alter default privileges for role supabase_admin in schema public grant all on tables to postgres');
  await db.exec(migration);
 }finally{
  await db.exec('rollback;revoke postgres from authenticated;alter role supabase_admin superuser bypassrls');
  for(const row of prior){await db.exec(`alter view public.${row.name} owner to ${row.owner}`);await db.query('update pg_class set relacl=$2::aclitem[]where oid=$1::regclass',['public.'+row.name,row.acl]);}
  await db.exec('drop owned by supabase_admin;drop role supabase_admin;drop owned by qa_extra_grantor;drop role qa_extra_grantor');
 }
 await db.exec(migration);
});
