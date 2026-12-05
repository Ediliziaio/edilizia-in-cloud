import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {beforeAll,beforeEach,afterAll,it,expect} from 'vitest';
const id=(n:number)=>`e0000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const A=id(1),B=id(2),U=id(10),D=id(20),FOREIGN=id(21);
const snapshot=readFileSync('src/test/fixtures/commercial-emesse-protection-dispatch.sql','utf8');
const originals=snapshot.slice(0,snapshot.indexOf('-- Canonical conditional-invoker guard'));
const migration=readFileSync('supabase/migrations/20290808180000_fatture_emesse_protezione_interna.sql','utf8');
const history=readFileSync('supabase/migrations/20290801124900_commercial_privileged_rpc_boundary.sql','utf8');
const resolver=history.slice(history.indexOf('CREATE FUNCTION private.commercial_rpc_restricted('),history.indexOf('-- Views are evaluated'));
let db:PGlite;
async function apply(target=db){await target.exec('reset role');await target.exec(migration);await target.exec('set role authenticated');}
async function update(sql="oggetto='Modificata'",document=D){return db.query('update public.documenti_fiscali set '+sql+' where id=$1 returning id,oggetto',[document]);}
async function registry(target:PGlite,suffix='1425278'){
 await target.exec('create table private.commercial_rpc_versions(signature text primary key,original_definition text,implementation text)');
 const native=(await target.query<{d:string}>('select pg_get_functiondef($1::regprocedure)d',[`private.commercial_raw_rpc_${suffix}(public.documenti_fiscali)`])).rows[0].d.replace(`FUNCTION private.commercial_raw_rpc_${suffix}(`,'FUNCTION public.documento_fattura_mai_uscita(');
 await target.query("insert into private.commercial_rpc_versions values('documento_fattura_mai_uscita(documenti_fiscali)',$1,'conditional_invoker')",[native]);
 const helper=readFileSync('supabase/migrations/20290803090000_fattura_rpc_implementazioni.sql','utf8');await target.exec(helper.slice(0,helper.indexOf('-- Anche una funzione')));
}
function native(source:string,name:string){const start=source.indexOf('function public.'+name+'(');if(start<0)throw new Error('Missing native dependency '+name);const definition=source.slice(start);const tag=definition.match(/as\s+(\$\w*\$)/i)!;return 'create or replace '+definition.slice(0,definition.indexOf(tag[1],tag.index!+tag[0].length)+tag[1].length)+';';}
async function setup(target:PGlite,suffix='1425278'){
 await target.exec(readFileSync('src/test/fixtures/commercial-rdo-email-routing.sql','utf8'));await target.exec(readFileSync('src/test/fixtures/commercial-emesse-protection-schema.sql','utf8'));
 const base=readFileSync('supabase/migrations/20280904020000_fattura_emessa_immutabile.sql','utf8');await target.exec(native(base.replaceAll('FUNCTION public.','function public.'),'documento_fiscale_e_immutabile'));
 await target.exec(native(readFileSync('supabase/migrations/20290117110000_clienti_da_fatture_emesse.sql','utf8'),'documento_fiscale_campi_modificabili'));
 await target.exec(resolver);await target.exec(snapshot.replaceAll('1425278',suffix));await registry(target,suffix);
}
beforeAll(async()=>{db=new PGlite();await setup(db);},30_000);
beforeEach(async()=>{
 await db.exec('reset role');await db.exec(originals);
 await db.exec(`set "test.user"='${U}';set test.company='${A}';set test.admin='yes';set test.edit='yes';set request.jwt.claims='{}';truncate public.documenti_fiscali,public.documenti_fiscali_storico,public.billing_sync_log,public.email_delivery_log,private.documento_email_richieste,public.commercial_resource_policies;`);
 await db.query('insert into public.companies values($1),($2)on conflict do nothing',[A,B]);await db.query('insert into public.commercial_resource_policies values($1)',[B]);
 await db.query("insert into public.documenti_fiscali(id,company_id,tipo,stato,numero,numero_progressivo,anno,data_emissione,oggetto)values($1,$2,'fattura','emessa','FT-1',1,2026,'2026-12-03','Originale'),($3,$4,'fattura','emessa','FT-2',2,2026,'2026-12-03','Estranea')",[D,A,FOREIGN,B]);await db.exec('set role authenticated');
});
afterAll(async()=>db?.close());
it('UPDATE autenticato riproduce42501 prima e salva la fattura mai inviata dopo',async()=>{
 await expect(update()).rejects.toMatchObject({code:'42501',message:'Authenticated resource-aware reader required'});await apply();expect((await update()).rows).toEqual([{id:D,oggetto:'Modificata'}]);
 await db.exec('reset role');expect((await db.query('select * from public.documenti_fiscali_storico')).rows).toHaveLength(1);
});
it.each(['numero','data_emissione'])('mai uscita conserva immutabile%s',async(field)=>{
 await apply();await expect(update(field==='numero'?"numero='FT-99'":"data_emissione='2026-12-04'")).rejects.toMatchObject({code:'42501'});
});
it.each(['sdi','paid','privateEmail','deliveryEmail','billingEmail','creditNote'])('una prova fiscale%s impedisce modificare il contenuto',async(proof)=>{
 await db.exec('reset role');
 if(proof==='sdi')await db.exec("alter table public.documenti_fiscali disable trigger trg_documenti_fiscali_proteggi_emessi");
 if(proof==='sdi')await db.query("update public.documenti_fiscali set sdi_id_trasmissione='SDI1'where id=$1",[D]);
 if(proof==='paid')await db.query('update public.documenti_fiscali set importo_pagato=1 where id=$1',[D]);
 if(proof==='privateEmail')await db.query("insert into private.documento_email_richieste values($1,$2,'inviato')",[A,D]);
 if(proof==='deliveryEmail')await db.query("insert into public.email_delivery_log values($1,'documento_send',$2,'sent')",[A,JSON.stringify({documento_id:D})]);
 if(proof==='billingEmail')await db.query("insert into public.billing_sync_log values($1,'email','success',$2,null)",[A,D]);
 if(proof==='creditNote')await db.query("insert into public.documenti_fiscali(id,company_id,tipo,stato,documento_correlato_id)values($1,$2,'nota_credito','emessa',$3)",[id(22),A,D]);
 if(proof==='sdi')await db.exec('alter table public.documenti_fiscali enable trigger trg_documenti_fiscali_proteggi_emessi');
 await apply();await expect(update()).rejects.toMatchObject({code:'42501'});
});
it('il personale non può scrivere a mano esiti SDI',async()=>{await apply();await expect(update("sdi_stato='NS'")).rejects.toMatchObject({code:'42501',message:'Lo stato della fattura allo SDI lo aggiorna il sistema, non si scrive a mano.'});});
it('RLS continua a negare azienda estranea e attore senza scrittura',async()=>{
 await apply();expect((await update("oggetto='Vietata'",FOREIGN)).rows).toHaveLength(0);await db.exec("set test.edit='no'");expect((await update()).rows).toHaveLength(0);
 await expect(db.query('select * from private.documento_email_richieste')).rejects.toMatchObject({code:'42501'});
});
it('bozza continua a salvare contenuto senza emettere o cambiare numerazione',async()=>{
 await db.exec('reset role');await db.exec('alter table public.documenti_fiscali disable trigger trg_documenti_fiscali_proteggi_emessi');await db.query("update public.documenti_fiscali set stato='bozza'where id=$1",[D]);await db.exec('alter table public.documenti_fiscali enable trigger trg_documenti_fiscali_proteggi_emessi');await apply();expect((await update()).rows).toHaveLength(1);
 await expect(update("numero='FT-99'")).rejects.toMatchObject({code:'42501'});await expect(update("stato='emessa'")).rejects.toMatchObject({code:'42501'});
});
it('staff non amministratore con UPDATE autorizzato salva anche in azienda configurata',async()=>{
 await db.exec('reset role');await db.query('insert into public.commercial_resource_policies values($1)',[A]);await db.exec("set test.admin='no'");await apply();expect((await update()).rows).toEqual([{id:D,oggetto:'Modificata'}]);
});
it('DELETE di fattura emessa resta vietato',async()=>{await apply();await expect(db.query('delete from public.documenti_fiscali where id=$1',[D])).rejects.toMatchObject({code:'42501'});});
it('riesecuzione non cambia ACL, metadati, prove fiscali o binding del trigger',async()=>{
 const trigger=async()=>(await db.query("select to_jsonb(p)-'prosrc' m from pg_proc p where oid='public.documenti_fiscali_proteggi_emessi()'::regprocedure")).rows;
 const boundaries=async()=>(await db.query("select to_jsonb(p)m from pg_proc p where proname in('documento_fattura_mai_uscita','commercial_raw_rpc_1425278','commercial_rls_rpc_1425278','commercial_guard_rpc_1425278','commercial_rpc_restricted')order by oid")).rows;
 const bindings=async()=>(await db.query("select oid,tgname,tgtype,tgenabled,tgfoid,tgargs,tgqual from pg_trigger where tgfoid='public.documenti_fiscali_proteggi_emessi()'::regprocedure")).rows;
 const before=await trigger(),unchanged=await boundaries(),bound=await bindings();await apply();await apply();expect(await trigger()).toEqual(before);expect(await boundaries()).toEqual(unchanged);expect(await bindings()).toEqual(bound);
 await expect(db.query('select * from private.documento_email_richieste')).rejects.toMatchObject({code:'42501'});
 await expect(db.query('select private.commercial_raw_rpc_1425278(d)from public.documenti_fiscali d where id=$1',[D])).rejects.toMatchObject({code:'42501'});
});
it('una sorgente del trigger sconosciuta fallisce chiusa senza essere sostituita',async()=>{
 await db.exec('reset role');await db.exec(originals.replace("v_correggibile := v_scartata OR v_mai_uscita;","v_correggibile := v_scartata OR v_mai_uscita; -- unexpected"));
 const hashes=async()=>(await db.query("select proname,md5(prosrc)h from pg_proc where proname in('documenti_fiscali_proteggi_emessi','commercial_raw_rpc_1425278')order by oid")).rows;
 const before=await hashes();await expect(db.exec(migration)).rejects.toMatchObject({code:'55000'});await db.exec('rollback');expect(await hashes()).toEqual(before);
});
it('la formula nativa modificata non può essere delegata dalla guardia',async()=>{
 await db.exec('reset role');const bad=originals.replaceAll("and p_doc.stato = 'emessa'","and p_doc.stato = 'emessa' -- unexpected");await db.exec(bad);await expect(db.exec(migration)).rejects.toMatchObject({code:'55000',message:'Regola fiscale nativa non riconosciuta'});await db.exec('rollback');
});
it('scoperta canonica e idempotenza funzionano con OID diversi e corpi del replay storico',async()=>{
 const replay=new PGlite();try{
  await setup(replay,'900001');
  const canonical=readFileSync('supabase/migrations/20290611100000_annulla_fattura_mai_uscita.sql','utf8').replaceAll('FUNCTION public.','function public.');
  await replay.exec(native(canonical,'documenti_fiscali_proteggi_emessi'));
  await replay.exec(readFileSync('supabase/migrations/20290808092000_ddt_immutabilita_collegamenti.sql','utf8'));
  expect((await replay.query<{h:string}>("select md5(prosrc)h from pg_proc where oid='public.documenti_fiscali_proteggi_emessi()'::regprocedure")).rows[0].h).toBe('f70cb84313c6f9804b752a69884f55e9');
  await apply(replay);await apply(replay);
  expect((await replay.query<{s:string}>("select prosrc s from pg_proc where oid='public.documenti_fiscali_proteggi_emessi()'::regprocedure")).rows[0].s).toContain('private.commercial_raw_rpc_900001(OLD)');
 }finally{await replay.close();}
},30_000);
it('un predicato nativo diretto del replay resta immutato e protetto senza costruire wrapper',async()=>{
 const replay=new PGlite();try{
  await setup(replay);
  await replay.exec("delete from private.commercial_rpc_versions where signature like '%documento_fattura_mai_uscita%'");
  const canonical=readFileSync('supabase/migrations/20290611100000_annulla_fattura_mai_uscita.sql','utf8');await replay.exec(native(canonical,'documento_fattura_mai_uscita'));
  await replay.exec('revoke all on function public.documento_fattura_mai_uscita(public.documenti_fiscali)from public,anon,authenticated');
  const before=(await replay.query("select to_jsonb(p)m from pg_proc p where oid in('public.documento_fattura_mai_uscita(public.documenti_fiscali)'::regprocedure,'public.documenti_fiscali_proteggi_emessi()'::regprocedure)order by oid")).rows;
  await apply(replay);await apply(replay);expect((await replay.query("select to_jsonb(p)m from pg_proc p where oid in('public.documento_fattura_mai_uscita(public.documenti_fiscali)'::regprocedure,'public.documenti_fiscali_proteggi_emessi()'::regprocedure)order by oid")).rows).toEqual(before);
  await replay.exec(`reset role;set "test.user"='${U}';set test.company='${A}';set test.admin='no';set test.edit='yes';`);
  await replay.query('insert into public.companies values($1),($2)',[A,B]);await replay.query('insert into public.commercial_resource_policies values($1)',[B]);
  await replay.query("insert into public.documenti_fiscali(id,company_id,tipo,stato,numero,oggetto)values($1,$2,'fattura','emessa','FT-1','Originale')",[D,A]);await replay.exec('set role authenticated');
  expect((await replay.query('update public.documenti_fiscali set oggetto=$1 where id=$2 returning id',['Modificata',D])).rows).toHaveLength(1);
  await replay.exec('reset role');await replay.query("insert into private.documento_email_richieste values($1,$2,'inviato')",[A,D]);await replay.exec('set role authenticated');
  await expect(replay.query('update public.documenti_fiscali set oggetto=$1 where id=$2',['Vietata',D])).rejects.toMatchObject({code:'42501'});
 }finally{await replay.close();}
},30_000);
