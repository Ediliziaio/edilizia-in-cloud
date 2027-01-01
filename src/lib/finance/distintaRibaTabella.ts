/**
 * La distinta che l'ufficio tiene a mano, letta senza AI (01/12/2026).
 *
 * Dentro un addebito Ri.Ba. si caricano i documenti: l'Excel che l'ufficio
 * compila effetto per effetto, la contabile della banca, l'avviso di insoluto.
 * Qui c'è il primo gradino della regola «prima il testo, poi la vista»: una
 * tabella in Excel o in CSV si legge direttamente, e l'AI non la vede mai.
 *
 * IL RICONOSCIMENTO SI GUIDA DALL'INTESTAZIONE, NON DAI NUMERI. Le dodici
 * distinte del 2026 di un'azienda sono dodici fogli diversi: l'intestazione a
 * volte è la prima riga, a volte la seconda perché sopra c'è un titolo ripetuto
 * su cinque colonne; la tabella a volte parte dalla colonna B; la colonna degli
 * importi è la terza, la quarta o la quinta, e non è mai l'ultima (dopo ci sono
 * «CONTROLLO», «Colonna1», una copia del totale). «La colonna con più numeri»
 * sbaglia: i numeri di fattura di quei fogli sono 282026, 13126, 800162 — più
 * numerici degli importi. Le parole dell'intestazione, invece, ci sono sempre.
 *
 * Le parole, in ordine di precedenza, perché un foglio ne contiene due:
 *   · importo → importo · importo eur · importo € · importo (eur) · euro ·
 *     tot · totale · residuo;
 *   · fornitore → fornitore/fornitori, poi ragione sociale/denominazione/
 *     beneficiario, poi descrizione (su metà di quei fogli il nome del
 *     fornitore sta sotto «Descrizione», e il cantiere sotto «Cantiere»);
 *   · numero → fattura/n. fatt, poi numero/n./nr, poi documento. L'ordine
 *     conta: due fogli hanno sia «Documento» (che è la DATA della fattura) sia
 *     «Numero» (che è il numero), e prendere la prima colonna che somiglia a un
 *     numero di documento avrebbe letto le date.
 */

export type CellaDocumento = string | number | boolean | Date | null | undefined;
/** Il foglio come arriva da ExcelJS o da un CSV: righe di celle, senza tipi. */
export type GrigliaDocumento = CellaDocumento[][];

export interface IntestazioneTabella {
  /** Riga dell'intestazione, 1-based come la vede chi apre il file. */
  riga: number;
  /** Colonne 1-based, come le mostra Excel. */
  colImporto: number;
  colFornitore: number | null;
  colNumero: number | null;
}

export interface EffettoLetto {
  /** Il numero di fattura come sta scritto: «808/A», «FTV/00862», «000357/026». */
  numero: string | null;
  fornitore: string | null;
  /** In euro, col segno del foglio: una nota di credito resta negativa. */
  importo: number;
  /** Riga del file, 1-based: serve a dire da dove viene un effetto. */
  riga: number;
}

export interface LetturaTabella {
  intestazione: IntestazioneTabella | null;
  effetti: EffettoLetto[];
  /** Righe sotto l'intestazione senza un importo leggibile: non si buttano via in silenzio. */
  scartate: number;
  /** La riga del totale generale, se ce n'era una: letta e messa da parte, non contata. */
  rigaTotale: number | null;
  /** Perché non si è letto niente. `null` quando la lettura è riuscita. */
  motivo: string | null;
}

const RIGHE_INTESTAZIONE_DA_CERCARE = 15;

/** minuscolo, spazi normali, senza due punti e asterischi finali. */
function normalizza(c: CellaDocumento): string {
  if (c === null || c === undefined) return "";
  if (c instanceof Date) return "";
  return String(c)
    .replace(/\u00a0/g, " ")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[:*]+$/, "");
}

/** La prima parola dell'intestazione, senza quello che sta fra parentesi. */
function primaParola(testo: string): string {
  return testo.replace(/\(.*?\)/g, " ").trim().split(/[\s/]+/)[0] ?? "";
}

const PAROLE_IMPORTO = new Set(["importo", "importi", "euro", "eur", "tot", "totale", "residuo", "imp", "imp."]);

function rangoImporto(testo: string): number | null {
  if (!testo) return null;
  // «Importo IVA», «di cui IVA»: non è quello che la banca ha addebitato.
  if (/\biva\b/.test(testo)) return null;
  const p = primaParola(testo);
  if (!PAROLE_IMPORTO.has(p)) return null;
  // «importo» batte «tot», che su un foglio è la colonna buona e su un altro è
  // la riga del totale generale ricopiata accanto.
  return p === "importo" || p === "importi" ? 0 : 1;
}

function rangoFornitore(testo: string): number | null {
  if (!testo) return null;
  const p = primaParola(testo);
  if (p === "fornitore" || p === "fornitori") return 0;
  if (testo.startsWith("ragione sociale") || p === "denominazione" || p === "beneficiario") return 1;
  if (p === "descrizione") return 2;
  return null;
}

