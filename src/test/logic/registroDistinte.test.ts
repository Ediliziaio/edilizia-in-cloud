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
  altezzaBarra, capitaleInsoluto, chiHaFatto, csvPeriodo, insolutiDellaDistinta, leggiFiltri, nomeFilePeriodo,
  giroDifferenza, ordinaRighe, periodoDaDettaglio, perMese, prossimoOrdine, salvaFiltri,
  type Confronto, type DettaglioDistinta, type ExportPeriodo, type FornitoreDistinte, type Insoluti,
  type RigaConfronto, type RigaDistinta, type RigaExport, type RigaInsoluto, type TotaliRegistro,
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

/* ===========================================================================
 * Gli insoluti, l'export del periodo, i mesi, l'ordine e la memoria (07/12/2026)
 * Casi veri di Impresa Vulcano: l'insoluto del 01/12 da 8.326,50 € che cita la
 * distinta del 30/11, e la commissione da 8,40 € che lo accompagna.
 * =========================================================================== */

const insoluto = (p: Partial<RigaInsoluto> = {}): RigaInsoluto => ({
  movimento_id: "i1", data: "2026-12-01", importo: 8326.5, commissione: false,
  causale: "Insoluti ri.ba. 30/11/26 000000012671826 P.M. COSTRUZIONI SRL",
  distinta_movimento: "d-3011", distinta_data: "2026-11-30", distinta_strumento: "riba",
  distinte_quel_giorno: 5, ...p,
});

describe("gli insoluti: i soldi che tornano indietro", () => {
  const righe = [
    insoluto(),
    insoluto({ movimento_id: "i2", importo: 8.4, commissione: true, causale: "Comm.su insoluti ri.ba 30/11/26" }),
    insoluto({ movimento_id: "i3", data: "2026-09-01", importo: 1107.15, distinta_movimento: null, distinta_data: null, distinte_quel_giorno: 0 }),
  ];

  it("il capitale non somma le spese bancarie: sono due cose", () => {
    // 8.326,50 + 1.107,15, e NON gli 8,40 € di commissione.
    expect(capitaleInsoluto(righe)).toBeCloseTo(9433.65, 2);
  });

  it("gli insoluti di una distinta sono quelli che puntano a lei", () => {
    const i: Insoluti = { permesso: true, totali: { quanti: 2, importo: 9433.65, commissioni: 8.4 }, righe };
    expect(insolutiDellaDistinta(i, "d-3011").map((r) => r.movimento_id)).toEqual(["i1", "i2"]);
    // Quello di settembre, che la banca non lega a nessuna distinta, non ci entra.
    expect(insolutiDellaDistinta(i, "d-0109")).toEqual([]);
  });

  it("senza distinta aperta non ne attribuisce nessuno", () => {
    const i: Insoluti = { permesso: true, totali: { quanti: 2, importo: 9433.65, commissioni: 8.4 }, righe };
    expect(insolutiDellaDistinta(i, null)).toEqual([]);
    expect(insolutiDellaDistinta(undefined, "d-3011")).toEqual([]);
  });
});

