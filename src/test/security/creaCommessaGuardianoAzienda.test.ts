/**
 * crea_commessa dal connettore Claude/ChatGPT: il controllo commerciale deve conoscere
 * l'azienda vera, sia nel wrapper pubblico sia nel guardiano.
 *
 * create_order_atomic non ha un parametro azienda: l'azienda sta in p_order_data->>'company_id'.
 * Il generatore di 20290801124900 passava NULL a commercial_rpc_restricted e a
 * commercial_rpc_assert_legacy; senza un utente verificato (il service role del connettore)
 * e con UNA azienda della piattaforma con regole commerciali, la creazione veniva rifiutata
 * a tutti: prima con «Authenticated resource-aware reader required» (corretto il 09/12 nel
 * wrapper, 20290830100000), poi con «This privileged operation requires a resource-aware
 * adapter» dal guardiano (corretto il 17/12, 20291217160000).
 *
 * Il controllo guarda l'ULTIMA migrazione che ridefinisce ciascuno dei due: una
 * CREATE OR REPLACE successiva che riporta NULL rimette il difetto in silenzio.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CARTELLA = join(__dirname, "../../../supabase/migrations");
const MIGRAZIONI = readdirSync(CARTELLA)
  .filter((f) => /^\d{14}_.+\.sql$/.test(f))
  .sort();

function ultimaCon(prova: (sql: string) => boolean): { file: string; sql: string } {
  for (let i = MIGRAZIONI.length - 1; i >= 0; i--) {
    // senza i commenti: la storia del difetto li cita
    const sql = readFileSync(join(CARTELLA, MIGRAZIONI[i]), "utf8").replace(/--[^\n]*/g, "");
    if (prova(sql)) return { file: MIGRAZIONI[i], sql };
  }
  throw new Error("nessuna migrazione trovata");
}

describe("create_order_atomic: azienda vera nel controllo commerciale", () => {
  it("il wrapper pubblico passa p_order_data->>'company_id' a commercial_rpc_restricted", () => {
    const { file, sql } = ultimaCon((s) =>
      /create or replace function public\.create_order_atomic\s*\(/i.test(s));
    const chiamata = sql.match(/commercial_rpc_restricted\(([\s\S]*?)\)\s*THEN/i)?.[1] ?? "";
    expect(chiamata, file).toMatch(/->>\s*'company_id'/);
    expect(chiamata, file).not.toMatch(/^\s*NULL::uuid/i);
  });

  it("il guardiano passa la stessa azienda a commercial_rpc_assert_legacy", () => {
    const { file, sql } = ultimaCon((s) =>
      /commercial_guard_rpc_%1\$s\s*\(\s*p_order_data jsonb/i.test(s));
    const chiamata = sql.match(/commercial_rpc_assert_legacy\(([\s\S]*?)\);/i)?.[1] ?? "";
    expect(chiamata, file).toMatch(/->>\s*'company_id'/);
    expect(chiamata, file).not.toMatch(/^\s*NULL::uuid/i);
  });
});

describe("commercial_rpc_restricted riconosce utenti e fatture", () => {
  // ensure_user_silvio_channel(p_user_id) e simili: senza questa sorgente l'utente non porta a
  // nessuna azienda e il service role (trigger, brief del mattino) viene rifiutato a tutti
  // appena UNA azienda della piattaforma configura le regole commerciali (03/12/2026).
  it("l'ultima migrazione che riscrive il controllo aggiunge public.profiles alle sorgenti", () => {
    // l'ultima che scrive l'elenco delle sorgenti (ddt_righe è l'ultima voce prima di questa)
    const { file, sql } = ultimaCon((s) => s.includes("FROM public.ddt_righe WHERE id=ANY(p_entities)"));
    expect(sql, file).toMatch(/public\.profiles WHERE id=ANY\(p_entities\)/);
    expect(sql, file).toMatch(/public\.invoices WHERE id=ANY\(p_entities\)/);
  });
});

describe("commercial_rpc_restricted: i lavori di piattaforma senza azienda", () => {
  // Senza utente e senza un'azienda riconoscibile, il ramo «basta una azienda configurata»
  // fermava ogni giorno salute aziende, brief di Silvio e rapporti admin (dal 03/12/2026).
  // Resta per l'anonimo; il sistema (service role) passa.
  it("la condizione senza utente esclude il sistema, solo se anche il JWT lo dice", () => {
    // 20291217160300: ruolo service_role con un JWT «authenticated» resta ristretto
    // (scripts/fixtures/rapporto-mattino-servizio.sql).
    const { file, sql } = ultimaCon((s) => /IF actor IS NULL AND (NOT \(?private\.commercial_system_writer\(\)[^)]*\)? AND )?EXISTS\(SELECT 1 FROM public\.companies c WHERE/.test(s));
    expect(sql, file).toContain("IF actor IS NULL AND NOT (private.commercial_system_writer() AND coalesce(auth.jwt()->>''role'',''service_role'')=''service_role'') AND EXISTS");
  });
});
