import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const {default:pg}=await import(pathToFileURL(resolve('work/commercial-access/postgres-tool/node_modules/pg/lib/index.js')).href);
// Fixed loopback endpoint and fixture password: deliberately no environment DSN/cloud fallback.
const options={host:'127.0.0.1',port:6547,user:'postgres',password:'isolated-os360-only'};
const admin=new pg.Client({...options,database:'postgres'});await admin.connect();
const name='os360_trash_'+Date.now();await admin.query('CREATE DATABASE '+name);
const db=new pg.Client({...options,database:name});await db.connect();
const sql=f=>readFileSync(f,'utf8');
function native(source,name){const start=source.toLowerCase().indexOf('function public.'+name+'(');assert(start>=0,name);const definition=source.slice(start);const tag=definition.match(/as\s+(\$\w*\$)/i);assert(tag);return 'create or replace '+definition.slice(0,definition.indexOf(tag[1],tag.index+tag[0].length)+tag[1].length)+';';}
const id=n=>`d0000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const A=id(1),B=id(2),U=id(10),D=id(20),FOREIGN=id(21);
let passed=0;
async function test(label,fn){await db.query('BEGIN');try{await fn();passed++;console.log('PASS '+label);}finally{await db.query('ROLLBACK');}}
async function denied(q,code='42501'){await db.query('SAVEPOINT denial');try{await assert.rejects(db.query(q),e=>e.code===code); }finally{await db.query('ROLLBACK TO denial');}}
async function actor(){await db.query(`SET ROLE authenticated;SET "test.user"='${U}';SET test.company='${A}';SET test.admin='no';SET test.edit='yes';SET test.blocked='no';SET test.readonly='no';SET test.resource='yes';SET test.ancestor='yes';SET test.values='yes';`);}
try{
 let base=sql('src/test/fixtures/commercial-rdo-email-routing.sql').replace(/CREATE ROLE (authenticated|anon|service_role)( BYPASSRLS)?;/g,(_m,r,b)=>`DO $$BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='${r}') THEN CREATE ROLE ${r}${b||''};END IF;END$$;`);
 await db.query(base);await db.query(sql('src/test/fixtures/commercial-emesse-protection-schema.sql'));
 await db.query(`CREATE FUNCTION private.commercial_database_table(text)RETURNS boolean LANGUAGE sql AS $$SELECT $1='documenti_fiscali'$$;
 CREATE FUNCTION public.utente_bloccato()RETURNS boolean LANGUAGE sql AS $$SELECT current_setting('test.blocked',true)='yes'$$;
 CREATE FUNCTION public.utente_e_cliente_esterno()RETURNS boolean LANGUAGE sql AS $$SELECT current_setting('test.external',true)='yes'$$;
 CREATE FUNCTION public.utente_sola_lettura(uuid)RETURNS boolean LANGUAGE sql AS $$SELECT current_setting('test.readonly',true)='yes'$$;
 CREATE FUNCTION public.get_my_company_id()RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('test.company',true),'')::uuid$$;
 CREATE FUNCTION public.puo_gestire_documento_fiscale(uuid,text)RETURNS boolean LANGUAGE sql AS $$SELECT $1=public.get_my_company_id() AND current_setting('test.edit',true)='yes' AND NOT coalesce(public.utente_bloccato(),false)$$;
 CREATE FUNCTION public.commercial_row_access(uuid,jsonb,text DEFAULT 'view')RETURNS boolean LANGUAGE sql AS $$SELECT $1=public.get_my_company_id() AND current_setting('test.resource',true)='yes' AND ($3<>'view_values' OR current_setting('test.values',true)='yes')$$;
 CREATE FUNCTION public.commercial_ancestor_access(uuid,jsonb,text DEFAULT 'view')RETURNS boolean LANGUAGE sql AS $$SELECT $1=public.get_my_company_id() AND current_setting('test.ancestor',true)='yes' AND ($3<>'view_values' OR current_setting('test.values',true)='yes')$$;
 CREATE TABLE public.anagrafica_azienda(company_id uuid PRIMARY KEY,nc_serie_condivisa boolean,anno_corrente_fattura int,ultimo_numero_fattura int,anno_corrente_nc int,ultimo_numero_nc int);
 CREATE TABLE public.movimenti_cassa_native(documento_id uuid);
 CREATE TABLE public.order_installments(documento_fiscale_id uuid);
 CREATE TABLE public.prima_nota_entries(documento_fiscale_id uuid);
 CREATE TABLE public.bank_reconciliations(documento_id uuid);
 CREATE TABLE public.appalto_sal(documento_fiscale_id uuid);
 CREATE TABLE public.generale_fatture(documento_id uuid);
 CREATE TABLE public.ritenute_bonifici(documento_id uuid);
 CREATE TABLE public.archivio_sostitutivo(documento_id uuid);
 GRANT SELECT ON public.billing_sync_log,public.email_delivery_log TO authenticated;
 CREATE POLICY doc_resource ON public.documenti_fiscali AS RESTRICTIVE FOR ALL TO authenticated USING(public.commercial_row_access(company_id,to_jsonb(documenti_fiscali),'delete')AND public.commercial_ancestor_access(company_id,to_jsonb(documenti_fiscali),'delete')) WITH CHECK(public.commercial_row_access(company_id,to_jsonb(documenti_fiscali),'delete')AND public.commercial_ancestor_access(company_id,to_jsonb(documenti_fiscali),'delete'));
 `);
 const canonical=sql('supabase/migrations/20290611100000_annulla_fattura_mai_uscita.sql');
 for(const n of ['documento_fattura_mai_uscita','documento_elimina_bozza'])await db.query(native(canonical,n));
 await db.query('REVOKE ALL ON FUNCTION public.documento_elimina_bozza(uuid),public.documento_fattura_mai_uscita(public.documenti_fiscali)FROM PUBLIC,anon;GRANT EXECUTE ON FUNCTION public.documento_elimina_bozza(uuid),public.documento_fattura_mai_uscita(public.documenti_fiscali)TO authenticated');
 // The actual factory constructs its own OID-dependent guard/raw/invoker functions.
 await db.query('BEGIN');await db.query(sql('supabase/migrations/20290801124900_commercial_privileged_rpc_boundary.sql'));await db.query('COMMIT');
 await db.query(`INSERT INTO public.companies VALUES('${A}'),('${B}');INSERT INTO public.commercial_resource_policies VALUES('${A}');
 INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato,numero,numero_progressivo,anno)VALUES('${D}','${A}','fattura','bozza','FT-1',1,2026),('${FOREIGN}','${B}','fattura','bozza','FT-2',2,2026);
 INSERT INTO public.anagrafica_azienda VALUES('${A}',false,2026,1,2026,0);
 `);
 const helper=sql('supabase/migrations/20290803090000_fattura_rpc_implementazioni.sql');await db.query(helper.slice(0,helper.indexOf('-- Anche una funzione')));
 console.log('native identities', (await db.query("select signature,implementation from private.commercial_rpc_versions order by signature")).rows);
 await db.query(native(sql('supabase/migrations/20280904020000_fattura_emessa_immutabile.sql'),'documento_fiscale_e_immutabile'));
 await db.query(native(sql('supabase/migrations/20290117110000_clienti_da_fatture_emesse.sql'),'documento_fiscale_campi_modificabili'));
 const snapshot=sql('src/test/fixtures/commercial-emesse-protection-dispatch.sql');await db.query(snapshot.slice(0,snapshot.indexOf('CREATE OR REPLACE FUNCTION public.documento_fattura_mai_uscita')));
 await db.query('CREATE TRIGGER trg_documenti_fiscali_proteggi_emessi BEFORE UPDATE OR DELETE ON public.documenti_fiscali FOR EACH ROW EXECUTE FUNCTION public.documenti_fiscali_proteggi_emessi()');
 await db.query(sql('supabase/migrations/20290808180000_fatture_emesse_protezione_interna.sql'));
 const call=`SELECT public.documento_elimina_bozza('${D}') result`;
 await test('factory native riproduce diniego accesso a prove private',async()=>{await actor();await db.query('SAVEPOINT original');try{await assert.rejects(db.query(call),e=>{console.log('Riprodotto',e.code,e.message);return e.code==='42501';});}finally{await db.query('ROLLBACK TO original');}});
 console.log('hashes',(await db.query("select signature,md5((select prosrc from pg_proc where oid=to_regprocedure('private.commercial_raw_rpc_'||(regexp_match(p.prosrc,'public[.]commercial_guard_rpc_([0-9]+)'))[1]||'('||oidvectortypes(p.proargtypes)||')')))body from private.commercial_rpc_versions v join pg_proc p on p.oid=to_regprocedure('public.'||v.signature)")).rows);
 if(process.argv.includes('--reproduce-only'))process.exitCode=0;
 else {
  await db.query(sql('docs/operations-os360/2026-12-03/sql-candidates/documento-trash-adapter.sql'));
  await db.query(sql('docs/operations-os360/2026-12-03/sql-candidates/documento-trash-adapter.sql'));
  await test('bozza autorizzata va nel cestino, libera numero e conserva record',async()=>{await actor();const r=await db.query(call);assert.equal(r.rows[0].result.numero_liberato,true);await db.query('reset role');const doc=(await db.query(`select stato,deleted_at,numero from public.documenti_fiscali where id='${D}'`)).rows[0];assert.equal(doc.stato,'annullata');assert(doc.deleted_at);assert(doc.numero.startsWith('Bozza '));});
  for(const [label,settings,target]of [['altra azienda','',FOREIGN],['modulo negato',"SET test.edit='no'",D],['sola lettura',"SET test.readonly='yes'",D],['bloccato',"SET test.blocked='yes'",D],['cliente esterno',"SET test.external='yes'",D],['risorsa negata',"SET test.resource='no'",D],['antenato negato',"SET test.ancestor='no'",D],['valori negati',"SET test.values='no'",D]])await test(label+' non può annullare via ingresso o adapter',async()=>{await actor();if(settings)await db.query(settings);await denied(`select public.documento_elimina_bozza('${target}')`);await denied(`select private.documento_elimina_bozza_autorizzata('${target}')`);});
  await test('anon non può invocare adapter né ingresso',async()=>{await db.query('set role anon');await denied(call);await denied(`select private.documento_elimina_bozza_autorizzata('${D}')`);});
  await test('client non può chiamare implementazioni raw né leggere prove private',async()=>{const raw=(await db.query("select (regexp_match(p.prosrc,'public[.]commercial_guard_rpc_([0-9]+)'))[1]s from pg_proc p where oid='public.documento_elimina_bozza(uuid)'::regprocedure")).rows[0].s;await actor();await denied(`select private.commercial_raw_rpc_${raw}('${D}')`);await denied('select * from private.documento_email_richieste');});
  await test('fattura inviata via email privata resta non eliminabile',async()=>{await db.query(`SELECT set_config('fatturazione.emissione','on',true);UPDATE public.documenti_fiscali SET stato='emessa' WHERE id='${D}';INSERT INTO private.documento_email_richieste VALUES('${A}','${D}','inviato')`);await actor();await denied(call,'22023');});
  await test('fattura mai uscita collegata a contabilità non viene annullata',async()=>{await db.query(`SELECT set_config('fatturazione.emissione','on',true);UPDATE public.documenti_fiscali SET stato='emessa' WHERE id='${D}';INSERT INTO public.prima_nota_entries VALUES('${D}')`);await actor();await denied(call,'22023');});
  await test('riesecuzione conserva metadati ACL e ingresso INVOKER',async()=>{
   const before=(await db.query("select to_jsonb(p)meta from pg_proc p where oid='public.documento_elimina_bozza(uuid)'::regprocedure")).rows;
   await db.query(sql('docs/operations-os360/2026-12-03/sql-candidates/documento-trash-adapter.sql').replace(/\bBEGIN;|\bCOMMIT;/g,''));
   const after=(await db.query("select to_jsonb(p)meta from pg_proc p where oid='public.documento_elimina_bozza(uuid)'::regprocedure")).rows;
   assert.deepEqual(after,before);assert.equal(after[0].meta.prosecdef,false);
  });
  await test('sorgente fiscale modificata fallisce chiusa e non aggiorna adapter',async()=>{
   const suffix=(await db.query("select (regexp_match(p.prosrc,'public[.]commercial_guard_rpc_([0-9]+)'))[1]s from pg_proc p where oid='public.documento_fattura_mai_uscita(public.documenti_fiscali)'::regprocedure")).rows[0].s;
   const sig=`private.commercial_raw_rpc_${suffix}(public.documenti_fiscali)`;
   const before=(await db.query('select pg_get_functiondef($1::regprocedure)d',[sig])).rows[0].d;
   await db.query(before.replace("and p_doc.stato = 'emessa'","and p_doc.stato = 'emessa' -- unreviewed drift"));
   // Candidate owns a transaction; use a savepoint inside its DO to retain the fixture.
   const candidate=sql('docs/operations-os360/2026-12-03/sql-candidates/documento-trash-adapter.sql').replace(/\bBEGIN;|\bCOMMIT;/g,'');
   await denied(candidate,'55000');
  });
  await test('retry cestino non libera due volte il progressivo',async()=>{await actor();const a=(await db.query(call)).rows[0].result;const b=(await db.query(call)).rows[0].result;assert.equal(a.numero_liberato,true);assert.equal(b.numero_liberato,false);});
  await test('replay diretto precedente al factory non viene modificato',async()=>{await db.query(native(canonical,'documento_elimina_bozza'));const before=(await db.query("select to_jsonb(p)m from pg_proc p where oid='public.documento_elimina_bozza(uuid)'::regprocedure")).rows;await db.query(sql('docs/operations-os360/2026-12-03/sql-candidates/documento-trash-adapter.sql').replace(/\bBEGIN;|\bCOMMIT;/g,''));assert.deepEqual((await db.query("select to_jsonb(p)m from pg_proc p where oid='public.documento_elimina_bozza(uuid)'::regprocedure")).rows,before);});
  await test('fattura con prova SDI non viene annullata',async()=>{
   await db.query('ALTER TABLE public.documenti_fiscali DISABLE TRIGGER trg_documenti_fiscali_proteggi_emessi');
   await db.query(`SELECT set_config('fatturazione.emissione','on',true);UPDATE public.documenti_fiscali SET stato='emessa',sdi_id_trasmissione='SYNTHETIC' WHERE id='${D}'`);
   await db.query('ALTER TABLE public.documenti_fiscali ENABLE TRIGGER trg_documenti_fiscali_proteggi_emessi');await actor();await denied(call,'22023');
  });
 }
 console.log(JSON.stringify({passed,nativePostgres:true,fixtureOnly:true,fullReplay:false}));
}finally{await db.end();await admin.query('DROP DATABASE '+name);await admin.end();}
