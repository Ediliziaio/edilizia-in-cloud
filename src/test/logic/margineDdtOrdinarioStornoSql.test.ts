import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
const id=(n:number)=>`00000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
let db:PGlite;
beforeAll(async()=>{
 db=new PGlite(); await db.waitReady;
 await db.exec(`create role anon; create role authenticated; create role service_role; create schema private;
 create table warehouse_movements(id uuid,company_id uuid,stock_item_id uuid,movement_type text,quantity numeric,unit_cost numeric,costo_provvisorio boolean,created_at timestamptz);
 create table ddt_consegne(id uuid,company_id uuid,stock_item_id uuid,movimento_id uuid,tipo text,riga_id uuid);
 create table fattura_ddt_quantita(id uuid,company_id uuid,fattura_id uuid,ddt_riga uuid,quantita_ddt numeric,rettifica_di uuid);
 create table contabilita_esercizi(company_id uuid,anno int,chiuso_il timestamptz);
 create view private.office_order_economics_base as select count(*) filter (where wm.movement_type='scarico' and coalesce(wm.unit_cost,0::numeric)<=0::numeric)::bigint n from warehouse_movements wm;`);
 for(const name of ['margine-costi-magazzino-provvisori.sql','margine-ddt-ordinario-storno.sql','margine-ddt-ordinario-storno.sql']) await db.exec(readFileSync(`docs/sql-proposte/${name}`,'utf8'));
},60000);
beforeEach(async()=>{
 await db.exec(`truncate warehouse_movements,ddt_consegne,fattura_ddt_quantita,contabilita_esercizi;
 insert into warehouse_movements values('${id(3)}','${id(1)}','${id(2)}','carico',10,20,false,'2025-01-01 09:00+00'),('${id(4)}','${id(1)}','${id(2)}','scarico',4,20,false,'2025-01-02 09:00+00');
 insert into ddt_consegne values('${id(5)}','${id(1)}','${id(2)}','${id(3)}','ingresso','${id(6)}');
 insert into fattura_ddt_quantita values('${id(7)}','${id(1)}','${id(8)}','${id(6)}',10,null);
 insert into contabilita_esercizi values('${id(1)}',2025,now());`);
});
afterAll(async()=>await db.close());
const n=async()=>Number((await db.query<{n:string}>('select n from private.office_order_economics_base')).rows[0].n);
it('storno successivo segnala lo scarico senza alterare importi o periodo chiuso',async()=>{
 expect(await n()).toBe(0);
 await db.query('insert into fattura_ddt_quantita values($1,$2,$3,$4,2,$5)',[id(9),id(1),id(10),id(6),id(7)]);
 expect(await n()).toBe(1);
 expect((await db.query('select unit_cost,costo_provvisorio from warehouse_movements order by created_at')).rows).toEqual([{unit_cost:'20',costo_provvisorio:false},{unit_cost:'20',costo_provvisorio:false}]);
 expect((await db.query('select anno,chiuso_il is not null chiuso from contabilita_esercizi')).rows).toEqual([{anno:2025,chiuso:true}]);
});
it('uno scarico antecedente o di un’altra azienda non eredita lo storno',async()=>{
 await db.query('insert into fattura_ddt_quantita values($1,$2,$3,$4,2,$5)',[id(9),id(1),id(10),id(6),id(7)]);
 await db.exec(`update warehouse_movements set created_at='2024-12-01 09:00+00' where id='${id(4)}'; insert into warehouse_movements values('${id(11)}','${id(99)}','${id(2)}','scarico',1,20,false,'2025-01-03');`);
 expect(await n()).toBe(0);
});
it('lo storno su altra riga o azienda non modifica il risultato',async()=>{
 await db.query('insert into fattura_ddt_quantita values($1,$2,$3,$4,2,$5)',[id(9),id(99),id(10),id(6),id(7)]);
 expect(await n()).toBe(0);
});
