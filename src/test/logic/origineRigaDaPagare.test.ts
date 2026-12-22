import { describe, expect, it } from "vitest";
import type { Scadenza } from "@/hooks/useScadenzario";
import { origineRiga, type FatturaRiga, type RataRiga } from "@/lib/scadenzario/origineRiga";

const riga = (s: Partial<Scadenza>) => ({ data: "2026-12-31", importo: 100, scadenza: { auto_source: "fonte_costo", cost_id: "c", ...s } as Scadenza });
const fattura = (id: string, piano: unknown = []): FatturaRiga => ({ id, numero_fattura: "1", data_fattura: null, totale_documento: 100, note_interne: null, piano_pagamento: piano });
const rata = (numero: number, x: Partial<RataRiga> = {}): RataRiga => ({ numero, scadenza: "2026-12-31", importo: 100, iban: null, stato: "da_pagare", fattura_ricevuta_id: "f", ...x });

describe("da dove viene una riga di «Da pagare»", () => {
  it("due rate uguali: non si indovina quale cambiare", () => {
    expect(origineRiga(riga({}), [fattura("f")], [rata(1), rata(2)])).toMatchObject({ rata: null, data: "ambigua", modalita: null });
  });
  it("una rata sola con quella data e importo è la sua, anche se un'altra uguale è già pagata", () => {
    expect(origineRiga(riga({}), [fattura("f")], [rata(1, { stato: "pagata" }), rata(2)])).toMatchObject({ rata: 2, quanteRate: 2, data: "fattura", modalita: "fattura" });
  });
  it("una rata bloccata non si sposta da qui: il database non lo farebbe", () => {
    expect(origineRiga(riga({}), [fattura("f")], [rata(1, { stato: "da_bloccare" })]).data).toBe("ambigua");
  });
  it("senza fattura né rate la data è del costo; con due fatture non si tocca", () => {
    expect(origineRiga(riga({}), [], []).data).toBe("costo");
    expect(origineRiga(riga({}), [fattura("f"), fattura("g")], []).data).toBe("ambigua");
  });
  it("fattura non registrata: la rata è quella del piano", () => {
    const s = { auto_source: "fonte_fattura", cost_id: null as string | null, fattura_ricevuta_id: "f", rata_numero: 2 };
    expect(origineRiga(riga(s), [fattura("f", [{ iban: "A" }, { iban: "B" }])], [])).toMatchObject({ rata: 2, iban: "B", data: "fattura", modalita: "fattura" });
    expect(origineRiga(riga({ ...s, rata_numero: null }), [fattura("f", [{}, {}])], []).data).toBe("ambigua");
  });
});
