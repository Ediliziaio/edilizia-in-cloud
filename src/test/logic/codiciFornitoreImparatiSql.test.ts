import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

// Il codice del fornitore si impara dalla conferma vera (ddt_conferma_consegna), non da un insert finto.
const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const [azienda, utente, commessa, fornitore, magazzino, ddt, riga, a, b, altraAzienda, fornitore2, ddt2, riga2] =
  [1, 2, 3, 4, 5, 6, 7, 10, 11, 20, 21, 22, 23].map(id);
const MIGRAZIONE = readFileSync("supabase/migrations/20300207130000_codici_fornitore_imparati.sql", "utf8");
let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.waitReady;
  await db.exec(readFileSync("src/test/fixtures/ddt_documenti_base.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/20290214110000_ddt_consegne_materiali.sql", "utf8"));
  await db.exec(`create schema if not exists private;
    create function private.authorization_magazzino_assert(uuid,text) returns void language plpgsql as $$ begin
      if current_setting('test.nega',true)='si' then raise insufficient_privilege; end if; end $$;
    create function private.authorization_articoli_assert(uuid,int) returns void language plpgsql as $$ begin
      if current_setting('test.nega',true)='si' then raise insufficient_privilege; end if; end $$;
    create function public.magazzino_unisci_articoli(uuid,uuid[]) returns void language plpgsql as $$ begin
      perform 1 where (a.internal_code is distinct from t.internal_code); end $$;`);
  await db.exec(readFileSync("supabase/migrations/20300201191000_magazzino_codici_fornitori.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/20300201192000_riconoscimento_codici_ricezione.sql", "utf8"));
  await db.exec(MIGRAZIONE);
}, 60000);
beforeEach(async () => {
  await db.exec(`reset role; select set_config('test.nega','no',false);
  truncate warehouse_supplier_codes,ddt_consegne,ddt_operazioni_consegna,ddt_righe,ddt_ricezione,purchase_order_items,purchase_orders,order_items,warehouse_movements,warehouse_stock,orders,suppliers,warehouses,profiles,companies cascade;
  select set_config('test.user','${utente}',false),set_config('test.company','${azienda}',false),set_config('test.order','${commessa}',false),set_config('test.office','true',false),set_config('test.blocked','false',false);
  insert into companies values('${azienda}'),('${altraAzienda}');insert into profiles values('${utente}');insert into orders values('${commessa}','${azienda}',null);
  insert into suppliers(id,company_id) values('${fornitore}','${azienda}'),('${fornitore2}','${azienda}');
  insert into warehouses(id,company_id) values('${magazzino}','${azienda}');
  insert into warehouse_stock(id,company_id,warehouse_id,name,unita_misura) values('${a}','${azienda}','${magazzino}','Colla','pz'),('${b}','${azienda}','${magazzino}','Malta','pz');
  insert into ddt_ricezione(id,company_id,supplier_id,numero_ddt,data_ricezione,destinazione,warehouse_id) values
    ('${ddt}','${azienda}','${fornitore}','1','2026-12-01','magazzino','${magazzino}'),('${ddt2}','${azienda}','${fornitore2}','2','2026-12-02','magazzino','${magazzino}');
  insert into ddt_righe(id,ddt_ricezione_id,company_id,descrizione,codice_articolo,quantita,unita_misura) values
    ('${riga}','${ddt}','${azienda}','KERAFLEX 25',' KL-25 ',10,'pz'),('${riga2}','${ddt2}','${azienda}','Adesivo','kl-25',10,'pz');`);
});
afterAll(async () => { await db?.close(); });

let op = 100;
const conferma = (r: string, d: string, articolo: string | null, patch: Record<string, unknown> = {}) =>
  db.query("select ddt_conferma_consegna($1,$2,$3::jsonb)", [id(op++), d, JSON.stringify([{
    riga_id: r, quantita: 2, destinazione: "magazzino", warehouse_id: magazzino,
    ...(articolo ? { stock_item_id: articolo } : { crea_articolo: true }), ...patch,
  }])]);
const codici = async () => (await db.query<{ stock_id: string; supplier_id: string; code: string; origine: string; attivo: boolean }>(
  "select stock_id,supplier_id,code,origine,attivo from warehouse_supplier_codes order by supplier_id")).rows;
