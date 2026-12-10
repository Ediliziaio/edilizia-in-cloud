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

/**
 * I wrapper si chiamano col numero interno (oid) della funzione pubblica, che cambia da un database
 * all'altro: le migrazioni li cercano dal nome (`to_regprocedure('public.<nome>(…)')`) e scrivono la
 * definizione con `%1$s` al posto del numero. Qui si prende il pezzo dell'ULTIMA migrazione che lo fa
 * per quella funzione, fino alla funzione successiva cercata allo stesso modo.
 */
function ultimaDefinizione(nome: string): { file: string; corpo: string } {
  const inizio = new RegExp(`to_regprocedure\\('public\\.${nome}\\(`, "gi");
  for (const file of [...MIGRAZIONI].reverse()) {
    const testo = readFileSync(join(CARTELLA, file), "utf8");
    const trovati = [...testo.matchAll(inizio)];
    if (trovati.length === 0) continue;
    const da = trovati[trovati.length - 1].index ?? 0;
    const dopo = testo.slice(da + 10).search(/to_regprocedure\('public\.|\$migr\$;/i);
    const corpo = testo.slice(da, dopo === -1 ? undefined : da + 10 + dopo);
    // Una migrazione che cerca la funzione solo per cambiare il CORPO originale (commercial_raw_rpc_*,
    // come 20290829100000 per la pagina di firma) non riscrive il wrapper: la definizione del wrapper
    // resta quella della migrazione precedente.
    if (!/create\s+or\s+replace\s+function\s+(?:public|private)\.commercial_(?:guard|rls)_rpc_%1\$s\(/i.test(corpo)) continue;
    return { file, corpo };
  }
  throw new Error(`nessuna migrazione cerca public.${nome}`);
}

/** Nessuna migrazione deve scrivere a mano il numero di produzione: in una ricostruzione da zero non esiste. */
const NUMERI_DI_PRODUZIONE = ["557380", "557381", "1040228", "603416", "1152326", "1050632"];

const PAGINE_COL_TOKEN = ["sal_view_by_token", "sal_sign_with_token", "pos_verifica_pubblica", "slot_occupati_pubblici"];

describe("pagine pubbliche col token: niente controllo commerciale per l'anonimo", () => {
  it.each(PAGINE_COL_TOKEN)("%s va dritta al corpo originale", (nome) => {
    const { corpo, file } = ultimaDefinizione(nome);
    expect(corpo, `${file}: ${nome} non riscrive più il suo wrapper`).toMatch(/create\s+or\s+replace\s+function\s+public\.commercial_guard_rpc_%1\$s\(/i);
    expect(corpo, `${file}: ${nome} è tornata dietro il controllo commerciale`).not.toContain("commercial_rpc_assert_legacy");
    expect(corpo, `${file}: ${nome} non chiama più il corpo originale`).toContain("private.commercial_raw_rpc_%1$s(");
  });

  it("nessuna migrazione dell'08/12 scrive a mano i numeri interni di produzione", () => {
    for (const file of MIGRAZIONI.filter((f) => f >= "20290822230000")) {
      const testo = readFileSync(join(CARTELLA, file), "utf8").replace(/^\s*--.*$/gm, "");
      for (const n of NUMERI_DI_PRODUZIONE) {
        expect(testo, `${file} usa il numero ${n}, che esiste solo in produzione`).not.toMatch(new RegExp(`_rpc_${n}\\b`));
      }
    }
  });

  it("il guardiano nel database esiste ancora", () => {
    const tutte = MIGRAZIONI.map((f) => readFileSync(join(CARTELLA, f), "utf8")).join("\n");
    expect(tutte).toMatch(/create\s+or\s+replace\s+view\s+public\.v_funzioni_pubbliche_dietro_controllo_commerciale/i);
    expect(tutte).not.toMatch(/drop\s+view\s+(if\s+exists\s+)?public\.v_funzioni_pubbliche_dietro_controllo_commerciale/i);
  });
});

describe("«Ritira link» di rendiconti e subappalti", () => {
  it.each(["appalto_sal_firma_annulla", "subappalto_firma_annulla"])("%s passa al corpo originale dopo i controlli", (nome) => {
    const { corpo, file } = ultimaDefinizione(nome);
    const variante = "private.commercial_rls_rpc_%1$s";
    expect(corpo, `${file}: ${nome} non riscrive più la sua variante`).toMatch(/create\s+or\s+replace\s+function\s+private\.commercial_rls_rpc_%1\$s\(/i);
    expect(corpo, `${file}: ${variante} non passa più dal corpo originale`).toContain("private.commercial_raw_rpc_%1$s(");
    // la variante non deve scrivere da sé dove authenticated non ha UPDATE
    expect(corpo, `${file}: ${variante} scrive di nuovo su signature_requests`).not.toMatch(
      /update\s+public\.signature_requests/i,
    );
  });
});
