// SQL esatto del calcolatore originario, del suo adattatore banca e del wrapper pubblico.
// Tabelle e provider di autorizzazione sintetici: nessuna produzione o grant nuovo.
import{PGlite}from'@electric-sql/pglite';
import{readFileSync}from'node:fs';
import{beforeAll,beforeEach,afterAll,it,expect}from'vitest';
const id=(n:number)=>`00000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const azienda=id(1),fattura=id(3),costo=id(4),rata=id(10);let db:PGlite;
beforeAll(async()=>{
 db=new PGlite();const old=readFileSync('src/test/security/fattureRicevuteSaldi.test.ts','utf8');
 const schema=old.slice(old.indexOf('await db.exec(`')+15,old.indexOf('`);',old.indexOf('await db.exec(`'))).replaceAll('${id(100)}',id(100)).replaceAll('${azienda}',azienda);
 await db.exec(schema);
 await db.exec(`alter table rate_fornitori add column id uuid,add column company_cost_id uuid,add column numero integer,add column scadenza date;
 create table bank_reconciliations(company_id uuid,matched_amount numeric,unmatched_at timestamptz,payment_source jsonb,rata_fornitore_id uuid,fattura_ricevuta_id uuid);
 create function public.anticipi_compensati_costo(uuid,uuid,date)returns numeric language sql as $$select 0::numeric$$;`);
 await db.exec(readFileSync('supabase/migrations/20290423121000_fatture_ricevute_saldi.sql','utf8'));
 const bank=readFileSync('supabase/migrations/20290504093000_acconti_fornitori_da_banca.sql','utf8');await db.exec(bank.slice(0,bank.indexOf('create or replace function private.fornitore_registra_quota_banca(')));
 await db.exec(readFileSync('supabase/migrations/20290628120000_ricevute_segnata_non_registrata.sql','utf8'));
},30000);
beforeEach(async()=>{await db.exec(`set test.legge='si';truncate fatture_ricevute,company_costs,scadenze,prima_nota_entries,rate_fornitori,note_credito_storni,private.anticipi,bank_reconciliations;
 insert into company_costs(id,company_id,is_paid,paid_date)values('${costo}','${azienda}',true,'2026-11-20');
 insert into fatture_ricevute(id,company_id,company_cost_id,totale_documento,netto_a_pagare,pagata_il)values('${fattura}','${azienda}','${costo}',1000,1000,'2026-11-20');
 insert into rate_fornitori(company_id,fattura_ricevuta_id,importo,stato,pagata_il,id,company_cost_id,numero,scadenza)values('${azienda}','${fattura}',1000,'pagata','2026-11-20','${rata}','${costo}',1,'2026-11-20');`);});
afterAll(async()=>db?.close());
async function confronto(){const rows=await db.query<{fonte:string;pagato:number;residuo:number}>(`select 'privato'fonte,pagato::float8,residuo::float8 from private.fatture_ricevute_calcola_saldi($1,2026,$2) union all select 'pubblico',pagato::float8,residuo::float8 from public.fatture_ricevute_saldi($1,2026)`,[azienda,fattura]);return rows.rows;}
it('riproduce la discrepanza senza inventare numeri nel calcolatore privato',async()=>{expect(await confronto()).toEqual([{fonte:'privato',pagato:1000,residuo:0},{fonte:'pubblico',pagato:0,residuo:1000}]);});
it('una registrazione effettiva allinea le due proiezioni',async()=>{await db.query("insert into prima_nota_entries(company_id,cost_id,direction,amount)values($1,$2,'uscita',1000)",[azienda,costo]);expect(await confronto()).toEqual([{fonte:'privato',pagato:1000,residuo:0},{fonte:'pubblico',pagato:1000,residuo:0}]);});
it('la banca con quota reale vale una volta sola per entrambe',async()=>{await db.query("insert into bank_reconciliations(company_id,matched_amount,payment_source,rata_fornitore_id,fattura_ricevuta_id)values($1,1000,'{\"tipo\":\"quota_fornitore\"}',$2,$3)",[azienda,rata,fattura]);expect(await confronto()).toEqual([{fonte:'privato',pagato:1000,residuo:0},{fonte:'pubblico',pagato:1000,residuo:0}]);});
