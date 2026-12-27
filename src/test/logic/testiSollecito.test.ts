import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fraseSollecito, oggettoSollecito } from "../../../supabase/functions/_shared/testiSollecito";

const TIPI = ["dunning_day0", "dunning_day3", "dunning_day7", "altro"];

describe("testi delle email di sollecito", () => {
  it("sospensione spenta: né frase né oggetto la minacciano", () => {
    for (let giorno = 0; giorno <= 40; giorno++) {
      expect(fraseSollecito(giorno, false)).not.toMatch(/sospes|sospens|rischio|interruzion/i);
      for (const tipo of TIPI) {
        expect(oggettoSollecito(tipo, { daysExpired: giorno, sospensioneAttiva: false })).not.toMatch(/sospes|sospens|rischio/i);
      }
    }
  });

  it("sospensione accesa: dice quando, mai con giorni negativi", () => {
    expect(fraseSollecito(3, true)).toBe("Il tuo accesso verrà sospeso fra 4 giorni.");
    expect(fraseSollecito(6, true)).toBe("Il tuo accesso verrà sospeso domani.");
    expect(fraseSollecito(10, true)).toBe("Ultimo avviso. Il tuo accesso verrà sospeso oggi.");
    expect(oggettoSollecito("dunning_day3", { daysExpired: 3, sospensioneAttiva: true })).toContain("a rischio");
  });

  it("l'importo entra nell'oggetto solo se c'è", () => {
    expect(oggettoSollecito("dunning_day0", { importo: "99,00 €", daysExpired: 0, sospensioneAttiva: false }))
      .toBe("Pagamento di 99,00 € non riuscito — rinnova l'abbonamento");
    expect(oggettoSollecito("dunning_day0", { daysExpired: 0, sospensioneAttiva: false }))
      .toBe("Pagamento non riuscito — rinnova l'abbonamento");
  });

  it("process-dunning usa questi testi, sia al primo invio sia al nuovo tentativo", () => {
    const codice = readFileSync("supabase/functions/process-dunning/index.ts", "utf8");
    expect(codice.match(/oggettoSollecito\(/g)).toHaveLength(2);
    expect(codice).not.toContain("a rischio sospensione");
  });
});
