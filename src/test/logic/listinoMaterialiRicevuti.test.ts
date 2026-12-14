// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, afterAll, it, expect } from "vitest";

const db = new PGlite();
const sql = (name: string) => readFileSync("supabase/migrations/" + name + ".sql", "utf8");
const id = (n: number) => "10000000-0000-4000-8000-" + String(n).padStart(12, "0");
const azienda = id(1), fornitore = id(2), doc = id(3), ingresso = id(4), riga = id(5), fattura = id(6), quota = id(7);
beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create schema auth; create schema private;
    ${sql("20290214110000_ddt_consegne_materiali").split("create or replace function public.ddt_unita")[1]
      .split("revoke all on function public.ddt_unita")[0].replace(/^/, "create or replace function public.ddt_unita")}
    create function auth.uid() returns uuid language sql as $$select '${id(11)}'::uuid$$;
    create function get_user_company_id(uuid) returns uuid language sql as $$select '${azienda}'::uuid$$;
    create function has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$
      select coalesce(current_setting('app.negato',true),'')<>$2$$;
    create function utente_bloccato() returns boolean language sql as $$select false$$;
    create function utente_e_cliente_esterno() returns boolean language sql as $$select false$$;
    create function warehouse_location_allowed_v3(uuid,uuid) returns boolean language sql as $$select true$$;
    create table orders(id uuid,company_id uuid);
    create table fattura_ricezione_autonoma_quote(company_id uuid,id uuid,fattura_id uuid,fattura_riga text,ricezione_id uuid);
    create table warehouse_oda_scan_receipts_v3(company_id uuid,id uuid,purchase_order_item_id uuid,purchase_order_id uuid,warehouse_id uuid);
    create table suppliers(company_id uuid,id uuid,name text);
    create table ddt_ricezione(company_id uuid,id uuid,supplier_id uuid,data_ricezione date);
    create table ddt_consegne(company_id uuid,id uuid,ddt_id uuid,riga_id uuid,tipo text,quantita numeric,unita_misura text,
      consegna_origine_id uuid,order_item_id uuid,purchase_order_item_id uuid);
    create table ddt_righe(company_id uuid,id uuid,ddt_ricezione_id uuid,descrizione text,codice_articolo text,unita_misura text,
      prezzo_unitario numeric,quantita numeric,order_item_id uuid,purchase_order_item_id uuid);
    create table ddt_valorizzazioni(company_id uuid,ddt_id uuid,riga_id uuid,quantita numeric,prezzo_unitario numeric);
    create table order_items(id uuid,gruppo_id uuid,misure_da_ordinare jsonb,misure_preventivo jsonb,misura_tipo text,categoria text,order_id uuid);
    create table purchase_order_items(company_id uuid,id uuid,misura_tipo text,misure_testo text,misure jsonb,purchase_order_id uuid,order_item_id uuid);
    create table article_family_axes(company_id uuid,family_id uuid);
    create table article_families(id uuid primary key default gen_random_uuid(),company_id uuid,nome text,codice text,
      supplier_id uuid,unit_of_measure text,vertical text,modalita_prezzo_base text,prezzo_base_mode text default 'vendita',
      prezzo_base_acquisto numeric,prezzo_base_vendita numeric default 0,mostra_preventivo boolean,attivo boolean,
      sconto_fornitore_1 numeric default 0,sconto_fornitore_2 numeric default 0,deleted_at timestamptz,updated_at timestamptz default now());
    create table fatture_ricevute(company_id uuid,id uuid,fornitore_id uuid,data_fattura date);
    create function fattura_ricezioni_autonome_candidati(uuid,text,uuid) returns jsonb language sql as $$
      select case when $1='${fattura}' and $2='1' then
      '{"documento_compatibile":true,"candidati":[{"description":"Malta","sku":"M1","unit_of_measure":"kg","compatibile":true,"unita_da_verificare":false,
       "quote":[{"quota_id":"${quota}","residuo":100,"prezzo_unitario":11}]}]}'::jsonb else '{}'::jsonb end$$;
    insert into fattura_ricezione_autonoma_quote values ('${azienda}','${quota}','${fattura}','1','${id(30)}');
    insert into warehouse_oda_scan_receipts_v3 values ('${azienda}','${id(30)}','${id(31)}','${id(32)}','${id(33)}');
    insert into purchase_order_items(company_id,id,purchase_order_id) values ('${azienda}','${id(31)}','${id(32)}');
    insert into suppliers values ('${azienda}','${fornitore}','Edil Test');
    insert into ddt_ricezione values ('${azienda}','${doc}','${fornitore}','2026-09-10');
    insert into ddt_righe values ('${azienda}','${riga}','${doc}','Malta','M1','kg',10,100);
    insert into ddt_consegne values ('${azienda}','${ingresso}','${doc}','${riga}','ingresso',100,'kg');
    insert into fatture_ricevute values ('${azienda}','${fattura}','${fornitore}','2026-09-12');
    begin;
    ${sql("20291213145000_listino_materiali_ricevuti")}
    commit;
  `);
}, 30000);
afterAll(async () => { await db.close(); });
async function proposta(firma: string | null = null, daFattura = false, company = azienda, fonte?: string) {
  const result = await db.query<{ r: { azione: string; impronta: string; prezzo: number | null } }>(
    "select public.listino_da_ricezione($1,$2,$3,$4,$5,null,$6) r",
    [company, daFattura ? "fattura" : "ddt", daFattura ? fattura : doc, fonte ?? (daFattura ? quota : ingresso), "1", firma]);
  return result.rows[0].r;
}
const catalogo = async () => (await db.query("select * from article_families")).rows;

it("non crea articoli con la sola acquisizione del DDT o con la sola anteprima", async () => {
  await expect(proposta(null, false, azienda, id(50))).rejects.toThrow(/ricezione/);
  expect(await proposta()).toMatchObject({ azione: "crea", prezzo: 10 });
  expect(await catalogo()).toEqual([]);
});
it("nega azienda diversa e operatore senza permesso prezzi", async () => {
  await expect(proposta(null, false, id(10))).rejects.toThrow(/permessi/);
  await db.exec("set app.negato='can_view_costs'");
  await expect(proposta()).rejects.toThrow(/permessi/);
  await db.exec("reset app.negato");
});
it("respinge una conferma superata dal prezzo effettivo e blocca fatturazione parziale", async () => {
  const p = await proposta();
  await db.exec(`insert into ddt_valorizzazioni values ('${azienda}','${doc}','${riga}',70,11)`);
  await expect(proposta()).rejects.toThrow(/parziale/);
  await db.exec("update ddt_valorizzazioni set quantita=100");
  await expect(proposta(p.impronta)).rejects.toThrow(/cambiati/);
  await db.exec("truncate ddt_valorizzazioni");
});
it("distingue gli infissi e i beni con misure da un materiale standard", async () => {
  await db.exec("update ddt_righe set descrizione='Infisso PVC'");
  await expect(proposta()).rejects.toThrow(/configuratore/);
  await db.exec(`update ddt_righe set descrizione='Malta', order_item_id='${id(8)}';
    insert into order_items values ('${id(8)}','${id(9)}')`);
  await expect(proposta()).rejects.toThrow(/configuratore/);
  await db.exec("update ddt_righe set order_item_id=null");
});
it("crea una sola famiglia e aggiorna solo il costo a fattura collegata, mai la quantità", async () => {
  const p = await proposta();
  expect((await proposta(p.impronta)).azione).toBe("salvato");
  expect((await proposta(p.impronta)).azione).toBe("presente");
  await expect(proposta(null, true, azienda, id(90))).rejects.toThrow(/ricezione/);
  const f = await proposta(null, true);
  expect(f).toMatchObject({ azione: "aggiorna", prezzo: 11 });
  await proposta(f.impronta, true);
  expect((await proposta(f.impronta, true)).azione).toBe("presente");
  expect(await catalogo()).toMatchObject([{ nome: "Malta", supplier_id: fornitore, prezzo_base_acquisto: "11.0000",
    prezzo_base_vendita: "0", mostra_preventivo: false }]);
  expect((await db.query("select quantita from ddt_consegne")).rows).toEqual([{ quantita: "100" }]);
  await expect(proposta()).rejects.toThrow(/Conservato/);
});

it("consegne 40 e 60 senza prezzo, reso completo della prima e nuova lettura della seconda", async () => {
  await db.exec("begin");
  try {
    await db.exec(`truncate article_families;
      update ddt_righe set prezzo_unitario=null;
      update ddt_consegne set quantita=40;
      insert into ddt_consegne values ('${azienda}','${id(25)}','${doc}','${riga}','ingresso',60,'kg')`);
    const p = await proposta();
    expect(p.prezzo).toBeNull();
    await proposta(p.impronta);
    expect(await proposta(null,false,azienda,id(25))).toMatchObject({ azione: "presente" });
    expect(await catalogo()).toMatchObject([{ prezzo_base_acquisto: null }]);
    await db.exec(`insert into ddt_consegne values ('${azienda}','${id(26)}','${doc}','${riga}','reso',40,'kg','${ingresso}')`);
    await expect(proposta()).rejects.toThrow(/ricezione/);
  } finally { await db.exec("rollback"); }
});

it("blocca gli omonimi anche in presenza di un codice esatto", async () => {
  await db.exec("begin");
  try {
    await db.exec(`truncate article_families;
      insert into article_families(company_id,nome,codice,supplier_id)
      values ('${azienda}','Malta','M1','${fornitore}'), ('${azienda}',' MALTA ','M2','${fornitore}')`);
    await expect(proposta()).rejects.toThrow(/Più prodotti/);
  } finally { await db.exec("rollback"); }
});

it("esclude la riga su misura anche se la descrizione in fattura è generica", async () => {
  await db.exec("begin");
  try {
    await db.exec("update purchase_order_items set misure_testo='120 x 100 cm'");
    await expect(proposta(null, true)).rejects.toThrow(/configuratore/);
  } finally { await db.exec("rollback"); }
});

it("riconosce m e ml fra DDT e consegna senza confondere i metri quadrati", async () => {
  await db.exec("begin");
  try {
    await db.exec("delete from article_families; update ddt_righe set unita_misura='m'; update ddt_consegne set unita_misura='ml'");
    expect((await proposta()).azione).toBe("crea");
    await db.exec("update ddt_consegne set unita_misura='mq'");
    await expect(proposta()).rejects.toThrow();
  } finally { await db.exec("rollback"); }
});
