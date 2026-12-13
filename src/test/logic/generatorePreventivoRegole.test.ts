// Preventivo da WhatsApp del 07/12/2026: «sostituzione di vaso, bidet e lavabo» →
// impianto idrico ed elettrico, mobile con specchio LED e sacchi di massetto a 0,35 €.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const src = readFileSync("supabase/functions/ai-genera-preventivo-v2/index.ts", "utf8");

describe("regole del generatore di preventivi", () => {
  it("solo i lavori chiesti; il resto in avvertenze come «Da valutare»", () => {
    expect(src).toMatch(/SOLO QUELLO CHE È CHIESTO/);
    expect(src).toMatch(/«Da valutare: …»/);
  });
  it("niente materiale doppio e unità coerenti col prezzo", () => {
    expect(src).toMatch(/NIENTE DOPPIONI/);
    expect(src).toMatch(/UNITÀ COERENTI COL PREZZO/);
  });
});
