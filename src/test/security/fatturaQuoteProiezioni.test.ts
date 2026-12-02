import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vitest';

const company='10000000-0000-4000-a000-000000000001';
const doc='20000000-0000-4000-a000-000000000001';
const a='30000000-0000-4000-a000-000000000001';
const b='30000000-0000-4000-a000-000000000002';
let db:PGlite;
async function setup(){
 db=new PGlite();await db.exec(`
 create role anon;create role authenticated;create role service_role;create schema auth;create schema private;
 create function auth.uid() returns uuid language sql as $$select '90000000-0000-4000-a000-000000000001'::uuid$$;
 create function public.utente_bloccato() returns boolean language sql as $$select false$$;
 create function public.utente_e_cliente_esterno() returns boolean language sql as $$select false$$;
 create function public.user_can_access_company(c uuid) returns boolean language sql as $$select c='${company}'::uuid$$;
 create function public.has_permission_for_company(u uuid,p text,c uuid) returns boolean language sql as $$select true$$;
 create function public.user_can_read_accountant_company(c uuid) returns boolean language sql as $$select false$$;
 create function public.puo_gestire_documento_fiscale(c uuid,t text) returns boolean language sql as $$select true$$;
 create function private.office_visible_order(o uuid) returns boolean language sql as $$select coalesce(current_setting('test.visibile',true),'')='' or o::text=current_setting('test.visibile',true)$$;
 create function private.office_order_rights(o uuid) returns jsonb language sql as $$select jsonb_build_object('amounts',coalesce(current_setting('test.noamounts',true),'')<>'yes')$$;
 create table public.orders(id uuid primary key,company_id uuid not null,deleted_at timestamptz,order_type text default 'appaltatore_lavoro',valorizzazione text default 'a_misura');
 create table public.unita_immobiliari(id uuid,company_id uuid,order_id uuid);
 create table public.unita_movimenti(unita_id uuid,stornato_at timestamptz,tipo text,prima_nota_id uuid,importo numeric,importo_cassa numeric);
 create table public.documenti_fiscali(id uuid primary key,company_id uuid not null,ordine_id uuid,tipo text not null default 'fattura',stato text not null default 'emessa',numero text,documento_correlato_id uuid,sdi_stato text,totale_documento numeric,totale_da_pagare numeric,importo_pagato numeric,pagato_at timestamptz,data_scadenza date,updated_at timestamptz default now(),deleted_at timestamptz);
 create table public.fattura_ordine(id uuid primary key default gen_random_uuid(),company_id uuid not null,fattura_id uuid not null,ordine_id uuid not null,importo_associato numeric,unique(fattura_id,ordine_id));
 create table public.lp_certificati_pagamento(id uuid primary key default gen_random_uuid(),company_id uuid not null,order_id uuid not null,documento_fiscale_id uuid);
 create table public.movimenti_cassa_native(documento_id uuid,tipo text,data_movimento date);
 create table public.invoices(id uuid,company_id uuid,order_id uuid,invoice_number text,total numeric,status text,paid_amount numeric,payment_date date,due_date date,deleted_at timestamptz,document_type text,credited_invoice_id uuid);
 create table public.scadenze(id uuid,company_id uuid,order_id uuid,cost_id uuid);
 create table public.company_costs(id uuid,company_id uuid,order_id uuid,allocations jsonb);
 create table public.order_installments(id uuid,order_id uuid,documento_fiscale_id uuid);
 create view public.documenti_fiscali_elenco_operativo as select id,company_id,ordine_id from public.documenti_fiscali;
 create function public.nc_collegate_importo(uuid) returns numeric language sql as $$select 0::numeric$$;
 insert into public.orders(id,company_id) values('${a}','${company}'),('${b}','${company}');
 insert into public.documenti_fiscali(id,company_id,ordine_id,numero,totale_documento,totale_da_pagare,importo_pagato) values('${doc}','${company}','${a}','QA',122,100,40);
 `);
 const migrazionePrecedente=await readFile('supabase/migrations/20290313155500_commesse_storico_dipendenze.sql','utf8');
 const importiFinanziari=migrazionePrecedente.match(/create or replace function public\.commesse_importi_finanziari\([\s\S]+?\nend \$\$;/i)?.[0];
 if (!importiFinanziari) throw new Error('RPC di partenza non trovata');
 await db.exec(importiFinanziari);
 await db.exec(await readFile('supabase/migrations/20290801170000_fattura_rpc_implementazioni.sql','utf8'));
 await db.exec(await readFile('supabase/migrations/20290801171000_fattura_quote_commessa_separate.sql','utf8'));
 await db.exec(await readFile('supabase/migrations/20290801171100_fattura_riparto_monotono.sql','utf8'));
 await db.exec(await readFile('supabase/migrations/20290801171200_fattura_quote_proiezioni_tesoreria.sql','utf8'));
}
afterEach(async()=>{if(db) await db.close()});
async function save(rows:unknown){
 const result=await db.query<{x:{versione:string}}>('select public.fattura_quote_leggi($1,$2) x',[company,doc]);
 await db.query('select public.fattura_quote_salva($1,$2,$3,$4::jsonb)',[company,doc,result.rows[0].x.versione,JSON.stringify(rows)]);
}
describe('Proiezioni crediti e tesoreria con quote della fattura',()=>{
 it('non inventa una quota di incasso parziale fra due commesse',async()=>{
  await setup();await save([{ordine_id:a,importo:61},{ordine_id:b,importo:61}]);
  await expect(db.query('select order_id,pagato_lordo from public.commessa_documenti_credito($1) order by order_id',[company])).rejects.toThrow('Incasso parziale su più commesse');
  await expect(db.query('select * from public.fattura_quote_incassi_commessa($1,$2)',[company,a])).rejects.toThrow('Incasso parziale su più commesse');
  await expect(db.query('select * from public.fattura_quote_incassi_commessa($1,$2)',[company,b])).rejects.toThrow('Incasso parziale su più commesse');
  const t=await db.query<{x:unknown}>("select private.tes_commesse_riga($1,'documento',$2,100) x",[company,doc]);
  expect(t.rows[0].x).toEqual({da_completare:true});
 });
 it('mostra importi verificabili con incasso nullo o interamente saldato',async()=>{
  await setup();await save([{ordine_id:a,importo:61},{ordine_id:b,importo:61}]);
  for (const [paid, expected] of [[0,'0.00'],[100,'50.00']] as const) {
   await db.query('update public.documenti_fiscali set importo_pagato=$1 where id=$2',[paid,doc]);
   const r=await db.query<{pagato_lordo:string}>('select pagato_lordo from public.commessa_documenti_credito($1) where documento_id=$2 order by order_id',[company,doc]);
   expect(r.rows).toEqual([{pagato_lordo:expected},{pagato_lordo:expected}]);
  }
 });
 it('mantiene visibile un incasso parziale di una fattura interamente attribuita a una commessa',async()=>{
  await setup();
  const r=await db.query<{pagato_lordo:string}>('select pagato_lordo from public.commessa_documenti_credito($1) where documento_id=$2',[company,doc]);
  expect(r.rows).toEqual([{pagato_lordo:'40.00'}]);
 });
 it.each(['parziale','rifiutata'])('esclude dallo scaduto e dal fatturato lo scarto SDI con stato %s e incasso attribuito',async(stato)=>{
  await setup();
  await db.query("update public.documenti_fiscali set stato=$2,sdi_stato=' ns ',data_scadenza=current_date-1 where id=$1",[doc,stato]);
  await db.query(`insert into public.documenti_fiscali(company_id,ordine_id,numero,totale_documento,totale_da_pagare,importo_pagato,data_scadenza,id)
    values($1,$2,'QA valida',120,120,0,current_date-2,gen_random_uuid())`,[company,a]);
  const c=await db.query<{credito_lordo:string,pagato_lordo:string}>('select credito_lordo,pagato_lordo from public.commessa_documenti_credito($1) where documento_id=$2',[company,doc]);
  expect(c.rows).toEqual([{credito_lordo:'40.00',pagato_lordo:'40.00'}]);
  const q=await db.query('select credito_quota,incassato_quota from public.fattura_quote_incassi_commessa($1,$2) where fattura_id=$3',[company,a,doc]);
  expect(q.rows).toEqual([{credito_quota:'40.00',incassato_quota:'40.00'}]);
  const r=await db.query<{crediti_misura:unknown}>('select crediti_misura from public.commesse_importi_finanziari($1,array[$2]::uuid[])',[company,a]);
  expect(r.rows[0].crediti_misura).toMatchObject({fatturato:120,incassato:40,residuo:120,scaduto:120,documenti:[
   {numero:'QA valida',totale:120,incassato:0,residuo:120},{numero:'QA',totale:0,incassato:40,residuo:0},
  ]});
 });
 it('sospende il credito netto se una nota importata appartiene a una commessa non visibile',async()=>{
  await setup();
  const invoice='21000000-0000-4000-a000-000000000001';
  const nota='21000000-0000-4000-a000-000000000002';
  await db.query(`insert into public.invoices(id,company_id,order_id,invoice_number,total,status,paid_amount,document_type,credited_invoice_id)
    values($1,$2,$3,'QA fattura',100,'issued',0,'invoice',null),($4,$2,$5,'QA nota',15,'issued',0,'credit_note',$1)`,[invoice,company,a,nota,b]);
  await db.query("select set_config('test.visibile',$1,false)",[a]);
  await expect(db.query('select credito_lordo from private.fattura_crediti_per_commessa($1,$2)',[company,a])).rejects.toMatchObject({code:'42501'});
  await db.query('update public.invoices set order_id=$1 where id=$2',[a,nota]);
  const r=await db.query<{credito_lordo:string}>('select credito_lordo from private.fattura_crediti_per_commessa($1,$2) where invoice_id=$3',[company,a,invoice]);
  expect(r.rows).toEqual([{credito_lordo:'85'}]);
 });
 it('non ripartisce automaticamente i centesimi sulle allocazioni di un costo condiviso',async()=>{
  await setup();const cost='40000000-0000-4000-a000-000000000001', scad='50000000-0000-4000-a000-000000000001';
  await db.query('insert into public.company_costs(id,company_id,allocations) values($1,$2,$3::jsonb)',[cost,company,JSON.stringify([{order_id:a,pct:50},{order_id:b,pct:50}])]);
  await db.query('insert into public.scadenze(id,company_id,cost_id) values($1,$2,$3)',[scad,company,cost]);
  for(const amount of [0.01,0.02]){
   const r=await db.query<{x:unknown}>("select private.tes_commesse_riga($1,'scadenza',$2,$3) x",[company,scad,amount]);
   expect(r.rows[0].x).toEqual({da_completare:true});
  }
  await db.query('update public.company_costs set allocations=$1::jsonb where id=$2',[JSON.stringify([{order_id:a,pct:100}]),cost]);
  const r=await db.query<{x:unknown}>("select private.tes_commesse_riga($1,'scadenza',$2,0.01) x",[company,scad]);
  expect(r.rows[0].x).toEqual([{order_id:a,quota:0.01}]);
  await db.query('update public.company_costs set allocations=$1::jsonb where id=$2',[JSON.stringify([{order_id:a,pct:'non valida'}]),cost]);
  const invalid=await db.query<{x:unknown}>("select private.tes_commesse_riga($1,'scadenza',$2,0.01) x",[company,scad]);
  expect(invalid.rows[0].x).toEqual({da_completare:true});
  await db.query('update public.company_costs set allocations=$1::jsonb where id=$2',[JSON.stringify([{order_id:'30000000-0000-4000-a000-000000000099',pct:100}]),cost]);
  const foreign=await db.query<{x:unknown}>("select private.tes_commesse_riga($1,'scadenza',$2,0.01) x",[company,scad]);
  expect(foreign.rows[0].x).toEqual({da_completare:true});
 });
 it('richiede conferma per un movimento tra tre commesse',async()=>{
  await setup();const third='30000000-0000-4000-a000-000000000003';
  await db.query('insert into public.orders(id,company_id) values($1,$2)',[third,company]);
  await save([{ordine_id:a,importo:40.67},{ordine_id:b,importo:40.66},{ordine_id:third,importo:40.67}]);
  const r=await db.query<{x:unknown}>("select private.tes_commesse_riga($1,'documento',$2,1) x",[company,doc]);
  expect(r.rows[0].x).toEqual({da_completare:true});
 });
 it('conserva i centesimi di credito e incasso complessivi su tre commesse',async()=>{
  await setup();const third='30000000-0000-4000-a000-000000000003';
  await db.query('insert into public.orders(id,company_id) values($1,$2)',[third,company]);
  await db.query('update public.documenti_fiscali set totale_documento=3,totale_da_pagare=1,importo_pagato=1 where id=$1',[doc]);
  await save([{ordine_id:a,importo:1},{ordine_id:b,importo:1},{ordine_id:third,importo:1}]);
  const r=await db.query<{credito:string,pagato:string}>('select sum(credito_lordo) credito,sum(pagato_lordo) pagato from public.commessa_documenti_credito($1) where documento_id=$2',[company,doc]);
  expect(r.rows[0]).toEqual({credito:'1.00',pagato:'1.00'});
 });
 it('non attribuisce parziali di pochi centesimi su tre commesse',async()=>{
  await setup();const third='30000000-0000-4000-a000-000000000003';
  await db.query('insert into public.orders(id,company_id) values($1,$2)',[third,company]);
  await db.query('update public.documenti_fiscali set totale_documento=3,totale_da_pagare=0.02,importo_pagato=0.01 where id=$1',[doc]);
  await save([{ordine_id:a,importo:1},{ordine_id:b,importo:1},{ordine_id:third,importo:1}]);
  await expect(db.query('select credito_lordo,pagato_lordo from public.commessa_documenti_credito($1) where documento_id=$2',[company,doc])).rejects.toThrow('Incasso parziale su più commesse');
 });
 it('mantiene incerto il parziale anche quando aumenta di un centesimo',async()=>{
  await setup();const third='30000000-0000-4000-a000-000000000003';
  await db.query('insert into public.orders(id,company_id) values($1,$2)',[third,company]);
  await db.query('update public.documenti_fiscali set totale_documento=3,totale_da_pagare=3,importo_pagato=0.01 where id=$1',[doc]);
  await save([{ordine_id:a,importo:1},{ordine_id:b,importo:1},{ordine_id:third,importo:1}]);
  const query='select order_id,pagato_lordo from public.commessa_documenti_credito($1) where documento_id=$2 order by order_id';
  await expect(db.query(query,[company,doc])).rejects.toThrow('Incasso parziale su più commesse');
  await db.query('update public.documenti_fiscali set importo_pagato=0.02 where id=$1',[doc]);
  await expect(db.query(query,[company,doc])).rejects.toThrow('Incasso parziale su più commesse');
 });
 it('non attribuisce il parziale quando una quota di fattura resta senza commessa',async()=>{
  await setup();await save([{ordine_id:a,importo:61}]);
  await expect(db.query('select * from private.fattura_quote_finanziarie($1,$2) order by ordine_id nulls last',[company,doc])).rejects.toThrow('Incasso parziale su più commesse');
 });
 it('non attribuisce interamente un movimento quando la ripartizione è parziale',async()=>{
  await setup();await save([{ordine_id:a,importo:61}]);
  const r=await db.query<{x:unknown}>("select private.tes_commesse_riga($1,'documento',$2,100) x",[company,doc]);
  expect(r.rows[0].x).toEqual({da_completare:true});
 });
 it('esclude la nota scartata anche senza ripartizione sulla fattura condivisa',async()=>{
  await setup();await db.query('update public.documenti_fiscali set importo_pagato=0 where id=$1',[doc]);
  await save([{ordine_id:a,importo:61},{ordine_id:b,importo:61}]);
  await db.query("insert into public.documenti_fiscali(id,company_id,tipo,documento_correlato_id,totale_documento,totale_da_pagare,sdi_stato) values($1,$2,'nota_credito',$3,50,50,' ns ')",['20000000-0000-4000-a000-000000000003',company,doc]);
  const r=await db.query<{credito_lordo:string}>('select credito_lordo from public.commessa_documenti_credito($1) where documento_id=$2 order by order_id',[company,doc]);
  expect(r.rows).toEqual([{credito_lordo:'50.00'},{credito_lordo:'50.00'}]);
 });
 it('attribuisce la nota di credito solo alla commessa indicata',async()=>{
  await setup();await db.query('update public.documenti_fiscali set totale_documento=100,totale_da_pagare=100,importo_pagato=0 where id=$1',[doc]);
  await save([{ordine_id:a,importo:50},{ordine_id:b,importo:50}]);
  const note='20000000-0000-4000-a000-000000000003';
  await db.query("insert into public.documenti_fiscali(id,company_id,ordine_id,tipo,documento_correlato_id,totale_documento,totale_da_pagare) values($1,$2,$3,'nota_credito',$4,50,50)",[note,company,a,doc]);
  const r=await db.query<{order_id:string,credito_lordo:string}>('select order_id,credito_lordo from public.commessa_documenti_credito($1) where documento_id=$2 order by order_id',[company,doc]);
  expect(r.rows).toEqual([{order_id:a,credito_lordo:'0.00'},{order_id:b,credito_lordo:'50.00'}]);
 });
 it('blocca la nota senza commessa su fattura ripartita',async()=>{
  await setup();await db.query('update public.documenti_fiscali set importo_pagato=0 where id=$1',[doc]);
  await save([{ordine_id:a,importo:61},{ordine_id:b,importo:61}]);
  await db.query("insert into public.documenti_fiscali(id,company_id,tipo,documento_correlato_id,totale_documento,totale_da_pagare) values($1,$2,'nota_credito',$3,20,20)",['20000000-0000-4000-a000-000000000003',company,doc]);
  await expect(db.query('select * from public.commessa_documenti_credito($1)',[company])).rejects.toThrow('Ripartisci la nota');
 });
 it('blocca un incasso superiore al credito residuo dopo la nota',async()=>{
  await setup();await db.query('update public.documenti_fiscali set importo_pagato=80 where id=$1',[doc]);
  await save([{ordine_id:a,importo:61},{ordine_id:b,importo:61}]);
  await db.query("insert into public.documenti_fiscali(id,company_id,ordine_id,tipo,documento_correlato_id,totale_documento,totale_da_pagare) values($1,$2,$3,'nota_credito',$4,50,50)",['20000000-0000-4000-a000-000000000003',company,a,doc]);
  await expect(db.query('select * from public.commessa_documenti_credito($1)',[company])).rejects.toThrow('Incasso superiore');
 });
 it('non deduce la commessa quando la nota ha riferimenti ambigui',async()=>{
  await setup();await db.query('update public.documenti_fiscali set importo_pagato=0 where id=$1',[doc]);
  const note='20000000-0000-4000-a000-000000000003';
  await db.query("insert into public.documenti_fiscali(id,company_id,tipo,documento_correlato_id,totale_documento,totale_da_pagare) values($1,$2,'nota_credito',$3,20,20)",[note,company,doc]);
  await db.query('insert into public.fattura_ordine(company_id,fattura_id,ordine_id) values($1,$2,$3)',[company,note,b]);
  await expect(db.query('select * from public.commessa_documenti_credito($1)',[company])).rejects.toThrow('Ripartisci completamente');
 });
 it('non blocca il riepilogo visibile per una nota ambigua su commessa nascosta',async()=>{
  await setup();const hidden='20000000-0000-4000-a000-000000000002', note='20000000-0000-4000-a000-000000000003';
  await db.query("insert into public.documenti_fiscali(id,company_id,ordine_id,numero,totale_documento,totale_da_pagare,importo_pagato) values($1,$2,$3,'PRIVATA',100,100,0)",[hidden,company,b]);
  await db.query("insert into public.documenti_fiscali(id,company_id,tipo,documento_correlato_id,totale_documento,totale_da_pagare) values($1,$2,'nota_credito',$3,20,20)",[note,company,hidden]);
  await db.query('insert into public.fattura_ordine(company_id,fattura_id,ordine_id) values($1,$2,$3)',[company,note,a]);
  await db.query("select set_config('test.visibile',$1,false)",[a]);
  const r=await db.query<{numero:string}>('select numero from public.commessa_documenti_credito($1) where order_id=$2',[company,a]);
  expect(r.rows).toEqual([{numero:'QA'}]);
 });
 it('blocca una nota lorda maggiore della quota di fattura',async()=>{
  await setup();await db.query('update public.documenti_fiscali set totale_documento=100,totale_da_pagare=100,importo_pagato=0 where id=$1',[doc]);
  await save([{ordine_id:a,importo:20},{ordine_id:b,importo:80}]);
  await db.query("insert into public.documenti_fiscali(id,company_id,ordine_id,tipo,documento_correlato_id,totale_documento,totale_da_pagare) values($1,$2,$3,'nota_credito',$4,50,10)",['20000000-0000-4000-a000-000000000003',company,a,doc]);
  await expect(db.query('select * from public.commessa_documenti_credito($1)',[company])).rejects.toThrow('quota lorda');
 });
 it('isola il riepilogo della commessa sana da fatture ambigue di altre commesse visibili',async()=>{
  await setup();const third='30000000-0000-4000-a000-000000000003',other='20000000-0000-4000-a000-000000000002';
  await db.query('insert into public.orders(id,company_id) values($1,$2)',[third,company]);
  await db.query("insert into public.documenti_fiscali(id,company_id,ordine_id,numero,totale_documento,totale_da_pagare,importo_pagato) values($1,$2,$3,'ALTRO',122,100,0)",[other,company,b]);
  await db.query('insert into public.fattura_ordine(company_id,fattura_id,ordine_id) values($1,$2,$3)',[company,other,third]);
  await expect(db.query('select * from public.commessa_documenti_credito($1)',[company])).rejects.toThrow('richiedono verifica');
  const r=await db.query<{fattura_id:string,credito_quota:string,incassato_quota:string}>('select * from public.fattura_quote_incassi_commessa($1,$2)',[company,a]);
  expect(r.rows).toEqual([{fattura_id:doc,credito_quota:'100.00',incassato_quota:'40.00'}]);
  await expect(db.query('select * from public.fattura_quote_incassi_commessa($1,$2)',[company,b])).rejects.toThrow('richiedono verifica');
 });
 it('non rivela ambiguità di commesse non visibili nel riepilogo',async()=>{
  await setup();const third='30000000-0000-4000-a000-000000000003', hidden='20000000-0000-4000-a000-000000000002';
  await db.query('insert into public.orders(id,company_id) values($1,$2)',[third,company]);
  await db.query("insert into public.documenti_fiscali(id,company_id,ordine_id,numero,totale_documento,totale_da_pagare,importo_pagato) values($1,$2,$3,'PRIVATA',122,100,0)",[hidden,company,b]);
  await db.query('insert into public.fattura_ordine(company_id,fattura_id,ordine_id) values($1,$2,$3)',[company,hidden,third]);
  await db.query("select set_config('test.visibile',$1,false)",[a]);
  const r=await db.query<{numero:string}>('select numero from public.commessa_documenti_credito($1) where order_id=$2',[company,a]);
  expect(r.rows).toEqual([{numero:'QA'}]);
 });
 it('mostra errore di quote incerte anche a chi gestisce fatture senza diritto importi commessa',async()=>{
  await setup();await db.exec(`insert into public.fattura_ordine(company_id,fattura_id,ordine_id) values('${company}','${doc}','${b}')`);
  await db.exec("select set_config('test.noamounts','yes',false)");
  await expect(db.query('select * from public.commessa_documenti_credito($1)',[company])).rejects.toThrow('richiedono verifica');
 });
 it('rifiuta un riepilogo crediti apparentemente certo per riferimenti storici ambigui',async()=>{
  await setup();await db.exec(`insert into public.fattura_ordine(company_id,fattura_id,ordine_id) values('${company}','${doc}','${b}')`);
  await expect(db.query('select * from public.commessa_documenti_credito($1)',[company])).rejects.toThrow('richiedono verifica');
 });
});
