/**
 * Costi da pagare delle commesse: un blocco si legge tutto insieme (25/12/2026).
 *
 * Una commessa per volta erano da 14 a 24 ms l'una, e la pagina ne chiede cento a blocco. La lettura a blocchi
 * (`private.commesse_uscite_insieme`) ripete la formula del quadro di una commessa sola
 * (`private.office_quadro_uscite_raw`): che le due diano le stesse voci lo prova sul database vero
 * `scripts/fixtures/commesse-costi-insieme.sql`, nella ricostruzione completa della CI. Qui si tiene fermo ciò che
 * quella prova non vede: che nessuno cambi una formula sola, o riporti il giro una commessa per volta.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const CARTELLA = "supabase/migrations";
const FILE = "20300130101730_costi_da_pagare_tutte_insieme.sql";
const leggi = (percorso: string) => readFileSync(percorso, "utf8");
const sql = leggi(`${CARTELLA}/${FILE}`);
const dopo = readdirSync(CARTELLA).filter((f) => f.endsWith(".sql") && f > FILE).sort();
const corpo = (nome: string) => {
  const inizio = sql.indexOf(`create or replace function ${nome}(`);
  expect(inizio, nome).toBeGreaterThan(-1);
  const testo = sql.slice(inizio);
  return testo.slice(0, testo.indexOf("$f$;"));
};
const definisce = (testo: string, nome: string) => new RegExp(`function\\s+${nome.replace(".", "\\.")}\\b`, "i").test(testo);

describe("costi da pagare letti a blocchi", () => {
  it("chi cambia il quadro di una commessa cambia anche la lettura a blocchi", () => {
    for (const f of dopo) {
      const testo = leggi(`${CARTELLA}/${f}`);
      if (testo.includes("office_quadro_uscite_raw") || definisce(testo, "private.commessa_uscite_legacy") || definisce(testo, "private.commessa_uscite_rls")) {
        expect(testo, `${f}: aggiornare anche private.commesse_uscite_insieme`).toContain("commesse_uscite_insieme");
      }
    }
  });

  it("nessuna migrazione successiva riporta il giro una commessa per volta", () => {
    for (const f of dopo) {
      const testo = leggi(`${CARTELLA}/${f}`);
      if (definisce(testo, "public.commesse_costi_da_pagare")) expect(testo, f).toContain("commesse_uscite_insieme");
    }
    expect(corpo("public.commesse_costi_da_pagare")).not.toMatch(/\bloop\b/);
  });

  it("ogni commessa passa dalla domanda di sempre, e una sola vietata ferma il blocco", () => {
    expect(corpo("private.commesse_costi_metadati")).toContain("private.commessa_costi_lettura_ammessa(o.company_id,o.id)");
    expect(corpo("private.commesse_uscite_insieme")).toContain("private.commesse_costi_metadati(p_company, p_ids)");
    expect(corpo("public.commesse_costi_da_pagare")).toContain("if lette<>cardinality(ids) then raise exception 'Commessa non disponibile'");
  });

  it("il ramo con i criteri commerciali legge coi permessi di chi chiama", () => {
    expect(corpo("private.commesse_uscite_insieme")).not.toMatch(/security definer/i);
    expect(corpo("private.commesse_uscite_insieme_protette")).toContain("private.commercial_rpc_assert_legacy(p_company,p_ids)");
  });

  it("non nomina la tabella delle commesse: bloccherebbe l'accesso commerciale di tutte le aziende", () => {
    // private.commessa_importi_lettori_scoperti segnala una funzione non definer che nomina `orders` e una colonna di importi.
    expect(corpo("private.commesse_uscite_insieme")).not.toMatch(/\borders\b/i);
  });

  it("le funzioni nuove sono chiuse a chi non è collegato, e c'è il ritorno", () => {
    for (const [, nome] of sql.matchAll(/^create or replace function ((?:private|public)\.\w+)\(/gm)) {
      expect(sql, nome).toMatch(new RegExp(`revoke all on function ${nome.replace(".", "\\.")}\\([^;]*from public,anon`));
    }
    expect(existsSync(`supabase/rollback/${FILE}`)).toBe(true);
  });

  it("il confronto sul database vero gira nella ricostruzione completa", () => {
    expect(leggi("scripts/test-migration-history.py")).toContain("'commesse-costi-insieme.sql'");
  });
});
