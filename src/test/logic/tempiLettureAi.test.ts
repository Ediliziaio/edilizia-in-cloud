import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const leggi = (f: string) => readFileSync(`supabase/functions/${f}`, "utf8");

/**
 * Senza `timeoutMs` il router chiude a 30 secondi e ripete: con migliaia di token da scrivere la risposta non
 * arriva mai, e il provider può farla pagare due volte. Trovato rileggendo il ramo il 25/12/2026.
 */
describe("chi chiede risposte lunghe all'AI dichiara quanto aspettare", () => {
  it.each(["ai-tabella-finanziamento-extract/index.ts", "ai-rapportini-da-documento/index.ts", "rdo-ai-estrai-offerta/index.ts",
    "whatsapp-ai-processor/media.ts", "ai-customers-extract/index.ts", "ai-listino-extract/index.ts", "ai-bank-statement-parser/index.ts"])("%s", (f) => {
    const lunghe = [...leggi(f).matchAll(/params: \{[^}]*max_tokens: (\d+)[^}]*\}/g)].filter((m) => Number(m[1]) >= 5000);
    expect(lunghe.length).toBeGreaterThan(0);
    for (const [params] of lunghe) expect(params).toContain("timeoutMs");
  });

  it("le anagrafiche non sommano il tempo di un modello di riserva", () => {
    expect(leggi("ai-customers-extract/index.ts")).toContain("disableModelFallback: true");
  });
});
