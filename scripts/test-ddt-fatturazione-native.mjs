/** Synthetic local PostgreSQL acceptance: exact migration/RLS/row locks.
 * Auth/permission providers and the existing document constructor are fixtures;
 * no connection to an application database and no SDI/customer transmission. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {startQaCluster} from './test-ciclo-passivo-pg-driver.mjs';
const migration='20290808090000_ddt_fatturazione_cumulativa.sql';
const cluster=startQaCluster(process.env.EIC_QA_CLUSTER_ROOT||process.cwd()),a=cluster.connect(),b=cluster.connect();let checks=0;
const company=randomUUID(),other=randomUUID(),user=randomUUID(),customer=randomUUID();
const baseRow={id:'source',numero_linea:1,descrizione:'Materiale sintetico',quantita:12.5,unita_misura:'m²',prezzo_unitario:8.1,aliquota_iva:'22',imponibile:0,imposta:0,totale_riga:0};
async function identity(db,{companyId=company,edit=true,blocked=false}={}){await db.exec('reset role');await db.query("select set_config('qa.company',$1,false),set_config('qa.edit',$2,false),set_config('qa.blocked',$3,false),set_config('qa.uid',$4,false)",[companyId,String(edit),String(blocked),user]);await db.exec('set role authenticated');}
async function ddt(db,patch={}){const data={id:randomUUID(),company_id:company,tipo:'ddt',stato:'emessa',numero:'QA-'+randomUUID().slice(0,8),data_emissione:'2026-12-01',anagrafica_id:customer,cliente_snapshot:{ragione_sociale:'CLIENTE SINTETICO QA',partita_iva:'00000000000'},ddt_causale_trasporto:'Vendita',righe:[baseRow],...patch};await db.query('insert into public.documenti_fiscali select (jsonb_populate_record(null::public.documenti_fiscali,$1)).*',[data]);return data.id;}
async function copy(db,ids,opzioni={}){return(await db.query('select public.documento_fattura_da_ddt_multipli($1,$2,$3)r',[company,ids,opzioni])).rows[0].r;}
const doc=async id=>(await a.query('select to_jsonb(d)r from public.documenti_fiscali d where id=$1',[id])).rows[0].r;
async function rejects(fn,pattern){await assert.rejects(fn,pattern);checks++;}
try{
 const types=readFileSync('src/integrations/supabase/types.ts','utf8'),start=types.indexOf('      documenti_fiscali: {\n        Row: {');
 assert.ok(start>0);const block=types.slice(start,types.indexOf('        Insert:',start));
 const cols=[...block.matchAll(/^ {10}(\w+): (.+)$/gm)].map(([,name,ts])=>{
  const type=ts.includes('Json')?'jsonb':ts.includes('number')?'numeric':ts.includes('boolean')?'boolean':name==='id'||name.endsWith('_id')||name.endsWith('_by')?'uuid':name==='data_emissione'?'date':name.endsWith('_at')?'timestamptz':'text';
  return `"${name}" ${type}${name==='id'?' primary key default gen_random_uuid()':''}`;
 }).join(',');
 await a.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create schema private;
 create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('qa.uid',true),'')::uuid$$;
 create function public.user_can_access_company(uuid)returns boolean language sql stable as $$select $1::text=current_setting('qa.company',true)$$;
 create function public.puo_gestire_documento_fiscale(uuid,text)returns boolean language sql stable as $$select public.user_can_access_company($1)and current_setting('qa.edit',true)='true'$$;
 create function public.utente_sola_lettura(uuid)returns boolean language sql stable as $$select current_setting('qa.edit',true)<>'true'$$;
 create function public.utente_bloccato()returns boolean language sql stable as $$select current_setting('qa.blocked',true)='true'$$;
 create function public.utente_e_cliente_esterno()returns boolean language sql stable as $$select false$$;
 create table public.documenti_fiscali(${cols});
 create table public.orders_visibili(id uuid primary key,company_id uuid);
 create table public.fattura_ordine(id uuid primary key default gen_random_uuid(),company_id uuid,fattura_id uuid,ordine_id uuid,importo_associato numeric);
 alter table public.documenti_fiscali enable row level security;
 create policy company_read on public.documenti_fiscali for select to authenticated using(public.user_can_access_company(company_id));
 create policy company_insert on public.documenti_fiscali for insert to authenticated with check(public.puo_gestire_documento_fiscale(company_id,tipo));
 create policy company_update on public.documenti_fiscali for update to authenticated using(public.puo_gestire_documento_fiscale(company_id,tipo))with check(public.puo_gestire_documento_fiscale(company_id,tipo));
 grant usage on schema public,auth to authenticated;grant select,insert,update on public.documenti_fiscali,public.orders_visibili,public.fattura_ordine to authenticated;
 create function public.documento_crea(p_company_id uuid,p_dati jsonb)returns jsonb language plpgsql security invoker set search_path='' as $$
 declare d public.documenti_fiscali%rowtype;begin
  d:=jsonb_populate_record(null::public.documenti_fiscali,p_dati||jsonb_build_object('id',gen_random_uuid(),'company_id',p_company_id,'stato','bozza','numero','Bozza QA','data_emissione',current_date));
  insert into public.documenti_fiscali select d.*;return jsonb_build_object('id',d.id);end$$;
 `);
 await a.exec(readFileSync('supabase/migrations/'+migration,'utf8'));
 // Real emitted-document guard + an authenticated-only invoice dispatcher.
 // Before the fix a DDT metadata update enters that invoice RPC as the definer.
 await a.exec(`create function auth.role()returns text language sql as $$select 'authenticated'::text$$;
 create function public.documento_fiscale_e_immutabile(text,text)returns boolean language sql immutable as $$select $1='ddt'and $2<>'bozza'$$;
 create function public.documento_fiscale_campi_modificabili()returns text[]language sql as $$select array['ddt_fattura_id','ddt_fatturato','updated_at','stato','deleted_at']$$;
 create function public.documento_fattura_mai_uscita(public.documenti_fiscali)returns boolean language plpgsql security invoker as $$begin raise exception 'Authenticated resource-aware reader required' using errcode='42501';end$$;
 create table public.documenti_fiscali_storico(documento_id uuid,company_id uuid,operazione text,esito text,stato_prima text,stato_dopo text,campi text[],differenze jsonb);
 `);
 const guardSource=readFileSync('supabase/migrations/20290611100000_annulla_fattura_mai_uscita.sql','utf8');
 const guardStart=guardSource.indexOf('CREATE OR REPLACE FUNCTION public.documenti_fiscali_proteggi_emessi()');
 const guardEnd=guardSource.indexOf('$function$;',guardStart)+'$function$;'.length;
 assert.ok(guardStart>0&&guardEnd>guardStart);await a.exec(guardSource.slice(guardStart,guardEnd));
 await a.exec('create trigger trg_documenti_fiscali_proteggi_emessi before update on public.documenti_fiscali for each row execute function public.documenti_fiscali_proteggi_emessi()');
 await identity(a);await identity(b);
 const beforePatch=await ddt(a);await rejects(()=>copy(a,[beforePatch]),/Authenticated resource-aware/);
 await a.exec('reset role');await a.exec(readFileSync('supabase/migrations/20290808092000_ddt_immutabilita_collegamenti.sql','utf8'));await identity(a);
 assert.ok((await copy(a,[beforePatch])).id);checks++;
 // The fixture uses the emission engine's transaction marker for state-transition assertions.
 await a.query("select set_config('fatturazione.emissione','on',false)");

 const one=await ddt(a),two=await ddt(a,{data_emissione:'2026-12-09',ddt_indirizzo_consegna:{comune:'Altro cantiere'}});
 const snapshot=await doc(one),res=await copy(a,[one,two]),f=await doc(res.id);
 assert.equal(f.tipo,'fattura_riepilogativa');assert.equal(f.stato,'bozza');assert.equal(f.righe.length,2);assert.deepEqual(new Set(f.righe.map(r=>r.origine_ddt_id)),new Set([one,two]));assert.equal(f.riferimenti_ddt.length,2);assert.equal(f.imponibile_totale,202.5);assert.equal(f.iva_totale,44.55);assert.equal(f.totale_documento,247.05);assert.equal(f.metodo_pagamento_codice,null);checks++;
 assert.deepEqual((await doc(one)).righe,snapshot.righe);assert.equal((await doc(one)).ddt_fatturato,null);checks++;
 assert.equal((await copy(a,[two,one])).id,res.id);assert.equal((await copy(a,[one])).riutilizzata,true);checks++;
 const three=await ddt(a);await rejects(()=>copy(a,[one,three]),/parte dei DDT/);
 const foreignCustomer=await ddt(a,{anagrafica_id:randomUUID(),cliente_snapshot:{ragione_sociale:'ALTRO CLIENTE',partita_iva:'11111111111'}});
 await rejects(()=>copy(a,[three,foreignCustomer]),/clienti o intestatari/);
 const otherMonth=await ddt(a,{data_emissione:'2026-11-02'});await rejects(()=>copy(a,[three,otherMonth]),/stesso mese/);
 for(const patch of [{stato:'bozza'},{stato:'annullata'},{deleted_at:new Date().toISOString()},{ddt_causale_trasporto:'reso'},{ddt_causale_trasporto:'trasferimento_cantiere'},{righe:[]},{ddt_fatturato:true}]){const id=await ddt(a,patch);await rejects(()=>copy(a,[id]),/Emetti|disponibile|causale|righe|fatturato/);}
 await rejects(()=>copy(a,[three,three]),/distinti/);await rejects(()=>copy(a,[]),/distinti/);
 await a.exec('reset role');const hidden=await ddt(a,{company_id:other});await identity(a);
 await rejects(()=>copy(a,[hidden]),/non è visibile|altra azienda/);
 await identity(b,{edit:false});await rejects(()=>copy(b,[three]),/permesso/);
 await identity(b,{blocked:true});await rejects(()=>copy(b,[three]),/permesso/);await identity(b);
 // Two independent sessions actually wait on the same row lock; commit replays the same invoice.
 const race=await ddt(a);await a.exec('begin');const first=await copy(a,[race]);let done=false;
 const second=copy(b,[race]).then(x=>{done=true;return x;});let waiting=false;
 for(let i=0;i<100;i++){if((await a.query("select exists(select 1 from pg_locks where not granted and locktype in ('transactionid','tuple'))w")).rows[0].w){waiting=true;break;}await new Promise(r=>setTimeout(r,10));}
 assert.equal(waiting,true);assert.equal(done,false);checks++;await a.exec('commit');assert.equal((await second).id,first.id);checks++;
 // Unknown price survives as pending; explicit zero stays confirmed; mixed rates round at VAT group level.
 const pending=await ddt(a,{righe:[{...baseRow,prezzo_unitario:null,prezzo_da_definire:true},{...baseRow,id:'zero',quantita:1,prezzo_unitario:0},{...baseRow,id:'tiny1',quantita:1,prezzo_unitario:0.03},{...baseRow,id:'tiny2',quantita:1,prezzo_unitario:0.03},{...baseRow,id:'low',quantita:1,prezzo_unitario:10,aliquota_iva:'10'},{...baseRow,id:'exempt',quantita:1,prezzo_unitario:4,aliquota_iva:'0',natura_iva:'N4'}]});
 const pendingInvoice=await copy(a,[pending]),pf=await doc(pendingInvoice.id);assert.equal(pf.righe[0].prezzo_da_definire,true);assert.equal(pf.righe[1].prezzo_da_definire,false);assert.equal(pf.iva_totale,1.01);assert.equal(pf.totale_documento,15.07);checks++;
 await rejects(()=>a.query("update public.documenti_fiscali set stato='emessa'where id=$1",[pf.id]),/Completa i prezzi/);
 const priced=pf.righe.map((r,i)=>i===0?{...r,prezzo_unitario:12,prezzo_da_definire:false}:r);
 await a.query("update public.documenti_fiscali set righe=$2 where id=$1",[pf.id,JSON.stringify(priced)]);checks++;
 // Draft release and restoration. Another user's new reservation prevents restoring stale sources.
 await a.query("update public.documenti_fiscali set deleted_at=now(),stato='annullata'where id=$1",[pf.id]);assert.equal((await doc(pending)).ddt_fattura_id,null);checks++;
 await a.query("update public.documenti_fiscali set deleted_at=null,stato='bozza'where id=$1",[pf.id]);assert.equal((await doc(pending)).ddt_fattura_id,pf.id);checks++;
 await a.query("update public.documenti_fiscali set deleted_at=now(),stato='annullata'where id=$1",[pf.id]);const replacement=await copy(a,[pending]);
 await rejects(()=>a.query("update public.documenti_fiscali set deleted_at=null,stato='bozza'where id=$1",[pf.id]),/Non puoi ripristinare/);assert.equal((await doc(pending)).ddt_fattura_id,replacement.id);checks++;
 // Removing only one source's complete lines releases that DDT alone, with matching references.
 const remaining=f.righe.filter(r=>r.origine_ddt_id!==one);await a.query('update public.documenti_fiscali set righe=$2 where id=$1',[f.id,JSON.stringify(remaining)]);assert.equal((await doc(one)).ddt_fattura_id,null);assert.equal((await doc(two)).ddt_fattura_id,f.id);assert.equal((await doc(f.id)).riferimenti_ddt.length,1);checks++;
 // A partial quantity may be saved as draft for correction; it must never be emitted.
 const changed=remaining.map(r=>({...r,quantita:1}));await a.query('update public.documenti_fiscali set righe=$2 where id=$1',[f.id,JSON.stringify(changed)]);
 await rejects(()=>a.query("update public.documenti_fiscali set stato='emessa'where id=$1",[f.id]),/quantità devono corrispondere/);
 await a.query('update public.documenti_fiscali set righe=$2 where id=$1',[f.id,JSON.stringify(remaining)]);
 await rejects(()=>a.query("update public.documenti_fiscali set riferimenti_ddt='[]',stato='emessa'where id=$1",[f.id]),/riferimenti ai DDT/);
 await a.query("update public.documenti_fiscali set stato='emessa'where id=$1",[f.id]);checks++;
 await rejects(()=>a.query("update public.documenti_fiscali set righe='[]' where id=$1",[two]),/già collegato/);
 // Global percentage/fixed discounts become line discounts without losing cents or VAT groups.
 for(const discount of [{sconto_globale_percentuale:10},{sconto_globale_valore:2.33}]){
  const source=await ddt(a,{...discount,righe:[{...baseRow,quantita:1,prezzo_unitario:10},{...baseRow,id:'b',quantita:1,prezzo_unitario:20,aliquota_iva:'10'}]});
  const result=await copy(a,[source]),invoice=await doc(result.id);
  assert.equal(invoice.imponibile_totale,discount.sconto_globale_percentuale?27:27.67);assert.equal(invoice.iva_totale,discount.sconto_globale_percentuale?3.78:3.88);checks++;
 }
 for(const patch of [{prezzo_unitario:-1},{quantita:-1},{aliquota_iva:'NaN'},{sconto_percentuale:101},{sconto_valore:-1}]){const source=await ddt(a,{righe:[{...baseRow,...patch}]});await rejects(()=>copy(a,[source]),/valid|sconto/i);assert.equal((await doc(source)).ddt_fattura_id,null);}
 // Exact permission failure during target insert rolls the entire reservation back.
 await a.exec('reset role');await a.exec(`create function public.qa_fail()returns trigger language plpgsql as $$begin if new.tipo<>'ddt' and current_setting('qa.fail',true)='true'then raise exception 'Injected creation failure';end if;return new;end$$;create trigger qa_fail before insert on public.documenti_fiscali for each row execute function public.qa_fail()`);await identity(a);
 const rollback=await ddt(a);await a.query("select set_config('qa.fail','true',false)");await rejects(()=>copy(a,[rollback]),/Injected/);assert.equal((await doc(rollback)).ddt_fattura_id,null);await a.query("select set_config('qa.fail','false',false)");assert.ok((await copy(a,[rollback])).id);checks++;
 // Multiple commesse preserve documentary links, never attribute the full amount to the first.
 const o1=randomUUID(),o2=randomUUID();await a.query('insert into public.orders_visibili values($1,$3),($2,$3)',[o1,o2,company]);
 const orderD1=await ddt(a,{ordine_id:o1}),orderD2=await ddt(a,{ordine_id:o2});const multiOrder=await copy(a,[orderD1,orderD2]);assert.equal((await doc(multiOrder.id)).ordine_id,null);assert.equal((await a.query('select count(*)::int n from public.fattura_ordine where fattura_id=$1 and importo_associato is null',[multiOrder.id])).rows[0].n,2);checks++;
 console.log(JSON.stringify({passed:checks,migration,isolated:true,realRowLocks:true,scope:'Exact new SQL; Auth/constructor fixtures; no production/SDI access'}));
}catch(e){if(e.code==='42501')console.error('Unexpected RLS denial:',e.message);throw e;}
finally{await a.close();await b.close();cluster.stop();}
