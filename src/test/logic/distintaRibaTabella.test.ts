/**
 * Dodici fogli, dodici layout, una sola lettura (01/12/2026).
 *
 * Le dodici distinte Ri.Ba. 2026 che un'azienda ci ha mandato sono dodici fogli
 * diversi, e qui ci sono i loro layout — le intestazioni, le posizioni, le
 * trappole — con nomi di fornitori inventati, perché i dati di quell'azienda
 * non entrano nel repository. Quello che si prova è la forma, che è l'unica
 * cosa che il lettore guarda:
 *
 *   · l'intestazione sulla prima riga, o sulla seconda perché sopra c'è un
 *     titolo ripetuto su cinque colonne;
 *   · la tabella che parte dalla colonna B;
 *   · la colonna degli importi in terza, quarta, quinta o settima posizione, e
 *     mai l'ultima: dopo ci sono «CONTROLLO», «Colonna1», una copia del totale;
 *   · «Documento» che è la DATA e «Numero» che è il numero, nello stesso foglio;
 *   · il nome del fornitore sotto «Descrizione», con il cantiere sotto
 *     «Cantiere»;
 *   · la riga del totale, con l'etichetta o senza;
 *   · una riga con il solo fornitore e l'importo, senza numero di fattura.
 *
 * E il motivo per cui non si guardano i numeri: in questi fogli i numeri di
 * fattura sono 13126, 800162, 282026 — più numerici degli importi. «La colonna
 * con più numeri» leggerebbe quelli.
 */
import { describe, expect, it } from "vitest";

import {
  grigliaDaCsv,
  importoIt,
  leggiEffettiDaGriglia,
  sommaEffetti,
  type GrigliaDocumento,
} from "@/lib/finance/distintaRibaTabella";

/** Un titolo ripetuto su N colonne, come lo scrive una cella unita. */
const titolo = (testo: string, n: number) => Array.from({ length: n }, () => testo);

