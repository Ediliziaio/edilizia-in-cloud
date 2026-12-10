import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';

const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, '0')}`;
const [c, u, o, s, d, r, wh] = [1, 2, 3, 4, 5, 6, 8].map(id);
let db: PGlite;
beforeAll(async () => {
 db = new PGlite(); await db.waitReady;
 await db.exec(readFileSync('src/test/fixtures/ddt_documenti_base.sql', 'utf8'));
 await db.exec('create function utente_sola_lettura(c uuid) returns boolean language sql stable as $$select false$$;');
 for (const n of ['20290214100000_ddt_documenti_persistenti.sql','20290214110000_ddt_consegne_materiali.sql','20290214120000_ddt_prezzi_da_fattura.sql','20290214130000_ddt_acquisizione_rifiniture.sql','20290214140000_ddt_compatibilita_righe.sql','20290214150000_ddt_valorizzazione_tenant.sql','20290214160000_ddt_prezzi_magazzino.sql']) {
  await db.exec(readFileSync(`supabase/migrations/${n}`, 'utf8'));
 }
 await db.exec(`alter table fatture_ricevute add column tipo_documento text;
 alter table warehouse_movements add column rientro_commessa boolean default false;
 create function magazzino_prezzo_acquisto_riga(r uuid,q numeric) returns numeric language sql as $$select null::numeric$$;
 create table fattura_ddt_quantita(id uuid primary key default gen_random_uuid(),company_id uuid,fattura_id uuid,ddt_riga uuid,quantita_ddt numeric,rettifica_di uuid);
 create function fattura_ddt_consumi(p_company uuid,p_ddt uuid[],p_escludi uuid default null) returns table(fattura_id uuid,riga_id uuid,ddt_id uuid,quantita numeric) language sql stable as $$ select v.fattura_id,v.riga_id,v.ddt_id,v.quantita from ddt_valorizzazioni v where v.company_id=p_company and v.ddt_id=any(p_ddt) and v.fattura_id is distinct from p_escludi $$;
 create table contabilita_esercizi(company_id uuid,anno integer,chiuso_il timestamptz,stampato_fino_al date,primary key(company_id,anno));
 create table fiscalita_periodi(company_id uuid,mese date,stato text,primary key(company_id,mese));`);
 await db.exec(readFileSync('supabase/migrations/20290313200000_ddt_carico_e_costi_provvisori.sql','utf8'));
 await db.exec(`create trigger trg_warehouse_movement_snapshot_unit_cost before insert on warehouse_movements
  for each row execute function warehouse_movement_snapshot_unit_cost();`);
 await db.exec(readFileSync('supabase/migrations/20290801080000_fattura_parziale_non_valorizza_residuo.sql','utf8'));
 await db.exec(readFileSync('docs/sql-proposte/ddt-prezzo-stock-cronologico.sql','utf8'));
}, 60000);
beforeEach(async () => {
 await db.exec(`truncate fiscalita_periodi,contabilita_esercizi,ddt_valorizzazioni,fattura_ddt_quantita,fattura_ddt,fatture_ricevute,ddt_consegne,ddt_operazioni_consegna,ddt_document_jobs,ddt_righe,ddt_ricezione,purchase_order_items,purchase_orders,order_items,warehouse_movements,warehouse_stock,warehouses,orders,suppliers,profiles,companies cascade;
 select set_config('test.user','${u}',false),set_config('test.company','${c}',false),set_config('test.office','true',false),set_config('test.blocked','false',false);
 insert into companies values('${c}'); insert into profiles values('${u}'); insert into orders values('${o}','${c}',null); insert into suppliers values('${s}','${c}','08236870963');
 insert into warehouses values('${wh}','${c}');
 insert into ddt_ricezione(id,company_id,supplier_id,numero_ddt,data_ricezione,destinazione,warehouse_id) values('${d}','${c}','${s}','B-1','2025-01-01','magazzino','${wh}');
 insert into ddt_righe(id,ddt_ricezione_id,company_id,descrizione,quantita,unita_misura) values('${r}','${d}','${c}','Tubo',10,'pz');
 insert into fatture_ricevute(id,company_id,fornitore_id,numero_fattura) values('${id(7)}','${c}','${s}','FT-1'),('${id(9)}','${c}','${s}','FT-2');`);
});
afterAll(async () => { await db?.close(); });

async function prepara() {
 await db.query('select ddt_conferma_consegna($1,$2,$3::jsonb)',[id(81),d,JSON.stringify([{riga_id:r,quantita:10,destinazione:'magazzino',warehouse_id:wh,crea_articolo:true}])]);
 const stock=(await db.query<{ id: string }>('select id from warehouse_stock')).rows[0].id;
 await db.query("update warehouse_movements set created_at='2025-01-01 09:00:00+00' where stock_item_id=$1",[stock]);
 return stock;
}
async function movimenti(stock: string) {
 await db.query(`insert into warehouse_movements(id,company_id,warehouse_id,stock_item_id,quantity,movement_type,order_id,unit_cost,costo_provvisorio,created_at)
 values($1,$2,$3,$4,4,'scarico',$5,0,true,'2025-01-02 09:00:00+00'),($6,$2,$3,$4,10,'carico',null,20,false,'2025-01-03 09:00:00+00');`,[id(82),c,wh,stock,o,id(83)]);
 await db.query('update warehouse_stock set quantity=16 where id=$1',[stock]);
}
const ricalcola = (stock: string) => db.query('select public.ddt_prezzo_stock($1,$2)',[c,stock]);

it('ricalcola lo scarico al medio storico e la giacenza al medio finale, senza duplicare movimenti', async () => {
 const stock=await prepara(); await movimenti(stock);
 expect((await db.query("select costo_provvisorio from warehouse_movements where movement_type='carico' and stock_item_id=$1 order by created_at limit 1",[stock])).rows).toEqual([{costo_provvisorio:false}]);
 await db.query('update ddt_righe set prezzo_unitario=10 where id=$1',[r]);
 await ricalcola(stock); await ricalcola(stock);
 expect((await db.query("select quantity,unit_cost::float8 prezzo,costo_provvisorio from warehouse_movements where movement_type='scarico'")).rows).toEqual([{quantity:'4',prezzo:10,costo_provvisorio:false}]);
 expect((await db.query('select quantity,unit_cost::float8 prezzo,prezzo_da_definire from warehouse_stock where id=$1',[stock])).rows).toEqual([{quantity:'16',prezzo:16.25,prezzo_da_definire:false}]);
 expect((await db.query('select count(*)::int n from warehouse_movements')).rows).toEqual([{n:3}]);
});
it('una fattura completa sostituisce il costo provvisorio del carico e ricalcola lo scarico', async () => {
 const stock=await prepara(); await movimenti(stock);
 await db.query("update warehouse_movements set costo_provvisorio=true where stock_item_id=$1 and movement_type='carico' and created_at='2025-01-01 09:00:00+00'",[stock]);
 await db.query('select ddt_valorizza_da_fattura($1,$2,$3::jsonb)',[d,id(7),JSON.stringify([{riga_id:r,quantita:10,prezzo_unitario:10}])]);
 await ricalcola(stock);
 expect((await db.query("select unit_cost::float8 prezzo,costo_provvisorio from warehouse_movements where stock_item_id=$1 and movement_type='carico' order by created_at limit 1",[stock])).rows).toEqual([{prezzo:10,costo_provvisorio:false}]);
 expect((await db.query('select unit_cost::float8 prezzo,costo_provvisorio from warehouse_movements where id=$1',[id(82)])).rows).toEqual([{prezzo:10,costo_provvisorio:false}]);
});
it('non considera definitivo il carico provvisorio se è fatturata solo una parte', async () => {
 const stock=await prepara(); await movimenti(stock);
 await db.query("update warehouse_movements set costo_provvisorio=true where stock_item_id=$1 and movement_type='carico' and created_at='2025-01-01 09:00:00+00'",[stock]);
 await db.query('select ddt_valorizza_da_fattura($1,$2,$3::jsonb)',[d,id(7),JSON.stringify([{riga_id:r,quantita:6,prezzo_unitario:10}])]);
 await ricalcola(stock);
 expect((await db.query("select costo_provvisorio from warehouse_movements where stock_item_id=$1 and movement_type='carico' order by created_at limit 1",[stock])).rows).toEqual([{costo_provvisorio:true}]);
 expect((await db.query('select costo_provvisorio from warehouse_movements where id=$1',[id(82)])).rows).toEqual([{costo_provvisorio:true}]);
});
it('non consolida un carico provvisorio se una quota fatturata ha uno storno', async () => {
 const stock=await prepara(); await movimenti(stock);
 await db.query('select ddt_valorizza_da_fattura($1,$2,$3::jsonb)',[d,id(7),JSON.stringify([{riga_id:r,quantita:10,prezzo_unitario:10}])]);
 await db.query("insert into fattura_ddt_quantita(id,company_id,fattura_id,ddt_riga,quantita_ddt,rettifica_di) values($1,$2,$3,$4,10,null),($5,$2,$6,$4,5,$1)",[id(84),c,id(7),r,id(85),id(9)]);
 await db.query("update warehouse_movements set costo_provvisorio=true,unit_cost=0 where stock_item_id=$1 and movement_type='carico' and created_at='2025-01-01 09:00:00+00'",[stock]);
 await db.query('update warehouse_movements set costo_provvisorio=true,unit_cost=0 where id=$1',[id(82)]);
 await ricalcola(stock);
 expect((await db.query("select unit_cost::float8 prezzo,costo_provvisorio from warehouse_movements where stock_item_id=$1 and movement_type='carico' order by created_at limit 1",[stock])).rows).toEqual([{prezzo:0,costo_provvisorio:true}]);
 expect((await db.query('select unit_cost::float8 prezzo,costo_provvisorio from warehouse_movements where id=$1',[id(82)])).rows).toEqual([{prezzo:0,costo_provvisorio:true}]);
});
it('uno storno successivo rende incerto lo stock senza riscrivere lo scarico già consolidato', async () => {
 const stock=await prepara(); await movimenti(stock);
 await db.query('select ddt_valorizza_da_fattura($1,$2,$3::jsonb)',[d,id(7),JSON.stringify([{riga_id:r,quantita:10,prezzo_unitario:10}])]);
 expect((await db.query('select unit_cost::float8 prezzo,costo_provvisorio from warehouse_movements where id=$1',[id(82)])).rows).toEqual([{prezzo:10,costo_provvisorio:false}]);
 await db.query("insert into fattura_ddt_quantita(id,company_id,fattura_id,ddt_riga,quantita_ddt,rettifica_di) values($1,$2,$3,$4,10,null),($5,$2,$6,$4,5,$1)",[id(84),c,id(7),r,id(85),id(9)]);
 await ricalcola(stock);
 expect((await db.query('select prezzo_da_definire from warehouse_stock where id=$1',[stock])).rows).toEqual([{prezzo_da_definire:true}]);
 expect((await db.query('select unit_cost::float8 prezzo,costo_provvisorio from warehouse_movements where id=$1',[id(82)])).rows).toEqual([{prezzo:10,costo_provvisorio:false}]);
});
it('fattura parziale non valorizza il residuo; a copertura completa rettifica lo scarico al medio storico', async () => {
 const stock=await prepara(); await movimenti(stock);
 const valorizza = (fattura:string,q:number) => db.query('select ddt_valorizza_da_fattura($1,$2,$3::jsonb)',[d,fattura,JSON.stringify([{riga_id:r,quantita:q,prezzo_unitario:10}])]);
 await valorizza(id(7),6);
 expect((await db.query('select prezzo_unitario from ddt_righe where id=$1',[r])).rows).toEqual([{prezzo_unitario:null}]);
 expect((await db.query('select costo_provvisorio from warehouse_movements where id=$1',[id(82)])).rows).toEqual([{costo_provvisorio:true}]);
 await valorizza(id(9),4);
 expect((await db.query('select unit_cost::float8 prezzo,costo_provvisorio from warehouse_movements where id=$1',[id(82)])).rows).toEqual([{prezzo:10,costo_provvisorio:false}]);
 expect((await db.query('select quantity,unit_cost::float8 prezzo from warehouse_stock where id=$1',[stock])).rows).toEqual([{quantity:'16',prezzo:16.25}]);
});
it('non riscrive scarichi o carichi di un esercizio chiuso', async () => {
 const stock=await prepara(); await movimenti(stock);
 await db.query("insert into contabilita_esercizi(company_id,anno,chiuso_il) values($1,2025,now())",[c]);
 await db.query('update ddt_righe set prezzo_unitario=10 where id=$1',[r]);
 expect((await db.query('select unit_cost::float8 prezzo,costo_provvisorio from warehouse_movements where id=$1',[id(82)])).rows).toEqual([{prezzo:0,costo_provvisorio:true}]);
 expect((await db.query<{ costo_ricalcolo_sospeso: string }>('select costo_ricalcolo_sospeso from warehouse_stock where id=$1',[stock])).rows[0].costo_ricalcolo_sospeso).toMatch(/periodo chiuso/);
});
it('non riscrive il giornale stampato o un mese fiscale chiuso', async () => {
 const stock=await prepara(); await movimenti(stock);
 await db.query("insert into contabilita_esercizi(company_id,anno,stampato_fino_al) values($1,2025,'2025-01-31')",[c]);
 await db.query('update ddt_righe set prezzo_unitario=10 where id=$1',[r]);
 expect((await db.query<{ costo_ricalcolo_sospeso: string }>('select costo_ricalcolo_sospeso from warehouse_stock where id=$1',[stock])).rows[0].costo_ricalcolo_sospeso).toMatch(/periodo chiuso o stampato/);
 await db.query('delete from contabilita_esercizi where company_id=$1',[c]);
 await db.query("insert into fiscalita_periodi values($1,'2025-01-01','chiuso')",[c]);
 await ricalcola(stock);
 expect((await db.query<{ costo_ricalcolo_sospeso: string }>('select costo_ricalcolo_sospeso from warehouse_stock where id=$1',[stock])).rows[0].costo_ricalcolo_sospeso).toMatch(/periodo chiuso o stampato/);
 expect((await db.query('select costo_provvisorio from warehouse_movements where id=$1',[id(82)])).rows).toEqual([{costo_provvisorio:true}]);
});
it('lascia in verifica gli scarichi se non si conosce il costo al momento dell’uscita', async () => {
 const stock=await prepara(); await movimenti(stock); await ricalcola(stock);
 expect((await db.query('select unit_cost::float8 prezzo,costo_provvisorio from warehouse_movements where id=$1',[id(82)])).rows).toEqual([{prezzo:0,costo_provvisorio:true}]);
 expect((await db.query<{ costo_ricalcolo_sospeso: string }>('select costo_ricalcolo_sospeso from warehouse_stock where id=$1',[stock])).rows[0].costo_ricalcolo_sospeso).toMatch(/costo.*da verificare/);
});
it('sospende se lo storico non coincide con la giacenza', async () => {
 const stock=await prepara(); await movimenti(stock); await db.query('update warehouse_stock set quantity=99 where id=$1',[stock]);
 await db.query('update ddt_righe set prezzo_unitario=10 where id=$1',[r]);
 expect((await db.query<{ costo_ricalcolo_sospeso: string }>('select costo_ricalcolo_sospeso from warehouse_stock where id=$1',[stock])).rows[0].costo_ricalcolo_sospeso).toMatch(/non coincide/);
 expect((await db.query('select costo_provvisorio from warehouse_movements where id=$1',[id(82)])).rows).toEqual([{costo_provvisorio:true}]);
});
it('attribuisce a due scarichi i due costi medi validi nelle rispettive date', async () => {
 const stock=await prepara(); await movimenti(stock);
 await db.query(`insert into warehouse_movements(id,company_id,warehouse_id,stock_item_id,quantity,movement_type,order_id,unit_cost,costo_provvisorio,created_at)
 values($1,$2,$3,$4,2,'scarico',$5,0,true,'2025-01-04 09:00:00+00')`,[id(84),c,wh,stock,o]);
 await db.query('update warehouse_stock set quantity=14 where id=$1',[stock]);
 await db.query('update ddt_righe set prezzo_unitario=10 where id=$1',[r]);
 expect((await db.query("select id,unit_cost::float8 prezzo from warehouse_movements where movement_type='scarico' order by created_at")).rows).toEqual([{id:id(82),prezzo:10},{id:id(84),prezzo:16.25}]);
 expect((await db.query('select quantity,unit_cost::float8 prezzo from warehouse_stock where id=$1',[stock])).rows).toEqual([{quantity:'14',prezzo:16.25}]);
});
it('non inventa la sequenza quando un carico e uno scarico hanno lo stesso orario', async () => {
 const stock=await prepara(); await movimenti(stock);
 await db.query("update warehouse_movements set created_at='2025-01-02 09:00:00+00' where id=$1",[id(83)]);
 await db.query('update ddt_righe set prezzo_unitario=10 where id=$1',[r]);
 expect((await db.query<{ costo_ricalcolo_sospeso: string }>('select costo_ricalcolo_sospeso from warehouse_stock where id=$1',[stock])).rows[0].costo_ricalcolo_sospeso).toMatch(/stesso orario/);
 expect((await db.query('select costo_provvisorio from warehouse_movements where id=$1',[id(82)])).rows).toEqual([{costo_provvisorio:true}]);
});
it('non assume una sequenza quando la ricezione del DDT è stata registrata in un altro giorno', async () => {
 const stock=await prepara(); await movimenti(stock);
 await db.query("update ddt_ricezione set data_ricezione='2024-12-30' where id=$1",[d]);
 await db.query('update ddt_righe set prezzo_unitario=10 where id=$1',[r]);
 expect((await db.query<{ costo_ricalcolo_sospeso: string }>('select costo_ricalcolo_sospeso from warehouse_stock where id=$1',[stock])).rows[0].costo_ricalcolo_sospeso).toMatch(/data effettiva/);
 expect((await db.query('select costo_provvisorio from warehouse_movements where id=$1',[id(82)])).rows).toEqual([{costo_provvisorio:true}]);
});
it('non modifica articoli appartenenti a un’altra azienda', async () => {
 const stock=await prepara(); await movimenti(stock);
 await db.query('select public.ddt_prezzo_stock($1,$2)',[id(999),stock]);
 expect((await db.query('select costo_provvisorio from warehouse_movements where id=$1',[id(82)])).rows).toEqual([{costo_provvisorio:true}]);
});
it('non espone la funzione interna a utenti anonimi o autenticati', async () => {
 expect((await db.query("select has_function_privilege('anon','public.ddt_prezzo_stock(uuid,uuid)','execute') a, has_function_privilege('authenticated','public.ddt_prezzo_stock(uuid,uuid)','execute') b")).rows).toEqual([{a:false,b:false}]);
});
