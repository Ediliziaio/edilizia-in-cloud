import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll,beforeAll,beforeEach,expect,it } from 'vitest';
const id=(n:number)=>`00000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
let db:PGlite;
beforeAll(async()=>{
 db=new PGlite();await db.waitReady;
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create schema private;
 create function auth.uid() returns uuid language sql as $$select '${id(9)}'::uuid$$;
 create function public.utente_bloccato() returns boolean language sql as $$select false$$;
 create function public.utente_e_cliente_esterno() returns boolean language sql as $$select false$$;
 create function public.utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;
 create function public.user_can_access_company(uuid) returns boolean language sql as $$select $1='${id(1)}'::uuid$$;
 create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select current_setting('test.denied',true) is distinct from 'yes'$$;
 create function public.e_super_admin_dentro(uuid) returns boolean language sql as $$select false$$;
 create function public.warehouse_access_v2(uuid,text) returns void language plpgsql as $$begin if current_setting('test.denied',true)='yes' then raise exception 'negato'; end if; end$$;
 create function public.warehouse_location_access_v3(uuid,uuid) returns void language plpgsql as $$begin if $2<>'${id(2)}'::uuid then raise exception 'deposito negato';end if;end$$;
 create function public.e_nota_credito_ricevuta(text) returns boolean language sql as $$select coalesce($1='TD04',false)$$;
 create function public.e_autofattura_ricevuta(text) returns boolean language sql as $$select coalesce($1='TD17',false)$$;
 create function public.fattura_numero(text) returns numeric language sql as $$select nullif($1,'')::numeric$$;
 create function public.fattura_unita(text) returns text language sql as $$select lower(coalesce($1,''))$$;
 create table companies(id uuid primary key);
 create table fatture_ricevute(id uuid primary key,company_id uuid,fornitore_id uuid,tipo_documento text,righe jsonb,stato text);
 create table purchase_orders(id uuid primary key,company_id uuid,supplier_id uuid);
 create table purchase_order_items(id uuid primary key,company_id uuid,purchase_order_id uuid,stock_item_id uuid,unit_of_measure text,description text,sku text);
 create table warehouse_stock(id uuid primary key,company_id uuid);
 create table warehouse_movements(id uuid primary key,company_id uuid,stock_item_id uuid,warehouse_id uuid,movement_type text,quantity numeric,unit_cost numeric,created_at timestamptz default now());
 create table warehouse_oda_scan_receipts_v3(id uuid primary key,company_id uuid,purchase_order_id uuid,purchase_order_item_id uuid,movimento_id uuid,warehouse_id uuid,request_id uuid,ddt_ricezione_id uuid,quantity_received numeric,receipt_date date default current_date);
 create table ricezione_autonoma_ddt_quote(company_id uuid,ricezione_id uuid);
 create table fattura_ddt(company_id uuid,fattura_ricevuta_id uuid);
 create table fattura_ddt_quantita(company_id uuid,fattura_id uuid);
 create table ddt_valorizzazioni(company_id uuid,fattura_id uuid);
 create table warehouse_operation_requests(company_id uuid,request_id uuid,actor_id uuid,operation text,payload jsonb,response jsonb,primary key(company_id,request_id));
 create function warehouse_claim_v2(c uuid,k uuid,op text,p jsonb) returns jsonb language plpgsql set search_path=public as $$declare r warehouse_operation_requests;begin
 if k is null then raise exception 'Manca chiave';end if;
 insert into warehouse_operation_requests(company_id,request_id,actor_id,operation,payload) values(c,k,auth.uid(),op,p) on conflict do nothing;
 select * into r from warehouse_operation_requests where company_id=c and request_id=k for update;
 if r.actor_id is distinct from auth.uid() or r.operation is distinct from op or r.payload is distinct from p then raise exception 'chiave diversa';end if;return r.response;end$$;`);
 await db.exec(readFileSync('docs/sql-proposte/fattura-ricezione-autonoma-senza-ddt.sql','utf8'));
 await db.exec(readFileSync('docs/sql-proposte/fattura-ricezione-autonoma-senza-ddt.sql','utf8'));
 await db.exec(readFileSync('docs/sql-proposte/fattura-ricezione-autonoma-rettifica.sql','utf8'));
 await db.exec(readFileSync('docs/sql-proposte/fattura-ricezione-autonoma-rettifica.sql','utf8'));
},60000);
beforeEach(async()=>{
 await db.exec(`truncate fattura_ricezione_autonoma_rettifiche,fattura_ricezione_autonoma_quote,companies,fatture_ricevute,purchase_orders,purchase_order_items,warehouse_stock,warehouse_movements,warehouse_oda_scan_receipts_v3,ricezione_autonoma_ddt_quote,fattura_ddt,fattura_ddt_quantita,ddt_valorizzazioni,warehouse_operation_requests;
 insert into companies values('${id(1)}');
 insert into fatture_ricevute values('${id(10)}','${id(1)}','${id(3)}','TD01','[{"numero_linea":1,"quantita":4,"unita_misura":"m","imponibile":40}]','ricevuta'),('${id(11)}','${id(1)}','${id(3)}','TD01','[{"numero_linea":1,"quantita":6,"unita_misura":"m","imponibile":120}]','ricevuta');
 insert into purchase_orders values('${id(4)}','${id(1)}','${id(3)}');
 insert into purchase_order_items values('${id(5)}','${id(1)}','${id(4)}','${id(6)}','m','Guarnizione','G1');
 insert into warehouse_stock values('${id(6)}','${id(1)}');
 insert into warehouse_movements values('${id(7)}','${id(1)}','${id(6)}','${id(2)}','carico',10,10,now());
 insert into warehouse_oda_scan_receipts_v3 values('${id(8)}','${id(1)}','${id(4)}','${id(5)}','${id(7)}','${id(2)}','${id(12)}',null,10,current_date);
 select set_config('test.denied','no',false);`);
});
afterAll(async()=>await db.close());
const associa=(f:number,q:number,key:number)=>db.query('select public.fattura_collega_ricezione_autonoma($1,$2,$3,$4,$5,true) result',[id(f),'1',id(8),q,id(key)]);
it('associa due fatture parziali, ricava prezzo netto e retry non crea carichi o duplicati',async()=>{
 const a=await associa(10,4,20), b=await associa(10,4,20); expect(a.rows).toEqual(b.rows);
 await associa(11,6,21);
 expect((await db.query('select quantita,prezzo_unitario from fattura_ricezione_autonoma_quote order by fattura_id')).rows).toEqual([{quantita:'4',prezzo_unitario:'10.0000000000000000'},{quantita:'6',prezzo_unitario:'20.0000000000000000'}]);
 expect((await db.query('select count(*)::int n,sum(quantity)::int q from warehouse_movements')).rows).toEqual([{n:1,q:10}]);
 await expect(associa(10,3,20)).rejects.toThrow('chiave diversa');
});
it('blocca quantità eccessive e nuovi riferimenti DDT evitando doppie imputazioni',async()=>{
 await expect(associa(10,5,20)).rejects.toThrow('residuo');
 await associa(10,4,20);
 await expect(db.query('insert into ricezione_autonoma_ddt_quote values($1,$2)',[id(1),id(8)])).rejects.toThrow('già collegata');
 await expect(db.query('insert into fattura_ddt values($1,$2)',[id(1),id(10)])).rejects.toThrow('già collegata');
 await expect(db.query('insert into fattura_ddt_quantita values($1,$2)',[id(1),id(10)])).rejects.toThrow('già collegata');
 await expect(db.query('update fatture_ricevute set righe=\'[]\' where id=$1',[id(10)])).rejects.toThrow('già collegate');
});
it('nega permessi, fornitori diversi, unità errate e note di credito',async()=>{
 await db.exec("select set_config('test.denied','yes',false)");await expect(associa(10,1,20)).rejects.toThrow('Non puoi');
 await db.exec("select set_config('test.denied','no',false)");
 await db.query('update fatture_ricevute set fornitore_id=$1 where id=$2',[id(99),id(10)]);await expect(associa(10,1,20)).rejects.toThrow('non coincidono');
 await db.query('update fatture_ricevute set fornitore_id=$1,tipo_documento=\'TD04\' where id=$2',[id(3),id(10)]);await expect(associa(10,1,20)).rejects.toThrow('note di credito');
 await db.query('update fatture_ricevute set tipo_documento=\'TD01\',righe=\'[{"quantita":4,"unita_misura":"pz","imponibile":40}]\' where id=$1',[id(10)]);await expect(associa(10,1,20)).rejects.toThrow('unità');
});
it.each(['rifiutata','scartata','annullata','eliminata'])('rifiuta il documento %s',async stato=>{
 await db.query('update fatture_ricevute set stato=$1 where id=$2',[stato,id(10)]);
 await expect(associa(10,1,20)).rejects.toThrow('Fattura non disponibile');
});
it('rifiuta autofatture e blocca modifiche invalidanti dopo la riconciliazione',async()=>{
 await db.query("update fatture_ricevute set tipo_documento='TD17' where id=$1",[id(10)]);
 await expect(associa(10,1,20)).rejects.toThrow('Fattura non disponibile');
 await db.query("update fatture_ricevute set tipo_documento='TD01' where id=$1",[id(10)]);await associa(10,1,20);
 await expect(db.query("update fatture_ricevute set stato='rifiutata' where id=$1",[id(10)])).rejects.toThrow('già collegate');
});
it('non associa senza conferma esplicita e memorizza la conferma',async()=>{
 await expect(db.query('select public.fattura_collega_ricezione_autonoma($1,$2,$3,$4,$5,false)',[id(10),'1',id(8),1,id(20)])).rejects.toThrow('Conferma esplicitamente');
 await associa(10,1,20);
 expect((await db.query('select identita_confermata from fattura_ricezione_autonoma_quote')).rows).toEqual([{identita_confermata:true}]);
});
it('rettifica tracciata con nota di credito, doppio retry e riallocazione del residuo',async()=>{
 await associa(10,4,20);
 await db.query(`insert into fatture_ricevute values($1,$2,$3,'TD04','[{"numero_linea":1,"quantita":2,"unita_misura":"m","imponibile":20}]','ricevuta')`,[id(30),id(1),id(3)]);
 const q=(await db.query<{id:string}>('select id from fattura_ricezione_autonoma_quote')).rows[0].id;
 const rettifica=()=>db.query('select public.fattura_rettifica_ricezione_autonoma($1,2,$2,$3,$4,$5,true) result',[q,'Errore quantità',id(30),'1',id(31)]);
 const a=await rettifica(),b=await rettifica();expect(a.rows).toEqual(b.rows);
 expect((await db.query('select quantita,nota_credito_id from fattura_ricezione_autonoma_rettifiche')).rows).toEqual([{quantita:'2',nota_credito_id:id(30)}]);
 expect((await db.query('select quantita from fattura_ricezione_autonoma_quote')).rows).toEqual([{quantita:'4'}]);
 await expect(db.query('select public.fattura_rettifica_ricezione_autonoma($1,3,$2,$3,$4,$5,true)',[q,'Troppo',id(30),'1',id(32)])).rejects.toThrow('quota residua');
 await expect(db.query('insert into fattura_ddt values($1,$2)',[id(1),id(30)])).rejects.toThrow('già collegata');
 await expect(db.query("update fatture_ricevute set stato='annullata' where id=$1",[id(30)])).rejects.toThrow('già collegate');
});
it('blocca nota di credito con prezzo diverso o già imputata a DDT',async()=>{
 await associa(10,4,20);
 await db.query(`insert into fatture_ricevute values($1,$2,$3,'TD04','[{"numero_linea":1,"quantita":2,"unita_misura":"m","imponibile":19}]','ricevuta')`,[id(30),id(1),id(3)]);
 const q=(await db.query<{id:string}>('select id from fattura_ricezione_autonoma_quote')).rows[0].id;
 const call=()=>db.query('select public.fattura_rettifica_ricezione_autonoma($1,2,$2,$3,$4,$5,true)',[q,'Nota',id(30),'1',id(31)]);
 await expect(call()).rejects.toThrow('prezzo');
 await db.query('insert into fattura_ddt values($1,$2)',[id(1),id(30)]);
 await expect(call()).rejects.toThrow('Nota già collegata');
});
it('nota di credito non rende nuovamente allocabile la quantità della fattura originaria',async()=>{
 await associa(10,4,20);
 await db.query(`insert into fatture_ricevute values($1,$2,$3,'TD04','[{"numero_linea":1,"quantita":4,"unita_misura":"m","imponibile":40}]','ricevuta')`,[id(30),id(1),id(3)]);
 const q=(await db.query<{id:string}>('select id from fattura_ricezione_autonoma_quote')).rows[0].id;
 await db.query('select public.fattura_rettifica_ricezione_autonoma($1,4,$2,$3,$4,$5,true)',[q,'Storno',id(30),'1',id(31)]);
 await expect(associa(10,1,32)).rejects.toThrow('residuo');
});
it('una correzione manuale totale rende riassociabile la quantità senza cancellare la storia',async()=>{
 await associa(10,4,20);
 const q=(await db.query<{id:string}>('select id from fattura_ricezione_autonoma_quote')).rows[0].id;
 await db.query('select public.fattura_rettifica_ricezione_autonoma($1,4,$2,null,null,$3,false)',[q,'Associazione errata',id(31)]);
 await associa(10,4,32);
 expect((await db.query('select count(*)::int n,sum(quantita)::int q from fattura_ricezione_autonoma_quote')).rows).toEqual([{n:2,q:8}]);
 expect((await db.query('select count(*)::int n,sum(quantita)::int q from fattura_ricezione_autonoma_rettifiche')).rows).toEqual([{n:1,q:4}]);
 expect((await db.query('select count(*)::int n from warehouse_movements')).rows).toEqual([{n:1}]);
});
it('protegge quantità e data fisiche dopo il collegamento, ma consente aggiornamento costo',async()=>{
 await associa(10,4,20);
 await expect(db.query('update warehouse_oda_scan_receipts_v3 set quantity_received=9 where id=$1',[id(8)])).rejects.toThrow('collegata');
 await expect(db.query('update warehouse_movements set quantity=9 where id=$1',[id(7)])).rejects.toThrow('collegato');
 await db.query('update warehouse_movements set unit_cost=16 where id=$1',[id(7)]);
 expect((await db.query('select quantity,unit_cost from warehouse_movements')).rows).toEqual([{quantity:'10',unit_cost:'16'}]);
});
it('nota di credito richiede conferma esplicita e tracciata dello stesso articolo',async()=>{
 await associa(10,4,20);
 await db.query(`insert into fatture_ricevute values($1,$2,$3,'TD04','[{"numero_linea":1,"quantita":2,"unita_misura":"m","imponibile":20}]','ricevuta')`,[id(30),id(1),id(3)]);
 const q=(await db.query<{id:string}>('select id from fattura_ricezione_autonoma_quote')).rows[0].id;
 await expect(db.query('select public.fattura_rettifica_ricezione_autonoma($1,2,$2,$3,$4,$5,false)',[q,'Storno',id(30),'1',id(31)])).rejects.toThrow('Conferma esplicitamente');
 await db.query('select public.fattura_rettifica_ricezione_autonoma($1,2,$2,$3,$4,$5,true)',[q,'Storno',id(30),'1',id(31)]);
 expect((await db.query('select identita_confermata from fattura_ricezione_autonoma_rettifiche')).rows).toEqual([{identita_confermata:true}]);
});
it('non lascia alterare fornitore, articolo e unità anche dopo rettifica totale della quota',async()=>{
 await associa(10,4,20);
 await expect(db.query('update purchase_orders set supplier_id=$1 where id=$2',[id(99),id(4)])).rejects.toThrow('Ordine collegato');
 await expect(db.query('update purchase_order_items set stock_item_id=$1 where id=$2',[id(99),id(5)])).rejects.toThrow('Ordine collegato');
 await expect(db.query("update purchase_order_items set unit_of_measure='pz' where id=$1",[id(5)])).rejects.toThrow('Ordine collegato');
 await expect(db.query("update purchase_order_items set description='Altra' where id=$1",[id(5)])).rejects.toThrow('Ordine collegato');
 const q=(await db.query<{id:string}>('select id from fattura_ricezione_autonoma_quote')).rows[0].id;
 await db.query('select public.fattura_rettifica_ricezione_autonoma($1,4,$2,null,null,$3,false)',[q,'Errato',id(31)]);
 await expect(db.query("update purchase_order_items set unit_of_measure='pz' where id=$1",[id(5)])).rejects.toThrow('Ordine collegato');
});
