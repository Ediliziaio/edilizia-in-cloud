import { carattereControlloCF } from "../../../supabase/functions/_shared/italianFiscalValidation";
import { describe, expect, it } from "vitest";
import { abbinaProfilo, completaNomi, leggiAccantonamenti, leggiF24, type ProfiloPerAbbinamento, leggiPagina, leggiPagine, paginaArchivio, numeroIT, periodoPrevalente, raggruppaPagine, riconosciProgramma } from "@/lib/paghe/lettoreBustePaga";

// Righe come le estrae pdfjs da un Libro Unico Zucchetti (dati inventati).
const busta = (cf: string, nome: string, mese: string, conNetto = true) => [
  "CodicesAzienda | RagionesSociale",
  "009999 | EDILE PROVA S.R.L.",
  "CodicesFiscale | PosizionesInps | P.A.T.sInail | Filiale/Dipendenza",
  "12345678901 | 4995906084/02 | 097134705/28",
  "PERIODOsDIsRETRIBUZIONE",
  `TipoCosto : | ${mese}`,
  "Codicesdipendente | COGNOMEsEsNOME | CodicesFiscale | sMatricola",
  `0000001 | ${nome} | ${cf}`,
  "* * Z00001 Retribuzione | 11,83185 | 164,00000 ORE | 1.940,42",
  "* | Z00000 Contributo IVS | 1.993,00 | 9,19000 | % | 183,16",
  "* | Z00141 FIS D.Lgs.148/2015 <5 dip. Ridotto | 1.993,00 | 0,10000 | % | 1,99",
  "F03020 Ritenute IRPEF | 298,51",
  "F06020 Ritenute IRPEF | Tass.aut. | 2025 | 78,31",
  ...(conNetto ? ["RATEI | TOTALEsCOMPETENZE | 2.094,54", "TOTALEsTRATTENUTE | 484,37"] : ["RATEI | TOTALEsCOMPETENZE", "TOTALEsTRATTENUTE"]),
  "NETTOsDELsMESE",
  ...(conNetto ? ["1.611,00 €"] : []),
  "COMUNICAZIONI",
  "sModellospersprocedure sdellasZUCCHETTIsdisLodis",
];

const presenze = (cf: string) => [
  "AZIENDA", "EDILE PROVA S.R.L.",
  "PERIODO DI RIFERIMENTO | CODICE FISCALE | P.A.T. INAIL",
  `Marzo | 2025 | ${cf} | 097134705/28 | Lavoro dipendente`,
  "GIORNO | ORE | GIUSTIFICATIVI | TIMBRATURE",
  "LU | 3 | 8,00",
];

const riepilogo = ["PERIODOsDIsRETRIBUZIONE", "Marzo 2025", "***** RIEPILOGO GENERALE *****", "NETTOsDELsMESE", "NUMERO DIPENDENTI - | 2 | 2.134,00 €"];

const CF_A = "RSSMRA80A01F205X";
const CF_B = "BNCLRA85M41L219K";

describe("lettura del Libro Unico", () => {
  it("numeri all'italiana, anche negativi col meno in fondo", () => {
    expect(numeroIT("1.611,00")).toBe(1611);
    expect(numeroIT("0,83")).toBe(0.83);
    expect(numeroIT("14,33-")).toBe(-14.33);
    expect(numeroIT("-14,33")).toBe(-14.33);
  });

  it("un netto senza punto delle migliaia resta intero (1611,00 non è 611,00)", () => {
    const righe = busta(CF_A, "ROSSI MARIO", "Marzo 2025").map((r) => (r === "1.611,00 €" ? "1611,00 €" : r));
    expect(leggiPagina(righe, 0).netto).toBe(1611);
  });

  it("il mese è quello del periodo di retribuzione, non un altro citato prima", () => {
    const righe = ["Data assunzione | Gennaio 2024", ...busta(CF_A, "ROSSI MARIO", "Marzo 2025")];
    expect(leggiPagina(righe, 0)).toMatchObject({ mese: 3, anno: 2025 });
  });

  it("una busta: persona, mese e importi (contributi = trattenute in %, IRPEF senza la tassazione separata)", () => {
    const p = leggiPagina(busta(CF_A, "ROSSI MARIO", "Marzo 2025"), 0);
    expect(p).toMatchObject({
      tipo: "cedolino", codiceFiscale: CF_A, nome: "ROSSI MARIO", anno: 2025, mese: 3,
      netto: 1611, lordo: 2094.54, trattenute: 484.37, ritenute_irpef: 298.51, contributi_dipendente: 185.15,
    });
  });

  it("riconosce foglio presenze e riepilogo, che restano all'azienda", () => {
    expect(leggiPagina(presenze(CF_A), 0)).toMatchObject({ tipo: "presenze", codiceFiscale: CF_A, mese: 3, anno: 2025 });
    expect(leggiPagina(riepilogo, 0)).toMatchObject({ tipo: "riepilogo", codiceFiscale: null });
  });

  it("regge i PDF risalvati che spezzano le parole lettera per lettera", () => {
    const righe = busta(CF_B, "BIANCHI LAURA", "Marzo 2025").map((r) =>
      r.replace("TOTALEsCOMPETENZE", "TOTALE | COMPETENZE").replace("NETTOsDELsMESE", "N | E | T | T | O | D | E | L | M | E | S | E"));
    expect(leggiPagina(righe, 0)).toMatchObject({ tipo: "cedolino", lordo: 2094.54, netto: 1611 });
  });

  it("una busta su due pagine è un documento solo; le persone diverse no", () => {
    const pagine = [
      presenze(CF_A),
      busta(CF_A, "ROSSI MARIO", "Marzo 2025", false),
      busta(CF_A, "ROSSI MARIO", "Marzo 2025"),
      busta(CF_B, "BIANCHI LAURA", "Marzo 2025"),
      riepilogo, riepilogo,
    ].map((r, i) => leggiPagina(r, i));
    const docs = completaNomi(raggruppaPagine(pagine));
    expect(docs.map((d) => [d.tipo, d.pagine])).toEqual([
      ["presenze", [0]], ["cedolino", [1, 2]], ["cedolino", [3]], ["riepilogo", [4, 5]],
    ]);
    expect(docs[1].netto).toBe(1611);
    // Il foglio presenze prende il nome dalla busta della stessa persona.
    expect(docs[0].nome).toBe("ROSSI MARIO");
    expect(periodoPrevalente(docs)).toEqual({ anno: 2025, mese: 3 });
    expect(riconosciProgramma(pagine.length ? busta(CF_A, "X", "Marzo 2025").join("\n") : "")).toBe("Zucchetti");
  });
});

