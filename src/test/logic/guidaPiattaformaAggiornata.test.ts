// P2 del masterprompt MP-MCP — "Riepiloghi e documentazione" (sezione 11, fase 3).
//
// guida_piattaforma (index.ts) elenca i tool dinamicamente (tool_disponibili:
// TOOLS.filter(...)): un tool nuovo ci appare da solo, niente da testare lì.
// Quello che si può disallineare in silenzio sono i testi statici che spiegano
// le convenzioni (SERVER_INSTRUCTIONS, ISTRUZIONI_PIATTAFORMA) e il messaggio
// d'errore mostrato in "Da approvare" quando un'azione in coda fallisce per
// mancanza del token utente: due cose diverse (chiave API vs livello "proponi")
// che usavano lo stesso testo, fonte di confusione per chi approva.
//
// Solo controllo testuale sui file sorgente (stesso motivo delle altre guardie
// di questa sessione: i file platform-mcp importano dal CDN esm.sh e non sono
// importabili direttamente da vitest).

import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const INDEX = fs.readFileSync(
  path.resolve(__dirname, "../../../supabase/functions/platform-mcp/index.ts"),
  "utf8",
);
const PLATFORM_TOOLS = fs.readFileSync(
  path.resolve(__dirname, "../../../supabase/functions/platform-mcp/platformTools.ts"),
  "utf8",
);
const AZIENDA_TOOLS = fs.readFileSync(
  path.resolve(__dirname, "../../../supabase/functions/platform-mcp/aziendaTools.ts"),
  "utf8",
);

describe("Guida della piattaforma (P2) — testi aggiornati con i nuovi strumenti", () => {
  it("SERVER_INSTRUCTIONS cita il livello \"proponi\", il dry_run e i nuovi gruppi di strumenti", () => {
    expect(INDEX).toMatch(/proponi/);
    expect(INDEX).toMatch(/dry_run=true/);
    expect(INDEX).toMatch(/assistenza_leggi/);
    expect(INDEX).toMatch(/crea_automazione/);
    expect(INDEX).toMatch(/sposta_opportunita/);
    expect(INDEX).toMatch(/prossime_azioni/);
  });

  it("ISTRUZIONI_PIATTAFORMA cita assistenza, automazioni/CRM/marketing anche per company=\"piattaforma\"", () => {
    expect(PLATFORM_TOOLS).toMatch(/assistenza_rispondi/);
    expect(PLATFORM_TOOLS).toMatch(/company="piattaforma"/);
  });

  it('il messaggio per il token utente mancante distingue il livello "proponi" dalla chiave API', () => {
    expect(AZIENDA_TOOLS).toMatch(/function messaggioTokenUtenteMancante/);
    expect(AZIENDA_TOOLS).toMatch(/ctx\.livello === "proponi"/);
    // Le due chiamate che richiedono il token utente usano l'helper, non più il testo fisso.
    const chiamate = AZIENDA_TOOLS.match(/throw new ToolError\(messaggioTokenUtenteMancante\(ctx\)\)/g) ?? [];
    expect(chiamate.length).toBe(2);
  });
});
