import { describe, expect, it } from "vitest";
import { bilancioCee, bilancioDiVerifica, htmlBilancioCee, saldiPerConto, vociDiDettaglio } from "@/lib/contabilita/bilancioCee";
import type { ContoContabile, Scrittura } from "@/lib/contabilita/libroGiornale";

const c = (id: string, codice: string, natura: ContoContabile["natura"], sezione: "SPA" | "SPP" | "CE", voce: string): ContoContabile => ({
  id, codice, descrizione: id, natura, sezione_cee: sezione, voce_cee: voce, mastro_id: null, movimentabile: true, attivo: true,
});
const conti = [
  c("banca", "06.01", "attivo", "SPA", "C.IV.1"),
  c("clienti", "05.01", "attivo", "SPA", "C.II.1"),
  c("attrezzature", "02.03", "attivo", "SPA", "B.II.3"),
  c("fondo", "02.92", "attivo", "SPA", "B.II.3"),
  c("capitale", "10.01", "passivo", "SPP", "A.I"),
  c("fornitori", "13.04", "passivo", "SPP", "D.7"),
  c("ivaVendite", "13.10", "passivo", "SPP", "D.12"),
  c("ricavi", "20.01", "ricavo", "CE", "A.1"),
  c("materiali", "30.01", "costo", "CE", "B.6"),
  c("ammortamento", "30.21", "costo", "CE", "B.10.b"),
  c("interessiAttivi", "40.01", "ricavo", "CE", "C.16"),
  c("interessiPassivi", "40.02", "costo", "CE", "C.17"),
];
let n = 0;
const s = (righe: Array<[string, number, number]>, data = "2026-03-01"): Scrittura => ({
  id: `s${++n}`, esercizio: 2026, numero: n, data_registrazione: data, causale: "x", descrizione: null,
  documento_numero: null, documento_data: null, origine: "manuale", storno_di: null,
  contabilita_righe: righe.map(([conto_id, dare, avere], i) => ({ riga: i + 1, conto_id, dare, avere, descrizione: null as string | null })),
});
const scritture = [
  s([["banca", 10000, 0], ["capitale", 0, 10000]]),
  s([["clienti", 12200, 0], ["ricavi", 0, 10000], ["ivaVendite", 0, 2200]]),
  s([["materiali", 4000, 0], ["fornitori", 0, 4000]]),
  s([["attrezzature", 5000, 0], ["banca", 0, 5000]]),
  s([["ammortamento", 500, 0], ["fondo", 0, 500]]),
  s([["banca", 30, 0], ["interessiAttivi", 0, 30]]),
  s([["interessiPassivi", 130, 0], ["banca", 0, 130]]),
];