const LAYOUT: Array<{
  nome: string;
  griglia: GrigliaDocumento;
  intestazione: { riga: number; colImporto: number; colFornitore: number | null; colNumero: number | null };
  effetti: number;
  somma: number;
}> = [
  {
    // 01 · fattura | fornitore | cantiere | importo | controllo
    nome: "intestazione in prima riga, importo in quarta, controllo in fondo",
    griglia: [
      ["fattura", "fornitore", "cantiere", "importo", "controllo"],
      ["134", "ALFA SAS", "", 170.8, ""],
      ["16025", "BETA SRL", "VIA ROMA", 1250, "OK"],
    ],
    intestazione: { riga: 1, colImporto: 4, colFornitore: 2, colNumero: 1 },
    effetti: 2,
    somma: 1420.8,
  },
  {
    // 01.1 · Documento (la DATA) | Numero | Descrizione (il FORNITORE) | CANTIERE | Importo Eur | Colonna1
    nome: "«Documento» è la data e «Numero» il numero: non si confondono",
    griglia: [
      ["Documento", "Numero", "Descrizione", "CANTIERE", "Importo Eur", "Colonna1"],
      ["11/12/25", "394", "ALFA", "CASTELLETTO", 12500, "OK"],
      ["28/11/25", "148", "BETA SAS", "MANUTENZIONE", 85.4, "OK"],
      // La riga del totale, senza etichetta: la riconosce l'aritmetica.
      ["", "", "", "", 12585.4, ""],
    ],
    intestazione: { riga: 1, colImporto: 5, colFornitore: 3, colNumero: 2 },
    effetti: 2,
    somma: 12585.4,
  },
  {
    // 02 · DATA | N. FATT | FORNITORE | CANTIERE | Importo Eur | Colonna1
    nome: "«N. FATT» batte «DATA», e il fornitore ha la sua colonna",
    griglia: [
      ["DATA", "N. FATT", "FORNITORE", "CANTIERE", "Importo Eur", "Colonna1"],
      ["30/01/26", "1840", "ALFA TRASPORTI", "ROBECCHETTO", 239.68, "OK"],
      ["29/12/25", "257", "BETA SRL", "MAGAZZINO", 829.6, "OK"],
    ],
    intestazione: { riga: 1, colImporto: 5, colFornitore: 3, colNumero: 2 },
    effetti: 2,
    somma: 1069.28,
  },
  {
    // 03 · Documento | Numero | Descrizione | Cantieri | Importo Eur | CONTR.
    nome: "una riga senza importo si conta, non si butta in silenzio",
    griglia: [
      ["Documento", "Numero", "Descrizione", "Cantieri", "Importo Eur", "CONTR."],
      ["13/02/26", "1926", "ALFA SRL", "BRUSONI", 396, "OK"],
      ["13/02/26", "2026", "BETA SRL", "SESTO", null, "da controllare"],
      ["31/01/26", "6", "GAMMA SRL", "SCALA", 1012.6, "OK DDT"],
    ],
    intestazione: { riga: 1, colImporto: 5, colFornitore: 3, colNumero: 2 },
    effetti: 2,
    somma: 1408.6,
  },
  {
    // 04 · titolo su cinque colonne, poi Numero | Descrizione | CANTIERE | Importo Eur | CONTROLLO
    nome: "titolo ripetuto sopra, intestazione in seconda riga",
    griglia: [
      titolo("RIBA SCAD 30 APRILE", 5),
      ["Numero", "Descrizione", "CANTIERE", "Importo Eur", "CONTROLLO"],
      ["135", "ALFA SRL", "TAGLIANDO TRATTORE", 2432.34, "/"],
      ["2826", "BETA SRL", "CANALI", 4512, "NS. ORD"],
    ],
    intestazione: { riga: 2, colImporto: 4, colFornitore: 2, colNumero: 1 },
    effetti: 2,
    somma: 6944.34,
  },
  {
    // 05 · Numero | Descrizione | Importo € | Cantiere | lavorazione | Colonna1
    nome: "«Importo €» in terza colonna, con due colonne di testo dopo",
    griglia: [
      ["Numero", "Descrizione", "Importo €", "Cantiere", "lavorazione", "Colonna1"],
      ["637", "ALFA RAPPRESENTANZE", 380.64, "BAREGGIO", "2 CADITOIE", ""],
      ["341", "BETA MEDICINA", 151, "", "VISITA MEDICA", ""],
    ],
    intestazione: { riga: 1, colImporto: 3, colFornitore: 2, colNumero: 1 },
    effetti: 2,
    somma: 531.64,
  },
  {
    // 06 · Numero | Descrizione | Cantiere | Importo Eur
    nome: "quattro colonne e l'importo per ultimo",
    griglia: [
      ["Numero", "Descrizione", "Cantiere", "Importo Eur"],
      ["390", "ALFA SRL", "TACHIGRAFO", 390.4],
      ["6526", "BETA SRL", "LATTONERIA", 442],
    ],
    intestazione: { riga: 1, colImporto: 4, colFornitore: 2, colNumero: 1 },
    effetti: 2,
    somma: 832.4,
  },
  {
    // 07 · titolo, poi N. | Fornitori | Cantiere | Euro
    nome: "«Euro» come intestazione dell'importo e «N.» del numero",
    griglia: [
      titolo("RIBA SCADENZA 31/07/2026", 4),
      ["N.", "Fornitori", "Cantiere", "Euro"],
      ["59", "ALFA SAS", "Riparazione carrello", 132.49],
      ["88", "BETA SNC", "CANCELLETTO", 3400],
    ],
    intestazione: { riga: 2, colImporto: 4, colFornitore: 2, colNumero: 1 },
    effetti: 2,
    somma: 3532.49,
  },
  {
    // 08 · solo la contabile della banca, nessun Excel: il foglio non c'è
    nome: "un foglio senza tabella non si legge, e dice perché",
    griglia: [["RI.BA SCAD 31-08"], ["pagina 1 di 3"]],
    intestazione: { riga: 0, colImporto: 0, colFornitore: null, colNumero: null },
    effetti: 0,
    somma: 0,
  },
  {
    // 09 · titolo, poi N. | DESCRIZIONE | CANTIERE | IMPORTO | Colonna1
    nome: "intestazioni in maiuscolo",
    griglia: [
      titolo("RI.BA 10 SETTEMBRE", 5),
      ["N.", "DESCRIZIONE", "CANTIERE", "IMPORTO", "Colonna1"],
      ["105", "ALFA SNC", "COPRICONTATORE", 183, "NS ORD 91"],
      ["644", "BETA SRL", "REVISIONE", 139.3, "OK"],
    ],
    intestazione: { riga: 2, colImporto: 4, colFornitore: 2, colNumero: 1 },
    effetti: 2,
    somma: 322.3,
  },
  {
    // 10 · Numero | Descrizione | Importo Eur, tre colonne nude
    nome: "tre colonne, e i numeri di fattura più numerici degli importi",
    griglia: [
      ["Numero", "Descrizione", "Importo Eur"],
      ["13126", "ALFA SRL", 180],
      ["800162", "BETA COPERTURE SRL", 503.25],
      ["282026", "GAMMA SPA", 31.39],
      ["", "", 714.64],
    ],
    intestazione: { riga: 1, colImporto: 3, colFornitore: 2, colNumero: 1 },
    effetti: 3,
    somma: 714.64,
  },
  {
    // 11 · la tabella parte dalla colonna B, l'importo è «TOT» e dopo c'è una
    // copia in «Colonna1»; in fondo la riga «Totale» etichettata.
    nome: "tabella dalla colonna B, «TOT» e la copia in «Colonna1»",
    griglia: [
      [null, ...titolo("RIBA 31 OTTOBRE", 4)],
      [null, "FATTURA", "FORNITORE", "COMMESSA", "TOT", "Colonna1"],
      [null, "904", "ALFA SRL", "TAGLIANDO", 780.8, 780.8],
      [null, "FTV/00862", "BETA SRL", "SALDO", 6000, 6000],
      // Il fornitore scritto male e senza numero: è un effetto, non spazio.
      [null, null, "galmberti", null, 4350, 4350],
      [null, "Totale", null, null, 11130.8, null],
    ],
    intestazione: { riga: 2, colImporto: 5, colFornitore: 3, colNumero: 2 },
    effetti: 3,
    somma: 11130.8,
  },
  {
    // 12 · FATT | FORNITORE | Note | Residuo
    nome: "«Residuo» come intestazione dell'importo",
    griglia: [
      ["FATT", "FORNITORE", "Note", "Residuo"],
      ["2173", "ALFA", "NEW JERSEY IN CEMENTO", 2558.34],
      ["17412/FI", "BETA PETROLI", "GASOLIO", 1741.65],
    ],
    intestazione: { riga: 1, colImporto: 4, colFornitore: 2, colNumero: 1 },
    effetti: 2,
    somma: 4299.99,
  },
];

