/**
 * Riepilogo giornaliero al titolare sulle azioni "proponi" (P1-E, sezione 9,
 * ultimo punto): migrazione 20290901710000_agente_azioni_riepilogo_giornaliero.sql
 * e il suo collegamento in silvio-morning-brief/index.ts. Tiene fermo il punto
 * critico — agente_azioni_riepilogo_giornaliero NON deve essere richiamabile
 * da un utente autenticato qualsiasi: è SECURITY DEFINER su una tabella senza
 * policy RLS, quindi un GRANT a `authenticated` lascerebbe passare il
 * company_id di un'ALTRA azienda.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const RADICE = join(__dirname, "../../..");
const MIGRAZIONE = readFileSync(
  join(RADICE, "supabase/migrations/20290901710000_agente_azioni_riepilogo_giornaliero.sql"),
  "utf8",
);
const BRIEF = readFileSync(join(RADICE, "supabase/functions/silvio-morning-brief/index.ts"), "utf8");

describe("riepilogo giornaliero delle azioni «proponi»: migrazione SQL", () => {
  it("agente_azioni_riepilogo_giornaliero è chiusa a PUBLIC/anon/authenticated, aperta solo a service_role", () => {
    expect(MIGRAZIONE).toMatch(
      /REVOKE ALL ON FUNCTION public\.agente_azioni_riepilogo_giornaliero\([^)]*\) FROM PUBLIC, anon, authenticated/,
    );
    expect(MIGRAZIONE).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.agente_azioni_riepilogo_giornaliero\([^)]*\) TO service_role/,
    );
  });

  it("non ritorna args/esito, solo tool_name/stato/creato_il nell'elenco delle azioni in attesa", () => {
    const corpo = MIGRAZIONE.slice(
      MIGRAZIONE.indexOf("CREATE OR REPLACE FUNCTION public.agente_azioni_riepilogo_giornaliero"),
    );
    expect(corpo).toContain("'tool_name', a.tool_name");
    expect(corpo).toContain("'stato', a.stato");
    expect(corpo).toContain("'creato_il', a.creato_il");
    expect(corpo).not.toMatch(/'args',\s*a\.args/);
    expect(corpo).not.toMatch(/'esito',\s*a\.esito/);
  });

  it("riguarda solo l'ambito azienda (p_company_id NULL non riassume la piattaforma)", () => {
    expect(MIGRAZIONE).toMatch(/a\.ambito = 'azienda'/);
  });
});

describe("riepilogo giornaliero delle azioni «proponi»: silvio-morning-brief/index.ts", () => {
  it("è chiamato solo quando d.piano.azioniPronte è vero, come prepareActionableProposals", () => {
    const blocco = BRIEF.slice(
      BRIEF.indexOf("const riepilogoAgente ="),
      BRIEF.indexOf("const riepilogoAgente =") + 200,
    );
    expect(blocco).toContain("d.piano.azioniPronte");
    expect(blocco).toContain("riepilogoAzioniAgente(supabase, d.company_id)");
  });

  it("la funzione helper chiama la RPC, non una select diretta sulla tabella private", () => {
    const corpo = BRIEF.slice(
      BRIEF.indexOf("async function riepilogoAzioniAgente"),
      BRIEF.indexOf("async function riepilogoAzioniAgente") + 900,
    );
    expect(corpo).toContain('supabase.rpc("agente_azioni_riepilogo_giornaliero"');
    expect(corpo).not.toMatch(/\.from\(["']agente_azioni_in_attesa["']\)/);
  });
});
