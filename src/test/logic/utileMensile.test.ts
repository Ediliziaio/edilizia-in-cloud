import { describe, expect, it } from "vitest";
import {
  aggiungiMesi, periodoDelPiano, serieUtileMensile, tacchePerLarghezza, utilePrevisto, utileStimato,
} from "@/lib/orders/generali/utileMensile";
import type { FotografiaPiano } from "@/lib/orders/generali/pianoLettura";

const foto = (mese: string, ricaviStima: number, costiStima: number, previsti: [number, number] = [1000, 700]): FotografiaPiano => ({
  mese, versioneNumero: 1, versioneStato: "bozza",
  ricaviPrevisti: previsti[0], costiPrevisti: previsti[1], ricaviReali: 0, costiReali: 0,
  ricaviStima, costiStima, capitaleMassimoPrevisto: 0, capitaleInvestito: 0, origine: "automatica",
});
const VOCI = [
  { mese: "2026-09", durataMesi: 1 },
  { mese: "2026-10", durataMesi: 6 },
  { mese: null, durataMesi: 3 },
];
const stati = (s: ReturnType<typeof serieUtileMensile>) => s.punti.map((p) => `${p.mese}:${p.stato}`);

describe("utile mensile della commessa generale", () => {
  it("somma i mesi a cavallo dell'anno", () => {
    expect(aggiungiMesi("2026-11", 3)).toBe("2027-02");
    expect(aggiungiMesi("2027-01", -1)).toBe("2026-12");
  });

  it("ricava inizio e fine del cantiere dalle voci con un mese", () => {
    expect(periodoDelPiano(VOCI)).toEqual({ inizio: "2026-09", fine: "2027-03" });
    expect(periodoDelPiano([{ mese: null, durataMesi: 4 }])).toBeNull();
    expect(periodoDelPiano(null)).toBeNull();
  });

  it("senza fotografie disegna l'asse del piano, vuoto", () => {
    const s = serieUtileMensile({ fotografie: [], voci: VOCI, oggi: "2026-12-18" });
    expect(s.punti.map((p) => p.mese)).toEqual(["2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02", "2027-03"]);
    expect(s.punti.every((p) => p.stimato === null && p.inCorso === null && p.previsto === null)).toBe(true);
    expect(s).toMatchObject({ chiusi: 0, ultimo: null, conDatePiano: true });
  });

  it("senza fotografie e senza piano non c'è niente da disegnare", () => {
    expect(serieUtileMensile({ fotografie: [], voci: [], oggi: "2026-12-18" }).punti).toEqual([]);
  });

  it("con una sola fotografia mette un punto e lascia vuoti i mesi futuri", () => {
    const s = serieUtileMensile({ fotografie: [foto("2026-11", 1000, 760)], voci: VOCI, oggi: "2026-12-18" });
    expect(stati(s)).toEqual([
      "2026-09:prima", "2026-10:prima", "2026-11:fotografato", "2026-12:in_corso",
      "2027-01:futuro", "2027-02:futuro", "2027-03:futuro",
    ]);
    const novembre = s.punti[2];
    expect(novembre).toMatchObject({ stimato: 240, previsto: 300, differenza: -60, ricavi: 1000, costi: 760, inCorso: null });
    // Il previsto è l'obiettivo: prosegue sui mesi futuri, non torna indietro prima dello storico.
    expect(s.punti[1].previsto).toBeNull();
    expect(s.punti[6].previsto).toBe(300);
    expect(s.chiusi).toBe(1);
    expect(s.ultimo?.mese).toBe("2026-11");
  });

  it("il mese in corso è un punto provvisorio dai numeri di adesso, legato all'ultimo mese chiuso", () => {
    const s = serieUtileMensile({
      fotografie: [foto("2026-11", 1000, 760)], voci: VOCI, oggi: "2026-12-18",
      vivo: { ricaviPrevisti: 1100, costiPrevisti: 700, ricaviStima: 1100, costiStima: 800 },
    });
    const [novembre, dicembre, gennaio] = s.punti.slice(2, 5);
    expect(novembre).toMatchObject({ stimato: 240, inCorso: 240 });
    expect(dicembre).toMatchObject({ stato: "in_corso", stimato: null, inCorso: 300, previsto: 400, differenza: -100 });
    expect(gennaio).toMatchObject({ stato: "futuro", inCorso: null, previsto: 400 });
    expect(s.ultimo?.mese).toBe("2026-12");
    expect(s.chiusi).toBe(1);
  });

  it("la fotografia a mano del mese in corso resta provvisoria", () => {
    const s = serieUtileMensile({ fotografie: [foto("2026-11", 1000, 760), foto("2026-12", 1000, 790)], voci: VOCI, oggi: "2026-12-18" });
    expect(s.punti[3]).toMatchObject({ stato: "in_corso", stimato: null, inCorso: 210 });
    expect(s.chiusi).toBe(1);
  });

  it("un mese senza fotografia in mezzo resta senza punto e viene contato", () => {
    const s = serieUtileMensile({
      fotografie: [foto("2026-09", 1000, 700), foto("2026-11", 1000, 760, [1000, 720])], voci: VOCI, oggi: "2026-12-18",
    });
    expect(stati(s).slice(0, 3)).toEqual(["2026-09:fotografato", "2026-10:mancante", "2026-11:fotografato"]);
    expect(s.punti[1]).toMatchObject({ stimato: null, ricavi: null, previsto: 300 });
    expect(s.punti[2].previsto).toBe(280);
    expect(s.mancanti).toBe(1);
    expect(s.chiusi).toBe(2);
  });

  it("senza date nel piano parte dal primo punto e lascia sei mesi di spazio", () => {
    const s = serieUtileMensile({ fotografie: [foto("2026-11", 500, 400)], voci: [{ mese: null, durataMesi: 1 }], oggi: "2026-12-18" });
    expect(s.conDatePiano).toBe(false);
    expect(s.punti.map((p) => p.mese)).toEqual(["2026-11", "2026-12", "2027-01", "2027-02", "2027-03", "2027-04"]);
    expect(s.punti[0].stimato).toBe(100);
  });

  it("allarga l'asse se i dati escono dal periodo del piano", () => {
    const s = serieUtileMensile({ fotografie: [foto("2026-07", 1, 0), foto("2027-04", 1, 0)], voci: VOCI, oggi: "2027-05-02" });
    expect(s.punti[0].mese).toBe("2026-07");
    expect(s.punti.at(-1)?.mese).toBe("2027-05");
  });

  it("un mese scritto male nel piano non allunga l'asse oltre dieci anni", () => {
    const s = serieUtileMensile({ fotografie: [foto("2026-11", 1, 0)], voci: [{ mese: "2026-01", durataMesi: 1 }, { mese: "2099-01", durataMesi: 1 }], oggi: "2026-12-18" });
    expect(s.punti).toHaveLength(120);
    expect(s.punti.at(-1)?.mese).toBe("2099-01");
  });

  it("arrotonda al centesimo", () => {
    const f = foto("2026-11", 0.3, 0.1, [0.3, 0.2]);
    expect(utileStimato(f)).toBe(0.2);
    expect(utilePrevisto(f)).toBe(0.1);
  });

  it("sceglie le tacche dell'asse tenendo sempre primo e ultimo mese", () => {
    const mesi = Array.from({ length: 30 }, (_, i) => aggiungiMesi("2026-01", i));
    const tacche = tacchePerLarghezza(mesi, 6);
    expect(tacche[0]).toBe("2026-01");
    expect(tacche.at(-1)).toBe("2028-06");
    expect(tacche.length).toBeLessThanOrEqual(7);
    expect(tacchePerLarghezza(mesi.slice(0, 4), 6)).toEqual(mesi.slice(0, 4));
  });
});
