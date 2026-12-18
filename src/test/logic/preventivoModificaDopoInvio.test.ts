import { describe, expect, it } from "vitest";
import { configStatoPreventivo, contenutoPreventivoCambiato, preventivoInviabile, preventivoModificabile, tornaInBozzaSeModificato } from "@/lib/quoteStatus";

describe("modificare e rimandare un preventivo", () => {
  it("mostra lo stato vero: «scaduto» non diventa Bozza, e nemmeno uno stato ignoto", () => {
    expect(configStatoPreventivo("scaduto").label).toBe("Scaduta");
    expect(configStatoPreventivo("annullata").label).toBe("Annullata");
    expect(configStatoPreventivo("bozza").label).toBe("Bozza");
  });
  it.each(["bozza", "inviata", "scaduta", "scaduto", "rifiutata"])("%s si può modificare", s => expect(preventivoModificabile(s)).toBe(true));
  it.each(["accettata", "convertita", "annullata"])("%s resta fermo", s => {
    expect(preventivoModificabile(s)).toBe(false);
    expect(preventivoInviabile(s)).toBe(false);
    expect(tornaInBozzaSeModificato(s)).toBe(false);
  });
  it("cambiare passo non è una modifica, cambiare un prezzo sì", () => {
    const base = { step: 0, items: [{ unit_price: 10 }] };
    const s = JSON.stringify;
    expect(contenutoPreventivoCambiato(s(base), s({ ...base, step: 2 }))).toBe(false);
    expect(contenutoPreventivoCambiato(s(base), s({ ...base, items: [{ unit_price: 11 }] }))).toBe(true);
    expect(contenutoPreventivoCambiato("", s(base))).toBe(false);
  });
  it("scaduta si rimanda com'è, rifiutata solo dopo una modifica", () => {
    expect(preventivoInviabile("scaduta")).toBe(true);
    expect(preventivoInviabile("rifiutata")).toBe(false);
    expect(tornaInBozzaSeModificato("rifiutata")).toBe(true);
  });
});
