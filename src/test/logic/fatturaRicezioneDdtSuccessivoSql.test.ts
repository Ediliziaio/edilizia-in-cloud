import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll,beforeAll,expect,it } from 'vitest';
const id=(n:number)=>`00000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
let db:PGlite;
beforeAll(async()=>{
 db=new PGlite();await db.waitReady;
 const source=readFileSync('src/test/logic/fatturaRicezioneAutonomaSenzaDdtSql.test.ts','utf8');const fixture=source.match(/await db\.exec\(`([\s\S]*?)`\);/)?.[1];if(!fixture)throw new Error('Fixture mancata');
 await db.exec(fixture.replace(/\$\{id\((\d+)\)\}/g,(_m,n:string)=>id(Number(n))));
 await db.exec(`alter table ricezione_autonoma_ddt_quote add column ddt_riga_id uuid;
 alter table fattura_ddt add column ddt_ricezione_id uuid;
 alter table fattura_ddt_quantita add column ddt_riga uuid;
 alter table ddt_valorizzazioni add column riga_id uuid;
 create table ddt_ricezione(id uuid,company_id uuid);
 create table ddt_righe(id uuid,company_id uuid,ddt_ricezione_id uuid);
 create function public.ddt_prezzo_stock(uuid,uuid) returns void language plpgsql as $$begin return;end$$;`);
 for(const name of ['fattura-ricezione-autonoma-senza-ddt.sql','fattura-ricezione-autonoma-rettifica.sql','fattura-ricezione-autonoma-rettifica-costo.sql','fattura-ricezione-ddt-successivo.sql','fattura-ricezione-ddt-successivo.sql']) await db.exec(readFileSync(`docs/sql-proposte/${name}`,'utf8'));
 await db.exec(`insert into companies values('${id(1)}');
 insert into fatture_ricevute values('${id(10)}','${id(1)}','${id(3)}','TD01','[{"numero_linea":1,"quantita":10,"unita_misura":"m","imponibile":100}]','ricevuta');
 insert into purchase_orders values('${id(4)}','${id(1)}','${id(3)}');insert into purchase_order_items values('${id(5)}','${id(1)}','${id(4)}','${id(6)}','m','Guarnizione','G1');insert into warehouse_stock values('${id(6)}','${id(1)}');
 insert into warehouse_movements values('${id(7)}','${id(1)}','${id(6)}','${id(2)}','carico',10,10,now());
 insert into warehouse_oda_scan_receipts_v3 values('${id(8)}','${id(1)}','${id(4)}','${id(5)}','${id(7)}','${id(2)}','${id(12)}',null,10,current_date);
 insert into ddt_ricezione values('${id(41)}','${id(1)}');
 insert into ddt_righe values('${id(40)}','${id(1)}','${id(41)}');`);
 await db.query('select fattura_collega_ricezione_autonoma($1,$2,$3,10,$4,true)',[id(10),'1',id(8),id(20)]);
},60000);
afterAll(async()=>await db.close());
it('collega il DDT successivo senza nuovo carico e senza perdere il costo documentato',async()=>{
 await db.query('insert into ricezione_autonoma_ddt_quote values($1,$2,$3)',[id(1),id(8),id(40)]);
 expect((await db.query('select private.ricezione_autonoma_costo_diretto($1,$2)::float8 prezzo',[id(1),id(8)])).rows).toEqual([{prezzo:10}]);
 expect((await db.query('select count(*)::int n,sum(quantity)::int q from warehouse_movements')).rows).toEqual([{n:1,q:10}]);
 expect((await db.query('select count(*)::int n from fattura_ricezione_autonoma_quote')).rows).toEqual([{n:1}]);
});
it('impedisce una seconda imputazione economica sulla riga o sul documento DDT',async()=>{
 await expect(db.query('insert into ddt_valorizzazioni values($1,$2,$3)',[id(1),id(99),id(40)])).rejects.toThrow('seconda imputazione');
 await expect(db.query('insert into fattura_ddt_quantita values($1,$2,$3)',[id(1),id(99),id(40)])).rejects.toThrow('seconda imputazione');
 await expect(db.query('insert into fattura_ddt values($1,$2,$3)',[id(1),id(99),id(41)])).rejects.toThrow('seconda imputazione');
});
it('impedisce il collegamento se la bolla aveva già una valorizzazione',async()=>{
 await db.query('delete from ricezione_autonoma_ddt_quote');
 await db.query('insert into ddt_valorizzazioni values($1,$2,$3)',[id(1),id(99),id(40)]);
 await expect(db.query('insert into ricezione_autonoma_ddt_quote values($1,$2,$3)',[id(1),id(8),id(40)])).rejects.toThrow('già fatture');
});
