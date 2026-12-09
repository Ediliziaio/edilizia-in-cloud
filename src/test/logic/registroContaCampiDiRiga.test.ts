/**
 * Guardia della correzione del 08/12/2026: il contatore del registro deve guardare anche i campi
 * sulla riga di materiale.
 *
 * `campi_personalizzati_uso()` (lotto 5) contava i documenti leggendo solo `campi_extra`. Il lotto 4
 * ha aggiunto il terzo livello, i cui valori stanno in `materiali_usati[].campi`: uniti i due lotti,
 * il registro scriveva «0 documenti» accanto a un campo che l'azienda stava usando davvero.
 *
 * Come la guardia di `rigaAppenaCreata.test.ts`: il difetto tornerebbe in silenzio con una
 * `create or replace` successiva che riporta il corpo vecchio, e nessun test di unità lo vedrebbe,
 * perché il corpo di una funzione SQL non viene controllato alla creazione. Qui si guarda
 * l'ULTIMA definizione nelle migrazioni, che è quella che vale.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const CARTELLA = join(process.cwd(), "supabase", "migrations");
const FUNZIONE = "function public.campi_personalizzati_uso()";

function ultimaDefinizione(): { file: string; corpo: string } {
  const files = readdirSync(CARTELLA).filter((f) => f.endsWith(".sql")).sort();
  let trovato: { file: string; corpo: string } | null = null;
  for (const f of files) {
    const testo = readFileSync(join(CARTELLA, f), "utf8");
    const i = testo.indexOf(`create or replace ${FUNZIONE}`);
    if (i === -1) continue;
    const fine = testo.indexOf("$$;", i);
    trovato = { file: f, corpo: testo.slice(i, fine === -1 ? undefined : fine) };
  }
  if (!trovato) throw new Error("Nessuna definizione di campi_personalizzati_uso nelle migrazioni");
  return trovato;
}

describe("il registro conta anche i campi sulla riga di materiale", () => {
  it("l'ultima definizione legge `materiali_usati`, non solo `campi_extra`", () => {
    const { corpo } = ultimaDefinizione();
    expect(corpo).toContain("campi_extra");
    expect(corpo).toContain("materiali_usati");
    expect(corpo).toContain("m->'campi'");
  });

  it("conta un documento per rapportino, non uno per materiale", () => {
    // Un rapportino con lo stesso campo su più materiali deve valere UNO: senza `distinct`
    // il terzo ramo moltiplicherebbe il conteggio per il numero di materiali.
    const { corpo } = ultimaDefinizione();
    expect(corpo).toContain("count(distinct d.id)");
  });
});