describe("a chi va il documento", () => {
  const profili: ProfiloPerAbbinamento[] = [
    { id: "p1", nome: "Mario", cognome: "Rossi", codice_fiscale: null, employee_id: "e1", user_id: "u1" },
    { id: "p2", nome: "Laura", cognome: "Bianchi", codice_fiscale: CF_B, employee_id: "e2", user_id: null },
    { id: "p3", nome: "Luca", cognome: "Verdi", codice_fiscale: null, employee_id: null, user_id: null },
    { id: "p4", nome: "Luca", cognome: "Verdi", codice_fiscale: null, employee_id: null, user_id: null },
  ];

  it("abbina solo per codice fiscale valido e univoco, anche con nome scritto male", () => {
    const cf = "TSTNNA90A41H501" + carattereControlloCF("TSTNNA90A41H501");
    const persona = { ...profili[1], codice_fiscale: cf };
    const doc = { codiceFiscale: cf, nome: "NOME SBAGLIATO" };
    expect(abbinaProfilo(doc, [persona])).toMatchObject({ profilo: { id: "p2" }, per: "codice_fiscale" });
    expect(abbinaProfilo(doc, [persona, { ...persona, id: "p5" }])).toBeNull();
    expect(abbinaProfilo({ codiceFiscale: CF_A, nome: "ROSSI MARIO" }, profili)).toBeNull();
    expect(abbinaProfilo({ codiceFiscale: null, nome: "ROSSI MARIO" }, profili)).toBeNull();
  });

  it("un nome di due persone non si indovina, e un codice fiscale diverso non è la stessa persona", () => {
    expect(abbinaProfilo({ codiceFiscale: null, nome: "VERDI LUCA" }, profili)).toBeNull();
    expect(abbinaProfilo({ codiceFiscale: CF_A, nome: "BIANCHI LAURA" }, profili)).toBeNull();
  });
});

/**
 * Il Libro Unico di Inaz, com'è uscito dal PDF vero di un'azienda edile: il nome
 * è spezzato parola per parola e separato dal codice fiscale dall'etichetta, e
 * sullo stesso foglio stanno due dipendenti (dati inventati).
 */
const registroInaz = (persone: { nome: string; cf: string }[]) => [
  "REGISTRO | DELLE | PRESENZE",
  "DITTA | 315 | MESE | Settembre 2026 | LOGO",
  "EDILE PROVA S.R.L.",
  "CF 12345678901 | FOGLIO | N | .",
  ...persone.flatMap((p) => [
    `SEDE | CODICE | 36 | COGNOME | E | NOME | ${p.nome.split(" ").join(" | ")} | CODICE | FISCALE | ${p.cf} | MATRICOLA | INPS | 5138147962`,
    "QUALIFICA | 1-Operaio | LIVELLO | 1 | DATA | ASSUNZIONE | 07/10/2024 | DATA | LICENZIAMENTO",
    "Ore Lav. | 8,00 | 8,00 | 8,00",
    "Z - GIORNO NON LAVORATIVO | R - RIPOSO SETTIMANALE",
  ]),
];

