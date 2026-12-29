/** 29/12/2026: lo scadenzario legge ogni rata una volta. Stesse righe di prima, e la lettura per periodo resta sulla strada breve.
 *  Il magazzino si prova in magazzinoStatoMerceSql.test.ts. */
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });
const NOME = "magazzino_scadenzario_una_lettura.sql";
const pubblicata = readdirSync("supabase/migrations").find((f) => f.endsWith(`_${NOME}`));
const migrazione = readFileSync(pubblicata ? `supabase/migrations/${pubblicata}` : `supabase/migrations-pending/${NOME}`, "utf8");
const DATI = "src/test/fixtures/previsionale-veloce";
const PRIVATE = ["fattura_riga_commerciale_visibile", "fattura_crediti_per_commessa_scope", "scadenza_saldo_native_read", "scadenze_saldi_autorizzati",
  "fatture_ricevute_netto_originario", "fornitore_quote_autorizzate"];
const spesaBanca = readFileSync("supabase/migrations/20300201120000_scadenzario_senza_spese_banca.sql", "utf8");
const scadenzario = migrazione.slice(migrazione.indexOf("DO $migrazione$"));
const AZIENDA = "public.uid('azienda',1)";

let db: PGlite;
const valore = async <T>(sql: string) => Object.values((await db.query<Record<string, T>>(sql)).rows[0])[0];
const ordinate = async (lettura: string) => (await valore<string>(`select public.esito($lettura$${lettura}$lettura$)`)).split("\n").sort().join("\n");
const fonti = async (tuttiICosti: boolean) => {
  await db.query("select set_config('t.costi_tutti',$1,false)", [String(tuttiICosti)]);
  const testo = await ordinate(`select * from public.scadenzario_fonti(${AZIENDA})`);
  if (/^[0-9A-Z]{5} /.test(testo)) throw new Error(testo); // `esito` rende gli errori come testo: due errori uguali non sono due letture uguali
  return testo;
};
const impronta = () => valore<string>("select md5(prosrc) from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure");
const corpoPeriodo = () => valore<string>("select prosrc from pg_proc where oid='public.scadenzario_periodo(uuid,date,date)'::regprocedure");
const prima: Record<string, string> = {};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(readFileSync(`${DATI}/archivio.sql`, "utf8"));
  await db.exec(readFileSync(`${DATI}/prima.sql`, "utf8").replace(/\bprima\.(\w+)\(/g, (_, n: string) => `${PRIVATE.includes(n) ? "private" : "public"}.${n}(`));
  await db.exec(readFileSync("supabase/migrations/20300118163700_previsionale_scadenzario_veloci.sql", "utf8"));
  await db.exec(spesaBanca.slice(spesaBanca.indexOf("create or replace function private.spesa"), spesaBanca.indexOf("do $fuori$")));
  await db.exec(`create or replace function private.costi_azienda_tutti_visibili(p uuid) returns boolean language sql stable as $$select current_setting('t.costi_tutti',true)='true'$$;
    create or replace function private.scadenzario_costi_aperti(p uuid, con uuid[]) returns setof public.company_costs language sql stable as
      $$select c.* from public.company_costs c where c.company_id=p and c.annullato_il is null and c.amount>0 and c.id<>all(con)$$;
    create or replace function private.scadenzario_rate_fornitori_aperte(p uuid) returns setof public.rate_fornitori language sql stable as
      $$select r.* from public.rate_fornitori r where r.company_id=p and r.stato<>'stornata'$$;`);
  // L'archivio ha solo quello che serviva alle funzioni del 23/12: qui il resto che legge la fonte intera.
  await db.exec(`alter table public.company_costs add amount numeric, add vat_rate numeric, add notes text, add category text, add name text, add due_date date,
      add payment_method text, add order_id uuid, add created_at timestamptz, add updated_at timestamptz;
    update public.company_costs set amount=100+public.caso(id::text,900), vat_rate=22, name='Costo', due_date=date '2026-08-01'+public.caso(id::text,200),
      notes=case when public.caso(id::text,11)=0 then '[BANCA:x]' end, category='spese bancarie';
    update public.scadenze set cost_id=null where public.caso(id::text,2)=0;
    create view public.scadenze_saldi_operativi as select s.*, false piano_nc_da_verificare, null::numeric fattura_netto_canonico, null::numeric fattura_incassato_canonico from public.scadenze s;
    create table public.scadenze_date_concordate(scadenza_id uuid, company_id uuid, data_concordata date);
    alter table public.fatture_ricevute add if not exists fornitore_id uuid, add if not exists pagata_il date, add if not exists piano_pagamento jsonb,
      add if not exists netto_a_pagare numeric, add if not exists created_at timestamptz, add if not exists updated_at timestamptz;
    alter table public.note_credito_storni add company_cost_id uuid, add nota_id uuid;
    create table public.company_acquisti_impostazioni(company_id uuid, scadenzario_fatture_non_registrate boolean);
    create or replace function public.assert_company_access(uuid) returns void language sql stable as 'select';
    create or replace function public.has_permission_for_company(uuid, text, uuid) returns boolean language sql stable as 'select true';
    create or replace function public.metodo_da_codice_mp(text) returns text language sql immutable as 'select $1';
    create or replace function private.commercial_rpc_restricted(uuid, uuid[]) returns boolean language sql stable as 'select false';
    drop function if exists public.fornitore_quote_per_scadenze(uuid);
    create function public.fornitore_quote_per_scadenze(p uuid) returns table(rata_id uuid, costo_id uuid, importo numeric, rettifica_totale numeric) language sql stable as
      $$select r.id,r.company_cost_id,10::numeric,0::numeric from public.rate_fornitori r where r.company_id=p and public.caso(r.id::text,4)=0$$;`);
  await db.exec(readFileSync("src/test/fixtures/scadenzario-una-lettura/fonti-prima.sql", "utf8"));
  await db.exec(`create or replace function public.scadenzario_periodo(p_company_id uuid, p_dal date, p_al date) returns setof public.scadenze language plpgsql stable as $f$
    begin if (select md5(prosrc) from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure)='${await impronta()}' then return; end if; raise exception 'strada lunga'; end $f$`);
  await db.query("select set_config('t.utente','90000000-0000-4000-a000-000000000001',false),set_config('t.bit',$1,false)", [String((1 << 12) | (1 << 3))]);
  for (const tutti of [true, false]) prima[String(tutti)] = await fonti(tutti);
});
afterAll(async () => { await db?.close(); });