describe("il foglio dell'intero periodo", () => {
  const r = (p: Partial<RigaExport> = {}): RigaExport => ({
    data_distinta: "2026-11-30", strumento: "riba", movimento_id: "d-3011", importo_distinta: 45774.09,
    fornitore: "CANDIANI SRL", numero_fattura: "838", data_fattura: "2026-06-26", numero_rata: 2,
    scadenza: "2026-09-30", importo: 10580, commessa: "25000063-TIEPOLO", iban: null, ...p,
  });
  const e: ExportPeriodo = {
    permesso: true,
    righe: [r(), r({ fornitore: "KLASSE; SRL", numero_fattura: "=CMD()", importo: 326.7 })],
    distinte: [{ movimento_id: "d-3011", data: "2026-11-30", strumento: "riba", importo_banca: 45774.09, causale: null }],
  };

  it("una riga per effetto, con la distinta in testa, e il totale in fondo", () => {
    const righe = csvPeriodo(e, "2026-10-01", "2026-12-31").split("\n");
    expect(righe[0]).toBe("Distinte Ri.Ba. e RID;dal 2026-10-01;al 2026-12-31");
    expect(righe[1]).toBe("Distinte;1;Righe;2");
    expect(righe).toContain("Distinta;Strumento;Fornitore;Fattura;Data fattura;Rata;Scadenza;Importo;Commessa;IBAN");
    expect(righe.some((x) => x.startsWith("2026-11-30;Ri.Ba.;CANDIANI SRL;838;"))).toBe(true);
    expect(righe[righe.length - 1]).toBe("Totale;;;;;;;10906,70");
  });

  it("il punto e virgola nel nome si racchiude e la formula si neutralizza", () => {
    const testo = csvPeriodo(e, "2026-10-01", "2026-12-31");
    expect(testo).toContain('"KLASSE; SRL"');
    expect(testo).not.toContain(";=CMD()");
  });

  it("il nome del file dice il periodo, non «export (3)»", () => {
    expect(nomeFilePeriodo("2026-10-01", "2026-12-31")).toBe("distinte-2026-10-01-2026-12-31.csv");
    expect(nomeFilePeriodo("2026-11-30", "2026-11-30", "pdf")).toBe("distinte-2026-11-30-2026-11-30.pdf");
  });

  it("una distinta sola prende la forma dell'export, così il documento è uno", () => {
    const d: DettaglioDistinta = {
      trovata: true,
      testa: riga({ movimento_id: "d-3011", data: "2026-11-30", importo_banca: 45774.09 }),
      effetti: [{
        rata_id: "r1", scadenza: "2026-11-30", importo: 326.7, stato: "pagata", pagata_il: "2026-11-30",
        numero_rata: 1, fornitore: "AVI MEDICINA DEL LAVORO SRL 750", fattura: "948", data_fattura: "2026-10-02",
        commessa: null, costo: null,
      }],
      documenti: [], correzioni: [],
    };
    const e1 = periodoDaDettaglio(d);
    expect(e1.distinte).toHaveLength(1);
    expect(e1.righe).toHaveLength(1);
    expect(e1.righe[0].fornitore).toBe("AVI MEDICINA DEL LAVORO SRL 750");
    expect(e1.righe[0].data_distinta).toBe("2026-11-30");
  });

  it("un dettaglio senza testa non inventa un documento vuoto", () => {
    expect(periodoDaDettaglio({ trovata: false, effetti: [], documenti: [], correzioni: [] }).righe).toEqual([]);
  });
});

describe("quanto esce al mese", () => {
  const righe = [
    riga({ movimento_id: "a", data: "2026-09-30", importo_banca: 148321.05 }),
    riga({ movimento_id: "b", data: "2026-09-07", importo_banca: 14623.73 }),
    riga({ movimento_id: "c", data: "2026-11-30", importo_banca: 45774.09 }),
  ];

  it("raggruppa per mese e conta le distinte, in ordine di tempo", () => {
    const m = perMese(righe);
    expect(m.map((x) => x.mese)).toEqual(["2026-09", "2026-11"]);
    expect(m[0].importo).toBeCloseTo(162944.78, 2);
    expect(m[0].distinte).toBe(2);
    expect(m[0].etichetta).toBe("set 26");
    expect(m[1].etichetta).toBe("nov 26");
  });

  it("la barra del mese più alto è al 100 %, e nessuna sparisce", () => {
    const m = perMese(righe);
    expect(altezzaBarra(m[0], m)).toBe(100);
    expect(altezzaBarra(m[1], m)).toBe(28);
    expect(altezzaBarra({ mese: "2026-10", etichetta: "ott 26", importo: 0, distinte: 0 }, m)).toBe(2);
  });

  it("una data che non c'è non diventa un mese «undefined»", () => {
    expect(perMese([riga({ data: "" })])).toEqual([]);
  });
});

describe("l'ordine delle colonne", () => {
  const righe = [
    riga({ movimento_id: "a", data: "2026-09-30", importo_banca: 148321.05, importo_nostro: 148802.72, scarto: 481.67 }),
    riga({ movimento_id: "b", data: "2026-09-07", importo_banca: 14623.73, importo_nostro: 0, scarto: -14623.73 }),
    riga({ movimento_id: "c", data: "2026-11-30", importo_banca: 45774.09, importo_nostro: 45774.09, scarto: 0 }),
  ];

  it("il primo clic mette il più grande in cima", () => {
    const o = prossimoOrdine(null, "importo_banca");
    expect(o).toEqual({ colonna: "importo_banca", verso: "giu" });
    expect(ordinaRighe(righe, o).map((r) => r.movimento_id)).toEqual(["a", "c", "b"]);
  });

  it("il secondo gira, il terzo torna all'ordine di serie", () => {
    const giu = prossimoOrdine(null, "importo_banca")!;
    const su = prossimoOrdine(giu, "importo_banca")!;
    expect(su.verso).toBe("su");
    expect(ordinaRighe(righe, su).map((r) => r.movimento_id)).toEqual(["b", "c", "a"]);
    expect(prossimoOrdine(su, "importo_banca")).toBeNull();
    // Senza ordine le righe restano quelle del database, che mette in cima
    // quelle che nessuno sa spiegare.
    expect(ordinaRighe(righe, null)).toBe(righe);
  });

  it("lo scarto si ordina per quanto è grande, non per il segno", () => {
    // −14.623,73 € pesa più di +481,67 €: chiedere «dov'è lo scarto più grosso»
    // e ricevere in cima lo zero sarebbe una risposta sbagliata.
    const o = prossimoOrdine(null, "scarto")!;
    expect(ordinaRighe(righe, o).map((r) => r.movimento_id)).toEqual(["b", "a", "c"]);
  });

  it("la data si ordina come data, non come numero", () => {
    const o = prossimoOrdine(null, "data")!;
    expect(ordinaRighe(righe, o).map((r) => r.movimento_id)).toEqual(["c", "a", "b"]);
  });

  it("cambiare colonna riparte dal più grande", () => {
    const su = prossimoOrdine(prossimoOrdine(null, "importo_banca"), "importo_banca")!;
    expect(prossimoOrdine(su, "scarto")).toEqual({ colonna: "scarto", verso: "giu" });
  });
});

