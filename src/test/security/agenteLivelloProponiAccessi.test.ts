/**
 * Percorso previsto: src/test/security/agenteLivelloProponiAccessi.test.ts
 * (la sessione principale lo sposta lì quando applica la migrazione
 * 20291212000000_mcp_livello_proponi.sql in supabase/migrations/).
 *
 * «Proponi»: gli strumenti di scrittura del server MCP non eseguono, finiscono in
 * private.agente_azioni_in_attesa per l'approvazione di un amministratore, ed eseguono UNA
 * sola volta quando approvati. Questo controllo tiene ferme, sull'ULTIMA definizione nelle
 * migrazioni, le proprietà che contano — non solo che il codice "ci sia", ma che nessuna
 * CREATE OR REPLACE successiva le rimetta in silenzio (lo stesso guasto descritto per
 * rigaAppenaCreata.test.ts):
 *
 *  - la tabella della coda resta chiusa (REVOKE ALL da anon/authenticated, nessun GRANT a
 *    authenticated): l'unico modo di leggerla o scriverla è una RPC verificata;
 *  - accoda/reclama/completa restano riservate al service_role (mai eseguibili da authenticated
 *    o anon: altrimenti un utente qualunque potrebbe reclamare/eseguire l'azione di un altro);
 *  - decidi/lista restano eseguibili da authenticated (mai da anon) e controllano
 *    l'amministratore dell'azienda della riga (o il super_admin per l'ambito piattaforma);
 *  - il reclamo e il completamento restano atomici (guardia su reclamata_il/completata_il
 *    nella stessa UPDATE, non in un SELECT seguito da un'UPDATE separata);
 *  - mcp_reserve_tool_call tratta 'proponi' come 'operativo' nel calcolo degli scope, altrimenti
 *    un tool di SOLA LETTURA su un connettore "proponi" fallirebbe con uno scope negato;
 *  - il vincolo di mcp_oauth_grants accetta 'proponi', altrimenti la pagina di consenso OAuth
 *    non può salvarlo.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CARTELLA = join(__dirname, "../../../supabase/migrations");
const MIGRAZIONI = readdirSync(CARTELLA)
  .filter((f) => /^\d{14}_.+\.sql$/.test(f))
  .sort();

/** Il corpo dell'ultima `CREATE OR REPLACE FUNCTION <schema>.<nome>`, fino al suo terminatore. */
function ultimaDefinizione(qualificato: string): { file: string; corpo: string } {
  const inizio = new RegExp(`create\\s+or\\s+replace\\s+function\\s+${qualificato.replace(".", "\\.")}\\s*\\(`, "i");
  for (const file of [...MIGRAZIONI].reverse()) {
    const testo = readFileSync(join(CARTELLA, file), "utf8");
    const trovato = inizio.exec(testo);
    if (!trovato) continue;
    const fine = Math.min(...["$function$;", "$$;", "$fn$;"].map((t) => {
      const i = testo.indexOf(t, trovato.index);
      return i === -1 ? Number.POSITIVE_INFINITY : i;
    }));
    return { file, corpo: testo.slice(trovato.index, Number.isFinite(fine) ? fine : undefined) };
  }
  throw new Error(`nessuna migrazione definisce ${qualificato}`);
}

/** L'ultima migrazione che nomina `testo`, col suo contenuto intero. */
function ultimoFileCon(testo: string): { file: string; sql: string } {
  for (const file of [...MIGRAZIONI].reverse()) {
    const sql = readFileSync(join(CARTELLA, file), "utf8");
    if (sql.includes(testo)) return { file, sql };
  }
  throw new Error(`nessuna migrazione nomina ${testo}`);
}