describe("scadenzario", () => {
  it("se la lettura per periodo non riconosce la versione di adesso, la migrazione si ferma e non cambia niente", async () => {
    const buona = await valore<string>("select pg_get_functiondef('public.scadenzario_periodo(uuid,date,date)'::regprocedure)");
    const vecchia = await impronta();
    await db.exec(buona.split(vecchia).join("0".repeat(32)));
    await expect(db.exec(`begin; ${scadenzario} commit;`)).rejects.toThrow("non riconosce lo scadenzario");
    await db.exec("rollback");
    expect(await impronta()).toBe(vecchia);
    await db.exec(buona);
  });

  it("dà le stesse righe, a chi vede tutti i costi e a chi li vede riga per riga", async () => {
    const vecchia = await impronta();
    await db.exec(`begin; ${scadenzario} commit;`);
    expect(await impronta()).not.toBe(vecchia);
    for (const tutti of [true, false]) {
      expect(prima[String(tutti)].split("\n").length).toBeGreaterThan(100);
      expect(prima[String(tutti)]).toContain("fonte_commessa");
      expect(prima[String(tutti)]).toContain("fonte_costo");
      expect(await fonti(tutti)).toBe(prima[String(tutti)]);
    }
  });

  it("la lettura per periodo resta sulla strada breve", async () => {
    expect(await corpoPeriodo()).toContain(`'${await impronta()}'`);
    await expect(db.query(`select * from public.scadenzario_periodo(${AZIENDA},'2026-07-01','2026-11-10')`)).resolves.toBeTruthy();
  });

  it("le rate delle commesse si leggono una volta sola, e rilanciarla non cambia niente", async () => {
    const corpo = await valore<string>("select prosrc from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure");
    expect(corpo.match(/public\.order_installments i /g)).toHaveLength(1);
    const una = await impronta();
    await db.exec(`begin; ${scadenzario} commit;`);
    expect(await impronta()).toBe(una);
  });
});
