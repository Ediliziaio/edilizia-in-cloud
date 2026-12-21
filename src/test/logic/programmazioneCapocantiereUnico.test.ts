/**
 * «Pubblica» della programmazione non deve tornare a fermarsi su uq_order_capocantiere.
 *
 * Innovasol, 21/12/2026: il capo del giorno su CLIMASERVICE era diverso dal capocantiere che la
 * commessa aveva dalla programmazione del 09/12. La pubblicazione scriveva in
 * order_campo_assignments un secondo capocantiere, il vincolo «uno per commessa» lo rifiutava
 * (23505, «Esiste già un elemento con questi dati») e la giornata non partiva.
 *
 * La correzione (20291226100000) vive nel corpo di private.commercial_raw_rpc_1425899, che le
 * migrazioni non riscrivono per intero: questo controllo guarda che nessuna migrazione
 * successiva rimetta il blocco degli accessi vecchio.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CARTELLA = join(__dirname, "../../../supabase/migrations");
const FILE_CORREZIONE = "20291226100000_programmazione_pubblica_capocantiere_unico.sql";

describe("programmazione_pubblica: un solo capocantiere per commessa", () => {
  const correzione = readFileSync(join(CARTELLA, FILE_CORREZIONE), "utf8");

  it("il capocantiere messo dalla programmazione lascia il posto al capo del giorno", () => {
    expect(correzione).toContain("set is_capocantiere = false");
    expect(correzione).toMatch(/a\.is_capocantiere and a\.da_programmazione and a\.user_id <> c\.user_id/);
  });

  it("il capo del giorno non diventa un secondo capocantiere se ce n'è già uno messo a mano", () => {
    expect(correzione).toMatch(/not exists \(select 1 from public\.order_campo_assignments x\s+where x\.order_id = i\.order_id and x\.is_capocantiere and x\.user_id <> h\.user_id\)/);
  });

  it("chi era già sulla commessa viene promosso, non lasciato operaio", () => {
    expect(correzione).toContain("is_capocantiere = coalesce(order_campo_assignments.is_capocantiere, false) or excluded.is_capocantiere");
  });

  it("ripubblicare una giornata passata non toglie il capocantiere messo da una più recente", () => {
    const dopo = readFileSync(join(CARTELLA, "20291226140000_programmazione_capocantiere_non_torna_indietro.sql"), "utf8");
    expect(dopo).toContain("and coalesce(a.data_fine_prevista, p_giorno) <= p_giorno -- capocantiere_non_torna_indietro");
  });

  it("nessuna migrazione successiva riscrive il corpo della pubblicazione", () => {
    const successive = readdirSync(CARTELLA)
      .filter((f) => /^\d{14}_.+\.sql$/.test(f) && f > FILE_CORREZIONE)
      .filter((f) => /commercial_raw_rpc_1425899|function\s+public\.programmazione_pubblica\s*\(/i.test(readFileSync(join(CARTELLA, f), "utf8")));
    for (const f of successive) {
      expect(readFileSync(join(CARTELLA, f), "utf8"), `${f} riscrive la pubblicazione: deve tenere capocantiere_segue_il_capo`).toContain("capocantiere_segue_il_capo");
    }
  });
});