const riconosciute = async () => (await db.query<{ id: string }>("select id from ddt_codici_fornitore order by id")).rows.map(r => r.id);

it("la conferma a mano insegna il codice, e due conferme non lo duplicano", async () => {
  await conferma(riga, ddt, a);
  await conferma(riga, ddt, a);
  expect(await codici()).toEqual([{ stock_id: a, supplier_id: fornitore, code: "KL-25", origine: "bolla", attivo: true }]);
  expect(await riconosciute()).toEqual([riga]);
});
it("lo stesso codice di due fornitori porta a due articoli diversi", async () => {
  await conferma(riga, ddt, a);
  await conferma(riga2, ddt2, b);
  expect((await codici()).map(c => [c.supplier_id, c.stock_id])).toEqual([[fornitore, a], [fornitore2, b]]);
});
it("un codice già di un altro articolo non si sovrascrive e la merce entra lo stesso", async () => {
  await conferma(riga, ddt, a);
  await conferma(riga, ddt, b);
  expect((await codici()).map(c => c.stock_id)).toEqual([a]);
  expect(Number((await db.query<{ quantity: string }>("select quantity from warehouse_stock where id=$1", [b])).rows[0].quantity)).toBe(2);
});
it("un codice sospeso non riconosce e non viene reimparato", async () => {
  await conferma(riga, ddt, a);
  await db.exec("update warehouse_supplier_codes set attivo=false");
  expect(await riconosciute()).toEqual([]);
  await conferma(riga, ddt, a);
  expect((await codici()).map(c => c.attivo)).toEqual([false]);
});
it("anche l'articolo creato dalla bolla impara il suo codice", async () => {
  await conferma(riga, ddt, null);
  expect(await codici()).toHaveLength(1);
});
it("resi, cantiere e bolle senza fornitore non insegnano", async () => {
  await conferma(riga, ddt, a);
  const origine = (await db.query<{ id: string }>("select id from ddt_consegne")).rows[0].id;
  await db.exec("delete from warehouse_supplier_codes");
  await conferma(riga, ddt, null, { tipo: "reso", consegna_origine_id: origine, crea_articolo: false });
  await conferma(riga, ddt, null, { destinazione: "cantiere", order_id: commessa, warehouse_id: null });
  expect((await db.query("select id from ddt_consegne")).rows).toHaveLength(3);
  await db.exec(`update ddt_ricezione set supplier_id=null where id='${ddt2}'`);
  await conferma(riga2, ddt2, b);
  expect(await codici()).toEqual([]);
});
it("una riga con il codice vuoto non insegna", async () => {
  await db.exec(`update ddt_righe set codice_articolo='  ' where id='${riga}'`);
  await conferma(riga, ddt, a);
  expect(await codici()).toEqual([]);
});
it("se imparare fallisce la consegna si registra comunque", async () => {
  await db.exec("alter table warehouse_supplier_codes add constraint guasto check (code <> 'KL-25')");
  try {
    await conferma(riga, ddt, a);
    expect((await db.query("select id from ddt_consegne")).rows).toHaveLength(1);
    expect(await codici()).toEqual([]);
  } finally { await db.exec("alter table warehouse_supplier_codes drop constraint guasto"); }
});
it("il recupero prende solo i codici senza ambiguità, si può ripetere e lascia acceso il controllo", async () => {
  await conferma(riga, ddt, a);
  await conferma(riga, ddt, b);
  await conferma(riga2, ddt2, b);
  await db.exec("delete from warehouse_supplier_codes");
  await db.exec(MIGRAZIONE);
  await db.exec(MIGRAZIONE);
  expect((await codici()).map(c => [c.supplier_id, c.stock_id])).toEqual([[fornitore2, b]]);
  await db.exec("select set_config('test.nega','si',false)");
  await expect(db.exec("update warehouse_supplier_codes set attivo=false")).rejects.toThrow();
});
it("dal browser si cambia solo lo stato, mai l'articolo del codice", async () => {
  await conferma(riga, ddt, a);
  await db.exec("grant usage on schema public to authenticated; set role authenticated");
  await expect(db.exec(`update warehouse_supplier_codes set stock_id='${b}'`)).rejects.toThrow(/permission denied/);
  await db.exec("reset role");
});
