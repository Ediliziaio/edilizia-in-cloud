/**
 * Le pagine pubbliche col token non devono tornare dietro il controllo commerciale.
 *
 * Dal 02/12/2026 (20290801124900_commercial_privileged_rpc_boundary, che ha avvolto in blocco
 * le funzioni SECURITY DEFINER) il visitatore anonimo riceveva 42501 da firma del SAL e
 * verifica del POS: nessun committente poteva aprire il link, e nessun errore lo diceva
 * all'impresa. Riaperte con 20290822230000; nel database il guardiano
 * `v_funzioni_pubbliche_dietro_controllo_commerciale` deve restare vuoto.
 *
 * Questo controllo tiene ferma la correzione sull'ULTIMA definizione nelle migrazioni: se
 * qualcuno rilancia l'avvolgimento in blocco, il wrapper torna a passare da
 * `commercial_rpc_assert_legacy` e il difetto ricompare in silenzio.
 *
 * Stesso discorso per «Ritira link» di rendiconti e subappalti (20290822230300): la variante
 * per gli utenti con restrizioni scriveva su `signature_requests`, dove `authenticated` non ha
 * UPDATE, e falliva per tutti; ora, fatti i controlli, passa al corpo originale.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CARTELLA = join(__dirname, "../../../supabase/migrations");
const MIGRAZIONI = readdirSync(CARTELLA)
  .filter((f) => /^\d{14}_.+\.sql$/.test(f))
  .sort();

/** Il testo dell'ultima `CREATE OR REPLACE FUNCTION <qualificato>(`, fino alla definizione successiva. */
function ultimaDefinizione(qualificato: string): { file: string; corpo: string } {
  const inizio = new RegExp(`create\\s+or\\s+replace\\s+function\\s+${qualificato.replace(".", "\\.")}\\s*\\(`, "gi");
  for (const file of [...MIGRAZIONI].reverse()) {
    const testo = readFileSync(join(CARTELLA, file), "utf8");
    const trovati = [...testo.matchAll(inizio)];
    if (trovati.length === 0) continue;
    const da = trovati[trovati.length - 1].index ?? 0;
    const dopo = testo.slice(da + 10).search(/create\s+or\s+replace\s+(function|view)/i);
    return { file, corpo: testo.slice(da, dopo === -1 ? undefined : da + 10 + dopo) };
  }
  throw new Error(`nessuna migrazione definisce ${qualificato}`);
}

const PAGINE_COL_TOKEN = [
  ["sal_view_by_token", "public.commercial_guard_rpc_557380", "private.commercial_raw_rpc_557380"],
  ["sal_sign_with_token", "public.commercial_guard_rpc_557381", "private.commercial_raw_rpc_557381"],
  ["pos_verifica_pubblica", "public.commercial_guard_rpc_1040228", "private.commercial_raw_rpc_1040228"],
  ["slot_occupati_pubblici", "public.commercial_guard_rpc_603416", "private.commercial_raw_rpc_603416"],
] as const;

describe("pagine pubbliche col token: niente controllo commerciale per l'anonimo", () => {
  it.each(PAGINE_COL_TOKEN)("%s va dritta al corpo originale", (_nome, wrapper, corpoOriginale) => {
    const { corpo, file } = ultimaDefinizione(wrapper);
    expect(corpo, `${file}: ${wrapper} è tornata dietro il controllo commerciale`).not.toContain(
      "commercial_rpc_assert_legacy",
    );
    expect(corpo, `${file}: ${wrapper} non chiama più ${corpoOriginale}`).toContain(`${corpoOriginale}(`);
  });

  it("il guardiano nel database esiste ancora", () => {
    const tutte = MIGRAZIONI.map((f) => readFileSync(join(CARTELLA, f), "utf8")).join("\n");
    expect(tutte).toMatch(/create\s+or\s+replace\s+view\s+public\.v_funzioni_pubbliche_dietro_controllo_commerciale/i);
    expect(tutte).not.toMatch(/drop\s+view\s+(if\s+exists\s+)?public\.v_funzioni_pubbliche_dietro_controllo_commerciale/i);
  });
});

describe("«Ritira link» di rendiconti e subappalti", () => {
  it.each([
    ["appalto_sal_firma_annulla", "private.commercial_rls_rpc_1152326", "private.commercial_raw_rpc_1152326"],
    ["subappalto_firma_annulla", "private.commercial_rls_rpc_1050632", "private.commercial_raw_rpc_1050632"],
  ])("%s passa al corpo originale dopo i controlli", (_nome, variante, corpoOriginale) => {
    const { corpo, file } = ultimaDefinizione(variante);
    expect(corpo, `${file}: ${variante} non passa più da ${corpoOriginale}`).toContain(`${corpoOriginale}(`);
    // la variante non deve scrivere da sé dove authenticated non ha UPDATE
    expect(corpo, `${file}: ${variante} scrive di nuovo su signature_requests`).not.toMatch(
      /update\s+public\.signature_requests/i,
    );
  });
});
