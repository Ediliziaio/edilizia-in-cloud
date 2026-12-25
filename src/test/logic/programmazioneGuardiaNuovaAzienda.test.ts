/**
 * La guardia delle impostazioni della Programmazione rifiutava con 42501 ogni azienda creata da un utente collegato
 * (import CSV del superadmin, registrazione gratuita): scattava sulla riga vuota che nasce con l'azienda. 25/12/2026.
 */
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const AZIENDA = "a0000000-0000-4000-a000-000000000001";
const ADMIN = "a0000000-0000-4000-a000-000000000002";
const ALTRO = "a0000000-0000-4000-a000-000000000003";
const NUOVA = "c0000000-0000-4000-a000-000000000001";
const leggi = (f: string) => readFileSync(f, "utf8");
const CORREZIONE = "supabase/migrations/20300129074500_programmazione_guardia_nuova_azienda.sql";

let db: PGlite;
const corpo = async () => (await db.query<{ d: string }>("select pg_get_functiondef('private.programmazione_config_guardia()'::regprocedure) d")).rows[0].d;
/** Come `create_default_governance_settings` in produzione: definer, quindi le regole sulle righe non c'entrano. */
const nasce = () => db.query("insert into public.companies(id) values($1)", [NUOVA]);

beforeAll(async () => {
  db = new PGlite();
  for (const f of [
    "src/test/fixtures/programmazioneIncarichi.sql",
    "supabase/migrations/20290803100000_programmazione_incarichi_continuativi.sql",
    "src/test/fixtures/programmazioneRuoliPromemoria.sql",
    "supabase/migrations/20290805100000_programmazione_ruoli_promemoria.sql",
    "src/test/fixtures/programmazioneEventi.sql",
  ]) await db.exec(leggi(f));
  const giornata = leggi("supabase/migrations/20290613150000_programmazione_giornata.sql");
  const inizio = giornata.indexOf("create or replace function public.programmazione_pubblica(");
  await db.exec(giornata.slice(inizio, giornata.indexOf("-- ── L'operaio", inizio)));
  await db.exec(leggi("supabase/migrations/20290806100000_programmazione_eventi_multicanale.sql"));
  await db.exec(`create function public.impostazioni_alla_nascita() returns trigger language plpgsql security definer as $$
    begin insert into public.company_governance_settings(company_id) values(new.id) on conflict(company_id) do nothing; return new; end $$;
    create trigger impostazioni_alla_nascita after insert on public.companies for each row execute function public.impostazioni_alla_nascita();`);
}, 30_000);
beforeEach(async () => { await db.exec(`truncate public.company_governance_settings; set test.actor='${ADMIN}'; set test.company='${AZIENDA}'; begin`); });
afterAll(async () => { await db?.close(); });

describe("nascita di un'azienda da utente collegato", () => {
  it("senza la correzione la guardia la rifiuta", async () => {
    await expect(nasce()).rejects.toMatchObject({ code: "42501" });
    await db.exec("rollback");
  });

  it("con la correzione nasce, e rilanciarla non cambia più niente", async () => {
    await db.exec("rollback");
    await db.exec(leggi(CORREZIONE));
    const prima = await corpo();
    await db.exec(leggi(CORREZIONE));
    expect(await corpo()).toBe(prima);
    await db.exec("begin");
    await nasce();
    expect((await db.query("select programmazione from public.company_governance_settings where company_id=$1", [NUOVA])).rows).toEqual([{ programmazione: null }]);
    await db.exec("rollback");
  });

  it("chi non è amministratore non scrive una configurazione né sceglie il mittente delle email", async () => {
    for (const [colonna, valore] of [["programmazione", '{"versione":1}'], ["programmazione_email_owner", ALTRO], ["programmazione_eventi_email_owner", ALTRO]]) {
      await db.exec(`savepoint s; set local test.actor='${ALTRO}'`);
      await expect(db.query(`insert into public.company_governance_settings(company_id,${colonna}) values($1,$2)`, [AZIENDA, valore])).rejects.toMatchObject({ code: "42501" });
      await db.exec("rollback to s");
    }
    await db.exec("rollback");
  });
});
