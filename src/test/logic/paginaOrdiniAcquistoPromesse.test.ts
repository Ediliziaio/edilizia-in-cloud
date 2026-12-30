import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// La pagina pubblica degli ordini non promette ciò che il programma non fa (deciso il 30/12/2026).
const pagina = readFileSync("src/pages/funzionalita/OrdiniAcquisto.tsx", "utf8");

describe("pagina pubblica Ordini d'acquisto", () => {
  it.each([
    ["ordine dall'app del capocantiere", /capocantiere (apre app|genera|richiede)|da app capocantiere|richieste capocantiere|PO in 30 secondi/i],
    ["firma del fornitore sull'ordine", /eIDAS|PO (digitali )?firmat|ordini digitali firmati|firma con OTP|marca temporale|conservazione decennale/i],
    ["riconciliazione automatica", /riconciliazione automatica|match automatico|riconciliati automaticamente|95%/i],
  ])("non promette: %s", (_nome, promessa) => {
    expect(pagina).not.toMatch(promessa);
  });
});