describe("bilancio dalle scritture", () => {
  const saldi = saldiPerConto(scritture, conti);
  it("il bilancio di verifica quadra", () => {
    const v = bilancioDiVerifica(saldi);
    expect(v.quadra).toBe(true);
    expect(v.saldiDare).toBe(v.saldiAvere);
  });
  it("l'utile è ricavi meno costi, con la gestione finanziaria", () => {
    const b = bilancioCee(saldi);
    // 10.000 - 4.000 - 500 + 30 - 130
    expect(b.utile).toBe(5400);
  });
  it("attivo e passivo si pareggiano con l'utile nel netto, il fondo riduce le attrezzature", () => {
    const b = bilancioCee(saldi);
    expect(b.totaleAttivo).toBe(b.totalePassivo);
    expect(b.attivo.find((r) => r.codice === "B.II.3")?.valore).toBe(4500);
    expect(b.passivo.find((r) => r.codice === "A.IX")?.valore).toBe(5400);
    expect(b.vociNonIndicate).toEqual([]);
  });
  it("il foglio CEE porta le tre parti", () => {
    const html = htmlBilancioCee({ azienda: { ragione_sociale: "Prova" }, bilancio: bilancioCee(saldi), periodo: "Esercizio 2026" });
    expect(html).toContain("STATO PATRIMONIALE");
    expect(html).toContain("CONTO ECONOMICO");
    expect(html).toContain("5.400,00");
  });
  it("finoAl esclude le scritture successive", () => {
    const parziali = saldiPerConto([...scritture, s([["banca", 1, 0], ["capitale", 0, 1]], "2026-12-31")], conti, "2026-06-30");
    expect(parziali.find((x) => x.conto.id === "capitale")?.saldo).toBe(-10000);
  });
  it("un conto economico senza voce CEE entra lo stesso nell'utile, e il bilancio pareggia", () => {
    const senzaVoce: ContoContabile = { ...c("varie", "30.99", "costo", "CE", ""), sezione_cee: null, voce_cee: null };
    const strano = c("strano", "30.98", "costo", "CE", "B7");
    const tutte = [...scritture, s([["varie", 100, 0], ["banca", 0, 100]]), s([["strano", 50, 0], ["banca", 0, 50]])];
    const b = bilancioCee(saldiPerConto(tutte, [...conti, senzaVoce, strano]));
    expect(b.utile).toBe(5250);
    expect(b.totaleAttivo).toBe(b.totalePassivo);
    expect(b.contoEconomico.find((r) => r.codice === "?")?.valore).toBe(-150);
    expect(b.contoEconomico.find((r) => r.codice === "ANTE")?.valore).toBe(5250);
    // Si dice quale conto, non solo «?» (24/11/2026: a Scavolo il messaggio era «C.E. ?.»).
    expect(b.vociNonIndicate).toEqual(expect.arrayContaining([expect.stringMatching(/^C\.E\. senza voce \(30\.99 /), "C.E. voce B7 (30.98 strano)"]));
  });
});

describe("saldi di segno contrario: i compensi fra partite sono vietati (art. 2423-ter)", () => {
  const altri = [
    ...conti,
    c("cassa", "06.02", "attivo", "SPA", "C.IV.3"),
    c("acconti", "13.03", "passivo", "SPP", "D.6"),
    c("erario", "13.11", "passivo", "SPP", "D.12"),
    { ...c("mutuo", "2590", "passivo", "SPP", "D.4"), codice_standard: "13.02" },
    c("scoperto", "13.01", "passivo", "SPP", "D.4"),
  ];
  const valore = (righe: Array<{ codice: string; valore: number; livello: string }>, codice: string) =>
    righe.find((r) => r.codice === codice && r.livello === "voce")?.valore;
  // Capitale 10.000 in banca, poi 14.000 pagati a un fornitore a cui se ne dovevano 5.000.
  const movimenti = [
    s([["banca", 10000, 0], ["capitale", 0, 10000]]),
    s([["materiali", 5000, 0], ["fornitori", 0, 5000]]),
    s([["fornitori", 14000, 0], ["banca", 0, 14000]]),
  ];

  it("la banca in rosso è un debito verso la banca, il fornitore pagato di più è un credito", () => {
    const b = bilancioCee(saldiPerConto(movimenti, altri));
    expect(valore(b.attivo, "C.IV.1")).toBeUndefined();
    expect(valore(b.passivo, "D.4")).toBe(4000);
    expect(valore(b.passivo, "D.7")).toBeUndefined();
    expect(valore(b.attivo, "C.II.5-quater")).toBe(9000);
    // Attivo e passivo crescono insieme: il pareggio e l'utile non cambiano.
    expect(b.totaleAttivo).toBe(9000);
    expect(b.totalePassivo).toBe(9000);
    expect(b.utile).toBe(-5000);
  });

  it("clienti, erario, acconti e finanziamenti passano alla voce corrispondente dell'altro lato", () => {
    const b = bilancioCee(saldiPerConto([
      s([["banca", 100, 0], ["clienti", 0, 100]]),
      s([["erario", 20, 0], ["banca", 0, 20]]),
      s([["acconti", 30, 0], ["banca", 0, 30]]),
      s([["mutuo", 40, 0], ["banca", 0, 40]]),
      s([["scoperto", 5, 0], ["banca", 0, 5]]),
    ], altri));
    expect(valore(b.passivo, "D.6")).toBe(100);
    expect(valore(b.attivo, "C.II.5-bis")).toBe(20);
    expect(valore(b.attivo, "C.II.1")).toBe(30);
    // Un finanziamento restituito di troppo non è denaro in banca; lo scoperto rientrato sì.
    expect(valore(b.attivo, "C.II.5-quater")).toBe(40);
    expect(valore(b.attivo, "C.IV.1")).toBe(5 + 5);
    expect(b.totaleAttivo).toBe(b.totalePassivo);
  });

  it("fondi ammortamento, perdite nel netto e cassa sotto zero restano dove sono", () => {
    const b = bilancioCee(saldiPerConto([
      s([["attrezzature", 100, 0], ["cassa", 0, 100]]),
      s([["ammortamento", 300, 0], ["fondo", 0, 300]]),
      s([["capitale", 50, 0], ["cassa", 0, 50]]),
    ], altri));
    expect(valore(b.attivo, "B.II.3")).toBe(-200);
    expect(valore(b.attivo, "C.IV.3")).toBe(-150);
    expect(valore(b.passivo, "A.I")).toBe(-50);
    expect(valore(b.passivo, "D.4")).toBeUndefined();
    expect(b.totaleAttivo).toBe(b.totalePassivo);
  });
});

describe("voce generica", () => {
  const generico = [...conti, c("debito", "13.99", "passivo", "SPP", "D"), c("onere", "40.99", "costo", "CE", "C"), c("tfr", "12.01", "passivo", "SPP", "C")];
  const b = bilancioCee(saldiPerConto([
    s([["banca", 700, 0], ["debito", 0, 700]]),
    s([["onere", 30, 0], ["banca", 0, 30]]),
    s([["materiali", 80, 0], ["tfr", 0, 80]]),
  ], generico));

  it("l'importo ha una sua riga e si dice quale conto sistemare", () => {
    expect(b.passivo.filter((r) => r.codice === "D")).toEqual([
      { codice: "D", etichetta: "D) Debiti", valore: 700, livello: "sezione" },
      { codice: "D", etichetta: "senza voce di dettaglio", valore: 700, livello: "voce" },
    ]);
    expect(b.vociNonIndicate).toEqual(expect.arrayContaining(["Passivo voce D senza dettaglio (13.99 debito)", "C.E. voce C senza dettaglio (40.99 onere)"]));
    // Il TFR è una voce intera: niente avviso.
    expect(b.vociNonIndicate.join()).not.toContain("tfr");
  });

  it("nel conto economico non conta due volte", () => {
    expect(b.contoEconomico.filter((r) => r.codice === "C")).toEqual([expect.objectContaining({ livello: "sezione", valore: 0 })]);
    expect(b.contoEconomico.find((r) => r.codice === "?")?.valore).toBe(-30);
    expect(b.utile).toBe(-110);
    expect(b.totaleAttivo).toBe(b.totalePassivo);
  });

  it("le voci fra cui scegliere sono quelle in cui si divide la voce del mastro", () => {
    expect(vociDiDettaglio("SPP", "D").map((v) => v.codice)).toContain("D.12");
    expect(vociDiDettaglio("CE", "C").map((v) => v.codice)).toEqual(["C.16", "C.17"]);
    expect(vociDiDettaglio("SPP", "C")).toEqual([]);
    expect(vociDiDettaglio("CE", null)).toEqual([]);
  });
});

describe("chiusura dell'esercizio", () => {
  it("il bilancio dell'anno si legge senza l'epilogo di chiusura né il suo storno", () => {
    const utileConto = c("utile", "10.05", "passivo", "SPP", "A.IX");
    const prima = bilancioCee(saldiPerConto(scritture, conti));
    const chiusura: Scrittura = { ...s([["ricavi", 10000, 0], ["interessiAttivi", 30, 0], ["materiali", 0, 4000], ["ammortamento", 0, 500], ["interessiPassivi", 0, 130], ["utile", 0, 5400]], "2026-12-31"), origine: "chiusura" };
    const storno: Scrittura = { ...s([["ricavi", 0, 10000], ["utile", 5400, 0], ["interessiAttivi", 0, 30], ["materiali", 4000, 0], ["ammortamento", 500, 0], ["interessiPassivi", 130, 0]], "2026-12-31"), origine: "storno", storno_di: chiusura.id };
    const dopo = bilancioCee(saldiPerConto([...scritture, chiusura, storno], [...conti, utileConto]));
    expect(dopo.utile).toBe(prima.utile);
    expect(bilancioCee(saldiPerConto([...scritture, chiusura], [...conti, utileConto])).utile).toBe(prima.utile);
  });
});