/**
 * La ricevuta UniLav, su due facciate: il nome non sta accanto al codice
 * fiscale ma sotto, etichettato; nella seconda facciata l'unico codice fiscale
 * è quello del consulente che ha spedito la comunicazione (dati inventati).
 */
const unilav = (cognome: string, nome: string, cf: string) => [
  [
    "Ricevuta Comunicazione Obbligatoria Online",
    "Comunicazione Obbligatoria Unificato UniLav",
    "Numero Protocollo | 01127864",
    "Sezione 1 - Datore di lavoro",
    "Codice Fiscale | 12345678901",
    "Denominazione | EDILE PROVA S.R.L.",
    "Dati legale rappresentante",
    "Nome | ROSARIO",
    "Cognome | RUSSO",
    "Sezione 2 - Lavoratore",
    `Codice fiscale | ${cf}`,
    `Cognome | ${cognome}`,
    `Nome | ${nome}`,
    "Data di nascita | 17/07/2001",
  ],
  [
    "Tipologia contrattuale | A.01.00 - LAVORO A TEMPO INDETERMINATO",
    "CCNL | 1200 - EDILIZIA - Industria",
    "Sezione 8 - Dati invio",
    "Soggetto che effettua la",
    "001 - Consulenti del Lavoro (art. 1, co. 1, L.. 12/79)",
    "comunicazione",
    "Codice fiscale soggetto che",
    "VRGGPP89H19G309L",
    "effettua la comunicazione",
    "Tipo comunicazione | 01 - Comunicazione Obbligatoria",
  ],
];

describe("UniLav", () => {
  it("si riconosce, prende il nome dalle righe etichettate e non quello del legale rappresentante", () => {
    const [prima] = unilav("XHEMALI", "ERMAL", CF_A);
    const p = leggiPagina(prima, 0);
    expect(p.tipo).toBe("unilav");
    expect(p.codiceFiscale).toBe(CF_A);
    expect(p.nome).toBe("XHEMALI ERMAL");
  });

  it("il codice fiscale del consulente non diventa un documento a sé: la seconda facciata resta col lavoratore", () => {
    const facciate = unilav("XHEMALI", "ERMAL", CF_A);
    expect(leggiPagina(facciate[1], 1).codiceFiscale).toBeNull();
    const docs = raggruppaPagine(facciate.flatMap((r, i) => leggiPagine(r, i)));
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({ tipo: "unilav", codiceFiscale: CF_A, pagine: [0, 1] });
  });
});

describe("F24", () => {
  // Il versamento è di settembre 2026; le righe delle addizionali portano l'anno
  // d'imposta 2025, e la seconda facciata è la continuazione dei tributi locali.
  const f24 = [
    [
      "genzia | Mod. | F24",
      "DELEGA IRREVOCABILE A: | CREDITO EMILIANO SPA",
      "MODELLO DI PAGAMENTO",
      "AGENZIA | POZZUOLI | PROV. | NA",
      "UNIFICATO",
      "CODICE FISCALE | 1 2 3 4 5 6 7 8 9 0 1",
      "SEZIONE ERARIO",
      "1001 | 0009 | 2026 | 1155 85 | , | ,",
      "0 5 | 3802 | 0009 | 2025 | 178 82 | , | ,",
      "5106 DM10 5138147962 | 092026 | 4371 00 | , | ,",
    ],
    [
      "F 83 9 | 3848 | 0009 | 2025 | 36 82 | , | ,",
      "H 11 4 | 3848 | 0009 | 2025 | 10 01 | , | ,",
      "MOD. F24 – 2013 | conto corrente codice IBAN | firma",
    ],
  ];

  it("si riconosce anche quando «MODELLO DI PAGAMENTO» e «UNIFICATO» non sono di fila", () => {
    expect(leggiPagina(f24[0], 0).tipo).toBe("f24");
  });

  it("il periodo è quello della sezione INPS, non l'anno d'imposta delle addizionali", () => {
    const p = leggiPagina(f24[0], 0);
    expect([p.mese, p.anno]).toEqual([9, 2026]);
  });

  it("la facciata di continuazione non diventa un F24 di un altro anno", () => {
    const docs = raggruppaPagine(f24.flatMap((r, i) => leggiPagine(r, i)));
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({ tipo: "f24", mese: 9, anno: 2026, pagine: [0, 1] });
  });
});

