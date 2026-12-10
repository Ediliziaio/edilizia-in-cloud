/**
 * Scadenzario rotto per tutte le aziende: private.scadenze_saldi_policy_contract() rifiutava
 * con «EIC_SCADENZE_FINITE_POLICY source» perché la sua impronta attesa per
 * public.documenti_fiscali_elenco_con_importate era rimasta a 34 colonne / hash
 * 93b82477c90c57a59a343a1daf9537c4, mentre la vista era passata a 35 colonne (colonna
 * `incasso_esterno_da_verificare`, calcolata, nessun dato nuovo) con un nuovo hash.
 *
 * Questo controllo tiene ferma la correzione sull'ULTIMA definizione nelle migrazioni, come
 * `rigaAppenaCreata.test.ts`: una CREATE OR REPLACE successiva che riportasse l'impronta
 * vecchia rimetterebbe il difetto senza che nessuno se ne accorga.
 *
 * NON deve restringere nessun altro controllo della funzione: il conteggio delle policy RLS
 * (<>8), le 8 definizioni esatte, l'impronta di scadenze_incassi_canonici (36 colonne,
 * invariata) e i due flag booleani sulle sue colonne 35/36.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CARTELLA = join(__dirname, "../../../supabase/migrations");
const MIGRAZIONI = readdirSync(CARTELLA)
  .filter((f) => /^\d{14}_.+\.sql$/.test(f))
  .sort();

function ultimaDefinizione(qualificato: string): { file: string; corpo: string } {
  const inizio = new RegExp(`create\\s+or\\s+replace\\s+function\\s+${qualificato.replace(".", "\\.")}\\s*\\(`, "i");
  for (const file of [...MIGRAZIONI].reverse()) {
    const testo = readFileSync(join(CARTELLA, file), "utf8");
    const trovato = inizio.exec(testo);
    if (!trovato) continue;
    const fine = Math.min(...["$body$;", "$function$;"].map((t) => {
      const i = testo.indexOf(t, trovato.index);
      return i === -1 ? Number.POSITIVE_INFINITY : i;
    }));
    return { file, corpo: testo.slice(trovato.index, Number.isFinite(fine) ? fine : undefined) };
  }
  throw new Error(`nessuna migrazione definisce ${qualificato}`);
}

describe("lo Scadenzario non si rompe più per l'impronta di documenti_fiscali_elenco_con_importate", () => {
  it("private.scadenze_saldi_policy_contract() accetta l'impronta attuale della vista (35 colonne)", () => {
    const { corpo, file } = ultimaDefinizione("private.scadenze_saldi_policy_contract");
    const piatto = corpo.replace(/\s+/g, " ");

    // La correzione: nuovo hash + 35 colonne per documenti_fiscali_elenco_con_importate.
    expect(piatto, `${file}: impronta vecchia (34 colonne) ancora presente`).not.toContain(
      "'public.documenti_fiscali_elenco_con_importate','93b82477c90c57a59a343a1daf9537c4',34",
    );
    expect(piatto, `${file}: manca l'impronta nuova (35 colonne)`).toContain(
      "'public.documenti_fiscali_elenco_con_importate','1b4b3b7502b69edbc7ade3aa1b56c93e',35",
    );

    // Tutto il resto della blindatura resta intatto.
    expect(piatto).toContain("<>8 then raise exception 'EIC_SCADENZE_FINITE_POLICY count'");
    expect(piatto).toContain("'public.scadenze_incassi_canonici','ab52e7d1096d186e15fca1ca8514a7ed',36");
    expect(piatto).toContain("piano_nc_da_verificare");
    expect(piatto).toContain("credit_note_applied");
    expect(piatto).toContain("security_invoker=true");
  });
});
