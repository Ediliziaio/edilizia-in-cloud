import { describe, expect, it } from "vitest";
import { daControllare, giornate, leggiGiorno, leggiImporto, leggiOra, leggiRighe, proponi, riepilogo, tabellaDaCsv, tabellaDaFile, trovaTestata, type Pedaggio, type Prova } from "@/lib/mezzi/pedaggi";

const leggi = (csv: string) => { const t = tabellaDaCsv(csv); const h = trovaTestata(t); return { ...leggiRighe(t, h.riga, h.colonne), ...h }; };
const ped = (x: Partial<Pedaggio>): Pedaggio => ({ id: "p", lotto: "l", giorno: "2026-11-10", ora: "08:00", apparato: null, targa: null, entrata: null, uscita: null, descrizione: null, importo: 5, mezzo_id: "f1", destinazione: "da_decidere", order_id: null, ...x });
const prova = (order_id: string, fonte: Prova["fonte"], x: Partial<Prova> = {}): Prova => ({ mezzo_id: "f1", giorno: "2026-11-10", order_id, fonte, ...x });

describe("lettura del file", () => {
  it("salta l'intestazione, legge date e importi italiani e scarta il totale", () => {
    const r = leggi('\ufeffCliente;Demo\r\nPeriodo;novembre\r\n\r\nData uscita;Ora uscita;Targa;Numero apparato;Casello entrata;Casello uscita;Importo netto;Importo IVA inclusa\r\n10/11/2026;08:15;GF 482 KD;0012 345;Milano Est;"Bergamo; Sud";3,28;4,00\r\nTotale;;;;;;3,28;4,00\r\n');
    expect(r.righe).toHaveLength(1);
    expect(r.righe[0]).toMatchObject({ giorno: "2026-11-10", ora: "08:15", targa: "GF482KD", apparato: "0012345", entrata: "Milano Est", uscita: "Bergamo; Sud", importo: 4 });
    expect(r.scartate).toEqual([6]);
  });
  it("data di entrata e di uscita: vale l'uscita, e i caselli non prendono le date", () => {
    const { colonne } = trovaTestata([["Data entrata", "Data uscita", "Entrata", "Uscita", "Importo"]]);
    expect(colonne).toMatchObject({ data: 1, entrata: 2, uscita: 3, importo: 4 });
  });
  it("due passaggi identici restano due, e lo stesso file ha sempre le stesse impronte", () => {
    const csv = "Data;Importo;Targa\n10/11/2026;2,10;AB123CD\n10/11/2026;2,10;AB123CD\n";
    const a = leggi(csv).righe.map((r) => r.impronta);
    expect(new Set(a).size).toBe(2);
    expect(leggi(csv).righe.map((r) => r.impronta)).toEqual(a);
  });
  it("non indovina numeri e date ambigui", () => {
    expect([leggiImporto("1.234,56"), leggiImporto("12.30"), leggiImporto("€ 7,5"), leggiImporto("-2,10"), leggiImporto("1.234"), leggiImporto("abc"), leggiImporto("")]).toEqual([1234.56, 12.3, 7.5, -2.1, null, null, null]);
    expect([leggiGiorno("31/02/2026"), leggiGiorno("5/3/26"), leggiGiorno("2026-03-05T10:00")]).toEqual([null, "2026-03-05", "2026-03-05"]);
    expect([leggiOra("12.11.2026"), leggiOra("12.11.2026 08.30"), leggiOra("2026-03-05T10:05:00")]).toEqual([null, "08:30", "10:05"]);
  });
  it("legge un Excel vero, con la data in formato data e la tabella nel secondo foglio", async () => {
    const ExcelJS = (await import("exceljs")).default;
    const w = new ExcelJS.Workbook();
    w.addWorksheet("Riepilogo").addRow(["Cliente", "Demo"]);
    const s = w.addWorksheet("Movimenti");
    s.addRow(["Data e ora", "Dispositivo", "Importo"]);
    s.addRow([new Date("2026-11-10T08:15:00Z"), 123456, 4.5]);
    const t = await tabellaDaFile(new File([await w.xlsx.writeBuffer() as BlobPart], "m.xlsx"));
    const h = trovaTestata(t);
    expect(leggiRighe(t, h.riga, h.colonne).righe[0]).toMatchObject({ giorno: "2026-11-10", ora: "08:15", apparato: "123456", importo: 4.5 });
  }, 30_000); // la prima apertura di exceljs è lenta su un computer carico
  it("dice cosa fare con un PDF o un Excel vecchio", async () => {
    await expect(tabellaDaFile(new File(["%PDF-1.4"], "a.csv"))).rejects.toThrow("PDF");
    await expect(tabellaDaFile(new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])], "a.xls"))).rejects.toThrow(".xls");
  });
});

