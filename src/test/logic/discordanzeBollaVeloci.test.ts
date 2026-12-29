/// <reference types="node" />
import { PGlite } from "@electric-sql/pglite";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

const PRIMA = "supabase/migrations/20290821240000_abbinamento_imparato_e_decisioni_discordanze.sql";
const NOME = "ddt_discordanze_veloce.sql";
const applicata = readdirSync("supabase/migrations").find((f) => f.endsWith(`_${NOME}`));
const DOPO = applicata ? `supabase/migrations/${applicata}` : `supabase/migrations-pending/${NOME}`;

function funzione(file: string) {
  const testo = readFileSync(file, "utf8");
  const inizio = testo.search(/create or replace function public\.ddt_discordanze\(/i);
  const resto = testo.slice(inizio);
  const fine = /\nend;?\s*\$\w*\$/.exec(resto)!;
  return resto.slice(0, fine.index + fine[0].length);
}

const id = (gruppo: number, n: number) => `00000000-0000-0000-${String(gruppo).padStart(4, "0")}-${String(n).padStart(12, "0")}`;

it("le differenze bolla/fattura sono le stesse di prima, bolle divise e note di credito comprese", async () => {
  expect(existsSync(DOPO)).toBe(true);
  const db = new PGlite();
  let seme = 7;
  const caso = (n: number) => (seme = (seme * 48271) % 2147483647) % n;
  const azienda = id(1, 1);
  try {
    await db.exec(`
      create schema private;
      create function private.discordanze_puo_vedere(uuid) returns boolean language sql as $$ select true $$;
      create function discordanze_soglie(uuid) returns jsonb language sql as $$ select '{"scarto_pct":2,"scarto_euro":5}'::jsonb $$;
      create function e_nota_credito_ricevuta(p text) returns boolean language sql immutable as $$ select coalesce(p,'') in ('TD04','TD08','passive_credit_note') $$;
      create function fattura_identita(p text) returns text language sql immutable as $$ select regexp_replace(lower(btrim(coalesce(p,''))),'\\s+',' ','g') $$;
      create function fattura_unita(p text) returns text language sql immutable as $$ select lower(coalesce(p,'')) $$;
      create function fattura_numero(p text) returns numeric language sql immutable as $$ select nullif(p,'')::numeric $$;
      create table suppliers(id uuid primary key, name text);
      create table fatture_ricevute(id uuid primary key, company_id uuid, numero_fattura text, data_fattura date, fornitore_id uuid, righe jsonb, tipo_documento text, stato text);
      create table fattura_ddt(company_id uuid, fattura_ricevuta_id uuid, ddt_ricezione_id uuid);
      create table fattura_equivalenze_fornitore(company_id uuid, supplier_id uuid, attiva boolean, documento_descrizione text, documento_codice text, fattura_descrizione text, created_at timestamptz);
      create table ddt_righe(id uuid primary key, company_id uuid, ddt_ricezione_id uuid, descrizione text, codice_articolo text, unita_misura text, quantita numeric, prezzo_unitario numeric, purchase_order_item_id uuid);
      create table ddt_consegne(id uuid primary key, company_id uuid, consegna_origine_id uuid, riga_id uuid, tipo text, quantita numeric);
      create table purchase_order_items(id uuid primary key, company_id uuid, price_pending boolean, unit_price numeric, discount_percent numeric);
      create table ddt_discordanze_decisioni(company_id uuid, fattura_id uuid, tipo text, chiave text, esito text);
      insert into suppliers values ('${id(2, 1)}','Alfa'),('${id(2, 2)}','Beta');
      insert into fattura_equivalenze_fornitore values ('${azienda}','${id(2, 1)}',true,'materiale di prova 3','','materiale di prova 4',now());
    `);
    const righe: string[] = [];
    for (let f = 1; f <= 90; f++) {
      const voci = Array.from({ length: 1 + caso(5) }, () => {
        const quantita = 1 + caso(20);
        return {
          descrizione: `Materiale di prova ${caso(6)}`, unita_misura: ["pz", "mq", ""][caso(3)], quantita: String(quantita),
          imponibile: String(quantita * (5 + caso(20))), tipo_riga: ["merce", "da_decidere", "trasporto"][caso(3)], quantita_assente: caso(12) === 0,
        };
      });
      const tipo = caso(6) === 0 ? "TD04" : "TD01";
      const stato = caso(12) === 0 ? "annullata" : "ricevuta";
      righe.push(`insert into fatture_ricevute values ('${id(3, f)}','${f % 15 ? azienda : id(1, 2)}','F${f}','2026-0${1 + caso(9)}-01','${id(2, 1 + caso(2))}','${JSON.stringify(voci)}','${tipo}','${stato}');`);
      // Bolle condivise, fatture senza bolla e fatture con una bolla non caricata.
      for (let g = caso(4); g > 0; g--) {
        righe.push(`insert into fattura_ddt values ('${f % 15 ? azienda : id(1, 2)}','${id(3, f)}',${caso(9) ? `'${id(4, 1 + caso(70))}'` : "null"});`);
      }
    }
    for (let r = 1; r <= 260; r++) {
      const ordine = caso(3) === 0;
      if (ordine) righe.push(`insert into purchase_order_items values ('${id(6, r)}','${azienda}',${caso(5) === 0},${5 + caso(20)},${caso(3) * 5});`);
      righe.push(`insert into ddt_righe values ('${id(5, r)}','${azienda}','${id(4, 1 + caso(70))}','Materiale  di prova ${caso(6)}','C${caso(4)}','${["pz", "mq"][caso(2)]}',${1 + caso(20)},${caso(4) ? 5 + caso(20) : "null"},${ordine ? `'${id(6, r)}'` : "null"});`);
      if (caso(8) === 0) righe.push(`insert into ddt_consegne values ('${id(7, r)}','${azienda}',null,'${id(5, r)}','ingresso',5),('${id(8, r)}','${azienda}','${id(7, r)}',null,'reso',1);`);
    }
    await db.exec(righe.join("\n"));

    const leggi = async (ddt: string | null) => (await db.query<Record<string, unknown>>(
      `select fattura_id, numero_fattura, data_fattura::text, fornitore, (select array_agg(x order by x)::text from unnest(ddt_ids) x) bolle,
        (select array_agg(x order by x)::text from unnest(riga_ids) x) righe, descrizione, unita, unita_presunta, tipo, quantita_bolla::text,
        quantita_fattura::text, prezzo_fattura::text, prezzo_riferimento::text, fonte_riferimento, differenza_euro::text
       from ddt_discordanze('${azienda}', ${ddt ? `'${ddt}'` : "null"}) order by fattura_id, descrizione, tipo, unita`)).rows;
    const tutte = async () => {
      const esiti = [await leggi(null)];
      for (let b = 1; b <= 12; b++) esiti.push(await leggi(id(4, b)));
      return esiti;
    };

    await db.exec(funzione(PRIMA));
    const prima = await tutte();
    // La decisione accettata toglie la riga in tutte e due le versioni.
    const accettata = prima[0][0] as { fattura_id: string; tipo: string; descrizione: string };
    await db.query(`insert into ddt_discordanze_decisioni values ('${azienda}',$1,$2,fattura_identita($3),'accettata')`,
      [accettata.fattura_id, accettata.tipo, accettata.descrizione]);
    const primaDecisa = await tutte();
    await db.exec(funzione(DOPO));
    const dopoDecisa = await tutte();
    await db.exec("delete from ddt_discordanze_decisioni");
    const dopo = await tutte();

    // Il caso deve contenere quello che si vuole confrontare.
    expect(prima[0].length).toBeGreaterThan(10);
    expect(new Set(prima[0].map((r) => r.tipo))).toEqual(new Set(["quantita", "prezzo"]));
    expect(primaDecisa[0].length).toBeLessThan(prima[0].length);
    const { rows: [casi] } = await db.query<{ divise: number; note: number }>(`
      select count(*) filter (where not e_nota_credito_ricevuta(f2.tipo_documento))::int divise,
             count(*) filter (where e_nota_credito_ricevuta(f2.tipo_documento))::int note
        from fattura_ddt a join fattura_ddt b on b.ddt_ricezione_id = a.ddt_ricezione_id and b.fattura_ricevuta_id <> a.fattura_ricevuta_id
        join fatture_ricevute f2 on f2.id = b.fattura_ricevuta_id`);
    expect(casi.divise).toBeGreaterThan(5);
    expect(casi.note).toBeGreaterThan(5);

    expect(dopo).toEqual(prima);
    expect(dopoDecisa).toEqual(primaDecisa);
  } finally {
    await db.close();
  }
}, 120_000);