describe("Libro Unico Inaz", () => {
  it("riconosce il registro presenze e legge il nome staccato dall'etichetta", () => {
    const p = leggiPagina(registroInaz([{ nome: "DE ROSA ROSARIO", cf: CF_A }]), 0);
    expect(p.tipo).toBe("presenze");
    expect(p.nome).toBe("DE ROSA ROSARIO");
    expect(p.codiceFiscale).toBe(CF_A);
    expect([p.mese, p.anno]).toEqual([9, 2026]);
  });

  it("distingue due persone nel testo ma archivia la pagina fisica una sola volta per l’azienda", () => {
    const righe = registroInaz([{ nome: "DE ROSA ROSARIO", cf: CF_A }, { nome: "KAZANI AGRON", cf: CF_B }]);
    expect(leggiPagina(righe, 0).codiceFiscale).toBe(CF_A);
    const pezzi = leggiPagine(righe, 0);
    const singola = registroInaz([{ nome: "DE ROSA ROSARIO", cf: CF_A }]);
    const docs = raggruppaPagine([paginaArchivio(singola, 0), paginaArchivio(righe, 1), paginaArchivio(singola, 2)]);
    expect(docs.map(d => d.pagine)).toEqual([[0], [1], [2]]);
    expect(docs[1]).toMatchObject({ collettiva: true, codiceFiscale: null, nome: null });
    expect(docs[0].codiceFiscale).toBe(CF_A);
    expect(pezzi.map((x) => x.codiceFiscale)).toEqual([CF_A, CF_B]);
    expect(pezzi.map((x) => x.nome)).toEqual(["DE ROSA ROSARIO", "KAZANI AGRON"]);
    expect(pezzi.every((x) => x.tipo === "presenze" && x.mese === 9)).toBe(true);
  });

  it("una busta paga non si taglia anche se cita il codice fiscale più volte", () => {
    const pezzi = leggiPagine(busta(CF_A, "ROSSI MARIO", "Settembre 2026"), 0);
    expect(pezzi).toHaveLength(1);
    expect(pezzi[0].tipo).toBe("cedolino");
  });
});

/**
 * Ranocchi Software, com'è uscito dal Libro Unico vero di un'azienda edile
 * (dati reinventati): non stampa «NETTO DEL MESE» né «TOTALE COMPETENZE», e
 * mescola sulla stessa altezza la tabella delle voci con quella delle
 * presenze — ogni riga di dati porta in coda l'indice di riga del foglio
 * presenze e, a volte, le ore della giornata. Una busta lunga (con molte
 * voci di malattia/Cassa Edile) trabocca su una seconda facciata, dove stanno
 * i box con i totali: senza riconoscerla come «cedolino» anche lei, e senza
 * ripulire la coda delle presenze dai box, quella facciata veniva scambiata
 * per un documento Cassa Edile a sé, e gli importi letti erano sbagliati.
 */
const bustaRanocchi = (cf: string, nome: string, contributiFalsiInCoda = false) => [
  "CODICE | FOGLIO N. | LOGO",
  "EDILE PROVA S.R.L. | 43.135",
  "SEDE | MESE",
  "CF:01234567890 | Settembre 2026",
  `COD. FISC. | ${cf} | DATA NASC. | 01/01/1980 | CODICE | COGNOME | E | NOME`,
  `DATA CONV. | 13/01/2023 | DATA ASS. | 13/01/2023 | 30 ${nome}`,
  "VOCE | DESCRIZIONE | % MAGG. | Q.TA' | BASE | COMPETENZA | TRATTENUTA | FIGURATIVA | T | ORE | SIGLA | Q.TA' | SIGLA | Q.TA'",
  "1010 LAVORO ORDINARIO EDILI | 160,00 | 9,48301 | 1.517,28 | 3 | 8,00",
  // Il box dell'IRPEF stampa qui solo l'etichetta (niente dati: la busta
  // trabocca sulla facciata dopo), ma è lui a far riconoscere la pagina come
  // cedolino anche senza «NETTO DEL MESE»/«TOTALE COMPETENZE».
  "REDDITO | ONERI | DEDUCIBILI | IMPONIBILE | IRPEF | IRPEF | LORDA | DETRAZIONI | SOLIDARIETÀ | 3% | TOTALE | IRPEF | MESE",
  // Il box dei contributi stampa qui solo le etichette: niente dati, ma una riga
  // di presenze con una sola ora (lettera «FE») non deve passare per un totale.
  ...(contributiFalsiInCoda
    ? ["ENTE | - | VOCE | IMPONIBILE | CONTRIBUTI | ENTE | - | VOCE | IMPONIBILE | CONTRIBUTI | TOTALE | CONTRIBUTI", "18 | 6,00 FE | 2,00", "19 | Z"]
    : []),
];

