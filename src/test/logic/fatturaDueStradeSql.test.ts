// Migrazione 20291231180700 su un Postgres vero (PGlite): le funzioni sono quelle delle
// migrazioni, non copie. Stessa fattura su due strade una volta sola, TD08 come TD04,
// nessun privilegio ad anon sulla vista del margine, rilancio senza effetti.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const migrazione = (nome: string) => readFileSync(resolve(process.cwd(), "supabase/migrations", nome), "utf8");
const pezzo = (sql: string, da: string, a: string) => {
  const i = sql.indexOf(da);
  const j = sql.indexOf(a, i);
  if (i < 0 || j < 0) throw new Error(`Pezzo non trovato: ${da}`);
  return sql.slice(i, j + a.length);
};
const quote = migrazione("20281030100000_fattura_ricevuta_su_piu_ordini.sql");
const attive = pezzo(migrazione("20291224204000_ce_consuntivo_quote_attive.sql"), "do $oda$", "$oda$;");
const correzione = migrazione("20291231180700_ce_fattura_due_strade_una_volta.sql");
const funzioni = [
  pezzo(quote, "create or replace function public.oda_quote_fatturate()", "$function$;"),
  pezzo(quote, "create or replace function public.marginalita_costo_oda()", "$function$;"),
  pezzo(quote, "create or replace function public.marginalita_costo_oda(p_order_id uuid)", "$function$;"),
].join("\n");

const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const [AZ, C1, C2, ODA_A, ODA_B, COSTO, FATTURA] = [1, 2, 3, 4, 5, 6, 7].map(id);
let db: PGlite;

