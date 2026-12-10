import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {beforeAll,beforeEach,afterAll,it,expect} from 'vitest';
const id=(n:number)=>`d0000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const A=id(1),B=id(2),U=id(10),R=id(20),RB=id(21),S=id(30),SB=id(31),RS=id(40),E=id(50);
const history=readFileSync('supabase/migrations/20290801124900_commercial_privileged_rpc_boundary.sql','utf8');
const resolver=history.slice(history.indexOf('CREATE FUNCTION private.commercial_rpc_restricted('),history.indexOf('-- Views are evaluated'));
const snapshot=readFileSync('src/test/fixtures/commercial-rdo-email-dispatch.sql','utf8');
const legacy=snapshot.slice(0,snapshot.indexOf('-- Canonical guard'));
const migration=readFileSync('supabase/migrations/20290808170000_rdo_email_aggancio_da_trigger_autorizzato.sql','utf8');
const normalize=readFileSync('supabase/migrations/20290808165900_rdo_guardia_azienda_storico.sql','utf8');
const canonicalFile=readFileSync('supabase/migrations/20280116000001_rdo_aggancio_email.sql','utf8');
const canonicalFunction=canonicalFile.slice(canonicalFile.indexOf('create or replace function public.aggancia_email_a_rdo('),canonicalFile.indexOf('-- ── Si aggancia da solo'));
const historicalBody=canonicalFunction.match(/as \$\$([\s\S]*)\$\$;/)![1];
const liveBody=legacy.match(/AS \$function\$([\s\S]*?)\$function\$/)![1];
type Link={id:string;company_id:string;email_inbox_id:string|null;status:string};
type Proposal={aggancio_da:string;aggancio_confidenza:string;aggancio_da_confermare:boolean};
let db:PGlite;
async function apply(){await db.exec('reset role');await db.exec(normalize);await db.exec(migration);await db.exec('set role service_role');}
async function links(){await db.exec('reset role');const r=(await db.query<Link>('select id,company_id,email_inbox_id,status from public.supplier_rfq_suppliers order by id')).rows;await db.exec('set role service_role');return r;}
async function email(extraSubject='RDO-2026-0001',company=A,sender='supplier@example.invalid'){return db.query('insert into public.email_inbox(id,company_id,user_id,from_email,subject,raw_text,mailbox_folder)values($1,$2,$3,$4,$5,\'\',\'inbox\')',[E,company,U,sender,extraSubject]);}
async function registry(target:PGlite,suffix='554773'){
 await target.exec('create table private.commercial_rpc_versions(signature text primary key,original_definition text,implementation text)');
 const native=(await target.query<{d:string}>('select pg_get_functiondef($1::regprocedure)d',[`private.commercial_raw_rpc_${suffix}(uuid)`])).rows[0].d.replace(`FUNCTION private.commercial_raw_rpc_${suffix}(`,'FUNCTION public.aggancia_email_a_rdo(');
 await target.query("insert into private.commercial_rpc_versions values('public.aggancia_email_a_rdo(uuid)',$1,'conditional_invoker')",[native]);
 const helper=readFileSync('supabase/migrations/20290803090000_fattura_rpc_implementazioni.sql','utf8');await target.exec(helper.slice(0,helper.indexOf('-- Anche una funzione')));
}
beforeAll(async()=>{db=new PGlite();await db.exec(readFileSync('src/test/fixtures/commercial-rdo-email-routing.sql','utf8'));await db.exec(resolver);await db.exec(snapshot);await registry(db);},30_000);
beforeEach(async()=>{
 await db.exec('reset role');await db.exec(legacy);
 await db.exec(`reset role;set "test.user"='${U}';set test.company='${A}';set test.admin='yes';set request.jwt.claims='{}';truncate public.email_inbox,public.supplier_rfq_suppliers,public.supplier_rfqs,public.suppliers,public.commercial_resource_policies cascade;`);
 await db.query('insert into public.companies values($1),($2)on conflict do nothing',[A,B]);await db.query('insert into public.commercial_resource_policies values($1)',[B]);
 await db.query("insert into public.supplier_rfqs values($1,$2,'RDO-2026-0001','inviata'),($3,$4,'RDO-2026-0001','inviata')",[R,A,RB,B]);
 await db.query("insert into public.suppliers values($1,$2,'supplier@example.invalid'),($3,$4,'supplier@example.invalid')",[S,A,SB,B]);
 await db.query("insert into public.supplier_rfq_suppliers(id,company_id,rfq_id,supplier_id,status)values($1,$2,$3,$4,'inviata')",[RS,A,R,S]);await db.exec('set role service_role');
});
afterAll(async()=>db?.close());
it('riproduce il42501 innestato dal trigger del poller e il rollback della sola email sintetica',async()=>{
 await expect(email()).rejects.toMatchObject({code:'42501',message:'Authenticated resource-aware reader required'});
 expect((await db.query('select * from public.email_inbox')).rows).toHaveLength(0);
 expect((await db.query<{status:string}>('select status from public.supplier_rfq_suppliers where id=$1',[RS])).rows[0].status).toBe('inviata');
});
it('prova il difetto legacy dei riferimenti a fornitori di altra azienda prima della correzione',async()=>{
 await db.exec('reset role');await db.query('update public.supplier_rfq_suppliers set company_id=$1,supplier_id=$2 where id=$3',[B,SB,RS]);
 // Owner-only native call proves this is an actual join defect, not RLS behaviour.
 await email();expect((await db.query<Pick<Link,'company_id'|'email_inbox_id'>>('select company_id,email_inbox_id from public.supplier_rfq_suppliers where id=$1',[RS])).rows).toEqual([{company_id:B,email_inbox_id:E}]);
});
it('il poller riacquista l’aggancio preciso della sola azienda email senza aprire la RPC pubblica',async()=>{
 await apply();await email();expect(await links()).toEqual([{id:RS,company_id:A,email_inbox_id:E,status:'risposta'}]);
 expect((await db.query<{rfq_supplier_id:string|null}>('select rfq_supplier_id from public.email_inbox where id=$1',[E])).rows[0].rfq_supplier_id).toBe(RS);
 await expect(db.query('select public.aggancia_email_a_rdo($1)',[E])).rejects.toMatchObject({code:'42501'});
 await expect(db.query('select private.commercial_raw_rpc_554773($1)',[E])).rejects.toMatchObject({code:'42501'});
});
it('l’automazione di servizio funziona anche con governo commerciale nell’azienda destinataria',async()=>{
 await db.exec('reset role');await db.query('insert into public.commercial_resource_policies values($1)',[A]);await apply();await email();expect((await links())[0].email_inbox_id).toBe(E);
});
it('email non pertinenti e copie inviate continuano a essere importate senza agganci',async()=>{
 await apply();await email('Messaggio ordinario',A,'unrelated@example.invalid');expect((await links())[0].email_inbox_id).toBeNull();
 await db.query('delete from public.email_inbox where id=$1',[E]);
 await db.query("insert into public.email_inbox(id,company_id,mailbox_folder,subject)values($1,$2,'sent','RDO-2026-0001')",[E,A]);expect((await links())[0].email_inbox_id).toBeNull();
});
it('mittente univoco propone la risposta da confermare e non modifica prezzi',async()=>{
 await apply();await email('Preventivo richiesto');expect((await db.query<Proposal>('select aggancio_da,aggancio_confidenza,aggancio_da_confermare from public.supplier_rfq_suppliers where id=$1',[RS])).rows[0]).toEqual({aggancio_da:'mittente',aggancio_confidenza:'0.70',aggancio_da_confermare:true});
});
it('due richieste aperte allo stesso mittente non vengono indovinate',async()=>{
 await db.exec('reset role');await db.query("insert into public.supplier_rfq_suppliers(id,company_id,rfq_id,supplier_id,status)values($1,$2,$3,$4,'inviata')",[id(41),A,R,S]);await apply();await email('Preventivo richiesto');expect((await links()).every(x=>x.email_inbox_id===null)).toBe(true);
});
it.each(['rowCompany','supplierCompany','rfqCompany'])('nessun collegamento tra aziende con riferimento incoerente%s',async(mode)=>{
 await db.exec('reset role');
 if(mode==='rowCompany')await db.query('update public.supplier_rfq_suppliers set company_id=$1,supplier_id=$2 where id=$3',[B,SB,RS]);
 if(mode==='supplierCompany')await db.query('update public.supplier_rfq_suppliers set supplier_id=$1 where id=$2',[SB,RS]);
 if(mode==='rfqCompany')await db.query('update public.supplier_rfq_suppliers set rfq_id=$1 where id=$2',[RB,RS]);
 await apply();await email(mode==='rfqCompany'?'Preventivo richiesto':'RDO-2026-0001');expect((await links())[0].email_inbox_id).toBeNull();
 expect((await db.query<{rfq_supplier_id:string|null}>('select rfq_supplier_id from public.email_inbox where id=$1',[E])).rows[0].rfq_supplier_id).toBeNull();
});
it('un codice di altra azienda può produrre solo una proposta locale del mittente',async()=>{
 await db.exec('reset role');await db.query("update public.supplier_rfqs set rfq_number='RDO-2026-0002'where id=$1",[R]);await apply();await email('RDO-2026-0001');
 expect((await links())[0]).toMatchObject({company_id:A,email_inbox_id:E});
 expect((await db.query<Pick<Proposal,'aggancio_da'>>('select aggancio_da from public.supplier_rfq_suppliers where id=$1',[RS])).rows[0].aggancio_da).toBe('mittente');
});
it.each(['own','foreign','forgedClaims'])('il trigger non concede privilegi agli inserimenti autenticati:%s',async(mode)=>{
 await apply();await db.exec('set role authenticated');if(mode==='forgedClaims')await db.exec(`set request.jwt.claims='{"role":"service_role"}'`);
 await expect(email('RDO-2026-0001',mode==='foreign'?B:A)).rejects.toMatchObject({code:'42501'});
 expect((await db.query('select id from public.email_inbox')).rows).toHaveLength(0);
});
it('riesecuzione preserva ACL,securityflags,argomenti e dispatcher pubblico',async()=>{
 const metadata=async()=>(await db.query("select p.oid,p.proacl,p.proconfig,p.prosecdef,p.proowner,p.prorettype,p.proargtypes,pg_get_function_arguments(p.oid)args from pg_proc p where p.oid in('public.trg_aggancia_email_a_rdo()'::regprocedure,'private.commercial_raw_rpc_554773(uuid)'::regprocedure,'private.commercial_rls_rpc_554773(uuid)'::regprocedure)order by oid")).rows;
 const boundaries=async()=>(await db.query("select proname,md5(prosrc)body,proacl,prosecdef from pg_proc where proname in('aggancia_email_a_rdo','commercial_rpc_restricted','commercial_rpc_assert_legacy')order by proname")).rows;
 const before=await metadata(),unchanged=await boundaries();await apply();await apply();expect(await metadata()).toEqual(before);expect(await boundaries()).toEqual(unchanged);
});
it('sorgente inattesa annulla atomicamente tutte le patch',async()=>{
 await db.exec('reset role');const changed=legacy.replace('from email_inbox where id = p_email_id;', 'from email_inbox where id = p_email_id; -- unexpected');await db.exec(changed);
 const sourceHashes=async()=>(await db.query("select proname,md5(prosrc)body from pg_proc where proname in('commercial_raw_rpc_554773','commercial_rls_rpc_554773','trg_aggancia_email_a_rdo')order by proname")).rows;
 const before=await sourceHashes();await expect(db.exec(migration)).rejects.toMatchObject({code:'55000'});await db.exec('rollback');expect(await sourceHashes()).toEqual(before);
});
it('non riutilizza il trigger privilegiato su una tabella diversa',async()=>{
 await apply();await db.exec('reset role');await db.exec('create temporary table other_mail(like public.email_inbox);create trigger other_mail_rdo after insert on other_mail for each row execute function public.trg_aggancia_email_a_rdo();grant insert on other_mail to service_role;set role service_role');
 await expect(db.query('insert into other_mail(id,company_id)values($1,$2)',[E,A])).rejects.toMatchObject({code:'42501',message:'Contesto trigger email non consentito'});expect((await links())[0].email_inbox_id).toBeNull();
});
it('la riga locale scelta via codice ma con mittente nuovo resta da confermare',async()=>{
 await apply();await email('RDO-2026-0001',A,'colleague@example.invalid');
 expect((await db.query<Proposal>('select aggancio_da,aggancio_confidenza,aggancio_da_confermare from public.supplier_rfq_suppliers where id=$1',[RS])).rows[0]).toEqual({aggancio_da:'codice',aggancio_confidenza:'0.60',aggancio_da_confermare:true});
});

it.each(['live','historical'])('scopre OID diversi e normalizza soltanto le versioni censite:%s',async(version)=>{
 const replay=new PGlite();try{
  await replay.exec(readFileSync('src/test/fixtures/commercial-rdo-email-routing.sql','utf8'));await replay.exec(resolver);
  const fixture=version==='historical'?snapshot.replaceAll(liveBody,historicalBody):snapshot;
  await replay.exec(fixture.replaceAll('554773','987654'));await registry(replay,'987654');
  expect((await replay.query<{r:string|null}>("select to_regprocedure('private.commercial_raw_rpc_554773(uuid)')r")).rows[0].r).toBeNull();
  const metadataSql="select proacl,proconfig,proowner,prosecdef,proargtypes,proallargtypes,proargmodes,proargnames,prorettype,proretset,prolang,provolatile,proisstrict,proleakproof,proparallel,procost,prorows from pg_proc where oid in('private.commercial_raw_rpc_987654(uuid)'::regprocedure,'private.commercial_rls_rpc_987654(uuid)'::regprocedure)order by oid";
  const before=(await replay.query(metadataSql)).rows;
  await replay.exec(normalize);await replay.exec(normalize);
  expect((await replay.query<{h:string}>("select md5(prosrc)h from pg_proc where oid='private.commercial_raw_rpc_987654(uuid)'::regprocedure")).rows[0].h).toBe('2c01c81a19483a4928428a046e83ab7f');
  expect((await replay.query(metadataSql)).rows).toEqual(before);
  await replay.exec(migration);await replay.exec(migration);await replay.exec(normalize);
  const trigger=(await replay.query<{s:string}>("select prosrc s from pg_proc where oid='public.trg_aggancia_email_a_rdo()'::regprocedure")).rows[0].s;
  expect(trigger).toContain('perform private.commercial_raw_rpc_987654(new.id)');expect(trigger).not.toContain('554773');
  await replay.exec(`set test.company='${A}';set test.admin='yes';set request.jwt.claims='{}';`);
  await replay.query('insert into public.companies values($1),($2)',[A,B]);await replay.query('insert into public.commercial_resource_policies values($1)',[B]);
  await replay.exec('set role service_role');await replay.query("insert into public.email_inbox(id,company_id,mailbox_folder)values($1,$2,'inbox')",[E,A]);
  expect((await replay.query('select id from public.email_inbox')).rows).toHaveLength(1);
  await replay.exec('reset role');await replay.query("insert into public.email_inbox(id,company_id,mailbox_folder)values($1,$2,'sent')",[id(51),B]);
  await replay.exec("create function public.test_native_rdo_guard(uuid)returns jsonb language sql security definer set search_path=''as $$select private.commercial_raw_rpc_987654($1)$$;set role authenticated");
  await expect(replay.query('select public.test_native_rdo_guard($1)',[id(51)])).rejects.toMatchObject({code:'42501',message:'accesso negato: azienda non consentita'});
 }finally{await replay.close();}
},30_000);

it('la normalizzazione storica rifiuta una variante non censita senza modificare altre funzioni',async()=>{
 await db.exec('reset role');const changed=legacy.replace('from email_inbox where id = p_email_id;', 'from email_inbox where id = p_email_id; -- noncanonical');await db.exec(changed);
 const sql="select proname,md5(prosrc)body,proacl from pg_proc where proname in('commercial_raw_rpc_554773','commercial_rls_rpc_554773','trg_aggancia_email_a_rdo')order by proname";
 const before=(await db.query(sql)).rows;await expect(db.exec(normalize)).rejects.toMatchObject({code:'55000'});await db.exec('rollback');expect((await db.query(sql)).rows).toEqual(before);
});