function rangoNumero(testo: string): number | null {
  if (!testo) return null;
  // «n. fatt», «fattura», «fatt.»: il numero del documento, senza dubbio.
  if (/\bfatt/.test(testo)) return 0;
  if (["numero", "nr", "nr.", "num", "num.", "n.", "n", "n.ro", "numero doc"].includes(testo)) return 1;
  const p = primaParola(testo);
  if (p === "documento" || p === "doc" || p === "doc.") return 2;
  return null;
}

/** Il totale generale non è un effetto: si riconosce dalla parola, non dalla posizione. */
const PAROLE_TOTALE = new Set(["totale", "totali", "tot", "tot.", "somma", "total", "totale distinta"]);

/**
 * La riga del totale senza la parola «Totale»: in otto di quei dodici fogli in
 * fondo c'è un `=SOMMA()` nudo, senza etichetta in nessuna colonna. Non si
 * riconosce dalla posizione («l'ultima riga») ma da una prova aritmetica: non
 * ha né numero né fornitore, e il suo importo è esattamente la somma di tutti
 * gli effetti che la precedono. Se quella somma non torna, è un effetto e
 * resta — meglio un effetto in più da decidere che un importo buttato.
 */
function senzaRigaDelTotale(effetti: EffettoLetto[]): { effetti: EffettoLetto[]; totale: EffettoLetto | null } {
  if (effetti.length < 2) return { effetti, totale: null };
  const ultimo = effetti[effetti.length - 1];
  if (ultimo.numero || ultimo.fornitore) return { effetti, totale: null };
  const precedenti = effetti.slice(0, -1);
  if (Math.round(ultimo.importo * 100) !== Math.round(sommaEffetti(precedenti) * 100)) {
    return { effetti, totale: null };
  }
  return { effetti: precedenti, totale: ultimo };
}

interface Candidata { col: number; rango: number }

function migliore(a: Candidata | null, col: number, rango: number | null): Candidata | null {
  if (rango === null) return a;
  // A pari rango vince la colonna più a sinistra: la seconda è una copia.
  return !a || rango < a.rango ? { col, rango } : a;
}

function colonneDellaRiga(riga: CellaDocumento[], entrata: boolean): Omit<IntestazioneTabella, "riga"> | null {
  let importo: Candidata | null = null;
  let fornitore: Candidata | null = null;
  let numero: Candidata | null = null;
  for (let i = 0; i < riga.length; i++) {
    const testo = normalizza(riga[i]);
    if (!testo) continue;
    importo = migliore(importo, i + 1, rangoImporto(testo));
    const ruolo = entrata
      ? (/^(debitore|cliente|ordinante)( |$)/.test(testo) ? 0 : null)
      : rangoFornitore(testo);
    fornitore = migliore(fornitore, i + 1, ruolo);
    numero = migliore(numero, i + 1, rangoNumero(testo));
  }
  // Senza importo non c'è tabella; e una riga che ha solo l'importo è un totale,
  // non un'intestazione.
  if (!importo || (!fornitore && !numero)) return null;
  return { colImporto: importo.col, colFornitore: fornitore?.col ?? null, colNumero: numero?.col ?? null };
}

/**
 * Un importo scritto da una persona: «1.234,56», «1234,56», «1 234.56»,
 * «€ 1.234,56», «(180,00)». L'ultimo separatore decide i decimali; un punto
 * solo, con tre cifre dopo e gruppi regolari, sono le migliaia.
 */
export function importoIt(valore: CellaDocumento): number | null {
  if (valore === null || valore === undefined || valore instanceof Date) return null;
  if (typeof valore === "number") return Number.isFinite(valore) ? valore : null;
  if (typeof valore === "boolean") return null;
  let s = String(valore).replace(/\u00a0/g, " ").trim();
  if (!s) return null;
  let segno = 1;
  // Il negativo fra parentesi: la convenzione di chi arriva dalla contabilità.
  if (/^\(.*\)$/.test(s)) { segno = -1; s = s.slice(1, -1).trim(); }
  s = s.replace(/[€$£]|\beur\b|\beuro\b/gi, " ").trim();
  if (/^-/.test(s)) { segno = -segno; s = s.slice(1).trim(); }
  if (/^\+/.test(s)) s = s.slice(1).trim();
  s = s.replace(/\s/g, "");
  if (!/^[\d.,]+$/.test(s)) return null;
  const ultimoPunto = s.lastIndexOf(".");
  const ultimaVirgola = s.lastIndexOf(",");
  if (ultimoPunto >= 0 && ultimaVirgola >= 0) {
    const dec = Math.max(ultimoPunto, ultimaVirgola);
    s = s.slice(0, dec).replace(/[.,]/g, "") + "." + s.slice(dec + 1).replace(/[.,]/g, "");
  } else if (ultimaVirgola >= 0) {
    s = s.replace(/,/g, ".");
    // «1,234,567» non è un decimale: sono migliaia scritte all'inglese.
    if ((s.match(/\./g) ?? []).length > 1) s = s.replace(/\./g, "");
  } else if (ultimoPunto >= 0) {
    if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  }
  const n = Number(s);
  return Number.isFinite(n) ? segno * n : null;
}

