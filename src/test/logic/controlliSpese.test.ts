import { pulisciScontrino } from "@/lib/campo/scontrinoLetto";
import { describe, expect, it } from "vitest";
import {
  doppioni,
  imponibileDaTotale,
  riepilogoAnticipi,
  riparti,
  statoAnticipo,
  totaleSpese,
  type Anticipo,
} from "@/lib/costi/controlliSpese";
import type { VoceArchivio } from "@/lib/costi/speseRicevute";

const r: VoceArchivio = {
  id: "A",
  name: "Caffè Roma",
  amount: 10,
  vat_rate: 22,
  order_id: null,
  mezzo_id: null,
  allocations: null,
  category: "Pasto",
  due_date: "2026-12-31",
  documento_data: null,
  is_paid: true,
  payment_method: "carta",
};
const a: Anticipo = {
  id: "1",
  user_id: "u",
  giorno: "2027-01-02",
  descrizione: "Pranzo",
  importo: 12.5,
  stato: "approvata",
  company_cost_id: "A",
  expense_report_id: "n",
  pagata_con: "soldi_miei",
};
describe("controllo delle spese", () => {
  it("riconosce lo stesso lordo anche con descrizione leggermente diversa", () => {
    const v = [
      r,
      { ...r, id: "B", name: " CAFFE   Roma!", amount: 12.2, vat_rate: 0 },
      { ...r, id: "C", documento_data: "2027-01-01" },
    ];
    expect([...doppioni(v)]).toEqual(["A", "B"]);
    expect(totaleSpese(v)).toBe(3660);
  });
  it("conta un costo ripartito una volta", () => {
    expect(
      totaleSpese([
        {
          ...r,
          ...riparti([
            { id: "a", pct: "33,33" },
            { id: "b", pct: "66.67" },
          ]),
        },
      ]),
    ).toBe(1220);
    expect(riparti([])).toEqual({ order_id: null, allocations: null });
    expect(riparti([{ id: "a", pct: "100" }]).order_id).toBe("a");
  });
  it.each([
    ["a", "a", "50", "50"],
    ["a", "b", "20", "79"],
    ["a", "b", "-1", "101"],
    ["a", "b", "1.111", "98.889"],
  ])("blocca il riparto %s %s %s %s", (x, y, p, q) => {
    expect(() =>
      riparti([
        { id: x, pct: p },
        { id: y, pct: q },
      ]),
    ).toThrow();
  });
  it("la correzione conserva il lordo e rifiuta importi non rappresentabili", () => {
    expect(imponibileDaTotale(122, 22)).toBe(100);
    expect(imponibileDaTotale(12.5, 0)).toBe(12.5);
    expect(() => imponibileDaTotale(0.03, 22)).toThrow();
  });
  it("distingue rimborsi storici, respinti, mancanti e approvati", () => {
    expect(statoAnticipo({ ...a, stato: "rimborsata" })).toBe("Rimborsata");
    expect(statoAnticipo(a, "reimbursed")).toBe("Rimborsata");
    expect(statoAnticipo(a, "approved")).toBe("Da rimborsare");
    expect(statoAnticipo(a, "rejected")).toBe("Nota respinta");
    expect(statoAnticipo(a)).toBe("Stato non disponibile");
  });
  it("separa gli omonimi e non somma le carte aziendali", () => {
    const v = { ...a, persona: "Andrea Rossi", esito: "Da rimborsare" };
    const g = riepilogoAnticipi([
      v,
      { ...v, id: "2", user_id: "v", esito: "Rimborsata" },
      { ...v, id: "3", pagata_con: "carta_aziendale" },
    ]);
    expect(g.map((x) => [x.aperto, x.pagato])).toEqual([
      [1250, 0],
      [0, 1250],
    ]);
  });
});

it("accetta spazi attorno al separatore OCR, senza concatenare due importi", () => {
  expect(pulisciScontrino({ importo: "17 , 00" }, "2027-01-02").importo).toBe(17);
  expect(pulisciScontrino({ importo: "1 7,00" }, "2027-01-02").importo).toBeNull();
  expect(pulisciScontrino({ importo: "12,50 17,00" }, "2027-01-02").importo).toBeNull();
});
