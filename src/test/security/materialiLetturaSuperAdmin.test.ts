// Dall'area admin le ricette dei materiali si leggono, ma non si scrivono (09/12/2026).
//
// La regola vecchia pretendeva l'appartenenza vera all'azienda, e il super admin dentro
// un'azienda ne leggeva ZERO righe senza nessun errore: elenchi vuoti, conteggi falsi, e
// il pulsante «Proponi con l'AI» che invitava a una chiamata a pagamento il cui esito non
// sarebbe mai comparso. Una CREATE OR REPLACE successiva che riporti il corpo vecchio
// rimetterebbe il difetto in silenzio: questa prova tiene ferma l'ultima definizione.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CARTELLA = join(process.cwd(), "supabase/migrations");
const MIGRAZIONI = readdirSync(CARTELLA).filter((f) => f.endsWith(".sql")).sort();

function ultimoFileCon(cercato: RegExp): string {
  for (const file of [...MIGRAZIONI].reverse()) {
    const testo = readFileSync(join(CARTELLA, file), "utf8");
    if (cercato.test(testo)) return testo;
  }
  throw new Error(`Nessuna migrazione nomina ${cercato}`);
}

/** Le sette tabelle dei materiali dal computo che avevano la stessa cecità. */
const TABELLE = [
  "scomposizioni_voce",
  "scomposizioni_voce_componenti",
  "planimetrie_conteggi",
  "materiali_generazioni",
  "materiali_fasi_validazione",
  "dwg_mappa_blocchi",
  "materiali_variazioni",
];

describe("lettura dei materiali dall'area admin", () => {
  const sql = ultimoFileCon(/create (or replace )?function public\.materiali_puo_leggere_azienda/);

  it("il super admin dentro l'azienda legge, oltre a chi è dell'azienda", () => {
    expect(sql).toMatch(/materiali_utente_in_azienda\(_company\)/);
    expect(sql).toMatch(/e_super_admin_dentro\(_company\)/);
  });

  it("vale per l'azienda in cui è dentro adesso, non per tutte: non usa has_role da sé", () => {
    // e_super_admin_dentro lega il permesso a get_effective_company_id(): se la migrazione
    // cominciasse a chiedere solo il ruolo, aprirebbe ogni azienda insieme.
    expect(sql).not.toMatch(/has_role\s*\(/);
  });

  it("la funzione non è aperta ad anon", () => {
    expect(sql).toMatch(/revoke all on function public\.materiali_puo_leggere_azienda\(uuid\) from public, anon/);
  });

  it("tutte e sette le tabelle leggono dalla nuova regola", () => {
    for (const t of TABELLE) {
      expect(sql, `manca la regola di SELECT di ${t}`)
        .toMatch(new RegExp(`create policy \\w+ on public\\.${t} for select`));
      expect(sql, `${t} non passa da materiali_puo_leggere_azienda`)
        .toMatch(new RegExp(`materiali_puo_leggere_azienda\\(${t}\\.company_id\\)`));
    }
  });

  it("si apre la lettura, non la scrittura", () => {
    expect(sql).not.toMatch(/for (insert|update|delete)/i);
  });

  it("le variazioni restano legate alla commessa che si può vedere", () => {
    expect(sql).toMatch(/puo_vedere_commessa\(materiali_variazioni\.order_id\)/);
  });

  it("la regola si valuta una volta per query, non una per riga", () => {
    const usando = sql.match(/using \(\(select public\.materiali_puo_leggere_azienda/g) ?? [];
    expect(usando.length).toBe(TABELLE.length);
  });
});
