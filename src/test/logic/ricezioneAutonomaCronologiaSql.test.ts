import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
const id=(n:number)=>`00000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
let db:PGlite;
beforeAll(async()=>{
 db=new PGlite(); await db.waitReady;
 await db.exec(`create role anon; create role authenticated; create role service_role;
 create schema private;
 create table warehouse_stock(id uuid,company_id uuid,quantity numeric,unit_cost numeric,prezzo_da_definire boolean,costo_ricalcolo_sospeso text,costo_ricalcolo_sospeso_at timestamptz,updated_at timestamptz);
 create table warehouse_movements(id uuid,company_id uuid,stock_item_id uuid,movement_type text,quantity numeric,unit_cost numeric,costo_provvisorio boolean,valorizza_medio boolean,created_at timestamptz);
 create table warehouse_oda_scan_receipts_v3(id uuid,company_id uuid,movimento_id uuid,quantity_received numeric,request_id uuid,ddt_ricezione_id uuid,receipt_date date);
 create table ricezione_autonoma_ddt_quote(company_id uuid,ricezione_id uuid,ddt_riga_id uuid,quantita numeric);
 create table ddt_consegne(id uuid,company_id uuid,stock_item_id uuid,movimento_id uuid,tipo text,riga_id uuid,ddt_id uuid);
 create table ddt_righe(id uuid,company_id uuid,ddt_ricezione_id uuid,quantita numeric,prezzo_unitario numeric);
 create table ddt_ricezione(id uuid,company_id uuid,data_ricezione date);
 create table ddt_valorizzazioni(company_id uuid,ddt_id uuid,riga_id uuid,fattura_id uuid,quantita numeric,prezzo_unitario numeric);
 create table fattura_ddt_quantita(id uuid,company_id uuid,fattura_id uuid,ddt_riga uuid,quantita_ddt numeric,rettifica_di uuid);
 create table contabilita_esercizi(company_id uuid,anno int,chiuso_il timestamptz,stampato_fino_al date);
 create table fiscalita_periodi(company_id uuid,mese date,stato text);`);
 const source=readFileSync('supabase/migrations/20290312120000_riconciliazione_fatture_completamento.sql','utf8');
 const f=source.match(/create or replace function public\.fattura_ddt_consumi\([\s\S]*?\n\$\$;/)?.[0]; if(!f) throw new Error('funzione consumi assente');
 await db.exec(f);
 for(const name of ['ddt-prezzo-stock-cronologico.sql','ricezione-autonoma-fattura-costo.sql','ricezione-autonoma-fattura-cronologia.sql','ricezione-autonoma-fattura-cronologia.sql']) await db.exec(readFileSync(`docs/sql-proposte/${name}`,'utf8'));
 await db.exec("create table fattura_ricezione_autonoma_quote(id uuid primary key default gen_random_uuid(),company_id uuid,ricezione_id uuid,quantita numeric,prezzo_unitario numeric)");
 await db.exec("create table fattura_ricezione_autonoma_rettifiche(company_id uuid,quota_id uuid,quantita numeric)");
 for(const name of ['fattura-ricezione-autonoma-senza-ddt-costo.sql','fattura-ricezione-autonoma-senza-ddt-costo.sql','fattura-ricezione-autonoma-rettifica-costo.sql','fattura-ricezione-autonoma-rettifica-costo.sql']) await db.exec(readFileSync(`docs/sql-proposte/${name}`,'utf8'));
 await db.exec("create view private.office_order_economics_base as select count(*) filter (where wm.movement_type='scarico' and coalesce(wm.unit_cost,0::numeric)<=0::numeric)::bigint n from warehouse_movements wm");
 for(const name of ['margine-costi-magazzino-provvisori.sql','margine-ricezione-autonoma-incerta.sql','margine-ricezione-autonoma-incerta.sql','margine-ddt-ordinario-storno.sql','margine-ddt-ordinario-storno.sql']) await db.exec(readFileSync(`docs/sql-proposte/${name}`,'utf8'));
},60000);
beforeEach(async()=>{
 await db.exec(`truncate fattura_ricezione_autonoma_rettifiche,fattura_ricezione_autonoma_quote,warehouse_stock,warehouse_movements,warehouse_oda_scan_receipts_v3,ricezione_autonoma_ddt_quote,ddt_consegne,ddt_righe,ddt_ricezione,ddt_valorizzazioni,fattura_ddt_quantita,contabilita_esercizi,fiscalita_periodi;
 insert into warehouse_stock values('${id(2)}','${id(1)}',6,10,true,null,null,null);
 insert into warehouse_movements values('${id(3)}','${id(1)}','${id(2)}','carico',10,10,true,true,'2025-01-01 09:00+00'),('${id(4)}','${id(1)}','${id(2)}','scarico',4,10,true,true,'2025-01-02 09:00+00');
 insert into warehouse_oda_scan_receipts_v3 values('${id(5)}','${id(1)}','${id(3)}',10,'${id(9)}',null,'2025-01-01');
 insert into ddt_righe values('${id(6)}','${id(1)}','${id(7)}',10,null);
 insert into ricezione_autonoma_ddt_quote values('${id(1)}','${id(5)}','${id(6)}',10);`);
});
afterAll(async()=>await db.close());
const calcola=()=>db.query('select public.ddt_prezzo_stock($1,$2)',[id(1),id(2)]);
const fattura=(f:number,q:number,p:number)=>db.query('insert into ddt_valorizzazioni values($1,$2,$3,$4,$5,$6)',[id(1),id(7),id(6),id(f),q,p]);
it('ricalcola carico, scarico e giacenza solo dopo copertura totale, senza nuovi movimenti',async()=>{
 await fattura(10,4,10); await calcola();
 expect((await db.query('select costo_provvisorio,unit_cost from warehouse_movements order by created_at')).rows).toEqual([{costo_provvisorio:true,unit_cost:'10'},{costo_provvisorio:true,unit_cost:'10'}]);
 await fattura(11,6,20);
 expect((await db.query<{prezzo_da_definire:boolean}>('select prezzo_da_definire from warehouse_stock')).rows[0].prezzo_da_definire).toBe(false);
 await calcola();
 expect((await db.query('select costo_provvisorio,unit_cost::float8 prezzo from warehouse_movements order by created_at')).rows).toEqual([{costo_provvisorio:false,prezzo:16},{costo_provvisorio:false,prezzo:16}]);
 expect((await db.query('select quantity,unit_cost::float8 prezzo,prezzo_da_definire from warehouse_stock')).rows).toEqual([{quantity:'6',prezzo:16,prezzo_da_definire:false}]);
});
it('la quota incompleta e lo storno mantengono il costo incerto',async()=>{
 await fattura(10,10,20); await db.exec('update ricezione_autonoma_ddt_quote set quantita=6'); await calcola();
 expect((await db.query<{prezzo_da_definire:boolean}>('select prezzo_da_definire from warehouse_stock')).rows[0].prezzo_da_definire).toBe(true);
 await db.exec(`update ricezione_autonoma_ddt_quote set quantita=10; insert into fattura_ddt_quantita values('${id(12)}','${id(1)}','${id(10)}','${id(6)}',10,null),('${id(13)}','${id(1)}','${id(14)}','${id(6)}',2,'${id(12)}');`);
 await calcola(); expect((await db.query<{prezzo_da_definire:boolean}>('select prezzo_da_definire from warehouse_stock')).rows[0].prezzo_da_definire).toBe(true);
});
it('non rivaluta un carico appartenente a un esercizio chiuso',async()=>{
 await db.exec(`insert into contabilita_esercizi values('${id(1)}',2025,now(),null)`); await fattura(10,10,20); await calcola();
 expect((await db.query<{costo_ricalcolo_sospeso:string}>('select costo_ricalcolo_sospeso from warehouse_stock')).rows[0].costo_ricalcolo_sospeso).toMatch(/periodo chiuso/);
 expect((await db.query('select unit_cost from warehouse_movements order by created_at')).rows).toEqual([{unit_cost:'10'},{unit_cost:'10'}]);
});
it('ricezione ripartita su due DDT: ricalcola solo quando entrambi sono coperti',async()=>{
 await db.exec(`update ricezione_autonoma_ddt_quote set quantita=4; update ddt_righe set quantita=4;
 insert into ddt_righe values('${id(20)}','${id(1)}','${id(21)}',6,null);
 insert into ricezione_autonoma_ddt_quote values('${id(1)}','${id(5)}','${id(20)}',6);`);
 await fattura(10,4,10);
 expect((await db.query<{prezzo_da_definire:boolean}>('select prezzo_da_definire from warehouse_stock')).rows[0].prezzo_da_definire).toBe(true);
 await db.query('insert into ddt_valorizzazioni values($1,$2,$3,$4,6,20)',[id(1),id(21),id(20),id(11)]);
 expect((await db.query<{prezzo:number}>('select unit_cost::float8 prezzo from warehouse_stock')).rows[0].prezzo).toBe(16);
});
it('sospende se gli orari dei movimenti non dimostrano la sequenza',async()=>{
 await db.exec("update warehouse_movements set created_at='2025-01-01 09:00+00'");
 await fattura(10,10,20);
 expect((await db.query<{costo_ricalcolo_sospeso:string}>('select costo_ricalcolo_sospeso from warehouse_stock')).rows[0].costo_ricalcolo_sospeso).toMatch(/stesso orario/);
});
it('lo storno successivo segnala lo scarico nel margine senza riscrivere il valore storico',async()=>{
 await fattura(10,10,20);
 expect((await db.query('select * from private.office_order_economics_base')).rows).toEqual([{n:0}]);
 await db.exec(`insert into fattura_ddt_quantita values('${id(12)}','${id(1)}','${id(10)}','${id(6)}',10,null),('${id(13)}','${id(1)}','${id(14)}','${id(6)}',2,'${id(12)}');`);
 expect((await db.query<{prezzo_da_definire:boolean}>('select prezzo_da_definire from warehouse_stock')).rows[0].prezzo_da_definire).toBe(true);
 expect((await db.query<{costo_provvisorio:boolean}>("select costo_provvisorio from warehouse_movements where movement_type='scarico'")).rows[0].costo_provvisorio).toBe(false);
 expect((await db.query('select * from private.office_order_economics_base')).rows).toEqual([{n:1}]);
 expect((await db.query<{prezzo:number}>("select unit_cost::float8 prezzo from warehouse_movements where movement_type='scarico'")).rows[0].prezzo).toBe(20);
});
it('un nuovo carico autonomo viene marcato provvisorio senza generare un movimento aggiuntivo',async()=>{
 await db.exec(`update warehouse_oda_scan_receipts_v3 set movimento_id=null; update warehouse_movements set costo_provvisorio=false where id='${id(3)}'; update warehouse_stock set prezzo_da_definire=false;`);
 await db.query('update warehouse_oda_scan_receipts_v3 set movimento_id=$1 where id=$2',[id(3),id(5)]);
 expect((await db.query('select costo_provvisorio from warehouse_movements where id=$1',[id(3)])).rows).toEqual([{costo_provvisorio:true}]);
 expect((await db.query('select prezzo_da_definire from warehouse_stock')).rows).toEqual([{prezzo_da_definire:true}]);
 expect((await db.query('select count(*)::int n from warehouse_movements')).rows).toEqual([{n:2}]);
});
it('sospende se la quantità della ricezione non coincide con il movimento',async()=>{
 await db.exec('update warehouse_oda_scan_receipts_v3 set quantity_received=9');
 await fattura(10,10,20);
 expect((await db.query<{costo_ricalcolo_sospeso:string}>('select costo_ricalcolo_sospeso from warehouse_stock')).rows[0].costo_ricalcolo_sospeso).toMatch(/non coincidono/);
});
it('la segnalazione dello storno ordinario convive con quella della ricezione autonoma',async()=>{
 await db.exec(`truncate ricezione_autonoma_ddt_quote,warehouse_oda_scan_receipts_v3;
 insert into ddt_ricezione values('${id(7)}','${id(1)}','2025-01-01');
 insert into ddt_consegne values('${id(30)}','${id(1)}','${id(2)}','${id(3)}','ingresso','${id(6)}','${id(7)}');
 update warehouse_movements set costo_provvisorio=false,unit_cost=20;
 insert into fattura_ddt_quantita values('${id(12)}','${id(1)}','${id(10)}','${id(6)}',10,null),('${id(13)}','${id(1)}','${id(14)}','${id(6)}',2,'${id(12)}');`);
 expect((await db.query('select * from private.office_order_economics_base')).rows).toEqual([{n:1}]);
});
it('fatture dirette senza DDT: prezzo medio solo al completamento, senza ulteriori carichi',async()=>{
 await db.exec(`truncate ricezione_autonoma_ddt_quote; insert into fattura_ricezione_autonoma_quote(company_id,ricezione_id,quantita,prezzo_unitario) values('${id(1)}','${id(5)}',4,10);`);
 expect((await db.query<{prezzo_da_definire:boolean}>('select prezzo_da_definire from warehouse_stock')).rows[0].prezzo_da_definire).toBe(true);
 expect((await db.query<{n:number}>('select n from private.office_order_economics_base')).rows[0].n).toBe(1);
 await db.exec(`insert into fattura_ricezione_autonoma_quote(company_id,ricezione_id,quantita,prezzo_unitario) values('${id(1)}','${id(5)}',6,20);`);
 expect((await db.query('select quantity,unit_cost::float8 prezzo,prezzo_da_definire from warehouse_stock')).rows).toEqual([{quantity:'6',prezzo:16,prezzo_da_definire:false}]);
 expect((await db.query<{n:number}>('select n from private.office_order_economics_base')).rows[0].n).toBe(0);
 expect((await db.query('select count(*)::int n from warehouse_movements')).rows).toEqual([{n:2}]);
});
it('rettifica quota diretta riapre il margine senza cambiare i movimenti consolidati',async()=>{
 await db.exec(`truncate ricezione_autonoma_ddt_quote; insert into fattura_ricezione_autonoma_quote(company_id,ricezione_id,quantita,prezzo_unitario) values('${id(1)}','${id(5)}',10,20);`);
 expect((await db.query<{n:number}>('select n from private.office_order_economics_base')).rows[0].n).toBe(0);
 await db.exec(`insert into fattura_ricezione_autonoma_rettifiche select '${id(1)}',id,2 from fattura_ricezione_autonoma_quote;`);
 expect((await db.query<{n:number}>('select n from private.office_order_economics_base')).rows[0].n).toBe(1);
 expect((await db.query('select unit_cost::float8 prezzo from warehouse_movements order by created_at')).rows).toEqual([{prezzo:20},{prezzo:20}]);
 expect((await db.query<{prezzo_da_definire:boolean}>('select prezzo_da_definire from warehouse_stock')).rows[0].prezzo_da_definire).toBe(true);
});
