import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
const id=(n:number)=>`00000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
let db:PGlite;
beforeAll(async()=>{
 db=new PGlite(); await db.waitReady;
 await db.exec(`create role anon; create role authenticated; create role service_role;
 create schema private;
 create table warehouse_oda_scan_receipts_v3(id uuid,company_id uuid,movimento_id uuid,quantity_received numeric);
 create table ricezione_autonoma_ddt_quote(company_id uuid,ricezione_id uuid,ddt_riga_id uuid,quantita numeric);
 create table ddt_righe(id uuid,company_id uuid,ddt_ricezione_id uuid,quantita numeric);
 create table ddt_valorizzazioni(company_id uuid,ddt_id uuid,riga_id uuid,fattura_id uuid,quantita numeric,prezzo_unitario numeric);
 create table fattura_ddt_quantita(id uuid,company_id uuid,fattura_id uuid,ddt_riga uuid,quantita_ddt numeric,rettifica_di uuid);`);
 const source=readFileSync('supabase/migrations/20290312120000_riconciliazione_fatture_completamento.sql','utf8');
 const functionSql=source.match(/create or replace function public\.fattura_ddt_consumi\([\s\S]*?\n\$\$;/)?.[0];
 if(!functionSql) throw new Error('Funzione consumi effettiva non trovata');
 await db.exec(functionSql);
 await db.exec(readFileSync('docs/sql-proposte/ricezione-autonoma-fattura-costo.sql','utf8'));
},60000);
beforeEach(async()=>{
 await db.exec(`truncate warehouse_oda_scan_receipts_v3,ricezione_autonoma_ddt_quote,ddt_righe,ddt_valorizzazioni,fattura_ddt_quantita;
 insert into warehouse_oda_scan_receipts_v3 values ('${id(2)}','${id(1)}','${id(3)}',10);
 insert into ddt_righe values ('${id(4)}','${id(1)}','${id(5)}',10);
 insert into ricezione_autonoma_ddt_quote values ('${id(1)}','${id(2)}','${id(4)}',10);`);
});
afterAll(async()=>await db.close());
const costo=async()=> (await db.query<{prezzo:string|null}>('select private.ricezione_autonoma_costo_certo($1,$2)::text prezzo',[id(1),id(2)])).rows[0].prezzo;
const fattura=async(f:number,q:number,p:number)=>db.query('insert into ddt_valorizzazioni values($1,$2,$3,$4,$5,$6)',[id(1),id(5),id(4),id(f),q,p]);
it('resta incerto su fattura parziale, poi calcola il medio a copertura completa senza doppioni',async()=>{
 await fattura(10,4,10); expect(await costo()).toBeNull();
 await fattura(11,6,20); expect(Number(await costo())).toBe(16);
 await db.query('insert into fattura_ddt_quantita values($1,$2,$3,$4,$5,null)',[id(12),id(1),id(10),id(4),4]);
 expect(Number(await costo())).toBe(16);
 expect((await db.query('select count(*)::int n from ddt_valorizzazioni')).rows[0]).toEqual({n:2});
});
it('non attribuisce a tutta la ricezione il prezzo di una quota parziale o di una rettifica',async()=>{
 await fattura(10,10,10);
 await db.query('update ricezione_autonoma_ddt_quote set quantita=6'); expect(await costo()).toBeNull();
 await db.query('update ricezione_autonoma_ddt_quote set quantita=10');
 await db.query('insert into fattura_ddt_quantita values($1,$2,$3,$4,$5,null),($6,$2,$7,$4,$8,$1)',[id(12),id(1),id(10),id(4),10,id(13),id(14),2]);
 expect(await costo()).toBeNull();
});
it('non espone un prezzo a un’altra azienda',async()=>{
 await fattura(10,10,10);
 expect((await db.query('select private.ricezione_autonoma_costo_certo($1,$2) prezzo',[id(99),id(2)])).rows[0]).toEqual({prezzo:null});
});
it('ripartisce il costo fra due DDT solo quando entrambi sono fatturati',async()=>{
 await db.query('update ricezione_autonoma_ddt_quote set quantita=4');
 await db.query('update ddt_righe set quantita=4');
 await db.query('insert into ddt_righe values($1,$2,$3,6)',[id(20),id(1),id(21)]);
 await db.query('insert into ricezione_autonoma_ddt_quote values($1,$2,$3,6)',[id(1),id(2),id(20)]);
 await fattura(10,4,10); expect(await costo()).toBeNull();
 await db.query('insert into ddt_valorizzazioni values($1,$2,$3,$4,6,20)',[id(1),id(21),id(20),id(11)]);
 expect(Number(await costo())).toBe(16);
});