const bustaRanocchiContinuazione = (cf: string, nome: string) => [
  "CODICE | FOGLIO N. | LOGO",
  "EDILE PROVA S.R.L. | 43.137",
  "SEDE | MESE",
  "CF:01234567890 | Settembre 2026",
  `COD. FISC. | ${cf} | DATA NASC. | 01/01/1980 | CODICE | COGNOME | E | NOME`,
  `DATA CONV. | 13/01/2023 | DATA ASS. | 13/01/2023 | 32 ${nome}`,
  "VOCE | DESCRIZIONE | % MAGG. | Q.TA' | BASE | COMPETENZA | TRATTENUTA | FIGURATIVA | T | ORE | SIGLA | Q.TA' | SIGLA | Q.TA'",
  "T 1158 MAGG. CARENZA MALATTIA EDILIZI 18,50 | 8,00 | 1,75436 | 14,03 | 1",
  "ENTE | - | VOCE | IMPONIBILE | CONTRIBUTI | ENTE | - | VOCE | IMPONIBILE | CONTRIBUTI | TOTALE | CONTRIBUTI",
  "18 | 8,00",
  "IVS | 1.916,00 | 176,08 C. edile NA | 1.517,28 | 24,96 | 19 | Z",
  "20 | R",
  "201,04 | 21 | 8,00",
  "REDDITO | ONERI | DEDUCIBILI | IMPONIBILE | IRPEF | IRPEF | LORDA | DETRAZIONI | SOLIDARIETÀ | 3% | TOTALE | IRPEF | MESE",
  "22 | 8,00",
  "1.608,49 | 11,00 | 1.597,49 | 367,42 | 232,58 | 140,35 | 23 | 8,00",
  "PREV | . | COMPL | . | AZ | . | PREV | . | COMPL | . | DIP | . | TFR | A | PREV | . | COMPL | . | RESID | . | PRESTITO | – | 1/5 | STIP | . | ACCONTO | ARROTOND | . | ATT | . | NETTO",
  "11,00 | 0,97 | 1.288,00",
];

const CF_C = "CMUFBA01E31F839W";

describe("Libro Unico Ranocchi Software (azienda edile)", () => {
  it("una busta su una pagina sola si riconosce anche senza «NETTO DEL MESE»/«TOTALE COMPETENZE»", () => {
    const p = leggiPagina(bustaRanocchiContinuazione(CF_C, "CUOMO FABIO"), 0);
    expect(p).toMatchObject({ tipo: "cedolino", codiceFiscale: CF_C, netto: 1288, ritenute_irpef: 140.35, contributi_dipendente: 201.04 });
  });

  it("il box dei contributi senza dati non legge per sbaglio le ore di una presenza («FE»)", () => {
    const p = leggiPagina(bustaRanocchi(CF_C, "CUOMO FABIO", true), 0);
    expect(p.contributi_dipendente).toBeNull();
  });

  it("la prima facciata (solo voci, niente totali) e la seconda (coi box) restano un cedolino solo", () => {
    const pagine = [bustaRanocchi(CF_C, "CUOMO FABIO"), bustaRanocchiContinuazione(CF_C, "CUOMO FABIO")].map((r, i) => leggiPagina(r, i));
    const docs = raggruppaPagine(pagine);
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({ tipo: "cedolino", codiceFiscale: CF_C, pagine: [0, 1], netto: 1288, ritenute_irpef: 140.35, contributi_dipendente: 201.04 });
    // Non confusa con un documento Cassa Edile a sé, benché la citi fra i contributi.
    expect(docs[0].tipo).not.toBe("cassa_edile");
  });
});

