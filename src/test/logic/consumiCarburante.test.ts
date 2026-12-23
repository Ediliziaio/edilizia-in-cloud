import { describe, expect, it } from "vitest";
import { consumi, costoPerMese, meseSenzaFile, ultimiTreMesi } from "@/lib/mezzi/consumi";
import type { Pedaggio } from "@/lib/mezzi/pedaggi";

let n = 0;
const r = (giorno: string, litri: number | null, km: number | null, x: Partial<Pedaggio> = {}): Pedaggio => ({
  id: `r${++n}`, lotto: "l", giorno, ora: "08:00", apparato: null, targa: null, entrata: null, uscita: null, descrizione: null,
  importo: Math.round((litri ?? 10) * 1.7 * 100) / 100, litri, km, mezzo_id: "m1", destinazione: "generale", order_id: null, ...x });

describe("consumi dal file della carta carburante", () => {
  it("media sui pieni: il primo serve solo come partenza", () => {
    const [c] = consumi([r("2026-10-01", 60, 10_000), r("2026-10-08", 50, 10_500), r("2026-10-15", 40, 10_900)]);
    expect(c).toMatchObject({ km: 900, media: 10, litri: 150, segnali: [] });
  });
  it("un rifornimento senza chilometri conta i litri, nel tratto dopo", () => {
    expect(consumi([r("2026-10-01", 60, 10_000), r("2026-10-05", 20, null), r("2026-10-08", 30, 10_500)])[0].media).toBe(10);
  });
  it("senza abbastanza chilometri non inventa un consumo", () => {
    expect(consumi([r("2026-10-01", 60, null), r("2026-10-08", 50, null)])[0]).toMatchObject({ media: null, litri: 110 });
    expect(consumi([r("2026-10-01", 60, 100), r("2026-10-08", 50, 150)])[0].media).toBeNull();
  });
  it("una lettura sbagliata si segnala e non rovina la media", () => {
    for (const sbagliata of [900, 990_000]) {
      const [c] = consumi([r("2026-10-01", 60, 10_000), r("2026-10-05", 20, sbagliata), r("2026-10-08", 30, 10_500)]);
      expect(c.media).toBe(10);
      expect(c.segnali.map((s) => s.segnale)).toEqual(["chilometri"]);
    }
  });
  it("due rifornimenti nello stesso giorno, prezzo strano e consumo alto", () => {
    const [c] = consumi([r("2026-09-01", 50, 10_000), r("2026-09-08", 50, 10_500), r("2026-09-15", 50, 11_000), r("2026-09-22", 50, 11_500),
      r("2026-10-05", 90, 12_000), r("2026-10-12", 50, 12_500), r("2026-10-12", 10, 12_500, { ora: "18:00", importo: 40 })], "2026-10-01");
    expect(c.segnali.map((s) => `${s.giorno} ${s.segnale}`)).toEqual(["2026-10-05 consumo_alto", "2026-10-12 due_volte", "2026-10-12 prezzo"]);
    expect(c).toMatchObject({ litri: 150, km: 1000 });
  });
  it("AdBlue, lavaggi e furgoni non riconosciuti restano fuori", () => {
    expect(consumi([r("2026-10-01", 10, 1, { descrizione: "AdBlue" }), r("2026-10-01", null, 1), r("2026-10-01", 40, 1, { mezzo_id: null })])).toEqual([]);
  });
});

describe("costo per furgone e promemoria", () => {
  it("somma per mese solo il furgone chiesto", () => {
    expect(ultimiTreMesi("2027-01-31")).toEqual(["2026-11", "2026-12", "2027-01"]);
    expect(costoPerMese([r("2026-11-02", 10, null), r("2026-11-20", 10, null), r("2026-12-01", 10, null, { mezzo_id: "m2" })], "m1", ["2026-10", "2026-11", "2026-12"])).toEqual([0, 34, 0]);
  });
  it("ricorda il mese mancante solo dal 10 e solo a chi carica già i file", () => {
    const ottobre = [{ giorno: "2026-10-09" }];
    expect(meseSenzaFile(ottobre, "2026-12-22")).toBe("2026-11");
    expect(meseSenzaFile(ottobre, "2026-12-09")).toBeNull();
    expect(meseSenzaFile([...ottobre, { giorno: "2026-11-30" }], "2026-12-22")).toBeNull();
    expect(meseSenzaFile([], "2026-12-22")).toBeNull();
    expect(meseSenzaFile([{ giorno: "2026-12-01" }], "2026-12-22")).toBeNull();
    expect(meseSenzaFile([{ giorno: "2026-11-09" }], "2027-01-15")).toBe("2026-12");
  });
});
