import { describe, expect, it } from "vitest";
import { COLONNE_EXCEL_LIQUIDAZIONE_IVA, htmlLiquidazioniIva, righeExcelLiquidazioneIva, risultatoLiquidazioneIva, totaliLiquidazioneIva, type RigaLiquidazioneIva } from "@/lib/contabilita/stampaLiquidazioneIva";
import type { RighiLipe } from "@/lib/contabilita/lipeXml";

const righi = (p: Partial<RighiLipe> = {}): RighiLipe => ({
  vp2: 10000, vp3: 8000, vp4: 2200, vp5: 1760, vp6_debito: 440, vp6_credito: 0,
  vp7: 0, vp8: 0, vp9: 0, vp10: 0, vp11: 0, vp12: 0, vp13: 0, vp14_debito: 440, vp14_credito: 0, ...p,
});

const azienda = { ragione_sociale: "EDILIZIA SCAVOLO & C. SRL", partita_iva: "01234567890" };

describe("prospetto di stampa della liquidazione IVA", () => {
  it("somma solo i periodi confermati", () => {
    const t = totaliLiquidazioneIva([
      { periodo: "Gennaio", righi: righi(), stato: "Confermata" },
      { periodo: "Febbraio", stima: { vp2: 999, vp3: 0, vp4: 999, vp5: 0 }, stato: "Da confermare" },
    ]);
    expect(t.confermati).toBe(1);
    expect(t.vp4).toBe(2200);
    expect(t.daVersare).toBe(440);
  });

  it("il credito si riporta di mese in mese: il totale è quello dell'ultimo periodo, non la somma", () => {
    const t = totaliLiquidazioneIva([
      { periodo: "Gennaio", righi: righi({ vp4: 0, vp5: 1000, vp14_debito: 0, vp14_credito: 1000 }), stato: "Confermata" },
      { periodo: "Febbraio", righi: righi({ vp4: 0, vp5: 500, vp8: 1000, vp14_debito: 0, vp14_credito: 1500 }), stato: "Confermata" },
    ]);
    expect(t.aCredito).toBe(1500);
    expect(t.daVersare).toBe(0);
  });

  it("un debito sotto la soglia si versa col mese dopo: nel totale si conta una volta", () => {
    const righe: RigaLiquidazioneIva[] = [
      { periodo: "Gennaio", righi: righi({ vp14_debito: 80 }), stato: "Confermata" },
      { periodo: "Febbraio", righi: righi({ vp7: 80, vp14_debito: 380 }), stato: "Confermata" },
      { periodo: "Marzo", righi: righi({ vp14_debito: 0, vp14_credito: 120 }), stato: "Confermata" },
    ];
    expect(totaliLiquidazioneIva(righe)).toMatchObject({ daVersare: 380, aCredito: 120 });
    const html = htmlLiquidazioniIva({ azienda, anno: 2026, trimestrale: false, righe });
    expect(html).toContain("Credito a fine periodo");
    expect(html).toContain("Credito dell'ultimo periodo confermato, da riportare");
  });

  it("il saldo del quarto trimestre va in dichiarazione, non fra i versamenti", () => {
    expect(totaliLiquidazioneIva([
      { periodo: "3° trimestre", righi: righi({ vp14_debito: 300 }), stato: "Confermata" },
      { periodo: "4° trimestre", righi: righi({ vp14_debito: 900 }), stato: "Confermata", saldoAnnuale: true },
    ]).daVersare).toBe(300);
  });

  it("la stima conta anche il credito riportato, quando il calcolo c'è", () => {
    const stima = { vp2: 0, vp3: 0, vp4: 1000, vp5: 400 };
    expect(risultatoLiquidazioneIva({ periodo: "Marzo", stima: { ...stima, risultato: -250 }, stato: "Da confermare" })).toMatch(/^Stima: a credito 250,00/);
    expect(risultatoLiquidazioneIva({ periodo: "Marzo", stima, stato: "Da confermare" })).toMatch(/^Stima: da versare 600,00/);
  });

  it("dice il risultato: versare, credito, stima o saldo annuale", () => {
    expect(risultatoLiquidazioneIva({ periodo: "Gennaio", righi: righi(), stato: "Confermata" })).toContain("Da versare");
    expect(risultatoLiquidazioneIva({ periodo: "Gennaio", righi: righi({ vp14_debito: 0, vp14_credito: 120 }), stato: "Confermata" })).toContain("A credito");
    expect(risultatoLiquidazioneIva({ periodo: "Febbraio", stima: { vp2: 0, vp3: 0, vp4: 1000, vp5: 400 }, stato: "Da confermare" }))
      .toMatch(/^Stima: da versare 600,00\s*€$/);
    expect(risultatoLiquidazioneIva({ periodo: "4° trimestre", righi: righi(), stato: "Confermata", saldoAnnuale: true }))
      .toBe("Saldo in dichiarazione annuale");
  });

  it("stampa testata, righi VP e segno della stima", () => {
    const righe: RigaLiquidazioneIva[] = [
      { periodo: "Gennaio", righi: righi(), stato: "Confermata" },
      { periodo: "Febbraio", stima: { vp2: 5000, vp3: 2000, vp4: 1100, vp5: 440 }, stato: "Da confermare" },
    ];
    const html = htmlLiquidazioniIva({ azienda, anno: 2026, trimestrale: false, righe });
    expect(html).toContain("EDILIZIA SCAVOLO &amp; C. SRL");
    expect(html).toContain("Liquidazione IVA periodica mensile");
    expect(html).toContain("Anno 2026");
    expect(html).toContain("VP4 IVA esigibile");
    expect(html).toContain("≈ 1.100,00");
    expect(html).toMatch(/Stima: da versare 660,00\s*€/);
  });

  it("senza periodi lo dice invece di stampare una tabella vuota", () => {
    expect(htmlLiquidazioniIva({ azienda, anno: 2026, trimestrale: true, righe: [] }))
      .toContain("Nessun periodo da liquidare");
  });

});

