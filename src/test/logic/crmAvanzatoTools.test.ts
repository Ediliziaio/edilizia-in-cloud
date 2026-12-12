// P1-C del masterprompt MP-MCP — "CRM avanzato".
//
// crmAvanzatoTools.ts importa dal CDN (esm.sh) e da Deno: non è importabile
// direttamente da vitest (stesso motivo di automazioniTools.test.ts). statoDaFase
// è pura e senza dipendenze: la si estrae per brace-matching e si esegue isolata.
//
// Le altre guardie con regola (motivo_categoria obbligatorio su una fase persa,
// max 25 contatti, dry_run obbligatorio sopra 1 contatto, "solo staff" per il
// responsabile) si controllano sul testo del file, come già per automazioniTools:
// non è una prova di comportamento, ma tiene fermo il guardia contro una
// modifica che tolga la regola per sbaglio.

import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { createRequire } from "node:module";

const ts = createRequire(import.meta.url)("typescript");

const FILE = path.resolve(__dirname, "../../../supabase/functions/platform-mcp/crmAvanzatoTools.ts");
const testo = fs.readFileSync(FILE, "utf8");

function estraiFunzione(nome: string): string {
  const inizio = testo.indexOf(`function ${nome}(`);
  if (inizio === -1) throw new Error(`${nome} non trovata in crmAvanzatoTools.ts`);
  let i = testo.indexOf("(", inizio);
  let tonde = 0;
  for (; i < testo.length; i++) {
    if (testo[i] === "(") tonde++;
    else if (testo[i] === ")") { tonde--; if (tonde === 0) { i++; break; } }
  }
  i = testo.indexOf("{", i);
  let profondita = 0;
  const fine = (() => {
    for (; i < testo.length; i++) {
      if (testo[i] === "{") profondita++;
      else if (testo[i] === "}") { profondita--; if (profondita === 0) return i + 1; }
    }
    throw new Error(`Parentesi di ${nome} non bilanciate`);
  })();
  return testo.slice(inizio, fine).replace(/^export\s+/, "");
}

describe("statoDaFase (sposta_opportunita: auto_status della fase, o il nome)", () => {
  const corpo = ts.transpileModule(estraiFunzione("statoDaFase"), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const statoDaFase = runInNewContext(`(function(){ ${corpo}\n return statoDaFase; })()`, {});

  it("usa auto_status esplicito quando c'è", () => {
    expect(statoDaFase({ name: "Qualifica", auto_status: "won" }, "open")).toBe("won");
  });

  it("riconosce 'persa' dal nome quando auto_status manca", () => {
    expect(statoDaFase({ name: "Chiusa persa", auto_status: null }, "open")).toBe("lost");
  });

  it("riconosce 'vinta' dal nome, accenti compresi", () => {
    expect(statoDaFase({ name: "Vinta!", auto_status: null }, "open")).toBe("won");
  });

  it("torna al fallback per una fase intermedia qualsiasi", () => {
    expect(statoDaFase({ name: "Trattativa", auto_status: null }, "open")).toBe("open");
  });

  it("gestisce una fase assente senza esplodere", () => {
    expect(statoDaFase(null, "open")).toBe("open");
  });
});

describe("Guardie testuali di crmAvanzatoTools.ts", () => {
  it("sposta_opportunita richiede motivo_categoria quando la fase è persa/abbandonata", () => {
    expect(testo).toMatch(/nuovoStato === "lost" \|\| nuovoStato === "abandoned"/);
    expect(testo).toMatch(/motivo_categoria obbligatorio: questa fase chiude l'opportunità come persa/);
  });

  it("segna_persa richiede motivo_categoria tra i parametri obbligatori", () => {
    const blocco = testo.slice(testo.indexOf('name: "segna_persa"'), testo.indexOf('name: "assegna_responsabile"'));
    expect(blocco).toMatch(/required:\s*\["id",\s*"motivo_categoria"\]/);
  });

  it("assegna_responsabile valida il responsabile come personale dell'azienda", () => {
    expect(testo).toMatch(/verificaStaffDellAzienda\(admin, company\.id, responsabile\)/);
  });

  it("gestisci_lista_contatti limita a 25 contatti per chiamata", () => {
    expect(testo).toMatch(/contatti\.length > 25/);
  });

  it("gestisci_lista_contatti richiede dry_run sopra 1 contatto", () => {
    expect(testo).toMatch(/contatti\.length > 1 && dryRun !== true && dryRun !== false/);
  });

  it("sposta_opportunita non scrive in un'altra pipeline", () => {
    expect(testo).toMatch(/fase\.pipeline_id !== opp\.pipeline_id/);
  });

  it("cronologia_contatto passa dal token dell'utente per le email (come enroll_entities_in_flow in P1-B)", () => {
    const blocco = testo.slice(testo.indexOf('name: "cronologia_contatto"'), testo.indexOf('name: "candidati_duplicati"'));
    expect(blocco).toMatch(/clienteUtenteCRM\(ctx\)/);
    expect(blocco).toMatch(/scheda_email_inviate/);
  });

  it("candidati_duplicati è solo lettura: nessun .update(/.insert(/.delete( nel suo handler", () => {
    const blocco = testo.slice(testo.indexOf('name: "candidati_duplicati"'), testo.indexOf('name: "gestisci_tag_contatto"'));
    expect(blocco).not.toMatch(/\.(update|insert|delete)\(/);
  });
});
