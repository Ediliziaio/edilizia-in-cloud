// Chiusura dei buchi nativi del Magazzino (20300131021500) provata sui corpi
// esatti: quelli di produzione (fixture catturata il 07/12/2026) e quelli della
// ricostruzione da zero (20270616100000, coi commenti). Per ogni strada: chi
// non ha il permesso del magazzino viene fermato con 42501 senza effetti, chi
// ce l'ha lavora come prima; proprietario, modo e diritti restano identici.
import { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const C = id(1), U = id(2), W1 = id(3), W2 = id(4), S1 = id(5), A1 = id(6), O1 = id(7), R1 = id(8), FOREIGN = id(99);
const md5 = (s: string) => createHash("md5").update(s).digest("hex");
const migrationBase = readFileSync("supabase/migrations/20300131021500_magazzino_buchi_nativi_chiusi.sql", "utf8");
const migrationRientro = readFileSync("supabase/migrations/20300131030900_permessi_rientro_dopo_saldi.sql", "utf8");
const migration = migrationBase + "\n" + migrationRientro;
const migrationScansioni = readFileSync("supabase/migrations/20300131021600_magazzino_carico_scansioni_chiuso.sql", "utf8");
const fixture = readFileSync("src/test/fixtures/magazzino-buchi-native.sql", "utf8");
const fixtureComandi = readFileSync("src/test/fixtures/magazzino-comandi-native.sql", "utf8");
const migrationComandi = readFileSync("supabase/migrations/20300131021800_action_permissions_magazzino_commands.sql", "utf8");
const comandoDefinition = (name: string) => {
 const match = new RegExp(`CREATE OR REPLACE FUNCTION (?:private|public)\\.${name}\\([\\s\\S]*?\\$function\\$;`).exec(fixtureComandi);
 if (!match) throw Error(`${name} assente dalla fixture dei comandi`);
 return match[0].slice(0, -1);
};
const migrationBody = (file: string, name: string) => {
 const text = readFileSync(`supabase/migrations/${file}`, "utf8");
 const start = text.search(new RegExp(`FUNCTION\\s+public\\.${name}\\s*\\(`, "i"));
 const delimiter = /\bAS\s+(\$[a-zA-Z0-9_]*\$)/i.exec(text.slice(start))!;
 const from = start + delimiter.index + delimiter[0].length;
 return text.slice(from, text.indexOf(delimiter[1], from));
};
const prodDefinition = (name: string) => {
 const match = new RegExp(`CREATE OR REPLACE FUNCTION private\\.${name}\\([\\s\\S]*?\\$function\\$\\n;`).exec(fixture);
 if (!match) throw Error(`${name} assente dalla fixture`);
 return match[0].slice(0, -2);
};
const withBody = (definition: string, body: string) => definition.replace(/AS \$function\$[\s\S]*\$function\$$/, () => `AS $function$${body}$function$`);
const rlsCopy = (definition: string) => definition.replace(/commercial_raw_rpc_/, "commercial_rls_rpc_").replace(" SECURITY DEFINER\n", "\n");
const rientroRls = (definition: string) => rlsCopy(definition)
 .replace("select * into o from public.orders where id = r.order_id;", "select (jsonb_populate_record(null::public.orders,to_jsonb(visible_order))).* into o from public.orders_visibili visible_order where visible_order.id=r.order_id;")
 .replace("'costo_unitario', round(v_costo_uscita, 4));", "'costo_unitario', case when coalesce((private.office_diritti_commessa_visibile(o.company_id)->>'costs')::boolean,false) then round(v_costo_uscita,4) else null end);");

const schema = `
create role anon; create role authenticated; create schema auth; create schema private;
create type public.app_role as enum('super_admin','company_admin','company_staff');
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create table public.test_permessi(user_id uuid,permesso text,company_id uuid);
create table public.test_depositi(user_id uuid,warehouse_id uuid);
create function public.get_my_company_id() returns uuid language sql stable as $$select '${C}'::uuid$$;
create function public.has_role(uuid,public.app_role) returns boolean language sql stable as $$select false$$;
create function public.has_permission_for_company(u uuid,p text,c uuid) returns boolean language sql stable as $$select exists(select 1 from public.test_permessi t where t.user_id=u and t.permesso=p and t.company_id=c)$$;
create function public.warehouse_location_allowed_v3(c uuid,w uuid) returns boolean language sql stable as $$select exists(select 1 from public.test_depositi t where t.user_id=auth.uid() and t.warehouse_id=w)$$;
create function public.warehouse_can_write_v4(p_company uuid,p_warehouse uuid) returns boolean language sql stable security definer set search_path to 'public','pg_temp' as $$
 SELECT auth.uid() IS NOT NULL AND coalesce(public.has_permission_for_company(auth.uid(),'can_edit_warehouse',p_company),false)
 AND coalesce(public.warehouse_location_allowed_v3(p_company,p_warehouse),false)$$;
create function public.warehouse_access_v2(c uuid,p text) returns void language plpgsql as $$begin
 if not coalesce(public.has_permission_for_company(auth.uid(),p,c),false) then raise exception 'Permesso magazzino mancante' using errcode='42501'; end if; end$$;
create function public.assert_company_access(c uuid) returns void language plpgsql as $$begin if c<>'${C}' then raise exception 'Azienda' using errcode='42501'; end if; end$$;
create function public.can_see_order(uuid,uuid,uuid) returns boolean language sql as $$select true$$;
create function public.unita_confrontabile(t text) returns text language sql as $$select coalesce(nullif(lower(btrim(t)),''),'pz')$$;
create function private.office_diritti_commessa_visibile(uuid) returns jsonb language sql as $$select '{"costs":true}'::jsonb$$;
create table public.warehouses(id uuid primary key,company_id uuid,name text,is_active boolean default true,linked_order_id uuid,is_default boolean,position int,created_at timestamptz default now());
create table public.suppliers(id uuid primary key,name text);
create table public.warehouse_sections(id uuid primary key,name text);
create table public.warehouse_stock(id uuid primary key default gen_random_uuid(),company_id uuid,warehouse_id uuid,name text,description text,quantity numeric,quantity_reserved numeric default 0,quantity_available numeric,unit_cost numeric,vat_rate numeric,supplier_id uuid,section_id uuid,min_stock_level int,barcode text,internal_code text,tracking_mode text,requires_warranty boolean,default_warranty_months int,updated_at timestamptz,created_at timestamptz default now(),last_delivery_date date);
create table public.stock_units(id uuid primary key default gen_random_uuid(),company_id uuid,stock_item_id uuid,serial_number text unique,supplier_id uuid,status text,warehouse_id uuid,section_id uuid,purchase_price numeric,purchase_ddt_ricezione_id uuid,purchase_date date,created_by uuid);
create table public.warehouse_scan_events(company_id uuid,user_id uuid,warehouse_id uuid,scanned_code text,scan_format text,scan_type text,resolved_stock_item_id uuid,resolution_status text,supplier_id uuid,quantity numeric,offline_client_uuid uuid,synced_from_offline boolean);
create table public.warehouse_transfers(id uuid primary key default gen_random_uuid(),company_id uuid,from_warehouse_id uuid,to_warehouse_id uuid,status text,transfer_date date,notes text,created_by uuid);
create table public.warehouse_transfer_items(transfer_id uuid,stock_item_id uuid,quantity numeric,sort_order int);
create table public.warehouse_movements(id uuid primary key default gen_random_uuid(),stock_item_id uuid,order_item_id uuid,movement_type text,quantity numeric,notes text,performed_by uuid,order_id uuid,company_id uuid,warehouse_id uuid,unit_cost numeric,rientro_commessa boolean default false);
create table public.inventory_audits(id uuid primary key,company_id uuid,stock_item_id uuid,difference int,adjustment_applied boolean default false);
create table public.orders(id uuid primary key,company_id uuid,assigned_to uuid,destination_warehouse_id uuid,order_code text);
create view public.orders_visibili as select * from public.orders;
create table public.order_items(id uuid primary key,order_id uuid,name text,unita_misura text,stock_item_id uuid,quantity numeric,purchase_price numeric,vat_rate numeric,supplier_id uuid);
create table public.campo_rapportini(order_id uuid,stato text,materiali_usati jsonb);
alter table public.warehouse_stock add column article_family_id uuid, add column prezzo_da_definire boolean default false, add column unita_misura text;
alter table public.warehouse_movements add column costo_provvisorio boolean;
alter table public.warehouse_transfer_items add column destination_stock_item_id uuid, add column quantity_received numeric, add column serial_numbers jsonb;
create table public.warehouse_stock_identity_v3(stock_item_id uuid primary key,root_stock_id uuid,company_id uuid);
create table public.warehouse_transfer_links_v3(company_id uuid,source_stock_id uuid,destination_warehouse_id uuid,destination_stock_id uuid,primary key(company_id,source_stock_id,destination_warehouse_id));
create table public.warehouse_operation_requests(company_id uuid,request_id uuid,response jsonb);
create table public.warehouse_inventory_counts_v3(id uuid primary key,company_id uuid,stock_item_id uuid,expected_quantity numeric,counted_quantity numeric,difference numeric generated always as (counted_quantity-expected_quantity) stored,snapshot jsonb,serial_numbers jsonb,adjustment_applied boolean default false,applied_at timestamptz);
create table public.goods_receipts(id uuid primary key default gen_random_uuid(),company_id uuid,warehouse_id uuid);
create table public.warehouse_uscite(id uuid primary key default gen_random_uuid(),company_id uuid);
create function public.warehouse_location_access_v3(c uuid,w uuid) returns void language plpgsql as $$begin
 if not public.warehouse_location_allowed_v3(c,w) then raise exception 'Deposito' using errcode='42501'; end if; end$$;
create function public.warehouse_claim_v2(uuid,uuid,text,jsonb) returns jsonb language sql as $$select null::jsonb$$;
create function public.warehouse_inventory_state_v3(uuid) returns jsonb language sql as $$select '{}'::jsonb$$;
create function public.oda_copertura_righe(uuid) returns table(order_item_id uuid,coperta numeric,valore_oda numeric) language sql as $$select null::uuid,null::numeric,null::numeric where false$$;
-- Lettori verificati degli importi della commessa (20290807110000): in produzione il clone
-- invoker del rientro è verificato con l'impronta esatta 9b27…; la vista dei «scoperti»
-- qui ne riproduce solo il ramo delle impronte.
create table private.commessa_importi_lettori_verificati(funzione text primary key,motivo text,verificato_il date default current_date,body_md5 text);
insert into private.commessa_importi_lettori_verificati(funzione,motivo,body_md5) values
 ('private.commercial_rls_rpc_1033118','rientro dal cantiere','9b27d7317461b29bc86259c3d69906a6'),
 ('private.commercial_rls_rpc_altro','non toccato','0123456789abcdef0123456789abcdef');
create view private.commessa_importi_lettori_scoperti as select v.funzione from private.commessa_importi_lettori_verificati v
 join pg_proc p on 'private.'||p.proname=v.funzione and p.pronamespace='private'::regnamespace where v.body_md5 is not null and v.body_md5<>md5(p.prosrc);
`;

const WRAPPERS = [
 ["create_warehouse_transfer_atomic", "161401", "p_company_id uuid,p_from_warehouse_id uuid,p_to_warehouse_id uuid,p_transfer_date date,p_notes text,p_items jsonb", "uuid,uuid,uuid,date,text,jsonb", "uuid", 6],
 ["apply_inventory_audit_adjustment", "161404", "p_audit_id uuid,p_company_id uuid", "uuid,uuid", "void", 2],
 ["materiale_rientro_magazzino", "1033118", "p_riga uuid,p_quantita numeric,p_magazzino uuid,p_gia_rientrati numeric", "uuid,numeric,uuid,numeric", "jsonb", 4],
 ["batch_carico_from_scans", "86448", "p_warehouse_id uuid,p_supplier_id uuid,p_scans jsonb,p_ddt_ricezione_id uuid,p_notes text", "uuid,uuid,jsonb,uuid,text", "TABLE(created_movements integer,created_units integer,updated_items integer,errors jsonb)", 5],
] as const;
// Strade nuove (20290420125000) e rettifica rapida: corpi di produzione catturati il 07/12/2026.
const WRAPPERS_V3 = [
 ["warehouse_transfer_v3", "1242295", "p_company_id uuid,p_from_warehouse_id uuid,p_to_warehouse_id uuid,p_transfer_date date,p_notes text,p_items jsonb,p_request_id uuid", "uuid,uuid,uuid,date,text,jsonb,uuid", "jsonb", 7],
 ["warehouse_inventory_apply_v3", "1242302", "p_audit_id uuid,p_request_id uuid", "uuid,uuid", "jsonb", 2],
] as const;
// Carico da scansioni: corpo di produzione = repository (20260619165843), intestazione di produzione.
const caricoScansioni = `CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_86448(p_warehouse_id uuid, p_supplier_id uuid, p_scans jsonb, p_ddt_ricezione_id uuid DEFAULT NULL::uuid, p_notes text DEFAULT NULL::text)
 RETURNS TABLE(created_movements integer, created_units integer, updated_items integer, errors jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$${migrationBody("20260619165843_warehouse_carico_catalog_link_section.sql", "batch_carico_from_scans")}$function$`;

async function database(variant: "produzione" | "ricostruzione") {
 const db = new PGlite(); await db.waitReady;
 await db.exec(schema);
 for (const [name, n, , types] of WRAPPERS) {
  let raw = n === "86448" ? caricoScansioni : prodDefinition(`commercial_raw_rpc_${n}`);
  if (variant === "ricostruzione" && (n === "161401" || n === "161404")) raw = withBody(raw, migrationBody("20270616100000_atomic_data_integrity_rpcs.sql", name));
  const rls = n === "1033118" ? rientroRls(raw) : rlsCopy(raw);
  for (const [kind, definition] of [["raw", raw], ["rls", rls]] as const) {
   await db.exec(`${definition};
    REVOKE ALL ON FUNCTION private.commercial_${kind}_rpc_${n}(${types}) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION private.commercial_${kind}_rpc_${n}(${types}) TO authenticated;`);
  }
 }
 for (const [name, n, , types] of WRAPPERS_V3) {
  let raw = comandoDefinition(`commercial_raw_rpc_${n}`);
  if (variant === "ricostruzione") raw = withBody(raw, migrationBody("20290420125000_magazzino_flussi_transazionali.sql", name));
  for (const [kind, definition] of [["raw", raw], ["rls", rlsCopy(raw)]] as const) {
   await db.exec(`${definition};
    REVOKE ALL ON FUNCTION private.commercial_${kind}_rpc_${n}(${types}) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION private.commercial_${kind}_rpc_${n}(${types}) TO authenticated;`);
  }
 }
 await db.exec(`${comandoDefinition("warehouse_rettifica_giacenza")};
  REVOKE ALL ON FUNCTION public.warehouse_rettifica_giacenza(uuid,integer,integer,text) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION public.warehouse_rettifica_giacenza(uuid,integer,integer,text) TO authenticated;`);
 // Dispatcher pubblici: la strada (raw o rls) la decide il test.
 for (const [name, n, params, types, returns, count] of [...WRAPPERS, ...WRAPPERS_V3]) {
  const args = Array.from({ length: count }, (_, i) => `$${i + 1}`).join(",");
  const call = (kind: string) => returns === "void" ? `perform private.commercial_${kind}_rpc_${n}(${args}); return;`
   : returns.startsWith("TABLE") ? `return query select * from private.commercial_${kind}_rpc_${n}(${args}); return;`
   : `return private.commercial_${kind}_rpc_${n}(${args});`;
  await db.exec(`create function public.${name}(${params}) returns ${returns} language plpgsql as $w$begin
   if current_setting('test.path',true)='rls' then ${call("rls")} end if;
   ${call("raw")} end$w$;`);
 }
 await db.exec(`create function private.fattura_rpc_implementazioni(rpc regprocedure) returns table(funzione regprocedure,ristretta boolean) language sql as $$
  select f.sig::regprocedure,f.r from (values
   ${[...WRAPPERS, ...WRAPPERS_V3].map(([name, n, , types]) => `('public.${name}(${types})','private.commercial_raw_rpc_${n}(${types})',false),('public.${name}(${types})','private.commercial_rls_rpc_${n}(${types})',true)`).join(",\n   ")}
  ) f(o,sig,r) where f.o::regprocedure=rpc$$;`);
 const header = (name: string) => {
  const signature = name === "get_low_stock_alerts"
   ? `public.get_low_stock_alerts(p_company_id uuid)
 RETURNS TABLE(stock_item_id uuid, name text, quantity numeric, quantity_reserved numeric, quantity_available numeric, min_stock_level integer, deficit numeric, supplier_name text, section_name text)`
   : `public.warehouse_scan_lookup(p_code text, p_supplier_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(match_type text, stock_unit_id uuid, stock_item_id uuid, item_name text, item_barcode text, item_tracking_mode text, current_quantity numeric, supplier_id uuid, supplier_name text, unit_status text, warehouse_id uuid, warehouse_name text)`;
  return `CREATE OR REPLACE FUNCTION ${signature}\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO 'public'\nAS $function$`;
 };
 await db.exec(`${header("get_low_stock_alerts")}${migrationBody("20290615100100_scorte_sotto_minimo_quantita_decimali.sql", "get_low_stock_alerts")}$function$;
  ${header("warehouse_scan_lookup")}${migrationBody("20260426194541_qr_warehouse_foundation.sql", "warehouse_scan_lookup")}$function$;
  REVOKE ALL ON FUNCTION public.get_low_stock_alerts(uuid) FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.get_low_stock_alerts(uuid) TO authenticated;
  REVOKE ALL ON FUNCTION public.warehouse_scan_lookup(text,uuid) FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.warehouse_scan_lookup(text,uuid) TO authenticated;`);
 await db.exec(`
  insert into public.warehouses(id,company_id,name) values('${W1}','${C}','Sede'),('${W2}','${C}','Cantiere');
  insert into public.warehouse_stock(id,company_id,warehouse_id,name,quantity,quantity_available,unit_cost,min_stock_level,barcode) values('${S1}','${C}','${W1}','Tubo',10,10,5,20,'TUBO-1');
  insert into public.inventory_audits(id,company_id,stock_item_id,difference) values('${A1}','${C}','${S1}',-3);
  insert into public.orders(id,company_id,order_code) values('${O1}','${C}','C-1');
  insert into public.order_items(id,order_id,name,unita_misura,stock_item_id,quantity,purchase_price) values('${R1}','${O1}','Tubo','pz','${S1}',4,5);
  select set_config('test.uid','${U}',false);`);
 return db;
}

const fingerprints = async (db: PGlite) => (await db.query<{ name: string; hash: string; definer: boolean; acl: string; owner: string }>(
 `select p.proname name,md5(p.prosrc) hash,p.prosecdef definer,p.proacl::text acl,p.proowner::regrole::text owner from pg_proc p
  where p.proname ~ '^commercial_(raw|rls)_rpc_(161401|161404|1033118|86448)$' or p.proname in ('get_low_stock_alerts','warehouse_scan_lookup') order by 1`)).rows;
const codice = async (run: () => Promise<unknown>) => { try { await run(); return "ok"; } catch (e) { return (e as { code?: string }).code ?? String(e); } };
const permesso = (db: PGlite, p: string) => db.query("insert into public.test_permessi values($1,$2,$3)", [U, p, C]);
const deposito = (db: PGlite, w: string) => db.query("insert into public.test_depositi values($1,$2)", [U, w]);
const giacenza = async (db: PGlite) => (await db.query<{ quantity: string }>("select quantity::text from public.warehouse_stock where id=$1", [S1])).rows[0].quantity;

describe.each(["produzione", "ricostruzione"] as const)("Magazzino: buchi nativi chiusi (%s)", (variant) => {
 it("riconosce i corpi attesi e lascia identici proprietario, modo e diritti", async () => {
  const db = await database(variant);
  try {
   const before = await fingerprints(db);
   const expected = variant === "produzione"
    ? { "161401": "84ed9359754d66fb630dc2af3eb0104e", "161404": "8cbf4ec7ef676d7f058fd8047f6535a2" }
    : { "161401": "fda8bf1b1f74ffbb80ae24d3b6002973", "161404": "1c54ef14b14894d740b640413ee904f8" };
   expect(Object.fromEntries(before.map((r) => [r.name, r.hash]))).toEqual({
    commercial_raw_rpc_1033118: "5b1c7daf6e524aa930d57e9911175808", commercial_rls_rpc_1033118: "9b27d7317461b29bc86259c3d69906a6",
    commercial_raw_rpc_161401: expected["161401"], commercial_rls_rpc_161401: expected["161401"],
    commercial_raw_rpc_161404: expected["161404"], commercial_rls_rpc_161404: expected["161404"],
    commercial_raw_rpc_86448: "dabfa3ca94b8a8b9d3b45cf0a2c2164b", commercial_rls_rpc_86448: "dabfa3ca94b8a8b9d3b45cf0a2c2164b",
    get_low_stock_alerts: "c9d614a593e12b9422ab5e72e638879f", warehouse_scan_lookup: "0c5f41d8e6a9212cb9fdb3086c05d21b",
   });
   await db.exec(migration); await db.exec(migrationScansioni);
   const after = await fingerprints(db);
   expect(after.map(({ name, definer, acl, owner }) => ({ name, definer, acl, owner }))).toEqual(before.map(({ name, definer, acl, owner }) => ({ name, definer, acl, owner })));
   const intatte = ["get_low_stock_alerts", "warehouse_scan_lookup"];
   for (const row of after) {
    const prima = before.find((b) => b.name === row.name)!.hash;
    if (intatte.includes(row.name)) expect(row.hash, row.name).toBe(prima); else expect(row.hash, row.name).not.toBe(prima);
   }
   // Il clone del rientro resta verificato con la sua impronta nuova; le altre righe non si toccano.
   expect((await db.query("select funzione,body_md5 from private.commessa_importi_lettori_verificati order by 1")).rows).toEqual([
    { funzione: "private.commercial_rls_rpc_1033118", body_md5: after.find((r) => r.name === "commercial_rls_rpc_1033118")!.hash },
    { funzione: "private.commercial_rls_rpc_altro", body_md5: "0123456789abcdef0123456789abcdef" }]);
   expect((await db.query("select * from private.commessa_importi_lettori_scoperti")).rows).toEqual([]);
   // Una seconda esecuzione non innesta due volte: l'impronta non è più quella attesa.
   expect(await codice(() => db.exec(migration))).toBe("55000");
   await db.exec("ROLLBACK");
   expect(await codice(() => db.exec(migrationScansioni))).toBe("55000");
   await db.exec("ROLLBACK");
  } finally { await db.close(); }
 }, 60_000);

 it("un lettore verificato con un'impronta diversa non viene riverificato: la migrazione si ferma", async () => {
  const db = await database(variant);
  try {
   await db.exec("update private.commessa_importi_lettori_verificati set body_md5='ffffffffffffffffffffffffffffffff' where funzione='private.commercial_rls_rpc_1033118'");
   expect(await codice(() => db.exec(migration))).toBe("55000");
  } finally { await db.close(); }
 }, 60_000);

 it.each(["raw", "rls"] as const)("trasferimento, rettifica e rientro vogliono il permesso di scrittura sul magazzino (%s)", async (path) => {
  const db = await database(variant);
  try {
   await db.exec(migration);
   await db.query("select set_config('test.path',$1,false)", [path]);
   await permesso(db, "can_edit_orders");
   const trasferisci = () => db.query("select public.create_warehouse_transfer_atomic($1,$2,$3,current_date,null,$4::jsonb)", [C, W1, W2, JSON.stringify([{ stock_item_id: S1, quantity: 2 }])]);
   const rettifica = () => db.query("select public.apply_inventory_audit_adjustment($1,$2)", [A1, C]);
   const rientro = () => db.query("select public.materiale_rientro_magazzino($1,1,null,0)", [R1]);
   // Senza can_edit_warehouse: tutto fermo, nessun effetto.
   expect([await codice(trasferisci), await codice(rettifica), await codice(rientro)]).toEqual(["42501", "42501", "42501"]);
   // Col permesso ma con un solo deposito consentito: il trasferimento resta fermo.
   await permesso(db, "can_edit_warehouse"); await deposito(db, W1);
   expect(await codice(trasferisci)).toBe("42501");
   expect(await giacenza(db)).toBe("10");
   expect((await db.query("select count(*)::int n from public.warehouse_movements")).rows).toEqual([{ n: 0 }]);
   expect((await db.query("select adjustment_applied from public.inventory_audits")).rows).toEqual([{ adjustment_applied: false }]);
   // Permesso su entrambi: le tre strade funzionano come prima.
   await deposito(db, W2);
   expect(await codice(trasferisci)).toBe("ok");
   expect(await giacenza(db)).toBe("8");
   expect(await codice(rettifica)).toBe("ok");
   expect(await giacenza(db)).toBe("5");
   expect(await codice(rientro)).toBe("ok");
   expect(await giacenza(db)).toBe("6");
  } finally { await db.close(); }
 }, 60_000);

 it("scorte sotto il minimo e lettura del codice restano a chi le usa oggi, anche senza can_view_warehouse", async () => {
  const db = await database(variant);
  try {
   await db.exec(migration);
   const scorte = () => db.query("select * from public.get_low_stock_alerts($1)", [C]);
   const scansione = () => db.query("select match_type from public.warehouse_scan_lookup('TUBO-1')");
   expect((await scorte()).rows.map((r: any) => r.name)).toEqual(["Tubo"]);
   expect((await scansione()).rows).toEqual([{ match_type: "item" }]);
   expect(await codice(() => db.query("select * from public.get_low_stock_alerts($1)", [FOREIGN]))).toBe("42501");
  } finally { await db.close(); }
 }, 60_000);
});

describe.each(["raw", "rls"] as const)("Magazzino: carico da scansioni chiuso (%s)", (path) => {
 it("ferma chi non può scrivere sul magazzino, salta le righe di un magazzino non consentito, lascia lavorare chi può", async () => {
  const db = await database("produzione");
  try {
   await db.exec(migration); await db.exec(migrationScansioni);
   await db.query("select set_config('test.path',$1,false)", [path]);
   const S2 = id(9);
   await db.query("insert into public.warehouse_stock(id,company_id,warehouse_id,name,quantity) values($1,$2,$3,'Cavo',1)", [S2, C, W2]);
   const carica = (righe: { stock_item_id: string; quantity: number }[]) => db.query<{ created_movements: number; errors: unknown[] }>("select * from public.batch_carico_from_scans($1,null,$2::jsonb,null,null)", [W1, JSON.stringify(righe)]);
   expect(await codice(() => carica([{ stock_item_id: S1, quantity: 3 }]))).toBe("42501");
   expect(await giacenza(db)).toBe("10");
   await permesso(db, "can_edit_warehouse"); await deposito(db, W1);
   const esito = (await carica([{ stock_item_id: S1, quantity: 3 }, { stock_item_id: S2, quantity: 4 }])).rows[0];
   expect(esito.created_movements).toBe(1);
   expect(esito.errors).toEqual([{ stock_item_id: S2, error: "warehouse_not_allowed" }]);
   expect(await giacenza(db)).toBe("13");
   expect((await db.query("select quantity::text from public.warehouse_stock where id=$1", [S2])).rows).toEqual([{ quantity: "1" }]);
  } finally { await db.close(); }
 }, 60_000);
});

it("prima della chiusura chi non ha il permesso del magazzino passava (il buco era vero)", async () => {
 const db = await database("produzione");
 try {
  await permesso(db, "can_edit_orders");
  expect(await codice(() => db.query("select public.create_warehouse_transfer_atomic($1,$2,$3,current_date,null,$4::jsonb)", [C, W1, W2, JSON.stringify([{ stock_item_id: S1, quantity: 2 }])]))).toBe("ok");
  expect(await codice(() => db.query("select public.apply_inventory_audit_adjustment($1,$2)", [A1, C]))).toBe("ok");
  expect(await codice(() => db.query("select public.materiale_rientro_magazzino($1,1,null,0)", [R1]))).toBe("ok");
  expect(await codice(() => db.query("select * from public.get_low_stock_alerts($1)", [C]))).toBe("ok");
  expect(await codice(() => db.query("select * from public.warehouse_scan_lookup('TUBO-1')"))).toBe("ok");
  expect(await codice(() => db.query("select * from public.batch_carico_from_scans($1,null,$2::jsonb,null,null)", [W1, JSON.stringify([{ stock_item_id: S1, quantity: 1 }])]))).toBe("ok");
 } finally { await db.close(); }
}, 60_000);

it("la fixture di produzione ha ancora le impronte catturate", () => {
 const raw = prodDefinition("commercial_raw_rpc_1033118");
 const body = (d: string) => /AS \$function\$([\s\S]*)\$function\$$/.exec(d)![1];
 expect(md5(body(rientroRls(raw)))).toBe("9b27d7317461b29bc86259c3d69906a6");
});

// ---------------------------------------------------------------------------
// Agganci delle azioni (20300131021800). Il motore di decisione qui è ridotto a
// «deny» esplicito (quello vero è provato in actionPermissionsMagazzino.test.ts):
// la prova riguarda QUALE azione viene chiesta per ogni scrittura.
const autorizzazioni = `
create role service_role;
create table public.staff_permissions(company_id uuid,user_id uuid,action_permissions jsonb,sola_lettura boolean default false);
create function private.authorization_request_actor() returns uuid language sql stable as $$select auth.uid()$$;
create function private.authorization_target_is_administrator(uuid,uuid) returns boolean language sql stable as $$select false$$;
create function private.authorization_magazzino_context(_actor uuid,_company uuid) returns jsonb language sql stable as
 $$select jsonb_build_object('companies',jsonb_object_agg(s.company_id::text,jsonb_build_object('policy',s.action_permissions->'actions')))
   from public.staff_permissions s where s.user_id=_actor and (_company is null or s.company_id=_company) having count(*)>0$$;
create function public.authorization_magazzino_read_context() returns jsonb language sql stable security definer as
 $$select private.authorization_magazzino_context(auth.uid(),null)$$;
create function private.authorization_magazzino_allowed(_context jsonb,_company uuid,_action text) returns boolean language sql stable as
 $$select not(_action<>'can_view_warehouse.1' and _context->'companies'->_company::text->'policy'->'can_view_warehouse.1'->>'decision'='deny')
   and coalesce(_context->'companies'->_company::text->'policy'->_action->>'decision','inherit')<>'deny'$$;`;
const regole = (db: PGlite, nega: number[]) => db.query(
 "insert into public.staff_permissions values($1,$2,$3)",
 [C, U, JSON.stringify({ actions: Object.fromEntries(nega.map((n) => [`can_view_warehouse.${n}`, { decision: "deny", scope: "company" }])) })]);
const preparaComandi = async (variant: "produzione" | "ricostruzione") => {
 const db = await database(variant);
 await db.exec(migration); await db.exec(migrationScansioni); await db.exec(autorizzazioni);
 return db;
};
const AUDIT3 = id(20);
const operazioni = (db: PGlite) => ({
 trasferisci: () => db.query("select public.warehouse_transfer_v3($1,$2,$3,current_date,null,$4::jsonb,null)", [C, W1, W2, JSON.stringify([{ stock_item_id: S1, quantity: 2 }])]),
 trasferisciVecchio: () => db.query("select public.create_warehouse_transfer_atomic($1,$2,$3,current_date,null,$4::jsonb)", [C, W1, W2, JSON.stringify([{ stock_item_id: S1, quantity: 1 }])]),
 inventario: () => db.query("select public.warehouse_inventory_apply_v3($1,null)", [AUDIT3]),
 inventarioVecchio: () => db.query("select public.apply_inventory_audit_adjustment($1,$2)", [A1, C]),
 rettifica: (q: number) => db.query("select public.warehouse_rettifica_giacenza($1,$2,null,'prova')", [S1, q]),
 carico: () => db.query("insert into public.warehouse_movements(stock_item_id,movement_type,quantity,company_id,warehouse_id) values($1,'carico',1,$2,$3)", [S1, C, W1]),
 scarico: () => db.query("insert into public.warehouse_movements(stock_item_id,movement_type,quantity,company_id,warehouse_id) values($1,'scarico',1,$2,$3)", [S1, C, W1]),
 ricezione: () => db.query("insert into public.goods_receipts(company_id,warehouse_id) values($1,$2)", [C, W1]),
 nuovoArticolo: () => db.query("insert into public.warehouse_stock(company_id,warehouse_id,name,quantity) values($1,$2,'Nuovo',0)", [C, W1]),
 rinomina: () => db.query("update public.warehouse_stock set name='Tubo 20' where id=$1", [S1]),
 soloQuantita: () => db.query("update public.warehouse_stock set quantity=quantity+1,updated_at=now() where id=$1", [S1]),
});

describe.each(["produzione", "ricostruzione"] as const)("Magazzino: agganci delle azioni (%s)", (variant) => {
 it("innesta il segno sulle cinque strade, lascia identici proprietario, modo e diritti", async () => {
  const db = await preparaComandi(variant);
  try {
   const stato = async () => (await db.query<{ name: string; hash: string; definer: boolean; acl: string; owner: string }>(
    `select p.proname name,md5(p.prosrc) hash,p.prosecdef definer,p.proacl::text acl,p.proowner::regrole::text owner from pg_proc p
     where p.proname ~ '^commercial_(raw|rls)_rpc_(161401|161404|1242295|1242302)$' or p.proname='warehouse_rettifica_giacenza' order by 1`)).rows;
   const prima = await stato();
   expect(prima).toHaveLength(9);
   await db.exec(migrationComandi);
   const dopo = await stato();
   expect(dopo.map(({ name, definer, acl, owner }) => ({ name, definer, acl, owner }))).toEqual(prima.map(({ name, definer, acl, owner }) => ({ name, definer, acl, owner })));
   for (const r of dopo) expect(r.hash, r.name).not.toBe(prima.find((b) => b.name === r.name)!.hash);
   const corpi = (await db.query<{ name: string; segno: string }>(
    `select p.proname name,substring(p.prosrc from 'authorization_magazzino_comando\\(''([a-z_.0-9]+)''\\)') segno from pg_proc p
     where p.proname ~ '^commercial_(raw|rls)_rpc_(161401|161404|1242295|1242302)$' or p.proname='warehouse_rettifica_giacenza' order by 1`)).rows;
   expect(Object.fromEntries(corpi.map((r) => [r.name, r.segno]))).toEqual({
    commercial_raw_rpc_1242295: "can_view_warehouse.4", commercial_rls_rpc_1242295: "can_view_warehouse.4",
    commercial_raw_rpc_161401: "can_view_warehouse.4", commercial_rls_rpc_161401: "can_view_warehouse.4",
    commercial_raw_rpc_1242302: "can_view_warehouse.5", commercial_rls_rpc_1242302: "can_view_warehouse.5",
    commercial_raw_rpc_161404: "can_view_warehouse.5", commercial_rls_rpc_161404: "can_view_warehouse.5",
    warehouse_rettifica_giacenza: "can_view_warehouse.5",
   });
   for (const f of ["private.authorization_magazzino_assert(uuid,text)", "private.authorization_magazzino_comando_attivo()", "private.authorization_magazzino_movimento_guard()"])
    expect((await db.query<{ ok: boolean }>("select has_function_privilege('authenticated',$1,'EXECUTE') ok", [f])).rows[0].ok, f).toBe(false);
  } finally { await db.close(); }
 }, 60_000);
});

describe.each(["raw", "rls"] as const)("Magazzino: ogni scrittura chiede la sua azione (%s)", (path) => {
 const pronto = async (nega: number[]) => {
  const db = await preparaComandi("produzione");
  await db.exec(migrationComandi);
  await db.query("select set_config('test.path',$1,false)", [path]);
  await permesso(db, "can_edit_warehouse"); await deposito(db, W1); await deposito(db, W2);
  await db.query("insert into public.warehouse_inventory_counts_v3(id,company_id,stock_item_id,expected_quantity,counted_quantity,snapshot) values($1,$2,$3,10,9,'{}')", [AUDIT3, C, S1]);
  if (nega.length) await regole(db, nega);
  return db;
 };
 const esiti = async (db: PGlite) => {
  const o = operazioni(db); const r: Record<string, string> = {};
  for (const [k, f] of Object.entries(o)) r[k] = await codice(() => (k === "rettifica" ? (f as (q: number) => Promise<unknown>)(50) : (f as () => Promise<unknown>)()));
  return r;
 };
 const tutteOk = { trasferisci: "ok", trasferisciVecchio: "ok", inventario: "ok", inventarioVecchio: "ok", rettifica: "ok", carico: "ok", scarico: "ok", ricezione: "ok", nuovoArticolo: "ok", rinomina: "ok", soloQuantita: "ok" };

 it("senza regole esplicite lavora come prima", async () => {
  const db = await pronto([]);
  try { expect(await esiti(db)).toEqual(tutteOk); } finally { await db.close(); }
 }, 60_000);
 it("scarico negato: niente scarichi a mano, ma trasferimenti e rettifiche (che scaricano) passano", async () => {
  const db = await pronto([3]);
  try { expect(await esiti(db)).toEqual({ ...tutteOk, scarico: "42501" }); } finally { await db.close(); }
 }, 60_000);
 it("carico negato: niente carichi né ricezioni merce; il trasferimento passa", async () => {
  const db = await pronto([2]);
  try { expect(await esiti(db)).toEqual({ ...tutteOk, carico: "42501", ricezione: "42501" }); } finally { await db.close(); }
 }, 60_000);
 it("trasferimento negato: entrambe le strade ferme e senza effetti", async () => {
  const db = await pronto([4]);
  try {
   expect(await codice(operazioni(db).trasferisci)).toBe("42501");
   expect(await codice(operazioni(db).trasferisciVecchio)).toBe("42501");
   expect(await giacenza(db)).toBe("10");
   expect((await db.query("select count(*)::int n from public.warehouse_movements")).rows).toEqual([{ n: 0 }]);
   expect(await codice(operazioni(db).scarico)).toBe("ok");
  } finally { await db.close(); }
 }, 60_000);
 it("rettifica negata: inventario (nuovo e vecchio) e rettifica rapida fermi", async () => {
  const db = await pronto([5]);
  try { expect(await esiti(db)).toEqual({ ...tutteOk, inventario: "42501", inventarioVecchio: "42501", rettifica: "42501" }); } finally { await db.close(); }
 }, 60_000);
 it("catalogo negato: niente articoli nuovi né modifiche della scheda; quantità e trasferimenti passano", async () => {
  const db = await pronto([6]);
  try { expect(await esiti(db)).toEqual({ ...tutteOk, nuovoArticolo: "42501", rinomina: "42501" }); } finally { await db.close(); }
 }, 60_000);
 it("consultazione negata: nessuna scrittura", async () => {
  const db = await pronto([1]);
  try {
   const r = await esiti(db);
   expect(Object.entries(r).filter(([, v]) => v !== "42501")).toEqual([["soloQuantita", "ok"]]);
  } finally { await db.close(); }
 }, 60_000);
});

it("il segno di un comando non vale oltre la sua transazione, e lo scarico nato in un trigger segue l'operazione che lo genera", async () => {
 const db = await preparaComandi("produzione");
 try {
  await db.exec(migrationComandi);
  await permesso(db, "can_edit_warehouse"); await deposito(db, W1); await deposito(db, W2);
  await regole(db, [3]);
  expect(await codice(() => db.query("select public.warehouse_transfer_v3($1,$2,$3,current_date,null,$4::jsonb,null)", [C, W1, W2, JSON.stringify([{ stock_item_id: S1, quantity: 2 }])]))).toBe("ok");
  expect(await codice(() => db.query("insert into public.warehouse_movements(stock_item_id,movement_type,quantity,company_id,warehouse_id) values($1,'scarico',1,$2,$3)", [S1, C, W1]))).toBe("42501");
  await db.exec(`create table public.prova_stato(id int);
   create function public.prova_scarico_automatico() returns trigger language plpgsql as $$begin
    insert into public.warehouse_movements(stock_item_id,movement_type,quantity,company_id,warehouse_id) values('${S1}','scarico',1,'${C}','${W1}'); return new; end$$;
   create trigger prova after insert on public.prova_stato for each row execute function public.prova_scarico_automatico();`);
  expect(await codice(() => db.query("insert into public.prova_stato values(1)"))).toBe("ok");
  expect(await codice(() => db.query("select private.authorization_magazzino_comando('can_view_warehouse.2')"))).toBe("22023");
 } finally { await db.close(); }
}, 60_000);

// ---------------------------------------------------------------------------
// Letture (20300131021900): regole restrittive e innesto in warehouse_access_v2.
const migrationLetture = readFileSync("supabase/migrations/20300131021900_action_permissions_magazzino_reads.sql", "utf8");
const accessoProduzione = `CREATE OR REPLACE FUNCTION public.warehouse_access_v2(p_company uuid, p_permission text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR p_company IS NULL OR NOT (
    coalesce(public.has_permission_for_company(auth.uid(), p_permission, p_company), false)
    OR coalesce(public.e_super_admin_dentro(p_company), false)
  ) THEN RAISE EXCEPTION 'Operazione non autorizzata per questa azienda.' USING ERRCODE='42501'; END IF;
END $function$`;
const preparaLetture = async (nega: number[]) => {
 const db = await database("produzione");
 await db.exec(migration);
 await db.exec(`create function public.e_super_admin_dentro(uuid) returns boolean language sql stable as $$select false$$;
  drop function public.warehouse_access_v2(uuid,text); ${accessoProduzione};
  revoke all on function public.warehouse_access_v2(uuid,text) from public;`);
 await db.exec(migrationScansioni); await db.exec(autorizzazioni); await db.exec(migrationComandi);
 for (const t of ["warehouse_stock", "warehouse_movements", "stock_units", "warehouse_transfers"])
  await db.exec(`alter table public.${t} enable row level security; grant select on public.${t} to authenticated;
   create policy nativa on public.${t} for select to authenticated using(true);`);
 const prima = (await db.query<{ h: string; acl: string; def: boolean }>("select md5(prosrc) h,proacl::text acl,prosecdef def from pg_proc where oid='public.warehouse_access_v2(uuid,text)'::regprocedure")).rows[0];
 expect(prima.h).toBe("b5cc25ff1a752053477aa65abaa2de5e");
 await db.exec(migrationLetture);
 const dopo = (await db.query<{ h: string; acl: string; def: boolean }>("select md5(prosrc) h,proacl::text acl,prosecdef def from pg_proc where oid='public.warehouse_access_v2(uuid,text)'::regprocedure")).rows[0];
 expect({ acl: dopo.acl, def: dopo.def }).toEqual({ acl: prima.acl, def: prima.def });
 expect(dopo.h).not.toBe(prima.h);
 await permesso(db, "can_view_warehouse");
 if (nega.length) await regole(db, nega);
 return db;
};
const righeVisibili = async (db: PGlite) => {
 await db.exec("set role authenticated");
 try { return (await db.query<{ n: number }>("select count(*)::int n from public.warehouse_stock")).rows[0].n; }
 finally { await db.exec("reset role"); }
};

describe("Magazzino: consultazione (.1) sulle letture", () => {
 it("senza regole esplicite si legge come prima, scorte comprese", async () => {
  const db = await preparaLetture([]);
  try {
   expect(await righeVisibili(db)).toBe(1);
   expect(await codice(() => db.query("select * from public.get_low_stock_alerts($1)", [C]))).toBe("ok");
  } finally { await db.close(); }
 }, 60_000);
 it("consultazione negata: articoli invisibili e letture definer ferme", async () => {
  const db = await preparaLetture([1]);
  try {
   expect(await righeVisibili(db)).toBe(0);
   expect(await codice(() => db.query("select * from public.get_low_stock_alerts($1)", [C]))).toBe("42501");
   expect(await codice(() => db.query("select * from public.warehouse_scan_lookup('TUBO-1')"))).toBe("42501");
  } finally { await db.close(); }
 }, 60_000);
 it("negare solo una scrittura non tocca la consultazione", async () => {
  const db = await preparaLetture([2, 6]);
  try {
   expect(await righeVisibili(db)).toBe(1);
   expect(await codice(() => db.query("select * from public.get_low_stock_alerts($1)", [C]))).toBe("ok");
  } finally { await db.close(); }
 }, 60_000);
 it("le regole stanno sulle otto tabelle dei dati, non su magazzini, sezioni e assegnazioni", async () => {
  const db = await preparaLetture([]);
  try {
   const t = (await db.query<{ t: string }>("select tablename t from pg_policies where policyname='authorization_magazzino_read' and permissive='RESTRICTIVE' order by 1")).rows.map((r) => r.t);
   expect(t).toEqual(["goods_receipts", "inventory_audits", "stock_units", "warehouse_movements", "warehouse_scan_events", "warehouse_stock", "warehouse_transfers", "warehouse_uscite"]);
  } finally { await db.close(); }
 }, 60_000);
});

it("applica il controllo dopo i saldi di dicembre senza perdere il lettore verificato", async () => {
 const db=await database("produzione");
 try {
  await db.exec(migrationBase);
  const saldo=readFileSync("supabase/migrations/20291213145300_disponibilita_cantiere.sql","utf8");
  await db.exec(saldo.slice(saldo.indexOf('do $patch$')));
  await db.exec(readFileSync("supabase/migrations/20291213213000_verifica_lettore_rientro_materiali.sql","utf8"));
  const before=await fingerprints(db);
  expect(before.find(x=>x.name==="commercial_rls_rpc_1033118")?.hash).toBe("9b1ae350e3e80ac8e368844b35898384");
  await db.exec(migrationRientro);
  expect((await db.query("select * from private.commessa_importi_lettori_scoperti")).rows).toHaveLength(0);
  expect((await db.query("select proname from pg_proc where proname in ('commercial_raw_rpc_1033118','commercial_rls_rpc_1033118') and position('warehouse_can_write_v4' in prosrc)>0 and position('saldi_materiali_cantiere' in prosrc)>0")).rows).toHaveLength(2);
 } finally {await db.close();}
},60000);