describe("la tabella di una distinta, dodici layout", () => {
  it.each(LAYOUT)("$nome", ({ griglia, intestazione, effetti, somma }) => {
    const l = leggiEffettiDaGriglia(griglia);
    if (effetti === 0) {
      expect(l.intestazione).toBeNull();
      expect(l.motivo).toContain("intestazione");
      return;
    }
    expect(l.intestazione).toEqual(intestazione);
    expect(l.effetti).toHaveLength(effetti);
    expect(sommaEffetti(l.effetti)).toBeCloseTo(somma, 2);
    expect(l.motivo).toBeNull();
  });

  it("la riga del totale senza etichetta si riconosce dalla somma, non dalla posizione", () => {
    const con = leggiEffettiDaGriglia([
      ["Numero", "Fornitore", "Importo"],
      ["1", "ALFA", 100],
      ["2", "BETA", 50],
      ["", "", 150],
    ]);
    expect(con.effetti).toHaveLength(2);
    expect(con.rigaTotale).toBe(4);

    // Se la somma non torna, è un effetto e resta: meglio uno in più da
    // decidere che un importo buttato.
    const senza = leggiEffettiDaGriglia([
      ["Numero", "Fornitore", "Importo"],
      ["1", "ALFA", 100],
      ["2", "BETA", 50],
      ["", "", 149],
    ]);
    expect(senza.effetti).toHaveLength(3);
    expect(senza.rigaTotale).toBeNull();
  });

  it("una riga senza importo si conta fra le scartate", () => {
    const l = leggiEffettiDaGriglia([
      ["Numero", "Fornitore", "Importo"],
      ["1", "ALFA", 100],
      ["2", "BETA", "da verificare"],
    ]);
    expect(l.effetti).toHaveLength(1);
    expect(l.scartate).toBe(1);
  });

  it("l'effetto senza numero di fattura resta un effetto", () => {
    const l = leggiEffettiDaGriglia([
      ["Numero", "Fornitore", "Importo"],
      [null, "galmberti", 4350],
    ]);
    expect(l.effetti[0]).toMatchObject({ numero: null, fornitore: "galmberti", importo: 4350 });
  });

  it("non confonde «Importo IVA» con l'importo", () => {
    const l = leggiEffettiDaGriglia([
      ["Numero", "Fornitore", "Importo IVA", "Importo"],
      ["1", "ALFA", 22, 122],
    ]);
    expect(l.intestazione?.colImporto).toBe(4);
  });
});

describe("il CSV", () => {
  it("legge il punto e virgola, il BOM e i decimali italiani", () => {
    const csv = "﻿Scadenza;Documento;Metodo di pagamento;Stato;Importo (EUR)\n"
      + "22/09/2026;510/E — ALFA;Bonifico;Scaduta;1.229,12\n"
      + "25/09/2026;66 — BETA;Bonifico;Scaduta;6900\n";
    const l = leggiEffettiDaGriglia(grigliaDaCsv(csv));
    expect(l.intestazione).toEqual({ riga: 1, colImporto: 5, colFornitore: null, colNumero: 2 });
    expect(sommaEffetti(l.effetti)).toBeCloseTo(8129.12, 2);
  });

  it("legge anche la virgola e le celle fra virgolette", () => {
    const csv = 'numero,fornitore,importo\n1,"ALFA, SRL",100.50\n2,BETA,"1,234.56"\n';
    const l = leggiEffettiDaGriglia(grigliaDaCsv(csv));
    expect(l.effetti[0].fornitore).toBe("ALFA, SRL");
    expect(sommaEffetti(l.effetti)).toBeCloseTo(1335.06, 2);
  });
});

describe("gli importi scritti da una persona", () => {
  it.each([
    ["1.234,56", 1234.56],
    ["1234,56", 1234.56],
    ["1 234,56", 1234.56],
    ["€ 1.234,56", 1234.56],
    ["1,234.56", 1234.56],
    ["180", 180],
    ["1.234", 1234],
    ["0,01", 0.01],
    ["(180,00)", -180],
    ["-180,00", -180],
    ["", null],
    ["da verificare", null],
    ["OK DDT", null],
  ])("«%s» → %s", (scritto, atteso) => {
    expect(importoIt(scritto)).toBe(atteso);
  });
});
