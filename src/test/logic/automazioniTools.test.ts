// P1-B del masterprompt MP-MCP — "Automazioni".
//
// automazioniTools.ts importa dal CDN (esm.sh) e da Deno: non è importabile
// direttamente da vitest. haCicli() è una funzione pura (nessuna dipendenza
// esterna): la si estrae dal file per brace-matching e si esegue isolata —
// stesso principio di mcpConnectorSafety.test.ts (transpila ed esegue), ma
// più piccolo perché qui basta una funzione, non l'intero modulo.
//
// Le altre due regole con guardia che contano (soglia dry_run per
// iscrivi_contatto, "solo bozze" per modifica_automazione) si controllano sul
// testo del file, come slaChatAssistenzaPiattaforma.test.ts fa per la
// migrazione: non è una prova di comportamento, ma tiene fermo il guardia
// contro una modifica che la tolga per sbaglio.

import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { createRequire } from "node:module";

const ts = createRequire(import.meta.url)("typescript");

const FILE = path.resolve(__dirname, "../../../supabase/functions/platform-mcp/automazioniTools.ts");
const testo = fs.readFileSync(FILE, "utf8");

function estraiFunzione(nome: string): string {
  const inizio = testo.indexOf(`function ${nome}(`);
  if (inizio === -1) throw new Error(`${nome} non trovata in automazioniTools.ts`);
  // Prima si bilanciano le parentesi tonde della firma (può contenere tipi
  // con parentesi graffe, es. "{ from: string; to: string }[]"), poi si
  // cerca la graffa del corpo DOPO di esse — non la prima graffa in assoluto.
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

describe("haCicli (rilevamento cicli per attiva_automazione)", () => {
  const corpo = ts.transpileModule(estraiFunzione("haCicli"), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const haCicli = runInNewContext(`(function(){ ${corpo}\n return haCicli; })()`, {});

  it("nessun ciclo su un flusso lineare trigger→azione", () => {
    expect(haCicli(["a", "b"], [{ from: "a", to: "b" }])).toBe(false);
  });

  it("nessun ciclo su un grafo vuoto o senza archi", () => {
    expect(haCicli(["a", "b", "c"], [])).toBe(false);
  });

  it("trova un ciclo diretto a→b→a", () => {
    expect(haCicli(["a", "b"], [{ from: "a", to: "b" }, { from: "b", to: "a" }])).toBe(true);
  });

  it("trova un ciclo più lungo a→b→c→a, con un ramo che non c'entra", () => {
    expect(haCicli(
      ["a", "b", "c", "d"],
      [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "a" }, { from: "a", to: "d" }],
    )).toBe(true);
  });

  it("un diamante (due rami che si ricongiungono, senza tornare indietro) non è un ciclo", () => {
    expect(haCicli(
      ["a", "b", "c", "d"],
      [{ from: "a", to: "b" }, { from: "a", to: "c" }, { from: "b", to: "d" }, { from: "c", to: "d" }],
    )).toBe(false);
  });
});

describe("Guardie testuali di automazioniTools.ts", () => {
  it("iscrivi_contatto blocca più di 5 contatti senza dry_run", () => {
    expect(testo).toMatch(/voci\.length\s*>\s*5\s*&&\s*!dryRun/);
  });

  it("modifica_automazione è negata fuori da 'draft'", () => {
    expect(testo).toMatch(/flow\.status\s*!==\s*"draft"/);
  });

  it("attiva_automazione controlla trigger/azione, azioni incomplete e cicli prima di pubblicare", () => {
    expect(testo).toMatch(/haTrigger/);
    expect(testo).toMatch(/azioneIncompleta/);
    expect(testo).toMatch(/haCicli\(/);
  });

  it("iscrivi_contatto/rimuovi_contatto passano dal token dell'utente, non dal service role", () => {
    const iscriviContatto = testo.slice(testo.indexOf('name: "iscrivi_contatto"'), testo.indexOf('name: "rimuovi_contatto"'));
    expect(iscriviContatto).toMatch(/clienteUtenteAutomazioni\(ctx\)/);
    const rimuoviContatto = testo.slice(testo.indexOf('name: "rimuovi_contatto"'), testo.indexOf('name: "duplica_automazione"'));
    expect(rimuoviContatto).toMatch(/clienteUtenteAutomazioni\(ctx\)/);
  });
});
