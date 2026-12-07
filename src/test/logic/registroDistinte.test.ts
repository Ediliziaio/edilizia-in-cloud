/**
 * Il registro delle distinte Ri.Ba. (07/12/2026): la logica che decide cosa si
 * guarda per primo e cosa finisce nel CSV da dare a un terzo.
 *
 * I casi veri vengono da Impresa Vulcano: la distinta del 30/09 che quadra a
 * 481,67 €, quella del 07/09 da 14.623,73 € a cui non corrisponde NIENTE, e il
 * finanziamento da 1.593,87 € che torna ogni mese senza nessuna rata nostra.
 */
import { describe, expect, it } from "vitest";
import {
  csvDistinta, etichettaStato, nomeFileDistinta, nomeStrumento, percentualeScarto, periodi,
  differenzaRiga, differenzeConfronto, filtraConfronto, mancaIlDocumento, quotaFornitore, raggruppaConfronto, ricercaUtile, scartoGrave, senzaSpiegazione, sommaRighe,
  tonoRiga, tonoStato, vociRiepilogo,
  type Confronto, type DettaglioDistinta, type FornitoreDistinte, type RigaConfronto, type RigaDistinta, type TotaliRegistro,
} from "@/lib/finance/registroDistinte";

const riga = (p: Partial<RigaDistinta> = {}): RigaDistinta => ({
  movimento_id: "m1", data: "2026-09-30", strumento: "riba",
  importo_banca: 148321.05, riba_nostre: 83, importo_nostro: 148802.72,
  scarto: 481.67, scarto_pct: 0.3, stato: "da_abbinare", senza_rate: false, causale: null, ...p,
});

const totali = (p: Partial<TotaliRegistro> = {}): TotaliRegistro => ({
  distinte: 21, addebitato: 294251.54, nostro: 278590.27, scarto: -15661.27,
  da_abbinare: 6, con_scarto: 2, senza_rate: 6, ...p,
});

describe("quando uno scarto è un problema", () => {
  it("sotto l'euro è arrotondamento", () => {
    expect(scartoGrave(0.99)).toBe(false);
    expect(scartoGrave(-1)).toBe(false);
    expect(scartoGrave(null)).toBe(false);
  });
  it("sopra l'euro no", () => {
    expect(scartoGrave(481.67)).toBe(true);
    expect(scartoGrave(-14623.73)).toBe(true);
  });
});

describe("la distinta che nessuno sa spiegare", () => {
  it("un addebito senza nessuna rata nostra", () => {
    expect(senzaSpiegazione(riga({ senza_rate: true, riba_nostre: 0, importo_banca: 14623.73 }))).toBe(true);
  });
  it("non è «senza rate» una distinta che ha le sue", () => {
    expect(senzaSpiegazione(riga())).toBe(false);
  });
  it("e un addebito a zero non è un mistero: è niente", () => {
    expect(senzaSpiegazione(riga({ senza_rate: true, riba_nostre: 0, importo_banca: 0 }))).toBe(false);
  });
});

describe("il riepilogo in testa", () => {
  it("mette per prima la cosa più grave", () => {
    expect(vociRiepilogo(totali()).map((v) => v.chiave)).toEqual(["senza_rate", "con_scarto", "da_abbinare"]);
  });
  it("tace sulle voci a zero", () => {
    expect(vociRiepilogo(totali({ senza_rate: 0, con_scarto: 0 })).map((v) => v.chiave)).toEqual(["da_abbinare"]);
  });
  it("con tutto a posto non dice niente", () => {
    expect(vociRiepilogo(totali({ senza_rate: 0, con_scarto: 0, da_abbinare: 0 }))).toEqual([]);
    expect(vociRiepilogo(undefined)).toEqual([]);
  });
  it("le distinte senza rate sono gravi, non in attesa", () => {
    expect(vociRiepilogo(totali()).find((v) => v.chiave === "senza_rate")?.tono).toBe("grave");
    expect(vociRiepilogo(totali()).find((v) => v.chiave === "da_abbinare")?.tono).toBe("attesa");
  });
});

