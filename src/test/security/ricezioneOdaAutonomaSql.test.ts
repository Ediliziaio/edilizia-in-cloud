import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
let db: PGlite;
const sql = readFileSync("supabase/migrations/20290420125000_magazzino_flussi_transazionali.sql", "utf8");
const source = (pattern: RegExp) => { const match = sql.match(pattern); if (!match) throw new Error("Funzione non trovata"); return match[0]; };

beforeAll(async () => {
 db = new PGlite(); await db.waitReady;
 await db.exec(`create role anon; create role authenticated; create schema auth;
 create function auth.uid() returns uuid language sql as $$select '${id(9)}'::uuid$$;
 create table warehouses(id uuid primary key);
 create table purchase_orders(id uuid primary key,company_id uuid,status text,oda_number text,supplier_id uuid,actual_delivery_date date,updated_at timestamptz);
 create table purchase_order_items(id uuid primary key,company_id uuid,purchase_order_id uuid,order_item_id uuid,stock_item_id uuid,quantity numeric,quantity_received numeric default 0,unit_of_measure text,unit_price numeric,discount_percent numeric default 0,received_date date);
 create table warehouse_stock(id uuid primary key,company_id uuid,warehouse_id uuid,tracking_mode text,unita_misura text,unit_cost numeric,quantity numeric,supplier_id uuid,last_delivery_date date,updated_at timestamptz);
 create table ddt_ricezione(id uuid primary key,company_id uuid,purchase_order_id uuid,warehouse_id uuid);
 create table goods_receipts(company_id uuid,order_item_id uuid,ddt_ricezione_id uuid,quantity_received numeric);
 create table warehouse_oda_scan_receipts_v3(id uuid primary key default gen_random_uuid(),company_id uuid,purchase_order_id uuid,purchase_order_item_id uuid,order_item_id uuid not null,quantity_received numeric,receipt_date date default current_date);
 create table warehouse_receipt_opening_balances_v4(company_id uuid,purchase_order_item_id uuid,quantity numeric);
 create table warehouse_receipt_reconciliations_v4(id uuid primary key,company_id uuid,source_hash text,result jsonb);
 create table warehouse_movements(id uuid primary key default gen_random_uuid(),stock_item_id uuid,movement_type text,quantity numeric,notes text,performed_by uuid,company_id uuid,warehouse_id uuid,unit_cost numeric);
 create table warehouse_scan_events(company_id uuid,user_id uuid,warehouse_id uuid,scanned_code text,scan_type text,resolved_stock_item_id uuid,resolution_status text,supplier_id uuid,purchase_order_id uuid,quantity numeric);
 create table stock_units(company_id uuid,stock_item_id uuid,serial_number text,status text,warehouse_id uuid,supplier_id uuid,purchase_ddt_ricezione_id uuid,purchase_date date,created_by uuid,purchase_price numeric);
 create table order_items(id uuid primary key,quantity numeric,warehouse_reserved_quantity numeric,quantity_received numeric,fulfillment_status text,last_goods_receipt_date timestamptz);
 create table company_costs(order_id uuid);
 create function public.crea_costo_da_ricezione_oda() returns trigger language plpgsql as $$begin if new.status='ricevuto' and old.status is distinct from new.status then insert into company_costs values(new.id); end if; return new; end$$;
 create trigger simulated_legacy_cost after update of status on purchase_orders for each row execute function public.crea_costo_da_ricezione_oda();
 create table warehouse_operation_requests(company_id uuid,request_id uuid,actor_id uuid,operation text,payload jsonb,response jsonb,primary key(company_id,request_id));
 create function warehouse_access_v2(c uuid,p text) returns void language plpgsql as $$begin if c is distinct from '${id(1)}'::uuid or current_setting('test.denied',true)='yes' then raise exception 'non autorizzato' using errcode='42501';end if;end$$;
 create function warehouse_location_access_v3(c uuid,w uuid) returns void language plpgsql as $$begin if w is distinct from '${id(2)}'::uuid then raise exception 'deposito non autorizzato' using errcode='42501'; end if;end$$;
 create function warehouse_claim_v2(c uuid,k uuid,op text,p jsonb) returns jsonb language plpgsql as $$declare r warehouse_operation_requests;begin
 if k is null then raise exception 'Manca chiave';end if;
 insert into warehouse_operation_requests(company_id,request_id,actor_id,operation,payload) values(c,k,auth.uid(),op,p) on conflict do nothing;
 select * into r from warehouse_operation_requests where company_id=c and request_id=k for update;
 if r.actor_id is distinct from auth.uid() or r.operation is distinct from op or r.payload is distinct from p then raise exception 'chiave diversa';end if;return r.response;end$$;
 create function unita_confrontabile(t text) returns text language sql as $$select t$$;
 create function riga_e_su_misura(u uuid) returns boolean language sql as $$select false$$;
 create function warehouse_effective_reserve_v2(text,numeric,numeric) returns numeric language sql as $$select 0::numeric$$;
 insert into warehouses values('${id(2)}');
 insert into purchase_orders(id,company_id,status,oda_number) values('${id(3)}','${id(1)}','confermato','TEST');
 insert into warehouse_stock(id,company_id,warehouse_id,tracking_mode,unita_misura,unit_cost,quantity) values('${id(4)}','${id(1)}','${id(2)}','fungible','m',10,0);
 insert into purchase_order_items(id,company_id,purchase_order_id,stock_item_id,quantity,unit_of_measure,unit_price) values('${id(5)}','${id(1)}','${id(3)}','${id(4)}',10,'m',10);`);
 await db.exec(source(/CREATE OR REPLACE FUNCTION public\.receive_from_oda_via_scans\([\s\S]*?\nEND \$\$;/).replace("PERFORM public.warehouse_location_access_v3(c,p_warehouse_id);", "PERFORM public.warehouse_location_access_v3(c,p_warehouse_id); PERFORM public.warehouse_receipt_assert_v4(p_oda_id);"));
 await db.exec(source(/CREATE OR REPLACE FUNCTION public\.warehouse_receipt_totals_v4\([\s\S]*?\n\$\$;/));
 await db.exec(source(/CREATE OR REPLACE FUNCTION public\.warehouse_receipt_assert_v4\([\s\S]*?\nEND \$\$;/));
 await db.exec(readFileSync("docs/sql-proposte/ricezione-oda-autonoma.sql", "utf8"));
 await db.exec(readFileSync("docs/sql-proposte/ricezione-oda-autonoma.sql", "utf8"));
}, 60000);
afterAll(async () => { await db?.close(); });
const scans = (quantity: number, expected = 0) => JSON.stringify([{ stock_item_id: id(4), oda_item_id: id(5), quantity, expected_received: expected, serial_numbers: [] }]);
const ricevi = (quantity: number, key: number, date = "2026-11-30", expected = 0) => db.query("select warehouse_receive_oda_autonoma($1,$2,$3::jsonb,$4,$5,$6)", [id(3), id(2), scans(quantity,expected), date, id(key), "Nota di prova"]);
it("riceve parzialmente senza DDT, conserva decimali e rende idempotente il retry", async () => {
 await ricevi(2.5, 6); await ricevi(2.5, 6);
 expect((await db.query("select quantity from warehouse_stock")).rows).toEqual([{quantity:"2.5"}]);
 expect((await db.query("select quantity from warehouse_movements")).rows).toEqual([{quantity:"2.5"}]);
 expect((await db.query("select count(*)::int as n from warehouse_oda_scan_receipts_v3 r join warehouse_movements m on m.id=r.movimento_id")).rows).toEqual([{n:1}]);
 expect((await db.query("select quantity_received,order_item_id,request_id,receipt_date::text from warehouse_oda_scan_receipts_v3")).rows).toEqual([{ quantity_received:"2.5",order_item_id:null,request_id:id(6),receipt_date:"2026-11-30" }]);
 expect((await db.query("select scanned from warehouse_receipt_totals_v4($1)",[id(3)])).rows).toEqual([{scanned:"2.5"}]);
 expect((await db.query("select count(*)::int as n from ddt_ricezione")).rows).toEqual([{n:0}]);
 await expect(ricevi(3,6)).rejects.toThrow("chiave diversa");
 await expect(ricevi(2.5,6,"2026-11-29")).rejects.toThrow("chiave diversa");
});
it("rifiuta permessi e quantità superiori al residuo, senza alterare la giacenza", async () => {
 await db.exec("select set_config('test.denied','yes',false)");
 await expect(ricevi(1,7)).rejects.toThrow("non autorizzato");
 await db.exec("select set_config('test.denied','no',false)");
 await expect(ricevi(8,7,"2026-11-30",2.5)).rejects.toThrow("supera il residuo");
 expect((await db.query("select quantity from warehouse_stock")).rows).toEqual([{quantity:"2.5"}]);
 await ricevi(7.5,7,"2026-11-30",2.5);
 expect((await db.query("select quantity from warehouse_stock")).rows).toEqual([{quantity:"10.0"}]);
 expect((await db.query("select * from company_costs")).rows).toEqual([]);
});
it("non riscrive un saldo storico autonomo non riconciliato", async () => {
 await db.exec(`insert into purchase_orders(id,company_id,status,oda_number) values('${id(20)}','${id(1)}','confermato','STORICO');
 insert into purchase_order_items(id,company_id,purchase_order_id,stock_item_id,quantity,quantity_received,unit_of_measure,unit_price) values('${id(21)}','${id(1)}','${id(20)}','${id(4)}',10,3,'m',10);`);
 const righe = JSON.stringify([{ stock_item_id: id(4), oda_item_id: id(21), quantity: 1, expected_received: 3, serial_numbers: [] }]);
 await expect(db.query("select warehouse_receive_oda_autonoma($1,$2,$3::jsonb,$4,$5,$6)", [id(20),id(2),righe,"2026-11-30",id(22),null])).rejects.toThrow("riconciliare");
 expect((await db.query("select quantity_received from purchase_order_items where id=$1",[id(21)])).rows).toEqual([{quantity_received:"3"}]);
});
it("rifiuta righe senza riferimento all'ordine ed evita effetti sulla commessa", async () => {
 await expect(db.query("select warehouse_receive_oda_autonoma($1,$2,$3::jsonb,$4,$5,$6)", [id(3),id(2),JSON.stringify([{ stock_item_id:id(4),quantity:1,expected_received:0 }]),"2026-11-30",id(23),null])).rejects.toThrow("Ogni riga");
 await db.exec(`insert into purchase_orders(id,company_id,status,oda_number) values('${id(30)}','${id(1)}','confermato','COMMESSA');
 insert into order_items(id,quantity,warehouse_reserved_quantity,quantity_received,fulfillment_status) values('${id(31)}',4,0,0,'not_started');
 insert into purchase_order_items(id,company_id,purchase_order_id,order_item_id,stock_item_id,quantity,quantity_received,unit_of_measure,unit_price) values('${id(32)}','${id(1)}','${id(30)}','${id(31)}','${id(4)}',4,0,'m',10);`);
 const righe=JSON.stringify([{stock_item_id:id(4),oda_item_id:id(32),quantity:4,expected_received:0,serial_numbers:[]}]);
 await db.query("select warehouse_receive_oda_autonoma($1,$2,$3::jsonb,$4,$5,$6)",[id(30),id(2),righe,"2026-11-30",id(33),null]);
 expect((await db.query("select quantity_received,warehouse_reserved_quantity,fulfillment_status from order_items where id=$1",[id(31)])).rows).toEqual([{quantity_received:"0",warehouse_reserved_quantity:"0",fulfillment_status:"not_started"}]);
 expect((await db.query("select * from company_costs")).rows).toEqual([]);
});
it("gestisce una riga storica con ricevuto nullo senza perdere la quantità", async () => {
 await db.exec(`insert into purchase_orders(id,company_id,status,oda_number) values('${id(40)}','${id(1)}','confermato','NULL');
 insert into purchase_order_items(id,company_id,purchase_order_id,stock_item_id,quantity,quantity_received,unit_of_measure,unit_price) values('${id(41)}','${id(1)}','${id(40)}','${id(4)}',4,null,'m',10);`);
 const righe=JSON.stringify([{stock_item_id:id(4),oda_item_id:id(41),quantity:2,expected_received:0,serial_numbers:[]}]);
 await db.query("select warehouse_receive_oda_autonoma($1,$2,$3::jsonb,$4,$5,$6)",[id(40),id(2),righe,"2026-11-29",id(42),null]);
 expect((await db.query("select quantity_received,received_date::text from purchase_order_items where id=$1",[id(41)])).rows).toEqual([{quantity_received:"2",received_date:"2026-11-29"}]);
});
