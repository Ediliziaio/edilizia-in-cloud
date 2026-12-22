import { describe, expect, it } from "vitest";
import { valorePacchetto } from "@/pages/azienda/settings/SettingsBundle";

const articoli = [{ id: "a1", prezzo_vendita: 10, unit_price: 8, unit_of_measure: "pz" }];
const tariffe = [{ id: "t1", prezzo_vendita: 32.2, unita: "mq" }, { id: "t0", prezzo_vendita: 0, unita: "h" }];
type VocePacchetto = { family_id: string | null; prodotto_id: string | null; tariffa_id: string | null; quantita: number };
const voce = (v: Partial<{ family_id: string; prodotto_id: string; tariffa_id: string }>, quantita = 1): VocePacchetto =>
  ({ family_id: null, prodotto_id: null, tariffa_id: null, ...v, quantita });

describe("Kit e pacchetti: il valore a listino", () => {
  it("somma prezzo × quantità di manodopera e articoli, poi toglie lo sconto", () => {
    const v = valorePacchetto([voce({ tariffa_id: "t1" }, 2), voce({ prodotto_id: "a1" }, 3)], 10, articoli, tariffe);
    expect(v.lordo).toBe(94.4);
    expect(v.netto).toBe(84.96);
    expect(v.senzaPrezzo).toBe(0);
  });

  it("i prodotti su misura e le voci a prezzo zero o non scelte restano fuori, e si contano", () => {
    const v = valorePacchetto([voce({ family_id: "f1" }), voce({ tariffa_id: "t0" }), voce({}), voce({ tariffa_id: "t1" })], 0, articoli, tariffe);
    expect(v.netto).toBe(32.2);
    expect(v.senzaPrezzo).toBe(3);
  });

  it("uno sconto fuori misura non dà totali negativi", () => {
    expect(valorePacchetto([voce({ tariffa_id: "t1" })], 150, articoli, tariffe).netto).toBe(0);
  });
});