describe("Excel della liquidazione IVA", () => {
  it("porta i righi come numeri e lascia vuoto quello che non c'è", () => {
    const [confermato, stimato] = righeExcelLiquidazioneIva([
      { periodo: "Gennaio", righi: righi({ vp7: 150 }), stato: "Confermata" },
      { periodo: "Febbraio", stima: { vp2: 5000, vp3: 2000, vp4: 1100, vp5: 440 }, stato: "Da confermare" },
    ]);
    expect(confermato.vp4).toBe(2200);
    expect(confermato.vp7).toBe(150);
    expect(confermato.vp14_debito).toBe(440);
    // La stima ha solo VP2–VP5: gli altri righi restano vuoti, non zero.
    expect(stimato.vp2).toBe(5000);
    expect(stimato.vp7).toBeNull();
    expect(stimato.vp14_debito).toBeNull();
    expect(stimato.stato).toContain("stima");
  });

  it("il quarto trimestre su opzione non ha un VP14 da versare", () => {
    const [r] = righeExcelLiquidazioneIva([{ periodo: "4° trimestre", righi: righi(), stato: "Confermata", saldoAnnuale: true }]);
    expect(r.vp14_debito).toBeNull();
    expect(r.risultato).toBe("Saldo in dichiarazione annuale");
  });

  it("le colonne coprono tutti i righi della comunicazione", () => {
    const chiavi = COLONNE_EXCEL_LIQUIDAZIONE_IVA.map((c) => c.key);
    for (const k of ["vp2", "vp3", "vp4", "vp5", "vp6_debito", "vp6_credito", "vp7", "vp8", "vp9", "vp10", "vp11", "vp12", "vp13", "vp14_debito", "vp14_credito"]) {
      expect(chiavi).toContain(k);
    }
  });
});