describe("associazione", () => {
  it("sicura solo con un fatto del giorno su un cantiere solo", () => {
    expect(proponi(ped({}), [prova("a", "rapportino"), prova("a", "timbratura"), prova("b", "assegnazione")])).toMatchObject({ certezza: "sicura", order_id: "a" });
    expect(proponi(ped({}), [prova("a", "rapportino"), prova("b", "timbratura")])).toMatchObject({ certezza: "piu_cantieri", order_id: null, candidate: ["a", "b"] });
    expect(proponi(ped({}), [prova("b", "assegnazione")])).toMatchObject({ certezza: "probabile", order_id: "b" });
  });
  it("non prende le prove di un altro giorno o di un altro furgone", () => {
    expect(proponi(ped({}), [prova("a", "rapportino", { giorno: "2026-11-11" }), prova("a", "rapportino", { mezzo_id: "f2" })]).certezza).toBe("senza_prove");
    expect(proponi(ped({ mezzo_id: null }), [prova("a", "rapportino")]).certezza).toBe("senza_furgone");
  });
  it("segnala domenica e notte solo se niente le spiega", () => {
    expect(daControllare({ giorno: "2026-11-15", ora: "10:00" }, "senza_prove")).toBe(true);
    expect(daControllare({ giorno: "2026-11-15", ora: "10:00" }, "sicura")).toBe(false);
    expect(daControllare({ giorno: "2026-11-10", ora: "23:10" }, "probabile")).toBe(true);
    expect(daControllare({ giorno: "2026-11-10", ora: null }, "senza_prove")).toBe(false);
  });
  it("raggruppa per furgone e giorno, tiene separati i Telepass sconosciuti e quadra al centesimo", () => {
    const tutti = [ped({ id: "1", importo: 0.1 }), ped({ id: "2", importo: 0.2 }), ped({ id: "3", mezzo_id: null, apparato: "X" }), ped({ id: "4", mezzo_id: null, apparato: "Y", destinazione: "commessa", order_id: "a", importo: 7.35 })];
    const g = giornate(tutti, []);
    expect(g).toHaveLength(3);
    expect(g.find((x) => x.mezzo_id === "f1")?.totale).toBe(0.3);
    expect(riepilogo(tutti)).toEqual({ commesse: [{ order_id: "a", importo: 7.35 }], generale: 0, daDecidere: 5.3, totale: 12.65 });
    expect(giornate([ped({}), ped({ destinazione: "generale" })], [])[0].destinazione).toBe("mista");
  });
});

describe("carta carburante", () => {
  const csv = "Riepilogo mese;;;;;;;\nData transazione;Ora;Targa;Numero carta;Punto vendita;Prodotto;Litri;Chilometri;Importo totale\n20/11/2026;07:45;GF482KD;7082001234;IP Torino;Gasolio;45,30;120.500;80,15";
  it("legge litri, chilometri, carta e distributore", () => {
    const t = tabellaDaCsv(csv), h = trovaTestata(t, "carburante");
    expect(leggiRighe(t, h.riga, h.colonne).righe).toMatchObject([{ giorno: "2026-11-20", targa: "GF482KD", apparato: "7082001234", uscita: "IP Torino", litri: 45.3, km: 120500, importo: 80.15 }]);
  });
  it("il GPS propone la commessa, ma non contraddice un rapportino", () => {
    expect(proponi(ped({}), [prova("A", "gps")])).toMatchObject({ certezza: "sicura", order_id: "A", fonti: ["gps"] });
    expect(proponi(ped({}), [prova("A", "rapportino"), prova("B", "gps")])).toMatchObject({ order_id: "A", fonti: ["rapportino"] });
    expect(proponi(ped({}), [prova("A", "gps"), prova("B", "gps")])).toMatchObject({ certezza: "piu_cantieri", order_id: null });
  });
});