describe("F24: righe di versamento (layout reale, dati di fantasia)", () => {
  const facciata1 = [
    "DELEGA IRREVOCABILE A: | BANCA ESEMPIO SPA",
    "MODELLO DI PAGAMENTO",
    "UNIFICATO",
    "CODICE FISCALE | 1 2 3 4 5 6 7 8 9 0 1 | non coincidente con anno solare",
    "SEZIONE ERARIO",
    "1001 | 0009 | 2026 | 1000 00 | , | ,",
    "IMPOSTE DIRETTE – IVA | 1075 | 0009 | 2026 | 15 31",
    "RITENUTE ALLA FONTE | 1701 | 0009 | 2026 | 98 63",
    "ALTRI TRIBUTI ED INTERESSI | 1704 | 0009 | 2026 | 360 69",
    "TOTALE | A | 1015 31 | , | , | B | 459 32+ | , | 555 99 | ,",
    "SEZIONE INPS",
    "5106 DM10 5138147962 | 092026 | 4371 00 | , | ,",
    "5106 CXX | 80010QUARTO | 092026 | 358 00 | , | ,",
    "TOTALE | C | 4729 00 | , | D | , | + | 4729 00 | ,",
    "SEZIONE REGIONI",
    "0 5 | 3802 | 0009 | 2025 | 178 82 | , | ,",
    "TOTALE | E | 178 82 | , | F | , | + | 178 82 | ,",
    "SEZIONE IMU E ALTRI TRIBUTI LOCALI | IDENTIFICATIVO OPERAZIONE",
    "A 02 4 | 3847 | 0009 | 2026 | 8 51 | , | ,",
    "F 83 9 | 3847 | 0009 | 2026 | 18 66 | , | ,",
    "TOTALE | G | 27 17 | , | H | , | + | 27 17 | ,",
    "FIRMA | SALDO FINALE",
    "EURO | + | 5490 98",
    "1 6 1 0 2 0 2 6 | 03032 | 40100 | cod. ABI | CAB",
  ];
  const facciata2 = [
    "SEZIONE ERARIO",
    "SEZIONE IMU E ALTRI TRIBUTI LOCALI | IDENTIFICATIVO OPERAZIONE",
    "F 83 9 | 3848 | 0009 | 2025 | 36 82 | , | ,",
    "TOTALE | G | 36 82 | , | H | , | + | 36 82 | ,",
    "FIRMA | SALDO FINALE",
    "EURO | + | 36 82",
  ];
  const lettura = () => leggiF24([{ righe: facciata1, indice: 0 }, { righe: facciata2, indice: 1 }]);

  it("legge ogni sezione, il periodo dell'INPS e la data della banca", () => {
    const l = lettura();
    expect(l.codiceFiscale).toBe("12345678901");
    expect([l.mese, l.anno, l.dataVersamento]).toEqual([9, 2026, "2026-10-16"]);
    expect(l.righe.map((r) => `${r.sezione}:${r.codice}${r.causale ? "/" + r.causale : ""}${r.ente ? "@" + r.ente : ""}`)).toEqual([
      "erario:1001", "erario:1075", "erario:1701", "erario:1704",
      "inps:5106/DM10", "inps:5106/CXX", "regioni:3802@05", "locali:3847@A024", "locali:3847@F839", "locali:3848@F839",
    ]);
  });

  it("assegna i crediti compensati dal totale stampato e il saldo quadra", () => {
    const l = lettura();
    const cr = l.righe.filter((r) => r.credito > 0).map((r) => r.codice);
    expect(cr).toEqual(["1701", "1704"]);
    expect(l.totaleDebiti).toBeCloseTo(5987.12, 2);
    expect(l.totaleCrediti).toBe(459.32);
    expect(l.saldoFinale).toBeCloseTo(5527.80, 2);
    expect(l.quadra).toBe(true);
  });

  it("l'anno d'imposta delle addizionali non diventa il periodo, e la seconda facciata resta la stessa riga F24", () => {
    const l = lettura();
    expect(l.righe.find((r) => r.codice === "3802")).toMatchObject({ anno: 2025, mese: 9 });
    expect(l.righe.find((r) => r.codice === "3848")?.pagina).toBe(1);
  });

  it("un importo che non torna coi totali stampati si segnala, non si corregge", () => {
    const rotta = facciata1.map((r) => r.replace("1000 00", "1000 50"));
    const l = leggiF24([{ righe: rotta, indice: 0 }, { righe: facciata2, indice: 1 }]);
    expect(l.quadra).toBe(false);
    expect(l.avvisi.length).toBeGreaterThan(0);
  });
});

describe("F24 con tributi che non sono delle paghe (dati di fantasia)", () => {
  const facciata = [
    "SEZIONE ERARIO",
    "1001 | 0009 | 2026 | 500 00 | , | ,",
    "IMPOSTE DIRETTE – IVA | 6009 | 2026 | 1200 00",
    "1631 | 2026 | 80 00",
    "TOTALE | A | 1700 00 | , | B | 80 00 | , | + | 1620 00 | ,",
    "SEZIONE INPS",
    "5100 CF 12345678901234567 | 072026 | 092026 | 1050 25 | , | ,",
    "5100 DM10 5138147962 | 092026 | 900 00 | , | ,",
    "TOTALE | C | 1950 25 | , | D | , | + | 1950 25 | ,",
    "SEZIONE IMU E ALTRI TRIBUTI LOCALI | IDENTIFICATIVO OPERAZIONE",
    "F 83 9 | X | 1 | 3918 | 2026 | 350 00 | , | ,",
    "TOTALE | G | 350 00 | , | H | , | + | 350 00 | ,",
    "SEZIONE ALTRI ENTI PREVIDENZIALI E ASSICURATIVI",
    "1 4 6 0 0 | 1 2 3 4 5 6 7 8 | 9 0 | 9 0 2 0 2 6 | P | 410 00 | , | ,",
    "TOTALE | I | 410 00 | , | L | , | + | 410 00 | ,",
    "FIRMA | SALDO FINALE",
    "EURO | + | 4330 25",
  ];
  const leggiCopie = (n = 1, righe = facciata) => leggiF24(Array.from({ length: n }, (_, indice) => ({ righe, indice })));

  it("legge anche i tributi senza rateazione, l'IMU con le crocette, gli artigiani e l'INAIL", () => {
    const l = leggiCopie();
    expect(l.righe.map((r) => [r.sezione, r.causale ?? r.codice, r.debito, r.credito])).toEqual([
      ["erario", "1001", 500, 0], ["erario", "6009", 1200, 0], ["erario", "1631", 0, 80],
      ["inps", "CF", 1050.25, 0], ["inps", "DM10", 900, 0], ["locali", "3918", 350, 0], ["inail", "P", 410, 0],
    ]);
    expect(l.righe.find((r) => r.codice === "6009")).toMatchObject({ rateazione: null, mese: null, anno: 2026 });
    expect(l.righe.at(-1)).toMatchObject({ codice: "INAIL", ente: "14600", anno: 2026 });
    expect([l.quadra, l.saldoFinale, l.avvisi]).toEqual([true, 4330.25, []]);
  });
  it("il mese è quello dei dipendenti, non il trimestre degli artigiani", () => {
    const l = leggiCopie(1, facciata.map((r) => r.replace("5100 CF 12345678901234567 | 072026 | 092026", "5100 CF 12345678901234567 | 042026 | 062026")));
    expect([l.mese, l.anno]).toEqual([9, 2026]);
    expect(leggiPagina(["MODELLO DI PAGAMENTO", "UNIFICATO", ...facciata], 0)).toMatchObject({ tipo: "f24", mese: 9, anno: 2026 });
  });
  it("le copie dello stesso modello si contano una volta sola", () => {
    const l = leggiCopie(3);
    expect(l.righe).toHaveLength(7);
    expect([l.quadra, l.saldoFinale]).toEqual([true, 4330.25]);
  });
  it("altri enti previdenziali non si leggono: il modello risulta da controllare", () => {
    const l = leggiCopie(1, [...facciata.slice(0, -2), "TOTALE | M | 120 00 | , | N | , | + | 120 00 | ,", "FIRMA | SALDO FINALE", "EURO | + | 4450 25"]);
    expect(l.quadra).toBe(false);
    expect(l.avvisi.join(" ")).toContain("altri enti previdenziali");
  });
});

