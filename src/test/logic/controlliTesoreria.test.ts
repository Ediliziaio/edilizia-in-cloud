import { describe, expect, it } from "vitest";
import {
  casiEdili,
  confronto,
  cumulativo,
  distintaControllata,
  simula,
  suggerimentoSilvio,
} from "@/lib/finance/controlliTesoreria";
import type { BankMovement } from "@/lib/finance/bankWorkspace";
import type { CandidatoRipartizione } from "@/components/tesoreria/RipartizioneMovimento";
const m = {
  description: "Bonifico 12/A, 13/B",
  reference: "RISERVATO",
  status: "booked",
  currency: "EUR",
  debtor_name: "Impresa Alfa",
  debtor_iban: "IBAN-SEGRETO",
  amount: 732,
  links: { remaining: 732 },
} as BankMovement;
function doc(titolo: string, residuo: number): CandidatoRipartizione {
  return {
    tipo: "invoice",
    id: titolo,
    key: titolo,
    titolo,
    residuo,
    sottotitolo: "Impresa Alfa · 2026-03-01",
  };
}
const docs = [doc("12/A", 399.99), doc("13/B", 332.01)];
const effetti = docs.map((d, i) => ({
  riga: i + 1,
  importo: d.residuo,
  numero: d.titolo,
  fornitore: "IMPRESA ALFA",
}));
describe("Presidi sulle quote", () => {
  it("propone le due fatture citate soltanto se la somma coincide", () => {
    expect(cumulativo(m, docs)).toHaveLength(2);
    expect(cumulativo(m, [docs[0], doc("13/B", 332.02)])).toHaveLength(0);
    expect(cumulativo(m, [...docs, docs[0]])).toHaveLength(0);
    expect(cumulativo({ ...m, description: "Saldo 112/A 13/B" }, docs)).toHaveLength(0);
    expect(cumulativo({ ...m, debtor_name: "Alfa" }, docs)).toHaveLength(0);
    expect(cumulativo({ ...m, status: "pending" }, docs)).toHaveLength(0);
  });
  it("mantiene la serie e non scambia 12/A con 12/B", () => {
    expect(confronto(m, doc("12/B", 732))).toMatchObject({ citato: false, importo: true });
    expect(confronto(m, docs[0])).toMatchObject({ citato: true, soggetto: "uguale" });
  });
  it("controlla la riga, il nome e il saldo della distinta", () => {
    expect(distintaControllata(effetti, docs, 732).pronta).toBe(true);
    for (
      const variazione of [
        { numero: "112/A" },
        { numero: "13/B" },
        { fornitore: "Alfa" },
        { importo: 400 },
        { importo: 399.991 },
        { importo: 0 },
        { importo: NaN },
      ]
    ) {
      expect(distintaControllata([{ ...effetti[0], ...variazione }, effetti[1]], docs, 732).pronta).toBe(false);
    }
    expect(distintaControllata(effetti, [...docs, docs[0]], 732).pronta).toBe(false);
    expect(distintaControllata(effetti, docs, 731.99).pronta).toBe(false);
  });
  it("separa la prova dal nuovo incasso", () => {
    expect(
      simula(732, [{ importo: 300, residuo: 320, prova: true }, { importo: 400, residuo: 420, prova: false }]),
    ).toEqual({ prove: 300, pagamenti: 400, aperto: 20, banca: 32 });
    expect(simula(100, [{ importo: 110, residuo: 120, prova: false }])).toBeNull();
    expect(simula(120, [{ importo: 110, residuo: 100, prova: false }])).toBeNull();
  });
  it.each([
    "SAL 3",
    "ritenuta di garanzia",
    "bonifico parlante",
    "acconto",
    "condominio",
    "anticipo fatture",
    "cessione del credito",
    "Ri.Ba.",
    "insoluto",
    "nota di credito",
    "commissioni",
  ])("indica la verifica per %s", (description) => {
    expect(casiEdili({ ...m, description })).not.toHaveLength(0);
    expect(cumulativo({ ...m, description: description + " 12/A 13/B" }, docs)).toHaveLength(0);
  });
  it("non trasmette causale, dati personali o importi nella domanda per Silvio", () => {
    expect(suggerimentoSilvio(m, 2)).not.toMatch(/Alfa|RISERVATO|SEGRETO|732|12\/A/i);
  });
});

import { leggiEffettiDaGriglia } from "@/lib/finance/distintaRibaTabella";
it("distingue il debitore in entrata dal fornitore in uscita", () => {
  const tabella = [["Numero", "Debitore", "Fornitore", "Importo"], ["12/A", "Alfa", "Beta", 100]];
  expect(leggiEffettiDaGriglia(tabella, true).effetti[0].fornitore).toBe("Alfa");
  expect(leggiEffettiDaGriglia(tabella).effetti[0].fornitore).toBe("Beta");
});