describe("gli stati", () => {
  it("hanno un nome in italiano e un tono", () => {
    expect(etichettaStato("con_scarto")).toBe("Non quadra");
    expect(tonoStato("con_scarto")).toBe("grave");
    expect(tonoStato("abbinata")).toBe("quieto");
  });
});

describe("i periodi pronti", () => {
  const p = periodi(new Date(2026, 11, 7)); // 07/12/2026
  it("«questo mese» è il mese intero, non da oggi", () => {
    expect(p[0]).toMatchObject({ dal: "2026-12-01", al: "2026-12-31" });
  });
  it("«mese scorso» è novembre per intero", () => {
    expect(p[1]).toMatchObject({ dal: "2026-11-01", al: "2026-11-30" });
  });
  it("«ultimi 3 mesi» parte da ottobre", () => {
    expect(p[2]).toMatchObject({ dal: "2026-10-01", al: "2026-12-31" });
  });
  it("e l'anno è quello corrente", () => {
    expect(p[3]).toMatchObject({ etichetta: "Anno 2026", dal: "2026-01-01", al: "2026-12-31" });
  });
  it("a gennaio «mese scorso» è dicembre dell'anno prima", () => {
    expect(periodi(new Date(2027, 0, 15))[1]).toMatchObject({ dal: "2026-12-01", al: "2026-12-31" });
  });
});

describe("il CSV da dare al commercialista", () => {
  const dettaglio = (effetti: DettaglioDistinta["effetti"]): DettaglioDistinta => ({
    trovata: true, testa: riga(), effetti, documenti: [], correzioni: [],
  });
  const effetto = (p: Partial<DettaglioDistinta["effetti"][number]> = {}): DettaglioDistinta["effetti"][number] => ({
    rata_id: "r1", scadenza: "2026-09-30", importo: 305, stato: "da_pagare", pagata_il: null,
    numero_rata: 1, fornitore: "AMSA DI SALONNA", fattura: "123", data_fattura: "2026-07-31",
    commessa: "26000025-VIA GALLINA", costo: null, ...p,
  });

  it("porta la testa con l'addebito, il nostro e lo scarto", () => {
    const csv = csvDistinta(dettaglio([effetto()]));
    expect(csv).toContain("Distinta del;2026-09-30;RIBA");
    expect(csv).toContain("Addebitato dalla banca;148321,05");
    expect(csv).toContain("Nelle nostre Ri.Ba.;148802,72;83 effetti");
    expect(csv).toContain("Scarto;481,67");
  });

  it("una riga per effetto, con fornitore, fattura e commessa", () => {
    const csv = csvDistinta(dettaglio([effetto()]));
    expect(csv).toContain("AMSA DI SALONNA;123;2026-07-31;26000025-VIA GALLINA;2026-09-30;305,00;da_pagare");
  });

  it("chiude col totale degli effetti", () => {
    const csv = csvDistinta(dettaglio([effetto({ importo: 305 }), effetto({ rata_id: "r2", importo: 1234.56 })]));
    expect(csv.trimEnd().endsWith("Totale;;;;;1539,56")).toBe(true);
  });

  it("il punto e virgola nel nome del fornitore non spacca le colonne", () => {
    const csv = csvDistinta(dettaglio([effetto({ fornitore: 'ROSSI; "FIGLI" & C.' })]));
    expect(csv).toContain('"ROSSI; ""FIGLI"" & C."');
  });

  it("e una formula in un campo non si esegue aprendo il file", () => {
    const csv = csvDistinta(dettaglio([effetto({ fornitore: "=SOMMA(A1:A9)" })]));
    expect(csv).not.toMatch(/;=SOMMA/);
  });

  it("un campo mancante resta vuoto, non diventa «null»", () => {
    const csv = csvDistinta(dettaglio([effetto({ commessa: null, fattura: null })]));
    expect(csv).not.toContain("null");
  });

  it("il nome del file dice strumento e data", () => {
    expect(nomeFileDistinta(dettaglio([]))).toBe("distinta-riba-2026-09-30.csv");
  });
});