/** Il testo di una cella, per fornitore e numero di fattura. */
function testoCella(cella: CellaDocumento): string | null {
  if (cella === null || cella === undefined) return null;
  if (cella instanceof Date) return null;
  const s = String(cella).replace(/\u00a0/g, " ").trim().replace(/\s+/g, " ");
  return s || null;
}

/**
 * Gli effetti scritti in una tabella, con l'intestazione trovata da sola.
 *
 * Non lancia: un foglio che non si riconosce torna con `motivo` scritto, perché
 * «file non leggibile» senza il perché fa riprovare a caso.
 */
export function leggiEffettiDaGriglia(griglia: GrigliaDocumento, entrata = false): LetturaTabella {
  const righe = griglia ?? [];
  if (!righe.length) {
    return { intestazione: null, effetti: [], scartate: 0, rigaTotale: null, motivo: "Il foglio è vuoto." };
  }
  const limite = Math.min(righe.length, RIGHE_INTESTAZIONE_DA_CERCARE);
  for (let i = 0; i < limite; i++) {
    const colonne = colonneDellaRiga(righe[i] ?? [], entrata);
    if (!colonne) continue;
    const intestazione: IntestazioneTabella = { riga: i + 1, ...colonne };
    const effetti: EffettoLetto[] = [];
    let scartate = 0;
    for (let r = i + 1; r < righe.length; r++) {
      const riga = righe[r] ?? [];
      const nome = colonne.colFornitore ? testoCella(riga[colonne.colFornitore - 1]) : null;
      const numero = colonne.colNumero ? testoCella(riga[colonne.colNumero - 1]) : null;
      if (PAROLE_TOTALE.has(normalizza(nome)) || PAROLE_TOTALE.has(normalizza(numero))) continue;
      const importo = importoIt(riga[colonne.colImporto - 1]);
      if (importo === null || importo === 0) {
        // Una riga completamente vuota è solo spazio nel foglio.
        if (riga.some((c) => testoCella(c))) scartate++;
        continue;
      }
      effetti.push({ numero, fornitore: nome, importo, riga: r + 1 });
    }
    // Un'intestazione vera ha righe sotto: un titolo che somiglia a una
    // intestazione ma non ha effetti sotto non è l'intestazione.
    if (effetti.length) {
      const senza = senzaRigaDelTotale(effetti);
      return {
        intestazione,
        effetti: senza.effetti,
        scartate,
        rigaTotale: senza.totale?.riga ?? null,
        motivo: null,
      };
    }
  }
  return {
    intestazione: null,
    effetti: [],
    scartate: 0,
    rigaTotale: null,
    motivo:
      "Non ho trovato la tabella: serve una riga di intestazione con l'importo (importo, euro, tot, residuo) e il fornitore o il numero di fattura.",
  };
}

/** Il separatore che il file usa davvero: punto e virgola, virgola o tabulazione. */
function separatoreCsv(testo: string): string {
  const righe = testo.split(/\r?\n/).filter((r) => r.trim()).slice(0, 5);
  const candidati = [";", "\t", ","];
  let scelto = ";";
  let meglio = -1;
  for (const sep of candidati) {
    const conteggio = righe.reduce((s, r) => s + (r.split(sep).length - 1), 0);
    if (conteggio > meglio) { meglio = conteggio; scelto = sep; }
  }
  return meglio > 0 ? scelto : ";";
}

/** Un CSV (o un TSV) come griglia. Gestisce le virgolette e il BOM. */
export function grigliaDaCsv(testo: string): GrigliaDocumento {
  // Il BOM che Excel mette davanti ai CSV: se resta, la prima intestazione non
  // si riconosce più.
  const grezzo = String(testo ?? "");
  const pulito = grezzo.charCodeAt(0) === 0xfeff ? grezzo.slice(1) : grezzo;
  if (!pulito.trim()) return [];
  const sep = separatoreCsv(pulito);
  const griglia: GrigliaDocumento = [];
  let riga: string[] = [];
  let cella = "";
  let dentroVirgolette = false;
  for (let i = 0; i < pulito.length; i++) {
    const c = pulito[i];
    if (dentroVirgolette) {
      if (c === '"') {
        if (pulito[i + 1] === '"') { cella += '"'; i++; } else dentroVirgolette = false;
      } else cella += c;
      continue;
    }
    if (c === '"') { dentroVirgolette = true; continue; }
    if (c === sep) { riga.push(cella); cella = ""; continue; }
    if (c === "\n") { riga.push(cella); griglia.push(riga); riga = []; cella = ""; continue; }
    if (c === "\r") continue;
    cella += c;
  }
  if (cella || riga.length) { riga.push(cella); griglia.push(riga); }
  return griglia;
}

/** La somma degli effetti letti, in centesimi tondi: è quello che si confronta. */
export function sommaEffetti(effetti: EffettoLetto[]): number {
  return effetti.reduce((s, e) => s + Math.round(e.importo * 100), 0) / 100;
}