const costo = async (commessa: string) => {
  const una = await db.query<{ v: string | null }>("select sum(importo) v from marginalita_costo_oda($1)", [commessa]);
  const tutte = await db.query<{ v: string | null }>("select sum(importo) v from marginalita_costo_oda() where order_id=$1", [commessa]);
  expect(Number(tutte.rows[0].v), "le due letture del database non coincidono").toBe(Number(una.rows[0].v));
  return Number(una.rows[0].v);
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql as 'select null::uuid';
    create table companies(id uuid primary key);
    create function user_can_access_company(uuid) returns boolean language sql as 'select true';
    create table purchase_orders(id uuid primary key, company_id uuid, order_id uuid, subtotal numeric, status text);
    create table company_costs(id uuid primary key, company_id uuid, purchase_order_id uuid, amount numeric, annullato_il timestamptz);
    create table fatture_ricevute(id uuid primary key, company_id uuid, company_cost_id uuid, stato text, tipo_documento text, imponibile_totale numeric, data_fattura date not null default '2026-01-10');
    create table fattura_ricevuta_ordini(id uuid default gen_random_uuid(), company_id uuid, fattura_id uuid, purchase_order_id uuid, importo numeric);
    create view v_ordine_marginalita as select id from purchase_orders;
    grant all on v_ordine_marginalita to anon, authenticated;
    ${pezzo(migrazione("20281105400000_fattura_ricevuta_pagamento_e_ritenute.sql"), "create or replace function public.e_nota_credito_ricevuta(", "$$;")}
    ${funzioni}
    ${attive}
  `);
  await db.exec(`begin; ${correzione} commit;`);
}, 60_000);
afterAll(() => db?.close());

beforeEach(async () => {
  await db.exec("truncate purchase_orders, company_costs, fatture_ricevute, fattura_ricevuta_ordini");
  await db.query("insert into purchase_orders values ($1,$2,$3,60,'confermato'),($4,$2,$5,40,'confermato')", [ODA_A, AZ, C1, ODA_B, C2]);
  await db.query("insert into company_costs values ($1,$2,null,100,null)", [COSTO, AZ]);
  await db.query("insert into fatture_ricevute values ($1,$2,$3,'contabilizzata','TD01',100)", [FATTURA, AZ, COSTO]);
});
const dividi = () => db.query("insert into fattura_ricevuta_ordini(company_id,fattura_id,purchase_order_id,importo) values ($1,$2,$3,60),($1,$2,$4,40)", [AZ, FATTURA, ODA_A, ODA_B]);
const portaIlCostoSu = (oda: string) => db.query("update company_costs set purchase_order_id=$1", [oda]);

describe("fattura legata due volte", () => {
  it("la divisione normale conta le quote", async () => {
    await dividi();
    expect([await costo(C1), await costo(C2)]).toEqual([60, 40]);
  });
  it("col costo portato anche sull'ordine i numeri non cambiano", async () => {
    await dividi();
    await portaIlCostoSu(ODA_A);
    expect([await costo(C1), await costo(C2)]).toEqual([60, 40]);
  });
  it("due fatture diverse sullo stesso ordine contano entrambe", async () => {
    await dividi();
    await db.query("insert into company_costs values ($1,$2,$3,25,null)", [id(8), AZ, ODA_A]);
    expect(await costo(C1)).toBe(85);
  });
  it("un costo annullato non toglie e non aggiunge", async () => {
    await dividi();
    await portaIlCostoSu(ODA_A);
    await db.exec("update company_costs set annullato_il=now()");
    expect([await costo(C1), await costo(C2)]).toEqual([60, 40]);
  });
});

describe("note di credito", () => {
  it.each(["TD04", "TD08", "passive_credit_note"])("%s toglie il suo importo e non riapre l'ordine", async (tipo) => {
    await portaIlCostoSu(ODA_A);
    await db.exec("update purchase_orders set subtotal=100; update company_costs set amount=80");
    await db.query("insert into fatture_ricevute values ($1,$2,$3,'contabilizzata',$4,20)", [id(9), AZ, COSTO, tipo]);
    expect(await costo(C1)).toBe(80);
  });
  it("una fattura normale non è una nota", async () => {
    await portaIlCostoSu(ODA_A);
    await db.exec("update purchase_orders set subtotal=100; update company_costs set amount=80");
    expect(await costo(C1)).toBe(100);
  });
});

describe("fattura annullata e rifatta (V01)", () => {
  // [costo rimasto, imponibile, data della fattura, nota di credito, data della nota]
  type Riga = [number, number, string, number?, string?];
  const prova = async (righe: Riga[]) => {
    await db.exec("truncate company_costs, fatture_ricevute; update purchase_orders set subtotal=1000");
    for (const [i, [resta, imponibile, data, nota, dataNota]] of righe.entries()) {
      const c = id(100 + i);
      await db.query("insert into company_costs values ($1,$2,$3,$4,null)", [c, AZ, ODA_A, resta]);
      await db.query("insert into fatture_ricevute values ($1,$2,$3,'contabilizzata','TD01',$4,$5)", [id(200 + i), AZ, c, imponibile, data]);
      if (nota) await db.query("insert into fatture_ricevute values ($1,$2,$3,'contabilizzata','TD04',$4,$5)", [id(300 + i), AZ, c, nota, dataNota]);
    }
    return costo(C1);
  };
  it.each<[string, number, Riga[]]>([
    ["rifatta: l'ordine resta intero", 1000, [[0, 400, "2026-01-10", 400, "2026-01-20"], [400, 400, "2026-01-20"]]],
    ["rifatta due volte", 1000, [[0, 400, "2026-01-10", 400, "2026-01-20"], [0, 400, "2026-01-20", 400, "2026-02-01"], [400, 400, "2026-02-01"]]],
    ["rifatta per meno", 900, [[0, 400, "2026-01-10", 400, "2026-01-20"], [300, 300, "2026-01-20"]]],
    ["resa vera, l'altra fattura è di prima", 500, [[0, 500, "2026-01-10", 500, "2026-01-20"], [500, 500, "2026-01-15"]]],
    ["reso parziale seguito da un'altra fattura", 900, [[400, 500, "2026-01-10", 100, "2026-01-20"], [500, 500, "2026-02-01"]]],
    ["annullata e non ancora rifatta", 600, [[0, 400, "2026-01-10", 400, "2026-01-20"]]],
  ])("%s", async (_caso, atteso, righe) => { expect(await prova(righe)).toBe(atteso); });
  it("rifatta come fattura divisa fra ordini", async () => {
    await prova([[0, 400, "2026-01-10", 400, "2026-01-20"]]);
    await db.query("insert into company_costs values ($1,$2,null,400,null)", [COSTO, AZ]);
    await db.query("insert into fatture_ricevute values ($1,$2,$3,'contabilizzata','TD01',400,'2026-01-21')", [FATTURA, AZ, COSTO]);
    await db.query("insert into fattura_ricevuta_ordini(company_id,fattura_id,purchase_order_id,importo) values ($1,$2,$3,400)", [AZ, FATTURA, ODA_A]);
    expect(await costo(C1)).toBe(1000);
  });
});

it("anon non ha privilegi sulla vista del margine, chi è entrato continua a leggere", async () => {
  const r = await db.query<{ anon: boolean; dentro: boolean }>(`select
    has_table_privilege('anon','v_ordine_marginalita','select,insert,update,delete,truncate,references,trigger') anon,
    has_table_privilege('authenticated','v_ordine_marginalita','select') dentro`);
  expect(r.rows[0]).toEqual({ anon: false, dentro: true });
});

it("la migrazione si rilancia senza cambiare niente", async () => {
  const corpi = async () => (await db.query("select prosrc from pg_proc where proname='marginalita_costo_oda' order by oid")).rows;
  const prima = await corpi();
  await db.exec(`begin; ${correzione} commit;`);
  expect(await corpi()).toEqual(prima);
});