describe("livello proponi: la coda resta chiusa e a esecuzione singola", () => {
  it("mcp_oauth_grants accetta il livello 'proponi'", () => {
    const { sql } = ultimoFileCon("mcp_oauth_grants_livello_check");
    const definizione = sql.slice(sql.lastIndexOf("mcp_oauth_grants_livello_check"));
    expect(definizione).toMatch(/CHECK\s*\(\s*livello\s*=\s*ANY\s*\(\s*ARRAY\[[^\]]*'proponi'[^\]]*\]\s*\)\s*\)/i);
  });

  it("la tabella della coda non ha mai un GRANT per authenticated o anon", () => {
    // Non "l'ultima migrazione che NOMINA la tabella" (una migrazione più
    // recente può limitarsi a LEGGERLA dentro una funzione, come
    // agente_azioni_riepilogo_giornaliero — una semplice SELECT non tocca i
    // permessi): serve l'ultima che ne RIVENDICA i permessi con un REVOKE.
    const { sql } = ultimoFileCon("REVOKE ALL ON private.agente_azioni_in_attesa");
    expect(sql).toMatch(/REVOKE ALL ON private\.agente_azioni_in_attesa FROM PUBLIC,\s*anon,\s*authenticated/);
    expect(sql).not.toMatch(/GRANT[^;]*ON private\.agente_azioni_in_attesa[^;]*TO\s+(authenticated|anon|PUBLIC)/i);
  });

  it("agente_azione_coda, reclama e completa restano riservate al service_role", () => {
    for (const nome of ["agente_azione_coda", "agente_azione_reclama", "agente_azione_completa"]) {
      const { sql } = ultimoFileCon(`CREATE OR REPLACE FUNCTION public.${nome}(`);
      const blocco = sql.slice(sql.indexOf(`FUNCTION public.${nome}(`));
      const finoAlProssimoGrant = blocco.slice(0, blocco.indexOf(";", blocco.indexOf("GRANT EXECUTE")) + 1);
      expect(finoAlProssimoGrant).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${nome}\\([^)]*\\) FROM PUBLIC, anon, authenticated`));
      expect(finoAlProssimoGrant).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${nome}\\([^)]*\\) TO service_role`));
      expect(finoAlProssimoGrant).not.toMatch(/TO authenticated/);
    }
  });

  it("agente_azione_decidi e agente_azioni_lista restano eseguibili da authenticated, mai da anon", () => {
    for (const nome of ["agente_azione_decidi", "agente_azioni_lista"]) {
      const { sql } = ultimoFileCon(`CREATE OR REPLACE FUNCTION public.${nome}(`);
      const blocco = sql.slice(sql.indexOf(`FUNCTION public.${nome}(`));
      const finoAlProssimoGrant = blocco.slice(0, blocco.indexOf(";", blocco.indexOf("GRANT EXECUTE")) + 1);
      expect(finoAlProssimoGrant).toMatch(/REVOKE ALL ON FUNCTION[^;]*FROM PUBLIC, anon/);
      expect(finoAlProssimoGrant).toMatch(/GRANT EXECUTE ON FUNCTION[^;]*TO authenticated/);
    }
  });

  it("agente_azione_decidi controlla l'amministratore dell'azienda (o il super_admin per l'ambito piattaforma)", () => {
    const { corpo } = ultimaDefinizione("public.agente_azione_decidi");
    expect(corpo).toContain("mcp_e_admin_azienda");
    expect(corpo).toMatch(/has_role\(auth\.uid\(\),\s*'super_admin'/);
    expect(corpo).toMatch(/FOR UPDATE/);
  });

  it("il reclamo è atomico: la UPDATE stessa esclude una riga già reclamata", () => {
    const { corpo } = ultimaDefinizione("public.agente_azione_reclama");
    expect(corpo).toMatch(/UPDATE[^;]*SET reclamata_il\s*=\s*now\(\)[^;]*WHERE[^;]*reclamata_il IS NULL/is);
  });

  it("il completamento richiede una riga già reclamata e non ancora completata", () => {
    const { corpo } = ultimaDefinizione("public.agente_azione_completa");
    expect(corpo).toMatch(/WHERE[^;]*reclamata_il IS NOT NULL[^;]*completata_il IS NULL/is);
  });

  it("mcp_reserve_tool_call tratta 'proponi' come 'operativo' per il calcolo degli scope", () => {
    const { corpo } = ultimaDefinizione("public.mcp_reserve_tool_call");
    expect(corpo).toMatch(/v_level\s+in\s*\(\s*'operativo'\s*,\s*'proponi'\s*\)/i);
  });
});

/*
 * Controprova (eseguita a mano, non nel file): togliendo "'proponi'" dal terzo match sopra
 * — cioè lasciando `if v_level = 'operativo' then` come nella definizione precedente la
 * migrazione — l'ultimo test diventa rosso, perché l'ultima definizione nelle migrazioni non
 * conterrebbe più "in ('operativo', 'proponi')". Lo stesso vale rimuovendo un REVOKE/GRANT:
 * il test su quella funzione fallisce subito, non silenziosamente.
 */
