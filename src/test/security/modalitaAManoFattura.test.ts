/**
 * La modalità messa a mano su una fattura non ancora registrata si vede e resta (22/12/2026).
 * Si esegue la migrazione vera; le funzioni di contorno sono finte.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const id = (n: number) => `a0000000-0000-4000-a000-00000000000${n}`;
const leggi = (f: string) => readFileSync(`supabase/migrations/${f}.sql`, "utf8");
const prima = leggi("20281118210000_ricevute_metodi_date_rate_parziali");
const vecchia = prima.slice(prima.indexOf("create or replace function public.metodo_da_codice_mp"));
const metodoVecchio = vecchia.slice(0, vecchia.search(/\n\$\w*\$;/)).concat("\n", vecchia.match(/\n(\$\w*\$;)/)![1]).replace("public.metodo_da_codice_mp", "public.metodo_vecchio");

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create table suppliers(id uuid, payment_method text);
    create table company_costs(id uuid, company_id uuid, supplier_id uuid, is_paid boolean, paid_date date, payment_method text,
      due_date date, amount numeric, vat_rate numeric);
    create table fatture_ricevute(id uuid, company_id uuid, tipo_documento text, xml_raw text, indice_corpo int, piano_pagamento jsonb,
      data_fattura date, netto_a_pagare numeric, totale_documento numeric);
    create table rate_fornitori(company_id uuid, company_cost_id uuid, fattura_ricevuta_id uuid, numero int, scadenza date, importo numeric,
      metodo text, iban text, stato text, pagata_il date, origine text, nota text);
    create function e_nota_credito_ricevuta(text) returns boolean language sql as 'select false';
    create function e_autofattura_ricevuta(text) returns boolean language sql as 'select false';
    create function scadenza_accordo_fornitore(uuid, date) returns date language sql as 'select null::date';
    create function rate_pagamento_da_xml(p text, i int) returns jsonb language sql as 'select p::jsonb';
    ${metodoVecchio}
  `);
  await db.exec(leggi("20291231173000_metodo_da_parola_oltre_al_codice"));
}, 60_000);
afterAll(() => db.close());
beforeEach(() => db.exec("delete from rate_fornitori; delete from fatture_ricevute; delete from company_costs"));

const registra = async (xml: unknown, piano: unknown) => {
  await db.query("insert into company_costs values ($1,$2,null,false,null,null,null,200,22)", [id(1), id(9)]);
  await db.query("insert into fatture_ricevute values ($1,$2,'TD01',$3,1,$4,'2026-12-01',200,200)",
    [id(2), id(9), xml ? JSON.stringify(xml) : null, JSON.stringify(piano)]);
  await db.query("select public.crea_rate_fornitore($1,$2)", [id(1), id(2)]);
  return (await db.query<{ metodo: string | null }>("select metodo from rate_fornitori order by numero")).rows.map(r => r.metodo);
};
const rata = (modalita: string | null, scadenza = "2026-12-31") => ({ scadenza, importo: 100, modalita, iban: null as string | null });

describe("Modalità messa a mano sulla fattura", () => {
  it("i codici dell'XML valgono come prima, le parole passano, il resto no", async () => {
    const { rows } = await db.query<{ n: number }>(`select count(*)::int n from generate_series(0, 30) g
      where public.metodo_da_codice_mp('MP' || lpad(g::text, 2, '0')) is distinct from public.metodo_vecchio('MP' || lpad(g::text, 2, '0'))`);
    expect(rows[0].n).toBe(0);
    const parole = await db.query<{ m: string | null }>(`select public.metodo_da_codice_mp(p) m
      from unnest(array['bonifico','contanti','carta','riba','rid','assegno','altro','boh','']) with ordinality as x(p, o) order by o`);
    expect(parole.rows.map(r => r.m)).toEqual(["bonifico", "contanti", "carta", "riba", "rid", "assegno", "altro", null, null]);
  });

  it("registrando la fattura vince la scelta a mano, solo per la sua rata", async () => {
    expect(await registra([rata("MP05"), rata("MP05", "2027-01-31")], [rata("MP05"), rata("riba", "2027-01-31")])).toEqual(["bonifico", "riba"]);
  });

  it("senza scelta a mano resta quella dell'XML", async () => {
    expect(await registra([rata("MP12"), rata(null)], [rata("MP12"), rata(null)])).toEqual(["riba", null]);
  });

  it("se il piano non ha le stesse rate dell'XML non si indovina", async () => {
    expect(await registra([rata("MP05"), rata("MP05")], [rata("riba")])).toEqual(["bonifico", "bonifico"]);
  });

  it("vale anche per una fattura senza XML", async () => {
    expect(await registra(null, [rata("riba")])).toEqual(["riba"]);
  });
});
