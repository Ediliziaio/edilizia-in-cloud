import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ids, setup, save, row, header, identity } from '../fixtures/computo-importazione-fixture.mjs';
import { salvaRettificheFabbisogno, leggiRettificheFabbisogno } from '@/lib/distinta/salvaRettificheFabbisogno';
let db: PGlite;
beforeAll(async()=>{db=new PGlite();await db.waitReady;await setup(db);},60000);
afterAll(async()=>{await db?.close();});
beforeEach(async()=>{await db.exec(`reset role;truncate public.computo_uploads cascade;
 select set_config('qa.readonly','',false),set_config('qa.blocked','',false),set_config('qa.external','',false),set_config('qa.can_edit','true',false);`);await identity(db);});
const counts=async()=> (await db.query<{uploads:number;voci:number;misure:number}>(`select(select count(*)::int from public.computo_uploads) uploads,
 (select count(*)::int from public.computo_voci_estratte)voci,(select count(*)::int from public.computo_voci_misure)misure`)).rows[0];
describe('importazione commessa atomica — SQL reale con auth sintetico',()=>{
 it('importa 72 voci e misure e ripete la richiesta senza duplicati', async()=>{
  const rows=Array.from({length:72},(_,ordine)=>row({ordine,numero_ordine:String(ordine+1)}));
  const testata=header({totale_dichiarato:14400,provenienze:rows.map((_,ordine)=>({ordine,documento_ref:'computo.xlsx',posizione_ref:String(ordine+1)}))});
  expect(await save(db,{rows,testata})).toMatchObject({righe:72,misure:72,riusato:false});
  expect(await save(db,{rows,testata})).toMatchObject({righe:72,misure:72,riusato:true});
  expect(await counts()).toEqual({uploads:1,voci:72,misure:72});
 });
 it('rettifiche a zero persistono nel computo contrattuale senza modificare righe fiscali o scavalcare il blocco',async()=>{
  await save(db);await db.exec("reset role;update public.computo_uploads set stato='contrattuale';set role authenticated;");
  const ambito={companyId:ids.company,orderId:ids.order,computoId:ids.request,userId:ids.user};
  const archivio={
   leggi:async()=>{const r=(await db.query<{raw_extracted_json:unknown;updated_at:string}>('select raw_extracted_json,updated_at from public.computo_uploads where id=$1 and company_id=$2 and order_id=$3',[ids.request,ids.company,ids.order])).rows[0];return{raw:r.raw_extracted_json,updated_at:r.updated_at};},
   scrivi:async(raw:Record<string,unknown>,updatedAt:string|null)=>(await db.query('update public.computo_uploads set raw_extracted_json=$1::jsonb where id=$2 and company_id=$3 and order_id=$4 and updated_at=$5::timestamptz returning id',[JSON.stringify(raw),ids.request,ids.company,ids.order,updatedAt])).rows.length===1,
  };
  const correzioni={materiale:{chiave:'materiale',impronta_origini:'calcolo-sintetico',fornitura:'committente' as const,motivazione:'Materiale fornito dal cliente',utente:ids.user,data:'2026-12-01T10:00:00Z'}};
  await salvaRettificheFabbisogno(archivio,ambito,0,correzioni);
  expect(leggiRettificheFabbisogno((await archivio.leggi()).raw,ambito)?.correzioni.materiale.fornitura).toBe('committente');
  expect(await counts()).toEqual({uploads:1,voci:1,misure:1});
  expect(await save(db)).toMatchObject({riusato:true});
  await expect(db.exec('update public.computo_voci_estratte set quantita=99')).rejects.toThrow(/contrattuale/);
 });
 it('salva header, voci, misure e provenienza e riapplica la DDL senza toccare dati',async()=>{
  expect(await save(db)).toMatchObject({id:ids.request,riusato:false,righe:1,misure:1});
  expect(await counts()).toEqual({uploads:1,voci:1,misure:1});
  const r=(await db.query<{extraction_status:string;raw_extracted_json:Record<string,unknown>}>('select extraction_status,raw_extracted_json from public.computo_uploads')).rows[0];
  expect(r.extraction_status).toBe('completed');expect(r.raw_extracted_json).toMatchObject({_importazione_commessa_v1:{provenienze:header().provenienze}});
  await db.exec('reset role');await db.exec(readFileSync('docs/sql-proposte/computo-importazione-atomica.sql','utf8'));await identity(db);
  expect(await counts()).toEqual({uploads:1,voci:1,misure:1});
 });
 it('stesso UUID e payload è replay; altro UUID stessa fonte riusa senza append',async()=>{
  await save(db);expect(await save(db)).toMatchObject({id:ids.request,riusato:true});
  const other='d3000000-0000-4000-a000-000000000008';expect(await save(db,{request:other})).toMatchObject({id:ids.request,riusato:true});
  expect(await save(db,{request:other})).toMatchObject({id:ids.request,riusato:true});expect(await counts()).toEqual({uploads:1,voci:1,misure:1});
 });
 it('UUID riutilizzata con righe, intento o autore diversi è rifiutata',async()=>{
  await save(db);await expect(save(db,{rows:[row({quantita:11})]})).rejects.toThrow(/Richiesta gia utilizzata/);
  await identity(db,ids.user2);await expect(save(db)).rejects.toThrow(/Richiesta gia utilizzata/);
 });
 it('non riusa un documento modificato dopo il salvataggio',async()=>{
  await save(db);await db.exec("update public.computo_voci_estratte set quantita=99");await expect(save(db)).rejects.toThrow(/cambiato/);
 });
 it('misura non finita o ordine incoerente non lascia header né figli',async()=>{
  const r=row();r.misure[0].quantita='NaN';await expect(save(db,{rows:[r]})).rejects.toThrow(/non valido/);
  await expect(save(db,{rows:[row({ordine:1})]})).rejects.toThrow(/non valido/);expect(await counts()).toEqual({uploads:0,voci:0,misure:0});
 });
 it('un guasto reale sull’inserimento misure annulla anche header e voci',async()=>{
  await db.exec(`reset role;alter table public.computo_voci_misure add constraint qa_guasto check(descrizione is distinct from 'GUASTO');set role authenticated;`);
  const r=row();r.misure[0].descrizione='GUASTO';await expect(save(db,{rows:[r]})).rejects.toThrow(/qa_guasto/);
  expect(await counts()).toEqual({uploads:0,voci:0,misure:0});await db.exec('reset role;alter table public.computo_voci_misure drop constraint qa_guasto;set role authenticated;');
 });
 it('non importa in un’altra azienda, senza permesso o in sola lettura',async()=>{
  await expect(save(db,{company:ids.other,order:ids.otherOrder})).rejects.toThrow(/permesso/);
  await db.exec("select set_config('qa.can_edit','false',false)");await expect(save(db)).rejects.toThrow(/permesso/);
  await db.exec("select set_config('qa.can_edit','true',false),set_config('qa.readonly','true',false)");await expect(save(db)).rejects.toThrow(/permesso/);
  expect(await counts()).toEqual({uploads:0,voci:0,misure:0});
 });
 it('rifiuta path esterni e fonti planimetriche non appartenenti alla commessa',async()=>{
  await expect(save(db,{testata:header({storage_path:`${ids.other}/file.pdf`})})).rejects.toThrow(/azienda/);
  const r=row();Object.assign(r.misure[0],{planimetria_id:'d3000000-0000-4000-a000-000000000099'});
  await expect(save(db,{rows:[r]})).rejects.toThrow(/Planimetria/);
 });
 it('archivia solo nella stessa transazione e con la versione attesa',async()=>{
  await save(db);await db.exec("update public.computo_uploads set stato='verificato'");
  const version=(await db.query<{updated_at:string}>('select updated_at from public.computo_uploads')).rows[0].updated_at;
  const request='d3000000-0000-4000-a000-000000000009';
  await expect(save(db,{request,rows:[row({quantita:12})],old:ids.request,version:'2000-01-01T00:00:00Z'})).rejects.toThrow(/cambiato/);
  expect(await counts()).toEqual({uploads:1,voci:1,misure:1});
  expect(await save(db,{request,rows:[row({quantita:12})],old:ids.request,version})).toMatchObject({id:request,riusato:false});
  expect((await db.query<{stato:string}>('select stato from public.computo_uploads where id=$1',[ids.request])).rows[0].stato).toBe('archiviato');
 });
 it('contrattuale protetto: importazione e archiviazione falliscono insieme senza sblocco',async()=>{
  await save(db);await db.exec("reset role;update public.computo_uploads set stato='contrattuale';set role authenticated;");
  const version=(await db.query<{updated_at:string}>('select updated_at from public.computo_uploads')).rows[0].updated_at;
  await expect(save(db,{request:'d3000000-0000-4000-a000-000000000010',rows:[row({quantita:12})],old:ids.request,version})).rejects.toThrow(/contrattuale/);
  expect(await counts()).toEqual({uploads:1,voci:1,misure:1});
 });
 it('nessuna funzione elevata né accesso anon',async()=>{
  const r=await db.query<{prosecdef:boolean;anon:boolean;auth:boolean}>(`select prosecdef,has_function_privilege('anon',oid,'execute') anon,
  has_function_privilege('authenticated',oid,'execute') auth from pg_proc where proname in('computo_importa_commessa_atomico','computo_importazione_istantanea')`);
  expect(r.rows).toHaveLength(2);for(const item of r.rows)expect(item).toEqual({prosecdef:false,anon:false,auth:true});
 });
 it('misure negative documentate sono conservate, mentre tutti i valori non finiti sono rifiutati',async()=>{
  const r=row();r.misure[0].lunghezza=-5;r.misure[0].quantita=-10;
  await save(db,{rows:[r]});
  expect((await db.query<{quantita:string}>('select quantita from public.computo_voci_misure')).rows[0].quantita).toBe('-10.0000');
  for(const key of ['parti_uguali','lunghezza','larghezza','altezza_peso','quantita']) {
   const bad=row();Object.assign(bad.misure[0],{[key]:'Infinity'});
   await expect(save(db,{rows:[bad],request:'d3000000-0000-4000-a000-000000000022'})).rejects.toThrow(/non valido/);
  }
 });
 it('metadata oltre1MiB vengono rifiutati prima di scrivere',async()=>{
  await expect(save(db,{testata:header({titolo:'x'.repeat(1048576)})})).rejects.toThrow(/limiti/);
  expect(await counts()).toEqual({uploads:0,voci:0,misure:0});
 });
 it('campi arbitrari del client non possono impostare il tenant o gli id dei figli',async()=>{
  await save(db,{rows:[row({company_id:ids.other,id:ids.otherOrder})]});
  const r=(await db.query<{id:string;company_id:string}>('select id,company_id from public.computo_voci_estratte')).rows[0];
  expect(r.id).not.toBe(ids.otherOrder);expect(r.company_id).toBe(ids.company);
 });
 it('rollback dopo uso rifiutato, prima uso e reapply sono innocui',async()=>{
  await save(db);await db.exec('reset role');
  await expect(db.exec(readFileSync('docs/sql-proposte/computo-importazione-atomica.rollback.sql','utf8'))).rejects.toThrow(/gia utilizzata/);
  await db.exec('rollback');await identity(db);expect(await counts()).toEqual({uploads:1,voci:1,misure:1});
  await db.exec('reset role;truncate public.computo_uploads cascade');
  await db.exec(readFileSync('docs/sql-proposte/computo-importazione-atomica.rollback.sql','utf8'));
  await db.exec(readFileSync('docs/sql-proposte/computo-importazione-atomica.rollback.sql','utf8'));
  await db.exec(readFileSync('docs/sql-proposte/computo-importazione-atomica.sql','utf8'));await identity(db);
  expect(await save(db)).toMatchObject({riusato:false});
 });
 it('un override sconosciuto impedisce il reapply senza essere sovrascritto',async()=>{
  await db.exec('reset role');
  const saved=(await db.query<{ddl:string}>("select pg_get_functiondef('private.computo_importazione_istantanea(uuid,uuid)'::regprocedure) ddl")).rows[0].ddl;
  await db.exec(`create or replace function private.computo_importazione_istantanea(p_upload uuid,p_company uuid) returns jsonb language sql stable security invoker set search_path='' as $$select '[]'::jsonb$$`);
  await expect(db.exec(readFileSync('docs/sql-proposte/computo-importazione-atomica.sql','utf8'))).rejects.toThrow(/non corrispondenti/);
  await db.exec('rollback');
  expect((await db.query<{hash:string}>("select md5(prosrc) hash from pg_proc where oid='private.computo_importazione_istantanea(uuid,uuid)'::regprocedure")).rows[0].hash).not.toBe('7941ec8469c9c54815799e425fd8daca');
  await db.exec(saved);await identity(db);
 });

 it('aggiorna la ricevuta legacy solo dopo snapshot completo e metadati concordi',async()=>{
  await save(db);await db.exec(`update public.computo_uploads set raw_extracted_json=(raw_extracted_json-'_importazione_commessa_v1')||'{"impronta":"legacy"}'::jsonb`);
  const request='d3000000-0000-4000-a000-000000000033';
  expect(await save(db,{request,testata:header({impronta_legacy:'legacy'})})).toMatchObject({id:ids.request,riusato:true});
  expect(await save(db,{request,testata:header({impronta_legacy:'legacy'})})).toMatchObject({id:ids.request,riusato:true});
  expect(await counts()).toEqual({uploads:1,voci:1,misure:1});
 });
 it('FNV legacy uguale con figli incompleti o metadati discordi non duplica silenziosamente',async()=>{
  await save(db);await db.exec(`update public.computo_uploads set raw_extracted_json=(raw_extracted_json-'_importazione_commessa_v1')||'{"impronta":"legacy"}'::jsonb`);
  const request='d3000000-0000-4000-a000-000000000033';
  await expect(save(db,{request,testata:header({impronta_legacy:'legacy',totale_dichiarato:999})})).rejects.toThrow(/metadati/);
  await db.exec('delete from public.computo_voci_misure');
  await expect(save(db,{request,testata:header({impronta_legacy:'legacy'})})).rejects.toThrow(/incompleto/);
  expect(await counts()).toEqual({uploads:1,voci:1,misure:0});
 });
 it('due candidati storici con la stessa FNV richiedono revisione invece di scegliere il primo',async()=>{
  await save(db);await save(db,{request:'d3000000-0000-4000-a000-000000000034',rows:[row({quantita:11})]});
  await db.exec(`update public.computo_voci_estratte set quantita=10;
   update public.computo_uploads set raw_extracted_json=(raw_extracted_json-'_importazione_commessa_v1')||'{"impronta":"legacy"}'::jsonb`);
  await expect(save(db,{request:'d3000000-0000-4000-a000-000000000033',testata:header({impronta_legacy:'legacy'})})).rejects.toThrow(/Piu computi/);
  expect(await counts()).toEqual({uploads:2,voci:2,misure:2});
 });

 it('stesse voci ma originali con byte diversi richiedono revisione esplicita e CAS',async()=>{
  const file={nome:'computo.xlsx',formato:'Excel',via:'browser',dimensione:100,percorso:null as string | null,sha256:'a'.repeat(64)};
  await save(db,{testata:header({file:[file]})});
  const seconda=header({file:[{...file,sha256:'b'.repeat(64)}]});
  const request='d3000000-0000-4000-a000-000000000044';
  await expect(save(db,{request,testata:seconda})).rejects.toThrow(/originale diverso/);
  expect(await counts()).toEqual({uploads:1,voci:1,misure:1});
  const version=(await db.query<{updated_at:string}>('select updated_at from public.computo_uploads')).rows[0].updated_at;
  expect(await save(db,{request,testata:seconda,old:ids.request,version})).toMatchObject({id:request,riusato:false});
  const raw=(await db.query<{raw_extracted_json:unknown}>('select raw_extracted_json from public.computo_uploads where id=$1',[request])).rows[0].raw_extracted_json;
  expect(raw).toMatchObject({_importazione_commessa_v1:{revisione_di:ids.request,originali:[{sha256:'b'.repeat(64)}]}});
 });
 it('originale legacy senza SHA non viene dichiarato uguale: revisione esplicita',async()=>{
  const file={nome:'computo.xlsx',formato:'Excel',via:'browser',dimensione:100,percorso:null as string | null,sha256:'a'.repeat(64)};
  await save(db,{testata:header({file:[file]})});
  await db.exec(`update public.computo_uploads set raw_extracted_json=jsonb_set((raw_extracted_json-'_importazione_commessa_v1')||'{"impronta":"legacy"}'::jsonb,'{file,0}',(raw_extracted_json->'file'->0)-'sha256')`);
  await expect(save(db,{request:'d3000000-0000-4000-a000-000000000045',testata:header({file:[file],impronta_legacy:'legacy'})})).rejects.toThrow(/preesistente senza impronta/);
  expect(await counts()).toEqual({uploads:1,voci:1,misure:1});
  const version=(await db.query<{updated_at:string}>('select updated_at from public.computo_uploads')).rows[0].updated_at;
  expect(await save(db,{request:'d3000000-0000-4000-a000-000000000045',testata:header({file:[file],impronta_legacy:'legacy'}),old:ids.request,version})).toMatchObject({riusato:false});
 });

});