describe("il colore di una riga", () => {
  it("una abbinata resta quieta anche con uno scarto sopra l'euro", () => {
    // 30/09: +481,67 € su 148.321,05 € addebitati. Non è un allarme.
    expect(tonoRiga(riga({ stato: "abbinata" }))).toBe("quieto");
  });
  it("una da abbinare con uno scarto vero è in attesa, non grave", () => {
    expect(tonoRiga(riga({ stato: "da_abbinare", scarto: 8866.46 }))).toBe("attesa");
  });
  it("una senza nessuna Ri.Ba. nostra è grave, qualunque sia lo stato", () => {
    expect(tonoRiga(riga({ stato: "da_abbinare", senza_rate: true, riba_nostre: 0, importo_nostro: 0 }))).toBe("grave");
  });
  it("e uno scarto da arrotondamento non colora niente", () => {
    expect(tonoRiga(riga({ stato: "con_scarto", scarto: 0.4 }))).toBe("quieto");
  });
});

describe("come si scrive lo strumento", () => {
  it("«riba» è «Ri.Ba.», «rid» è «RID»", () => {
    expect(nomeStrumento("riba")).toBe("Ri.Ba.");
    expect(nomeStrumento("rid")).toBe("RID");
  });
});

describe("la percentuale accanto allo scarto", () => {
  it("all'italiana, con la virgola", () => {
    expect(percentualeScarto(riga({ scarto: 481.67, scarto_pct: 0.3 }))).toBe("+0,3%");
  });
  it("senza decimali quando è grande", () => {
    expect(percentualeScarto(riga({ scarto: 8866.46, scarto_pct: 19.4 }))).toBe("+19%");
  });
  it("tace sul -100%, che ripete solo «non c'è niente di nostro»", () => {
    expect(percentualeScarto(riga({ scarto: -14623.73, scarto_pct: -100 }))).toBeNull();
  });
  it("e tace sugli arrotondamenti", () => {
    expect(percentualeScarto(riga({ scarto: 0.4, scarto_pct: 0.01 }))).toBeNull();
    expect(percentualeScarto(riga({ scarto_pct: null }))).toBeNull();
  });
});

describe("il totale delle righe che si vedono", () => {
  it("somma addebito, nostro e scarto", () => {
    const s = sommaRighe([
      riga({ importo_banca: 6483.08, importo_nostro: 0, scarto: -6483.08 }),
      riga({ movimento_id: "m2", importo_banca: 1141.16, importo_nostro: 0, scarto: -1141.16 }),
    ]);
    expect(s.addebitato).toBeCloseTo(7624.24, 2);
    expect(s.nostro).toBe(0);
    expect(s.scarto).toBeCloseTo(-7624.24, 2);
  });
  it("uno scarto nullo vale zero, non NaN", () => {
    expect(sommaRighe([riga({ scarto: null })]).scarto).toBe(0);
  });
  it("e su un elenco vuoto è tutto zero", () => {
    expect(sommaRighe([])).toEqual({ addebitato: 0, nostro: 0, scarto: 0 });
  });
});

