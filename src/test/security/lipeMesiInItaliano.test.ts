/**
 * I mesi della liquidazione IVA in italiano (22/12/2026): `to_char(…, 'TMMonth')` segue la lingua del server, che è
 * l'inglese, e l'F24 nato dalla liquidazione si chiamava «IVA January 2025». Le funzioni hanno la forma di produzione:
 * un involucro pubblico e due copie interne (PGlite, anche lui in inglese).
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";

const leggi = (nome: string) => readFileSync(`supabase/migrations/${nome}.sql`, "utf8");
const az = "a0000000-0000-4000-a000-000000000001";
let db: PGlite;
const uno = async <T,>(sql: string) => Object.values((await db.query<Record<string, T>>(sql)).rows[0])[0];

const righi = (nome: string) => `create function ${nome}(p_company uuid, p_anno int, p_periodo int, p_manuali jsonb) returns jsonb language plpgsql as $$
  declare v_dal date; v_etichetta text; v_mensile boolean := p_manuali->>'trimestre' is null;
  begin
  IF v_mensile THEN
    v_dal := make_date(p_anno, p_periodo, 1);
    v_etichetta := initcap(to_char(v_dal, 'TMMonth'));
  ELSE
    v_etichetta := p_periodo || '° trimestre';
  END IF;
  return jsonb_build_object('etichetta', v_etichetta); end $$;`;

beforeAll(async () => {
  db = new PGlite();
  const finanza = leggi("20290423101000_finanza_liquidazione_f24");
  await db.exec(`
    create role anon; create role authenticated; create role service_role; create schema private; create schema auth;
    create function auth.uid() returns uuid language sql as 'select null::uuid';
    create function public.giorno_lavorativo_successivo(date) returns date language sql as 'select $1';
    create table public.fiscal_reports(id uuid primary key default gen_random_uuid(), company_id uuid, report_type text, period_start date, period_end date,
      status text, data_summary jsonb, ade_protocol_number text, updated_at timestamptz);
    create table public.f24_entries(id uuid primary key default gen_random_uuid(), company_id uuid, anno int, mese int, tributo_code text, tributo_descrizione text,
      importo numeric, stato text, data_scadenza date, data_pagamento date, note text, pdf_url text, created_at timestamptz, updated_at timestamptz);
    create table public.fattura_allegati(company_id uuid, f24_entry_id uuid);
    ${righi("private.commercial_raw_rpc_901")} ${righi("private.commercial_rls_rpc_901")}
    create function public.liquidazione_iva_righi(uuid,int,int,jsonb) returns jsonb language sql as 'select private.commercial_raw_rpc_901($1,$2,$3,$4)';
    create function public.previsionale_liquidazioni_iva(p_company_id uuid, p_oggi date) returns jsonb language plpgsql as $$
      declare v_report record; v_r jsonb; o jsonb := '[]'; begin
      for v_report in select period_start dal, data_summary dati from public.fiscal_reports order by 1 loop v_r := v_report.dati;
        o := o || jsonb_build_array('IVA da versare · ' || coalesce(v_r->>'etichetta',to_char(v_report.dal,'MM/YYYY'))); end loop; return o; end $$;`);
  await db.exec(finanza.slice(0, finanza.indexOf("-- La scadenza finale")));
}, 30000);
afterAll(() => db?.close());

const MESI = ["Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno", "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre"];

it("il server parla inglese: prima della correzione il mese usciva così", async () => {
  expect(await uno(`select liquidazione_iva_righi('${az}',2025,1,'{}')->>'etichetta'`)).toBe("January");
});

it("dopo, ogni mese è in italiano, anche per le liquidazioni confermate col nome inglese", async () => {
  for (let i = 0; i < 2; i++) await db.exec(`begin; ${leggi("20300115096000_lipe_mesi_in_italiano")} commit;`); // si può rilanciare
  for (const copia of ["public.liquidazione_iva_righi", "private.commercial_raw_rpc_901", "private.commercial_rls_rpc_901"]) {
    expect(await uno(`select array_agg(${copia}('${az}',2025,m,'{}')->>'etichetta' order by m) from generate_series(1,12) m`)).toEqual(MESI);
    expect(await uno(`select ${copia}('${az}',2025,2,'{"trimestre":1}')->>'etichetta'`)).toBe("2° trimestre");
  }
  await db.exec(`insert into fiscal_reports(company_id,report_type,period_start,data_summary) values
    ('${az}','lipe','2025-01-01','{"mese":1,"etichetta":"January","righi":{"vp14_debito":306}}'),
    ('${az}','lipe','2025-04-01','{"trimestre":2,"etichetta":"2° trimestre","righi":{"vp14_debito":900}}')`);
  await db.query("select private.f24_iva_sincronizza(r,true,null) from fiscal_reports r");
  expect((await db.query<{ d: string }>("select tributo_descrizione d from f24_entries order by mese")).rows.map((r) => r.d)).toEqual(["IVA Gennaio 2025", "IVA 2° trimestre 2025"]);
  expect(await uno(`select previsionale_liquidazioni_iva('${az}','2025-05-01')`)).toEqual(["IVA da versare · Gennaio", "IVA da versare · 2° trimestre"]);
});
