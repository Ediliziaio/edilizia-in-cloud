/**
 * Un preventivo classico con lo sconto, portato in un preventivatore e rimandato: l'importo nuovo è già scontato, e lo
 * sconto vecchio non deve restare accanto. I ricalcoli sono quelli veri del database.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({ db: null as unknown as PGlite }));
vi.mock("@/integrations/supabase/client", () => {
  const da = (tabella: string) => {
    let op = "select", colonne = "*";
    let dati: Record<string, unknown> = {};
    const filtri: Array<[string, unknown]> = [];
    const esegui = async () => {
      const valori: unknown[] = [];
      const p = (v: unknown) => `$${valori.push(v)}`;
      const set = Object.entries(dati).map(([k, v]) => `${k}=${p(v)}`).join(",");
      const dove = filtri.map(([k, v]) => `${k}=${p(v)}`).join(" and ");
      const sql = op === "delete" ? `delete from ${tabella} where ${dove}` : op === "update"
        ? `update ${tabella} set ${set} where ${dove} returning *` : `select ${colonne} from ${tabella} where ${dove}`;
      return (await s.db.query<Record<string, unknown>>(sql, valori)).rows;
    };
    const uno = async () => ({ data: (await esegui())[0] ?? null, error: null as unknown });
    const b = {
      select: (c: string) => { if (op === "select") colonne = c; return b; },
      update: (d: Record<string, unknown>) => { op = "update"; dati = d; return b; },
      delete: () => { op = "delete"; return b; },
      eq: (c: string, v: unknown) => { filtri.push([c, v]); return b; },
      single: uno, maybeSingle: uno,
      then: (ok: (r: unknown) => unknown, ko: (e: unknown) => unknown) => esegui().then((r) => ({ data: r, count: r.length, error: null as unknown })).then(ok, ko),
    };
    return b;
  };
  return { supabase: { from: da, storage: { from: () => ({ upload: async () => ({ error: null as unknown }) }) } } };
});
import { upsertModuleQuote } from "@/lib/moduli/quoteBridge";
import { ricavoNettoPreventivo } from "@/lib/preventivi/ricavoNetto";
import { contrattoPreventivo } from "../../../supabase/functions/_shared/destinazioneVocePreventivo";

const A = "20000000-0000-0000-0000-000000000001", Q = "30000000-0000-0000-0000-000000000001";
const invia = (subtotal: number, vatAmount: number, total: number, progettoId = Q) => upsertModuleQuote({
  companyId: A, userId: "u", moduleKey: "bagni", progettoId, titolo: "Bagno", clientName: "Prova",
  subtotal, vatAmount, total, validityDays: 30, pdfBlob: new Blob(["x"]),
});
const riga = async () => {
  const { rows } = await s.db.query<Record<string, string | null>>("select subtotal,discount_percent,discount_amount,vat_amount,total,prezzo_manuale from quotes where id=$1", [Q]);
  return Object.fromEntries(Object.entries(rows[0]).map(([k, v]) => [k, v === null ? null : Number(v)]));
};
async function classico(sconto: number, manuale: number | null) {
  await s.db.query("insert into quotes(id,company_id,quote_number,status,source,discount_percent,prezzo_manuale,prezzo_manuale_iva_pct) values($1,$2,'PRV-1','inviata',$3,$4,$5,10)", [Q, A, `modulo:bagni:${Q}`, sconto, manuale]);
  await s.db.query("insert into quote_items(quote_id,company_id,line_total,vat_rate) values($1,$2,12000,10)", [Q, A]);
  await s.db.query("select do_recalculate_quote_totals($1)", [Q]);
}

beforeAll(async () => {
  s.db = new PGlite();
  await s.db.exec(`create table quotes(id uuid primary key,company_id uuid,quote_number text,status text,source text,title text,client_name text,client_email text,client_phone text,
      subtotal numeric default 0,discount_percent numeric default 0,discount_amount numeric default 0,vat_amount numeric default 0,total numeric default 0,
      prezzo_manuale numeric check (prezzo_manuale > 0),prezzo_manuale_iva_pct numeric,prezzo_manuale_iva_mista jsonb,validity_days int,expires_at timestamptz,pdf_storage_path text,
      pdf_generated_at timestamptz,signature_token text,sent_at timestamptz,viewed_at timestamptz,signed_at timestamptz,refused_at timestamptz,firma_modo text,updated_at timestamptz);
    create table quote_items(id uuid primary key default gen_random_uuid(),quote_id uuid,company_id uuid,line_total numeric,vat_rate numeric,is_optional boolean default false);`);
  await s.db.exec(readFileSync("supabase/migrations/20280923100000_quote_totals_rounding_parity.sql", "utf8"));
  const sconto = readFileSync("supabase/migrations/20280922100000_prezzo_a_mano_preventivo_generico.sql", "utf8");
  const inizio = sconto.indexOf("CREATE OR REPLACE FUNCTION public.trg_quotes_ricalcola_su_sconto()");
  await s.db.exec(sconto.slice(inizio, sconto.indexOf(";", sconto.indexOf("CREATE TRIGGER trg_quotes_ricalcola_su_sconto")) + 1));
  await s.db.exec(`create function voce_tolta() returns trigger language plpgsql as $$begin perform do_recalculate_quote_totals(old.quote_id); return null; end$$;
    create trigger voce_tolta after delete on quote_items for each row execute function voce_tolta();`);
}, 60_000);
afterAll(async () => { await s.db.close(); });
beforeEach(async () => { await s.db.exec("truncate quotes, quote_items"); });

describe("preventivo classico scontato, rimandato dal preventivatore", () => {
  it.each([["prezzo scritto a mano", 12000], ["prezzo dalle voci", null]] as const)("%s: lo sconto non si toglie due volte", async (_nome, manuale) => {
    await classico(10, manuale);
    expect(await riga()).toMatchObject({ subtotal: 12000, discount_amount: 1200, total: 11880 });
    await invia(10800, 1080, 11880);
    const dopo = await riga();
    expect(dopo).toMatchObject({ subtotal: 10800, discount_percent: 0, discount_amount: 0, vat_amount: 1080, total: 11880 });
    expect(contrattoPreventivo(dopo)).toEqual({ imponibile: 10800, aliquotaMedia: 10, totaleIvato: 11880 });
    expect(ricavoNettoPreventivo({ prezzoManualeAttivo: true, ...dopo, sommaRighe: 0 })).toBe(10800);
  });

  it("l'IVA del documento resta al centesimo, anche con due aliquote e a un secondo invio", async () => {
    await classico(10, 12000);
    await invia(10800, 1512.37, 12312.37);
    await invia(9000.55, 1234.56, 10235.11);
    expect(await riga()).toMatchObject({ subtotal: 9000.55, discount_amount: 0, vat_amount: 1234.56, total: 10235.11, prezzo_manuale: 9000.55 });
  });

  it("un ricalcolo successivo del database non azzera l'importo né rimette lo sconto", async () => {
    await classico(10, null);
    await invia(10800, 1080, 11880);
    await s.db.query("select do_recalculate_quote_totals($1)", [Q]);
    expect(await riga()).toMatchObject({ subtotal: 10800, discount_amount: 0, total: 11880 });
  });

  it("senza sconto né prezzo a mano la riga resta com'era", async () => {
    await classico(0, null);
    await invia(12000, 1200, 13200);
    expect(await riga()).toMatchObject({ subtotal: 12000, discount_amount: 0, total: 13200, prezzo_manuale: null });
  });

  it("importo a zero: nessun prezzo a mano a zero, che il database rifiuta", async () => {
    await classico(10, 12000);
    await invia(0, 0, 0);
    expect(await riga()).toMatchObject({ subtotal: 0, discount_amount: 0, total: 0, prezzo_manuale: null });
  });

  it("collegato a una copia che c'era già (id diverso): le voci di prima si tolgono lo stesso", async () => {
    const copia = "40000000-0000-0000-0000-000000000001";
    await classico(10, null);
    await s.db.query("update quotes set source=$1 where id=$2", [`modulo:bagni:${copia}`, Q]);
    await invia(9000, 900, 9900, copia);
    expect((await s.db.query("select 1 from quote_items where quote_id=$1", [Q])).rows).toHaveLength(0);
    expect(await riga()).toMatchObject({ subtotal: 9000, discount_amount: 0, vat_amount: 900, total: 9900 });
  });
});
