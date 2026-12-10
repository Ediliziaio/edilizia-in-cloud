import { describe, expect, it } from "vitest";
import { orePersoneRapportino } from "@/components/orders/OrdineRapportiniCampo";
import { oreDitteRapportino } from "@/lib/campo/orePersone";

describe("ore di un rapportino: le persone, come all'approvazione", () => {
  it("di squadra: contano le persone, non la ditta", () => {
    expect(orePersoneRapportino({ ore_lavorate: 8, presenze: [
      { employee_id: "a", ore: 8 }, { employee_id: "b", ore: 6 }, { subappaltatore_id: "ditta", ore: 8 },
    ] })).toBe(14);
  });
  it("chi è scritto a mano conta come una persona; la ditta si conta a parte (29/11/2026)", () => {
    const r = { presenze: [{ employee_id: "a", ore: 8 }, { nome: "Interinale", ore: 5 }, { subappaltatore_id: "ditta", ore: 9 }] };
    expect(orePersoneRapportino(r)).toBe(13);
    expect(oreDitteRapportino(r)).toBe(9);
  });
  it("senza presenze: le ore dell'autore, straordinario compreso", () => {
    expect(orePersoneRapportino({ ore_lavorate: 7.5, ore_straordinario: 1, presenze: [] })).toBe(8.5);
    expect(orePersoneRapportino({ ore_lavorate: "6", presenze: null })).toBe(6);
  });
});