describe("il confronto: dove sta la differenza", () => {
  // I numeri sono quelli della distinta del 30/09 di Impresa Vulcano.
  const rigaC = (p: Partial<RigaConfronto> = {}): RigaConfronto => ({
    chiave: "k", stato: "abbinata", famiglia: null, azione: null, automatica: false,
    nostro: null, loro: null, scarto: 0, prova: null, ...p,
  });
  const nostro = (importo: number, fornitore = "CANDIANI SRL", numero_fattura = "838") =>
    ({ rata_id: "r", fornitore, numero_fattura, numero_rata: 1, scadenza: "2026-09-30", importo });
  const loro = (importo: number, fornitore = "IMBERTI SPA", numero = "V2-1177") =>
    ({ effetto_id: "e", numero, fornitore, importo, riga: 1, documento: "RIBA 30-09.xlsx" });
  const confronto = (p: Partial<Confronto> = {}): Confronto => ({
    strumento: "riba", data: "2026-09-30", importo_banca: 148321.05, residuo: 148321.05,
    riconciliato: false, altri_addebiti_quel_giorno: 1, nostro: 148802.72, loro: 148934.86,
    scarto_banca: -481.67, scarto_documenti: -613.81, da_decidere: 2, documenti: [], righe: [], ...p,
  });

  it("mette ogni riga nel suo gruppo", () => {
    const g = raggruppaConfronto([
      rigaC({ chiave: "a", stato: "abbinata" }),
      rigaC({ chiave: "b", stato: "da_decidere" }),
      rigaC({ chiave: "c", stato: "spiegata" }),
      rigaC({ chiave: "d", stato: "da_decidere" }),
    ]);
    expect(g.da_decidere.map((r) => r.chiave)).toEqual(["b", "d"]);
    expect(g.spiegata).toHaveLength(1);
    expect(g.abbinata).toHaveLength(1);
  });

  it("su niente dà tre gruppi vuoti, non undefined", () => {
    expect(raggruppaConfronto(undefined)).toEqual({ da_decidere: [], spiegata: [], abbinata: [] });
  });

  it("lo scarto va nello stesso verso del registro: nostro meno banca", () => {
    // `distinta_confronto` lo dà come banca − nostro: due segni per lo stesso
    // scarto nella stessa finestra non se li merita nessuno.
    expect(differenzeConfronto(confronto()).scartoBanca).toBeCloseTo(481.67, 2);
    expect(differenzeConfronto(confronto()).scartoDocumenti).toBeCloseTo(613.81, 2);
  });

  it("le righe da decidere si contano e si sommano in valore assoluto", () => {
    // Una rata nostra da 10.580 € che nel documento non c'è e un effetto loro
    // da 1.842,40 € che non è nostro sono due problemi, non uno da 8.737,60 €.
    const d = differenzeConfronto(confronto({ righe: [
      rigaC({ chiave: "x", stato: "da_decidere", nostro: nostro(10580) }),
      rigaC({ chiave: "y", stato: "da_decidere", loro: loro(1842.4) }),
      rigaC({ chiave: "z", stato: "spiegata", nostro: nostro(2440), loro: loro(2000) }),
    ] }));
    expect(d.daDecidere).toBe(2);
    expect(d.importoDaDecidere).toBeCloseTo(12422.4, 2);
  });

  it("la differenza di una riga nasce dalle due colonne accanto, non dallo scarto", () => {
    // Se la colonna dicesse `scarto` potrebbe contraddire i due numeri che le
    // stanno di fianco: il lettore li somma a occhio e trova un terzo numero.
    expect(differenzaRiga(rigaC({ nostro: nostro(10580), scarto: 7 }))).toBeCloseTo(10580, 2);
    expect(differenzaRiga(rigaC({ loro: loro(1842.4) }))).toBeCloseTo(-1842.4, 2);
    expect(differenzaRiga(rigaC({ nostro: nostro(2440), loro: loro(2000) }))).toBeCloseTo(440, 2);
    expect(differenzaRiga(rigaC())).toBe(0);
  });

  it("la ricerca guarda i due lati: fornitore e numero, nostro o loro", () => {
    const righe = [
      rigaC({ chiave: "a", nostro: nostro(100, "CANDIANI SRL", "838") }),
      rigaC({ chiave: "b", loro: loro(200, "IMBERTI SPA", "V2-1177") }),
      rigaC({ chiave: "c", nostro: nostro(300, "BLEMAR SRL", "13126") }),
    ];
    expect(filtraConfronto(righe, "candiani").map((r) => r.chiave)).toEqual(["a"]);
    expect(filtraConfronto(righe, "v2-11").map((r) => r.chiave)).toEqual(["b"]);
    expect(filtraConfronto(righe, "13126").map((r) => r.chiave)).toEqual(["c"]);
    expect(filtraConfronto(righe, "  ").map((r) => r.chiave)).toEqual(["a", "b", "c"]);
    expect(filtraConfronto(righe, "zzz")).toEqual([]);
  });

  it("senza confronto non inventa numeri", () => {
    expect(differenzeConfronto(undefined)).toEqual({ scartoBanca: 0, scartoDocumenti: 0, daDecidere: 0, importoDaDecidere: 0 });
  });
});