describe("la memoria dei filtri", () => {
  const deposito = () => {
    const m = new Map<string, string>();
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => { m.set(k, v); },
      quante: () => m.size,
    };
  };

  it("quello che si salva si rilegge", () => {
    const d = deposito();
    salvaFiltri({ periodo: "anno", stato: "con_scarto", strumento: "riba", vista: "fornitori" }, d);
    expect(leggiFiltri(d)).toEqual({ periodo: "anno", stato: "con_scarto", strumento: "riba", vista: "fornitori" });
  });

  it("niente salvato: nessun filtro, non un errore", () => {
    expect(leggiFiltri(deposito())).toEqual({});
  });

  it("un deposito con dentro spazzatura non rompe la pagina", () => {
    const d = deposito();
    d.setItem("eic.registro-distinte.filtri", "{non json");
    expect(leggiFiltri(d)).toEqual({});
    d.setItem("eic.registro-distinte.filtri", "42");
    expect(leggiFiltri(d)).toEqual({});
  });

  it("un browser che rifiuta di scrivere non ferma niente", () => {
    expect(() => salvaFiltri({ periodo: "anno" }, { setItem: () => { throw new Error("quota"); } })).not.toThrow();
  });
});

describe("chi ha fatto la correzione", () => {
  it("il nome quando c'è", () => {
    expect(chiHaFatto({ fatta_da_nome: "Mara Bianchi", fatta_da_email: "mara@x.it" })).toBe("Mara Bianchi");
  });

  it("l'email quando il nome manca: meglio un indirizzo che «qualcuno»", () => {
    expect(chiHaFatto({ fatta_da_nome: null, fatta_da_email: "mara@x.it" })).toBe("mara@x.it");
    expect(chiHaFatto({ fatta_da_nome: "   ", fatta_da_email: "mara@x.it" })).toBe("mara@x.it");
  });

  it("senza né nome né email si tace, invece di scrivere «null»", () => {
    expect(chiHaFatto({ fatta_da_nome: null, fatta_da_email: null })).toBeNull();
    expect(chiHaFatto({})).toBeNull();
  });
});

