import { describe, expect, it } from "vitest";
import {
  controllaElenco, elencoDaSalvare, lavoroPrivato, leggiCondominio, leggiElencoIncollato, leggiMillesimi, ripartoCondominio, type ElencoProprietari,
} from "@/lib/orders/generali/condominio";

const VUOTO: ElencoProprietari = { tabelle: [], righe: [] };
const contatore = () => { let n = 0; return () => `id${++n}`; };
const MILLE_24 = [41.667, 38.2, 55.13, 29.9, 44.44, 47.1, 36.05, 51.3, 39.99, 42.42, 40.4, 45.5, 33.33, 48.8, 37.7, 52.2, 31.1, 43.21, 46.64, 35.35, 49.49, 34.34, 50.05];
const CON_24 = [...MILLE_24, Math.round((1000 - MILLE_24.reduce((s, x) => s + x, 0)) * 1000) / 1000];
const grezzo = (extra: Record<string, unknown> = {}) => ({
  importi_visibili: true, versione: 3, quote_attive: true, amministratore: null as null,
  proprieta: CON_24.map((_, i) => ({ id: `p${i}`, nome: `Proprietario ${i + 1}`, unita: `Int. ${i + 1}` })),
  tabelle: [
    { id: "gen", nome: "Generale", valori: Object.fromEntries(CON_24.map((v, i) => [`p${i}`, v])) },
    { id: "asc", nome: "Ascensore", valori: { p0: 0, p1: 400, p2: 600 } },
  ],
  lavori: [
    { id: "tetto", cliente: "condo", pattuito: 83333.33, contratto: 83333.33, aliquota: 10, quote_iva: null as null, tabella: null as null },
    { id: "ascensore", cliente: "condo", pattuito: 1000, contratto: 1000, aliquota: 22, quote_iva: null as null, tabella: "asc" },
    { id: "bagno", cliente: "rossi", pattuito: 9000, contratto: 9000, aliquota: 10, quote_iva: null as null, tabella: null as null },
  ],
  versamenti: [{ id: "v1", proprieta: "p0", importo: 1000.5, data: "2026-12-01", nota: null as null }], ...extra,
});

describe("riparto", () => {
  it("24 proprietari: le quote fanno il totale dei lavori al centesimo, IVA compresa e senza i lavori privati", () => {
    const r = ripartoCondominio(leggiCondominio(grezzo())!, "condo");
    expect(r.totale).toBe(91666.66 + 1220);
    expect(r.righe.reduce((s, x) => s + Math.round(x.quota * 100), 0)).toBe(9288666);
    expect(r.divisi.map((d) => [d.lavoro.id, d.tabella.nome])).toEqual([["tetto", "Generale"], ["ascensore", "Ascensore"]]);
    expect(r.righe[1].quota).toBeCloseTo(91666.66 * 0.0382 + 488, 1);
  });

  it("un versamento parziale si vede giusto, e uno in più non diventa un ritardo", () => {
    const r = ripartoCondominio(leggiCondominio(grezzo())!, "condo");
    expect(r.righe[0].versato).toBe(1000.5);
    expect(r.righe[0].manca).toBeCloseTo(r.righe[0].quota - 1000.5, 2);
    expect(r.inRitardo).toBe(24);
    const tutto = ripartoCondominio(leggiCondominio(grezzo({ versamenti: [{ id: "v", proprieta: "p0", importo: 99999, data: "2026-12-01" }] }))!, "condo");
    expect(tutto.righe[0].manca).toBeLessThan(0);
    expect(tutto.inRitardo).toBe(23);
  });

  it("con l'IVA mista usa le quote del contratto, e le varianti all'aliquota base", () => {
    const c = leggiCondominio(grezzo({ lavori: [{ id: "x", cliente: "condo", pattuito: 1100, contratto: 1000, aliquota: 10, quote_iva: { version: 1, input_mode: "net", quota_10: 600, quota_22: 400 }, tabella: null }] }))!;
    expect(c.lavori[0].conIva).toBe(660 + 488 + 110);
  });

  it("un lavoro senza millesimi resta fuori e lo dice; senza cliente è del palazzo", () => {
    const r = ripartoCondominio(leggiCondominio(grezzo({ tabelle: [{ id: "gen", nome: "Generale", valori: {} }] }))!, "condo");
    expect(r.nonDivisi.map((l) => l.id)).toEqual(["tetto", "ascensore"]);
    expect(r.totale).toBe(0);
    expect(lavoroPrivato(null, "condo")).toBe(false);
    expect(lavoroPrivato("rossi", "condo")).toBe(true);
  });
});