describe("manca il documento della banca", () => {
  // Trovato guardando la distinta vera del 30/09 di Impresa Vulcano: nessun
  // documento caricato, 83 righe tutte «risulta solo a noi», e la pagina
  // chiedeva 83 decisioni per un passo che manca una volta sola.
  const rigaN = (i: number, con_loro = false): RigaConfronto => ({
    chiave: `nos:${i}`, stato: "da_decidere", famiglia: "nostra_rata_in_piu",
    azione: "accetta_senza_modifica", automatica: false, scarto: -100, prova: null,
    nostro: { rata_id: `r${i}`, fornitore: "CANDIANI SRL", numero_fattura: "838", numero_rata: 1, scadenza: "2026-09-30", importo: 100 },
    loro: con_loro ? { effetto_id: "e", numero: "V2-1177", fornitore: "CANDIANI SRL", importo: 100, riga: 1, documento: "RIBA 30-09.xlsx" } : null,
  });
  const senzaLoro = (n: number): Confronto => ({
    strumento: "riba", data: "2026-09-30", importo_banca: 148321.05, residuo: 148321.05,
    riconciliato: false, altri_addebiti_quel_giorno: 2, nostro: 148802.72, loro: 0,
    scarto_banca: -481.67, scarto_documenti: 148321.05, da_decidere: n,
    documenti: [], righe: Array.from({ length: n }, (_, i) => rigaN(i)),
  });

  it("riconosce la distinta senza documento: nessuna riga ha un «loro»", () => {
    expect(mancaIlDocumento(senzaLoro(83))).toBe(true);
  });

  it("con un documento caricato non è più quel caso, anche se le righe restano da decidere", () => {
    const c = senzaLoro(3);
    expect(mancaIlDocumento({ ...c, documenti: [{
      id: "d1", nome_file: "RIBA 30-09.xlsx", genere: "distinta", via_lettura: "excel",
      importo_totale: 148321.05, effetti: 83, caricato_il: "2026-10-01", nota: null,
    }] })).toBe(false);
  });

  it("una sola riga con il suo effetto basta a dire che il documento c'è", () => {
    const c = senzaLoro(3);
    c.righe[1] = rigaN(1, true);
    expect(mancaIlDocumento(c)).toBe(false);
  });

  it("una distinta senza righe non è «senza documento»: non c'è niente da dire", () => {
    expect(mancaIlDocumento(senzaLoro(0))).toBe(false);
    expect(mancaIlDocumento(undefined)).toBe(false);
  });
});

describe("le distinte viste per fornitore", () => {
  // I numeri sono quelli veri di Impresa Vulcano sul trimestre: CANDIANI
  // 70.495,00 € in 14 Ri.Ba. e 2 distinte, su 278.632,97 € in tutto.
  const f = (totale: number, p: Partial<FornitoreDistinte> = {}): FornitoreDistinte => ({
    supplier_id: "s1", fornitore: "CANDIANI SRL", rate: 14, distinte: 2, totale, ultima: "2026-11-02", ...p,
  });

  it("la barra dice quanto pesa un fornitore sul totale", () => {
    expect(quotaFornitore(f(70495), 278632.97)).toBe(25);
    expect(quotaFornitore(f(278632.97), 278632.97)).toBe(100);
  });

  it("su un totale a zero non divide per zero", () => {
    expect(quotaFornitore(f(70495), 0)).toBe(0);
  });

  it("un fornitore più grande del totale non sfonda la barra", () => {
    // Può capitare filtrando: il totale arriva da una query, la riga da un'altra.
    expect(quotaFornitore(f(400000), 278632.97)).toBe(100);
  });

  it("una ricerca di una lettera non si manda: tornerebbe tutto", () => {
    expect(ricercaUtile("a")).toBe(false);
    expect(ricercaUtile(" ")).toBe(false);
    expect(ricercaUtile("")).toBe(false);
  });

  it("due lettere bastano, e un numero vale sempre: «838» è una fattura", () => {
    expect(ricercaUtile("ca")).toBe(true);
    expect(ricercaUtile("838")).toBe(true);
    expect(ricercaUtile("10580,00")).toBe(true);
    expect(ricercaUtile("CANDIANI")).toBe(true);
  });
});
