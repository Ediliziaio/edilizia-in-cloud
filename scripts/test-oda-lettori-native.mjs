import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {startQaCluster} from './test-ciclo-passivo-pg-driver.mjs';
const cluster=startQaCluster(),db=cluster.connect();let checks=0;
try{
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema private;
 create table public.fatture_ricevute(id uuid);create table public.company_governance_settings(company_id uuid);
 create table public.orders(id uuid primary key,company_id uuid);
 create table public.purchase_orders(id uuid primary key,status text);
 create table public.order_items(id uuid primary key,order_id uuid,purchase_price numeric,prezzo_fonte text,prezzo_prima_ordine jsonb,prezzo_da_definire boolean default false,prezzo_aggiornato_il timestamptz,origine_materiale text,gruppo_id uuid);
 create table public.purchase_order_items(id uuid primary key,company_id uuid,purchase_order_id uuid,order_item_id uuid,unit_price numeric,discount_percent numeric default 0,quantity numeric,line_total numeric,price_pending boolean default false,riordino_motivo text,rfq_item_id uuid,discount_fixed numeric default 0,global_discount_amount numeric default 0);
 insert into orders values('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002');
 insert into purchase_orders values('00000000-0000-4000-8000-000000000003','bozza');
 insert into order_items(id,order_id,purchase_price,origine_materiale)values('00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000001',100,'fornitore');`);
 await db.exec(readFileSync('src/test/fixtures/oda-economia/lettori-originali.sql','utf8'));
 await db.exec(`revoke all on function public.materiali_prezzo_da_ordine() from public;grant execute on function public.materiali_prezzo_da_ordine() to service_role;
 revoke all on function private.pagamento_fornitore_controllo(uuid) from public;`);
 const migration=readFileSync('supabase/migrations/20290811140000_oda_lettori_costi_netti.sql','utf8');
 await db.exec(migration);await db.exec(migration);checks++;
 await db.exec(`insert into purchase_order_items(id,company_id,purchase_order_id,order_item_id,unit_price,quantity,line_total)values('00000000-0000-4000-8000-000000000005','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000004',100,2,160);`);
 const price=async()=>Number((await db.exec('select purchase_price from order_items')).rows[0].purchase_price);
 assert.equal(await price(),80);checks++;
 await db.exec('update purchase_order_items set global_discount_amount=160,line_total=0');assert.equal(await price(),0);checks++;
 await db.exec('update purchase_order_items set price_pending=true,unit_price=100,global_discount_amount=20,line_total=80');assert.equal(await price(),0);checks++;
 await db.exec('update purchase_order_items set price_pending=false,global_discount_amount=0,line_total=0');assert.equal(await price(),0);checks++;
 await db.exec("update order_items set prezzo_fonte='fattura',purchase_price=72;update purchase_order_items set global_discount_amount=0,line_total=200");assert.equal(await price(),72);checks++;
 await db.exec("update order_items set prezzo_fonte='ordine';update purchase_order_items set price_pending=true,unit_price=0,line_total=0");assert.equal(await price(),72);checks++;
 const native=(await db.exec("select prosrc from pg_proc where oid='private.pagamento_fornitore_controllo(uuid)'::regprocedure")).rows[0].prosrc;
 assert.ok(native.includes('coalesce(i.line_total/nullif(i.quantity,0),i.unit_price*(1-coalesce(i.discount_percent,0)/100))'));checks++;
 // Replay puntuale delle definizioni e delle patch storiche reali, non un
 // normalizzatore di spazi: l'unica differenza ammessa è quel commento noto.
 const original=readFileSync('src/test/fixtures/oda-economia/lettori-originali.sql','utf8');
 const storicoMateriali=readFileSync('supabase/migrations/20290103100000_offerta_ordine_su_misura.sql','utf8');
 const startMateriali=storicoMateriali.indexOf('create or replace function public.materiali_prezzo_da_ordine()');
 await db.exec(storicoMateriali.slice(startMateriali,storicoMateriali.indexOf('$function$;',startMateriali)+'$function$;'.length));
 const preparazione=readFileSync('supabase/migrations/20290420110000_preparazione_forniture_atomica.sql','utf8');
 const startPreparazione=preparazione.indexOf('do $patch$',preparazione.indexOf("-- Un prezzo confermato dall'ODA"));
 await db.exec(preparazione.slice(startPreparazione,preparazione.indexOf('end $patch$;',startPreparazione)+'end $patch$;'.length));
 const precedenza=readFileSync('supabase/migrations/20290421100000_documenti_prezzi_materiali_preparati.sql','utf8');
 const startPrecedenza=precedenza.indexOf(" if to_regprocedure('public.materiali_prezzo_da_ordine()') is not null then");
 await db.exec('do $history$ declare d text;ancora text;begin'+precedenza.slice(startPrecedenza,precedenza.indexOf('end $patch$;',startPrecedenza))+'end $history$;');
 const materialeStorico=(await db.exec("select prosrc,md5(prosrc)hash from pg_proc where oid='public.materiali_prezzo_da_ordine()'::regprocedure")).rows[0];
 const materialeLive=original.split('AS $function$')[1].split('$function$;')[0];
 assert.equal(materialeStorico.prosrc.replace('  -- Un riordino non cambia il costo: lo stesso pezzo, rifatto.\n',''),materialeLive);
 assert.equal(materialeStorico.hash,'04d85d41e825b544d5a254dd53a82821');checks++;
 const storicoControllo=readFileSync('supabase/migrations/20290504113000_eccezioni_e_verifica_pagamenti.sql','utf8');
 const startControllo=storicoControllo.indexOf('create or replace function private.pagamento_fornitore_controllo(');
 await db.exec(storicoControllo.slice(startControllo,storicoControllo.indexOf('$$;',startControllo)+3));
 for(const name of ['20290504114300_verifica_consegne_su_piu_fatture.sql','20290504114600_riferimenti_ddt_condivisi_pagamenti.sql']){
  const sql=readFileSync('supabase/migrations/'+name,'utf8'),start=sql.indexOf('do $patch$');await db.exec(sql.slice(start,sql.indexOf('$patch$;',start)+8));
  if(name.startsWith('20290504114300')){
   await db.exec('create table private.operazioni_eccezioni(id uuid);create table private.pagamenti_verifiche_fornitori(id uuid);create table private.distinte_pagamenti_fornitori(id uuid);create table private.distinte_pagamenti_righe(id uuid)');
   const backup=sql.indexOf('do $backup$');await db.exec(sql.slice(backup,sql.indexOf('$backup$;',backup)+9));
  }
 }
 const controlloStorico=(await db.exec("select prosrc,md5(prosrc)hash from pg_proc where oid='private.pagamento_fornitore_controllo(uuid)'::regprocedure")).rows[0];
 const controlloLive=original.split('AS $function$')[2].split('$function$;')[0];
 console.log(JSON.stringify({historyMaterialiHash:materialeStorico.hash,historyControlloHash:controlloStorico.hash,controlloIdentico:controlloStorico.prosrc===controlloLive}));
 if(controlloStorico.prosrc!==controlloLive)throw new Error('Review historical controllo diff before adding hash');
 checks++;
 await db.exec(migration);await db.exec(migration);checks++;
 await db.exec("create or replace function public.materiali_prezzo_da_ordine() returns trigger language plpgsql as $$begin return null;end$$;");
 await assert.rejects(db.exec(migration),/EIC_ODA_READER_GUARD signature=public[.]materiali_prezzo_da_ordine/);checks++;
 console.log(JSON.stringify({pass:true,checks,productionAccess:false}));
}finally{await db.close();cluster.stop();}