describe("il giro guidato sulla differenza", () => {
  /* La distinta del 30/11 di Impresa Vulcano: 45.774,09 € addebitati, e la
     differenza che resta dopo le righe che hanno già un nome. */
  const riga = (p: Partial<RigaConfronto> = {}): RigaConfronto => ({
    chiave: "k", stato: "abbinata", famiglia: null, azione: null, automatica: false,
    nostro: null, loro: null, scarto: 0, prova: null, ...p,
  });
  const con = (righe: RigaConfronto[], nostroTot: number, residuo = 45774.09): Confronto => ({
    strumento: "riba", data: "2026-11-30", importo_banca: residuo, residuo,
    riconciliato: false, altri_addebiti_quel_giorno: 4, nostro: nostroTot, loro: 0,
    scarto_banca: residuo - nostroTot, scarto_documenti: 0, da_decidere: 0,
    documenti: [], righe,
  });
  const nostro = (importo: number) => ({ rata_id: "r", fornitore: "CANDIANI SRL", numero_fattura: "838", numero_rata: 1, scadenza: "2026-11-30", importo });
  const loro = (importo: number) => ({ effetto_id: "e", numero: "V2", fornitore: "CANDIANI SRL", importo, riga: 1, documento: "d.xlsx" });
  const insoluto = (importo: number, commissione = false): RigaInsoluto => ({
    movimento_id: commissione ? "i2" : "i1", data: "2026-12-01", importo, commissione,
    causale: "Insoluti ri.ba. 30/11/26", distinta_movimento: "d-3011", distinta_data: "2026-11-30",
    distinta_strumento: "riba", distinte_quel_giorno: 5,
  });

  it("dice quanto è già spiegato, quanto aspetta una decisione e quanto resta", () => {
    const g = giroDifferenza(con([
      riga({ chiave: "a", stato: "spiegata", nostro: nostro(2440), loro: loro(2000) }),   // +440
      riga({ chiave: "b", stato: "spiegata", nostro: nostro(1100), loro: loro(1000) }),   // +100
      riga({ chiave: "c", stato: "da_decidere", nostro: nostro(300) }),                   // +300
      riga({ chiave: "d", stato: "abbinata", nostro: nostro(500), loro: loro(500) }),
    ], 46856.44))!;
    expect(g.differenza).toBeCloseTo(1082.35, 2);
    expect(g.spiegate).toEqual({ quante: 2, importo: 540 });
    expect(g.daDecidere).toEqual({ quante: 1, importo: 300 });
    expect(g.residuo).toBeCloseTo(242.35, 2);   // quello che non sta in nessuna riga
  });

  it("senza il foglio della banca niente è spiegato: il residuo è la differenza intera", () => {
    /* La distinta vera del 30/11 di Impresa Vulcano: 36 righe, nessun
       documento, 54.640,55 € nostri contro 45.774,09 € addebitati. Sommare le
       36 righe «da decidere» come differenze dava −45.774,09 €, cioè l'intera
       distinta, e il giro proponeva di accettarla come arrotondamento. */
    const senzaDoc: Confronto = {
      ...con(Array.from({ length: 36 }, (_, i) => riga({
        chiave: `n${i}`, stato: "da_decidere", famiglia: "nostra_rata_in_piu",
        azione: "accetta_senza_modifica", nostro: nostro(54640.55 / 36),
      })), 54640.55),
      documenti: [],
    };
    const g = giroDifferenza(senzaDoc, [insoluto(8326.5), insoluto(8.4, true)])!;
    expect(g.senzaDocumento).toBe(true);
    expect(g.spiegate).toEqual({ quante: 0, importo: 0 });
    expect(g.daDecidere).toEqual({ quante: 0, importo: 0 });
    expect(g.residuo).toBeCloseTo(8866.46, 2);   // non −45.774,09
    // E la prima risposta è l'insoluto vero del 01/12, con il suo capitale.
    expect(g.strade[0]).toEqual({ famiglia: "insoluto", importo: 8326.5 });
  });

  it("su una distinta senza nessuna nostra rata non c'è niente da percorrere", () => {
    expect(giroDifferenza(con([], 45774.09))).toBeNull();
  });

  it("una distinta che torna non ha residuo e non chiede niente", () => {
    const g = giroDifferenza(con([riga({ nostro: nostro(45774.09), loro: loro(45774.09) })], 45774.09))!;
    expect(g.residuo).toBe(0);
    expect(g.briciola).toBe(false);
  });

  it("sotto l'euro lo dice: è una briciola, non un errore da cercare", () => {
    // Nel verso del registro: a noi risultano 2 centesimi in più della banca.
    const g = giroDifferenza(con([riga({ nostro: nostro(45774.11), loro: loro(45774.11) })], 45774.11))!;
    expect(g.residuo).toBeCloseTo(0.02, 2);
    expect(g.briciola).toBe(true);
  });

  it("con un insoluto vero la prima strada è l'insoluto, col capitale già noto", () => {
    const g = giroDifferenza(con([riga({ nostro: nostro(54100.59), loro: loro(54100.59) })], 54100.59),
      [insoluto(8326.5), insoluto(8.4, true)])!;
    expect(g.strade[0].famiglia).toBe("insoluto");
    // Il capitale, non le spese bancarie.
    expect(g.strade[0].importo).toBeCloseTo(8326.5, 2);
  });

  it("senza insoluti l'insoluto resta come ultima strada, senza inventare un importo", () => {
    const g = giroDifferenza(con([riga({ nostro: nostro(46016.44), loro: loro(46016.44) })], 46016.44))!;
    expect(g.strade.map((s) => s.famiglia)).toEqual(["sconto_o_arrotondamento", "fattura_mancante", "insoluto"]);
    expect(g.strade.every((s) => s.importo === null)).toBe(true);
  });

  it("ogni strada è una famiglia che il database accetta", () => {
    // Il `CHECK` di `distinta_correzioni` ammette nove famiglie: una strada con
    // un nome inventato («fuori_distinta») viene rifiutata con 23514.
    const ammesse = ["rata_non_spezzata", "metodo_sbagliato", "data_spostata", "ritenuta_o_bollo",
      "sconto_o_arrotondamento", "insoluto", "nostra_rata_in_piu", "fattura_mancante", "nota_credito"];
    for (const s of giroDifferenza(con([riga({ nostro: nostro(1), loro: loro(1) })], 46016.44), [insoluto(100)])!.strade) {
      expect(ammesse).toContain(s.famiglia);
    }
  });

  it("senza confronto non dà un giro vuoto: non dà niente", () => {
    expect(giroDifferenza(undefined)).toBeNull();
  });
});
