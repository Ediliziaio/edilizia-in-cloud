import { describe, expect, it } from "vitest";
import { calculateInstallmentCollections } from "@/lib/commissions";
import { ultimoSalConfermato } from "@/lib/orders/consuntivoCommessa";
import type { SalCliente } from "@/lib/orders/quadroPagamenti";

const sal = (numero_sal: number, importo_totale: number | null, stato = "approvato"): SalCliente => ({
  numero_sal, importo_totale, stato, id: String(numero_sal), incassato: null, rata: null, data_emissione: null,
});
const piano = [52076.34, 69435.12, 52076.35].map((amount, position) => ({
  type: position ? "balance" : "deposit", amount, position, is_paid: true,
}));
const dati = { totalAmount: 157807.11, vatRate: 10, installments: piano };

describe("Riconciliazione conto di commessa", () => {
  it("mantiene l'incasso documentato anche se il ricalcolo IVA differisce di un centesimo", () => {
    expect(calculateInstallmentCollections(dati)).toEqual(piano.map(r => r.amount));
  });
  it("non sostituisce un pagamento parziale con la rata", () => {
    const installments = [...piano.slice(0, 2), { ...piano[2], fattura: { importo_pagato: 3200 } }];
    expect(calculateInstallmentCollections({ ...dati, installments })[2]).toBe(3200);
  });
  it("mantiene il saldo calcolato se la differenza non è un arrotondamento", () => {
    expect(calculateInstallmentCollections({ ...dati, totalAmount: 157907.11 })[2]).toBe(52186.36);
  });
  it("non inventa incassi su un saldo aperto", () => {
    const installments = [...piano.slice(0, 2), { ...piano[2], is_paid: false }];
    expect(calculateInstallmentCollections({ ...dati, installments })[2]).toBe(0);
  });
  it("legge il cumulato confermato una volta e ignora le bozze", () => {
    expect(ultimoSalConfermato([sal(1, 35800), sal(2, 62650), sal(3, 89500, "bozza")])).toBe(62650);
  });
  it("sospende anche se è duplicato un progressivo precedente", () => {
    expect(ultimoSalConfermato([sal(1, 20), sal(1, 20), sal(2, 60)])).toBeNull();
    expect(ultimoSalConfermato([sal(1, 20), sal(2, null)])).toBeNull();
  });
});
