/**
 * La lettura della risposta della RPC. I `numeric` di Postgres arrivano come
 * stringhe: se li si somma così come sono, «221974.51» + «42210.45» diventa
 * una concatenazione, e il foglio stampa un numero che non esiste.
 */
import { describe, expect, it } from "vitest";
import {
  leggiRiepilogoRegistri,
  rigaVuota,
  scartiDelDoppioPassaggio,
} from "@/lib/contabilita/riepilogoRegistri";

const valori = (imponibile: string, imposta: string, resto: Record<string, string> = {}) => ({
  imponibile, imposta, imposta_detraibile: imposta, imposta_indetraibile: "0.00",
  imposta_differita: "0.00", non_imponibile_esente: "0.00", ...resto,
});

const risposta = {
  calcolabile: true,
  etichetta: "Ottobre 2026",
  anno: 2026,
  periodo: 10,
  registri: [
    {
      chiave: "acquisti_1", nome: "Acquisti 1 — ACQUISTI", lato: "acquisti", ordine: 1,
      righe: [
        { codice: "4RE", descrizione: "Reverse charge", ...valori("34000.00", "1360.00") },
        { codice: "ND10", descrizione: "", ...valori("130.91", "13.09", { imposta_detraibile: "0.00", imposta_indetraibile: "13.09" }) },
        { codice: "22RE", descrizione: "", ...valori("0.00", "0.00") },
      ],
      totale: valori("34130.91", "1373.09", { imposta_detraibile: "1360.00", imposta_indetraibile: "13.09" }),
    },
    {
      chiave: "vendite_3", nome: "Vendite 3 — REVERSE CHARGE", lato: "vendite", ordine: 4,
      righe: [{ codice: "4RE", descrizione: "", ...valori("34000.00", "1360.00") }],
      totale: valori("34000.00", "1360.00"),
    },
  ],
  totali_lato: { acquisti: valori("34130.91", "1373.09"), vendite: valori("34000.00", "1360.00") },
};

describe("leggiRiepilogoRegistri", () => {
  it("converte i numeric in numeri, non in stringhe", () => {
    const r = leggiRiepilogoRegistri(risposta);
    const acq = r.registri![0];
    expect(acq.righe[0].imponibile).toBe(34000);
    expect(acq.totale.imponibile + acq.totale.imposta).toBe(35504);
    expect(r.totali_lato!.vendite!.imposta).toBe(1360);
  });

  it("una riga senza movimenti si riconosce", () => {
    const r = leggiRiepilogoRegistri(risposta);
    expect(rigaVuota(r.registri![0].righe[2])).toBe(true);
    expect(rigaVuota(r.registri![0].righe[0])).toBe(false);
  });

  it("l'indetraibile resta separato dal detraibile", () => {
    const nd = leggiRiepilogoRegistri(risposta).registri![0].righe[1];
    expect([nd.imposta, nd.imposta_detraibile, nd.imposta_indetraibile]).toEqual([13.09, 0, 13.09]);
  });

  it("una risposta vuota o incalcolabile non fa esplodere niente", () => {
    expect(leggiRiepilogoRegistri(null).calcolabile).toBe(false);
    expect(leggiRiepilogoRegistri({ calcolabile: false, motivo: "Compila le Impostazioni IVA dell'anno." }).motivo)
      .toMatch(/Impostazioni IVA/);
    expect(leggiRiepilogoRegistri({ calcolabile: true }).registri).toEqual([]);
  });
});

describe("scartiDelDoppioPassaggio", () => {
  it("tace quando i due registri coincidono", () => {
    expect(scartiDelDoppioPassaggio(leggiRiepilogoRegistri(risposta).registri!)).toEqual([]);
  });

  it("parla quando l'imposta del registro vendite non è quella degli acquisti", () => {
    const storto = structuredClone(risposta);
    storto.registri[1].righe[0].imposta = "7480.00";
    const scarti = scartiDelDoppioPassaggio(leggiRiepilogoRegistri(storto).registri!);
    expect(scarti).toHaveLength(1);
    expect(scarti[0]).toContain("4RE");
  });

  it("parla quando il codice c'è solo nel registro vendite", () => {
    const storto = structuredClone(risposta);
    storto.registri[0].righe = storto.registri[0].righe.filter((r) => r.codice !== "4RE");
    expect(scartiDelDoppioPassaggio(leggiRiepilogoRegistri(storto).registri!)[0])
      .toContain("non nel registro acquisti");
  });

  it("una riga vuota nel registro proiettato non è uno scarto", () => {
    const storto = structuredClone(risposta);
    storto.registri[1].righe = [{ codice: "22RE", descrizione: "", ...valori("0.00", "0.00") }];
    expect(scartiDelDoppioPassaggio(leggiRiepilogoRegistri(storto).registri!)).toEqual([]);
  });
});

describe("i contatori dei documenti (P0-1 e P0-2 dell'audit del 30/11/2026)", () => {
  it("legge i conteggi e l'elenco delle fatture da chiedere", () => {
    const r = leggiRiepilogoRegistri({
      ...risposta,
      calcolabile: false,
      motivo: "Nel registro ci sono fatture reverse charge senza aliquota di integrazione.",
      documenti: {
        acquisti: 70, vendite: 3,
        acquisti_senza_riepilogo: 69, vendite_senza_riepilogo: 3,
        documenti_senza_importi: 72,
        reverse_charge: 2, reverse_charge_aliquota_ignota: 2,
        // Come arriva da PostgREST: i numeric sono stringhe.
        reverse_charge_da_chiedere: [{ id: "a1", numero: "40", data: "2026-10-02", imponibile: "14000.00" }],
      },
    });
    expect(r.calcolabile).toBe(false);
    expect(r.documenti?.acquisti_senza_riepilogo).toBe(69);
    expect(r.documenti?.documenti_senza_importi).toBe(72);
    expect(r.documenti?.reverse_charge_da_chiedere[0].imponibile).toBe(14000);
    expect(r.documenti?.reverse_charge_da_chiedere[0].numero).toBe("40");
  });

  it("una risposta senza contatori dà zeri, non undefined", () => {
    const r = leggiRiepilogoRegistri(risposta);
    expect(r.documenti?.acquisti_senza_riepilogo).toBe(0);
    expect(r.documenti?.reverse_charge_da_chiedere).toEqual([]);
  });
});