describe("il mese di un F24 senza contributi INPS (dati di fantasia)", () => {
  const f24 = (righe: string[], data = "1 6 1 0 2 0 2 6 | 03032 | 40100") => leggiF24([{ righe: ["SEZIONE ERARIO", ...righe, data], indice: 0 }]);
  const mese = (l: ReturnType<typeof leggiF24>) => [l.mese, l.anno];

  it("l'IVA lo dice nel codice: mensile, trimestrale, acconto", () => {
    expect(mese(f24(["6009 | 2026 | 1500 00 | , | ,"]))).toEqual([9, 2026]);
    expect(mese(f24(["6032 | 2026 | 1500 00 | , | ,"], "2 0 0 8 2 0 2 6 | 03032"))).toEqual([6, 2026]);
    expect(mese(f24(["6013 | 2026 | 1500 00 | , | ,"], "2 8 1 2 2 0 2 6 | 03032"))).toEqual([12, 2026]);
  });
  it("le ritenute lo dicono nella rateazione; fra più righe vale la più recente", () => {
    expect(mese(f24(["1040 | 0009 | 2026 | 200 00 | , | ,"]))).toEqual([9, 2026]);
    expect(mese(f24(["6008 | 2026 | 90 00 | , | ,", "1040 | 0009 | 2026 | 200 00 | , | ,"]))).toEqual([9, 2026]);
  });
  it("imposte senza mese: quello prima del versamento, anche a gennaio", () => {
    expect(mese(f24(["2003 | 0101 | 2025 | 700 00 | , | ,"], "3 0 0 6 2 0 2 6 | 03032"))).toEqual([5, 2026]);
    expect(mese(f24(["2003 | 0101 | 2025 | 700 00 | , | ,"], "1 6 0 1 2 0 2 7 | 03032"))).toEqual([12, 2026]);
  });
  it("senza data né mese non si inventa", () => {
    expect(mese(f24(["2003 | 0101 | 2025 | 700 00 | , | ,"], "FIRMA"))).toEqual([null, null]);
    expect(mese(f24(["2003 | 0101 | 2025 | 700 00 | , | ,"], "1 6 4 5 2 0 2 6 | 03032"))).toEqual([null, null]);
  });
  it("coi contributi dei dipendenti il mese resta il loro, anche se l'IVA è di un altro", () => {
    expect(mese(f24(["6033 | 2026 | 1500 00 | , | ,", "SEZIONE INPS", "5100 DM10 5138147962 | 102026 | 900 00 | , | ,"], "1 6 1 1 2 0 2 6 | 03032"))).toEqual([10, 2026]);
  });
});

