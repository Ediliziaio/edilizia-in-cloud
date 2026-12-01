import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

const company = "00000000-0000-4000-a000-000000000001";
const oda = "00000000-0000-4000-a000-000000000002";
const ddt = "00000000-0000-4000-a000-000000000003";
const item = "00000000-0000-4000-a000-000000000004";
const stock = "00000000-0000-4000-a000-000000000005";
const warehouse = "00000000-0000-4000-a000-000000000006";
let db: PGlite;

beforeAll(async () => {
 db = new PGlite(); await db.waitReady;
 await db.exec(`create schema auth;
 create function auth.uid() returns uuid language sql as $$select '${company}'::uuid$$;
 create function get_my_company_id() returns uuid language sql as $$select '${company}'::uuid$$;
 create function utente_bloccato() returns boolean language sql as $$select false$$;
 create function utente_e_cliente_esterno() returns boolean language sql as $$select false$$;
 create function has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select $3='${company}'::uuid and position($2 in coalesce(current_setting('test.perm',true),'')) > 0$$;
 create function e_super_admin_dentro(uuid) returns boolean language sql as $$select false$$;
 create table purchase_orders(id uuid primary key, company_id uuid, supplier_id uuid, oda_number text, order_id uuid, ticket_id uuid, status text, actual_delivery_date date, updated_at timestamptz);
 create table purchase_order_items(id uuid primary key, purchase_order_id uuid, quantity numeric, quantity_received numeric, order_item_id uuid, stock_item_id uuid, received_date date);
 create table ddt_ricezione(id uuid primary key default gen_random_uuid(), company_id uuid, purchase_order_id uuid, numero_ddt text, data_ricezione date, stato text, note text, source text, warehouse_id uuid, ddt_file_url text, created_by uuid, quantita_ricevuta numeric, destinazione text default 'magazzino');
 create table warehouse_stock(id uuid primary key, company_id uuid, quantity numeric, supplier_id uuid, warehouse_id uuid, last_delivery_date date, updated_at timestamptz);
 create table warehouse_movements(stock_item_id uuid, movement_type text, quantity numeric, notes text, performed_by uuid, company_id uuid, warehouse_id uuid, order_id uuid, order_item_id uuid);`);
 await db.exec(readFileSync("src/test/fixtures/oda_registra_arrivo_prima_bug65.sql", "utf8"));
 await db.exec(readFileSync("supabase/patches/bug65_ddt_destinazione.sql", "utf8"));
}, 60000);
beforeEach(async () => {
 await db.exec(`truncate purchase_orders, purchase_order_items, ddt_ricezione, warehouse_stock, warehouse_movements;
 insert into purchase_orders(id,company_id,oda_number,status) values('${oda}','${company}','TEST','confermato');
 insert into purchase_order_items(id,purchase_order_id,quantity,quantity_received) values('${item}','${oda}',10,0);
 insert into ddt_ricezione(id,company_id,purchase_order_id,numero_ddt,quantita_ricevuta,destinazione,warehouse_id) values('${ddt}','${company}','${oda}','TEST-DDT',0,'magazzino','${warehouse}');
 insert into warehouse_stock(id,company_id,quantity,warehouse_id) values('${stock}','${company}',5,'${warehouse}');
 select set_config('test.perm','',false);`);
});
afterAll(async () => { await db?.close(); });
const ricevi = () => db.query(`select * from oda_registra_arrivo($1,$2::jsonb,p_warehouse_id=>$3,p_ddt_id=>$4)`, [oda, JSON.stringify([{ item_id:item, quantity:2.5, stock_item_id:stock }]), warehouse, ddt]);

it("riproduce il movimento arrotondato prima della correzione", async () => {
 await ricevi();
 expect((await db.query("select quantity from warehouse_movements")).rows).toEqual([{quantity:"3"}]);
 expect((await db.query("select quantity from warehouse_stock")).rows).toEqual([{quantity:"7.5"}]);
});
it("richiede permessi e conserva la quantità decimale dopo la correzione", async () => {
 const patch = readFileSync("docs/sql-proposte/oda-arrivo-permessi-decimali.sql", "utf8");
 await db.exec(patch); await db.exec(patch);
 await expect(ricevi()).rejects.toThrow("permesso di registrare");
 await db.exec("select set_config('test.perm','can_manage_purchasing',false)");
 await expect(ricevi()).rejects.toThrow("permesso di caricare");
 expect((await db.query("select quantity_received from purchase_order_items")).rows).toEqual([{quantity_received:"0"}]);
 await db.exec("select set_config('test.perm','can_edit_warehouse',false)");
 await ricevi();
 expect((await db.query("select quantity from warehouse_movements")).rows).toEqual([{quantity:"2.5"}]);
 expect((await db.query("select quantity from warehouse_stock")).rows).toEqual([{quantity:"7.5"}]);
});
it("non modifica un ordine appartenente a un'altra azienda", async () => {
 await db.exec("select set_config('test.perm','can_edit_warehouse',false)");
 await db.exec("update purchase_orders set company_id='00000000-0000-4000-a000-000000000099'");
 await expect(ricevi()).rejects.toThrow("Ordine non valido");
 expect((await db.query("select quantity from warehouse_stock")).rows).toEqual([{quantity:"5"}]);
 expect((await db.query("select quantity from warehouse_movements")).rows).toEqual([]);
});
it("nega il carico anche con DDT cantiere quando la guardia BUG-65 non è installata", async () => {
 await db.exec(readFileSync("src/test/fixtures/oda_registra_arrivo_prima_bug65.sql", "utf8"));
 await db.exec(readFileSync("docs/sql-proposte/oda-arrivo-permessi-decimali.sql", "utf8"));
 await db.exec("update ddt_ricezione set destinazione='cantiere'; select set_config('test.perm','can_manage_purchasing',false)");
 await expect(ricevi()).rejects.toThrow("permesso di caricare");
 expect((await db.query("select quantity from warehouse_stock")).rows).toEqual([{quantity:"5"}]);
 expect((await db.query("select * from warehouse_movements")).rows).toEqual([]);
});
