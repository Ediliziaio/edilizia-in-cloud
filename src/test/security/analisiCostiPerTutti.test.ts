import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { documentoDefinitivoComputo } from "@/lib/computo/documentoComputo";
import { bozzaVuota, voceVuota } from "@/lib/computo/editorNativo";

const RADICE = path.resolve(__dirname, "../../..");
const MIGRAZIONI = path.join(RADICE, "supabase/migrations");
const file = readdirSync(MIGRAZIONI).filter((f) => f.endsWith(".sql")).sort();
const testo = (f: string) => readFileSync(path.join(MIGRAZIONI, f), "utf8");
const senzaCommenti = (s: string) => s.replace(/--.*$/gm, "").replace(/\s+/g, " ").trim();

/** L'ultima volta che la funzione è stata scritta: è quella che vale. */
function ultimaDefinizione(nome: string): string {
  const inizio = new RegExp(`create or replace function\\s+(?:public\\.)?${nome}\\s*\\(`, "i");
  for (const f of [...file].reverse()) {
    const sql = testo(f);
    const da = sql.search(inizio);
    if (da >= 0) return sql.slice(da, da + 2500);
  }
  return "";
}

describe("Analisi costi attiva per tutte le aziende", () => {
  it("accende solo l'interruttore: nessun preventivo e nessun permesso toccati", () => {
    expect(senzaCommenti(testo("20300131093000_analisi_costi_per_tutte_le_aziende.sql")))
      .toBe("update public.platform_feature_flags set default_value = true where key = 'preventivi_analisi_costi' and default_value is distinct from true;");
  });

  it("leggere e scrivere i costi chiede ancora «vede i costi» e «vede i margini»", () => {
    for (const nome of ["puo_leggere_analisi_preventivo", "preventivo_costi_modificabili"]) {
      const corpo = ultimaDefinizione(nome);
      expect(corpo, nome).toMatch(/can_view_costs|puo_leggere_analisi_preventivo\(/);
      expect(corpo, nome).toMatch(/can_view_margins|puo_leggere_analisi_preventivo\(/);
    }
  });

  it("nessuna funzione del server legge la tabella dei costi: non può finire in un link, in un'email o in un PDF del cliente", () => {
    const cartella = path.join(RADICE, "supabase/functions");
    const colpevoli = (readdirSync(cartella, { recursive: true }) as string[])
      .filter((f) => /\.(ts|mjs)$/.test(f) && readFileSync(path.join(cartella, f), "utf8").includes("preventivo_analisi_costi"));
    expect(colpevoli).toEqual([]);
  });

  it("il documento del cliente è identico con e senza costi scritti", () => {
    const voce = { ...voceVuota(), id: "11111111-1111-4111-8111-111111111111", descrizione: "Massetto", unita: "mq", quantita: "10", prezzo: "35" };
    const documento = (costo: string) => JSON.stringify(documentoDefinitivoComputo(
      { ...bozzaVuota(), titolo: "Proposta", data: "2026-12-28", voci: [{ ...voce, costo }] }, {} as Parameters<typeof documentoDefinitivoComputo>[1]));
    expect(documento("9876.54")).toBe(documento(""));
    expect(documento("9876.54")).not.toContain("9876");
  });
});