describe("incolla da Excel", () => {
  it("24 righe con titoli, due tabelle e la riga del totale", () => {
    const testo = ["Int.\tScala\tProprietario\tMillesimi generali\tTab. Ascensore", ...CON_24.map((v, i) => `${i + 1}\tA\tRossi ${i + 1}\t${String(v).replace(".", ",")}\t${i ? "" : "1.000"}`), "\t\tTOTALE\t1.000,00\t1.000"].join("\r\n");
    const e = leggiElencoIncollato(testo, VUOTO, contatore())!;
    expect(e.righe).toHaveLength(24);
    expect(e.righe[4]).toMatchObject({ nome: "Rossi 5", unita: "Int. 5, Scala A" });
    expect(e.tabelle.map((t) => t.nome)).toEqual(["Generali", "Ascensore"]);
    expect(controllaElenco(e).totali.map((t) => [t.totale, t.giusto])).toEqual([[1000, true], [1000, true]]);
    expect(elencoDaSalvare(e).p_proprieta[1]).toMatchObject({ nome: "Rossi 2", unita: "Int. 2, Scala A", valori: { [e.tabelle[0].id]: 38.2 } });
  });

  it("senza titoli: il numero progressivo è l'interno, il testo è il nome", () => {
    const e = leggiElencoIncollato("1\tBianchi Anna\t400,5\n2\tVerdi srl\t599,5", VUOTO, contatore())!;
    expect(e.righe.map((r) => [r.unita, r.nome, Object.values(r.valori)[0]])).toEqual([["1", "Bianchi Anna", "400,5"], ["2", "Verdi srl", "599,5"]]);
    const f = leggiElencoIncollato("3\tBianchi Anna\t400\n7\tVerdi srl\t600", VUOTO, contatore())!;
    expect(f.tabelle).toHaveLength(1);
    expect(f.righe[1].unita).toBe("7");
  });

  it("dice se i millesimi non fanno 1.000 e quali numeri non si leggono", () => {
    const e = leggiElencoIncollato("Nome\tMillesimi\nRossi\t400\nBianchi\t590\nVerdi\tboh", VUOTO, contatore())!;
    const c = controllaElenco(e);
    expect(c.totali[0]).toMatchObject({ totale: 990, giusto: false });
    expect(c.sbagliate.size).toBe(1);
  });

  it("incollando di nuovo, chi c'era tiene il suo posto", () => {
    const primo = leggiElencoIncollato("Nome\tMillesimi\nRossi Mario\t400\nBianchi\t600", VUOTO, contatore())!;
    const dopo = leggiElencoIncollato("Nome\tMillesimi\nBIANCHI\t500\nRossi  Mario\t400\nNuovo\t100", primo, () => "nuovo")!;
    expect(dopo.tabelle[0].id).toBe(primo.tabelle[0].id);
    expect(dopo.righe.map((r) => r.id)).toEqual([primo.righe[1].id, primo.righe[0].id, "nuovo"]);
  });

  it("una persona che si chiama Somma o una ditta non spariscono", () => {
    const e = leggiElencoIncollato("Rossi\t300\nDitta Bianchi\t\nSomma Giuseppe\t700\nTot.\t1000", VUOTO, contatore())!;
    expect(e.righe.map((r) => r.nome)).toEqual(["Rossi", "Ditta Bianchi", "Somma Giuseppe"]);
  });

  it("metri quadri e rendita non diventano millesimi", () => {
    const e = leggiElencoIncollato("Nome\tMq\tRendita\tMillesimi\tPosti\nRossi\t80\t500\t400‰\t2\nBianchi\t120\t700\t600‰\t1", VUOTO, contatore())!;
    expect(e.tabelle.map((t) => t.nome)).toEqual(["Generale"]);
    expect(controllaElenco(e)).toMatchObject({ totali: [{ totale: 1000, giusto: true }], senzaNome: 0 });
  });

  it("incollando il solo foglio delle scale, la tabella generale resta", () => {
    const primo = leggiElencoIncollato("Nome\tMillesimi\nRossi\t400\nBianchi\t600", VUOTO, contatore())!;
    const dopo = leggiElencoIncollato("Nome\tTab. Scale\nBianchi\t1000\nRossi\t0", primo, () => "scale")!;
    expect(dopo.tabelle.map((t) => t.nome)).toEqual(["Generale", "Scale"]);
    expect(dopo.righe.map((r) => Object.values(r.valori).sort())).toEqual([["1000", "600"], ["0", "400"]]);
  });

  it("legge i millesimi col punto e con la virgola, e rifiuta quello che non lo è", () => {
    expect(["41,667", "41.667", "0.567", "1.000", "1000", "125"].map(leggiMillesimi)).toEqual([41.667, 41.667, 0.567, 1000, 1000, 125]);
    expect(["", "-3", "1200", "abc"].map(leggiMillesimi)).toEqual([null, null, null, null]);
    expect(leggiElencoIncollato("una frase qualsiasi", VUOTO, contatore())).toBeNull();
  });
});
