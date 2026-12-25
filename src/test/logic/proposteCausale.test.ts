import { describe, expect, it } from "vitest";
import { importoNelCampo, mancaPerQuadrare, pareggia, proponiConti } from "@/lib/contabilita/proposteCausale";
import type { ContoContabile, Scrittura } from "@/lib/contabilita/libroGiornale";

const conto = (codice: string, altro: Partial<ContoContabile> = {}) => ({ id: `c${codice}`, codice, codice_standard: codice, descrizione: codice, movimentabile: true, attivo: true, ...altro }) as ContoContabile;
const conti = ["30.10", "30.11", "13.30", "13.20", "13.12", "06.01"].map((c) => conto(c));
const manuale = (numero: number, data: string, causale: string, righe: Array<[string, number, number]>, altro: Partial<Scrittura> = {}) => ({
  id: `s${numero}`, numero, esercizio: 2026, data_registrazione: data, causale, origine: "manuale", storno_di: null,
  contabilita_righe: righe.map(([conto_id, dare, avere], i) => ({ riga: i + 1, conto_id, dare, avere, descrizione: "nota" })), ...altro,
}) as unknown as Scrittura;
const riga = (dare = "", avere = "", conto_id = "x") => ({ conto_id, dare, avere, descrizione: "" });

describe("i conti proposti dalla causale", () => {
  it("la prima volta sono quelli usuali, senza importi e con il lato giusto", () => {
    const p = proponiConti("Stipendi", conti, [])!;
    expect(p.da).toBeNull();
    expect(p.righe.map((r) => r.conto_id)).toEqual(["c30.10", "c30.11", "c13.30", "c13.20", "c13.12"]);
    expect(p.lati).toEqual(["dare", "dare", "avere", "avere", "avere"]);
    expect(p.righe.every((r) => !r.dare && !r.avere && !r.descrizione)).toBe(true);
  });
  it("poi quelli dell'ultima scrittura uguale: mai da una stornata, da uno storno o da un documento", () => {
    const buona = manuale(2, "2026-02-01", "stipendi ", [["c30.10", 100, 0], ["c06.01", 0, 100]]);
    const p = proponiConti("Stipendi", conti, [
      manuale(1, "2026-01-01", "Stipendi", [["c30.11", 5, 0], ["c06.01", 0, 5]]), buona,
      manuale(3, "2026-03-01", "Stipendi", [["c30.11", 5, 0], ["c06.01", 0, 5]]),
      manuale(4, "2026-03-02", "Stipendi", [["c06.01", 5, 0], ["c30.11", 0, 5]], { storno_di: "s3" }),
      manuale(5, "2026-04-01", "Stipendi", [["c30.11", 5, 0], ["c06.01", 0, 5]], { origine: "cedolini" }),
    ])!;
    expect(p.da).toBe(buona);
    expect(p.righe).toEqual([riga("", "", "c30.10"), riga("", "", "c06.01")]);
  });
  it("non propone conti spenti, né niente per una causale mai vista o un piano senza quei conti", () => {
    const spento = conti.map((c) => (c.codice === "06.01" ? { ...c, attivo: false } : c));
    expect(proponiConti("Mia causale", spento, [manuale(1, "2026-01-01", "Mia causale", [["c30.10", 1, 0], ["c06.01", 0, 1]])])).toBeNull();
    expect(proponiConti("Giroconto", conti, [])).toBeNull();
    expect(proponiConti("Ammortamento", conti, [])).toBeNull();
    expect(proponiConti("  ", conti, [])).toBeNull();
  });
});

describe("pareggiare dare e avere", () => {
  it("«manca» al centesimo, senza contare la riga che si sta scrivendo", () => {
    expect(mancaPerQuadrare([riga("0,10"), riga("0,20"), riga("", "0,30")])).toBe(0);
    expect(mancaPerQuadrare([riga("1.234,56"), riga("", "34,56"), riga("", "999")], 2)).toBe(1200);
    expect(mancaPerQuadrare([riga("", "50")])).toBe(-50);
  });
  it("mette la differenza sulla riga che aspetta l'importo, altrimenti su una nuova", () => {
    const righe = [riga("122"), riga("", "22"), riga("", "", "")];
    expect(pareggia(righe)[2]).toMatchObject({ dare: "", avere: "100" });
    // Stipendi: i contributi stanno in dare, quindi quello che manca in avere salta quella riga.
    const paghe = [riga("100"), riga(), riga()];
    expect(pareggia(paghe, ["dare", "dare", "avere"]).map((r) => r.avere)).toEqual(["", "", "100"]);
    expect(pareggia(paghe.slice(0, 2), ["dare", "dare"])).toHaveLength(3);
    const piene = pareggia([riga("10,05"), riga("", "10")]);
    expect(piene).toHaveLength(3);
    expect(piene[2]).toMatchObject({ conto_id: "", avere: "0,05" });
    expect(mancaPerQuadrare(piene)).toBe(0);
    expect(pareggia([riga("", "7")])[1].dare).toBe("7");
    expect(importoNelCampo(1234.5)).toBe("1234,50");
  });
});