describe("accantonamenti in busta: TFR del mese, ratei e fondo", () => {
  // Righe come le estrae il lettore da una busta Ranocchi vera (nessun dato personale).
  const righeBusta = [
    "MANSIONE | MANOVALE EDILE | SINDACATO | RATEI | ANNI PREC. | MATURATI | GODUTI | RESIDUI",
    "APPREND | % P.TIME | FERIE | 7,99 | 119,97 | 120,00 | 7,96",
    "SIT. ANF | SCATTI ANZ. | PERMESSI",
    "n. / tab / redd. | num./ scad. | 5,99 | 65,97 | 62,00 | 9,96",
    "C/COSTO | RAGGR. 1 | ROL",
    "REPARTO | RAGGR. 2 | EX FESTIVITA’",
    "SCADENZE | BANCA ORE",
    "MINIMO | CONTINGENZA | EDR",
    "PREV | . | COMPL | . | AZ | . | PREV | . | COMPL | . | DIP | . | TFR | A | PREV | . | COMPL | . | RESID | . | PRESTITO | – | 1/5 | STIP | . | ACCONTO | ARROTOND | . | ATT | . | NETTO",
    "12,00 | 0,95 | 1.485,00",
    "Fdo Prevedi | 12,00 | Z | GIORNO NON LAVORATIVO",
    "FONDO | TFR | IN | AZIENDA | TFR | MESE | / 0,50% | TFR | SPETTANTE | ORE | INPS | ORE | LAV | . | IMPONIBILE | INAIL | MESE | DATA | VALUTA",
    "144,15 | 176,00 | 176,00",
  ];

  it("legge la quota di TFR del mese, i ratei e il fondo di previdenza", () => {
    expect(leggiAccantonamenti(righeBusta)).toEqual({
      tfrMese: 144.15,
      ratei: {
        ferie: { anniPrecedenti: 7.99, maturati: 119.97, goduti: 120, residui: 7.96 },
        permessi: { anniPrecedenti: 5.99, maturati: 65.97, goduti: 62, residui: 9.96 },
      },
      fondo: { nome: "Prevedi", importo: 12 },
    });
  });

  it("i ratei negativi (ferie godute oltre il maturato) si leggono col segno", () => {
    const r = leggiAccantonamenti(righeBusta.map((x) => x.replace("7,99 | 119,97 | 120,00 | 7,96", "-93,67 | 119,97 | 152,00 | -125,70")));
    expect(r?.ratei.ferie).toEqual({ anniPrecedenti: -93.67, maturati: 119.97, goduti: 152, residui: -125.7 });
  });

  it("un rateo che non quadra, o con una cella vuota ambigua, non si legge", () => {
    // precedenti + maturati − goduti ≠ residui: una colonna è stata presa per un'altra.
    expect(leggiAccantonamenti(righeBusta.map((x) => x.replace("7,99 | 119,97 | 120,00 | 7,96", "7,99 | 119,97 | 120,00 | 9,96")))?.ratei.ferie).toBeUndefined();
    // Tre valori e due posizioni vuote possibili (goduti o residui a zero): non si sceglie.
    expect(leggiAccantonamenti(righeBusta.map((x) => x.replace("5,99 | 65,97 | 62,00 | 9,96", "-114,67 | 65,97 | -48,70")))?.ratei.permessi).toBeUndefined();
  });

  it("il TFR si prende solo se la riga ha tre valori: con altri numeri non si sa di quale colonna siano", () => {
    expect(leggiAccantonamenti(righeBusta.map((x) => (x === "144,15 | 176,00 | 176,00" ? "2.000,00 | 144,15 | 176,00 | 176,00" : x)))?.tfrMese).toBeNull();
    expect(leggiAccantonamenti(righeBusta.map((x) => (x === "144,15 | 176,00 | 176,00" ? "176,00 | 176,00" : x)))?.tfrMese).toBeNull();
  });

  it("una pagina senza questi box non dà niente", () => {
    expect(leggiAccantonamenti(["VOCE | DESCRIZIONE", "1010 LAVORO ORDINARIO EDILI | 11.499,74"])).toBeNull();
  });

  it("una busta su due pagine tiene i ratei della prima e il TFR dell'ultima", () => {
    const prima = leggiPagina([...righeBusta.slice(0, 7), "COD. FISC. | CMUFBA01E31F839W | DATA NASC. | 01/01/1980", "NETTO DEL MESE"], 0);
    const seconda = leggiPagina([righeBusta[11]!, righeBusta[12]!, righeBusta[10]!, "COD. FISC. | CMUFBA01E31F839W", "NETTO DEL MESE"], 1);
    const [doc] = raggruppaPagine([{ ...prima, tipo: "cedolino", mese: 9, anno: 2026 }, { ...seconda, tipo: "cedolino", mese: 9, anno: 2026 }]);
    expect(doc?.accantonamenti?.tfrMese).toBe(144.15);
    expect(doc?.accantonamenti?.ratei.ferie?.residui).toBe(7.96);
  });
});

it("riconosce il nome del collaboratore sulla riga prima del codice fiscale",()=>{
 const cf="TSTNNA90A41H501"+carattereControlloCF("TSTNNA90A41H501");
 expect(leggiPagina(["PERCIPIENTE | PERIODO | COMPENSO","CODICE | 2 | Collaboratore | 01/09/2026","COGNOME | E | NOME | TEST ANNA | 30/09/2026","CF / P.IVA | "+cf],0).nome).toBe("TEST ANNA");
});
