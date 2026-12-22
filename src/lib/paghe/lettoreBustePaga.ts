import { profiloUnivoco } from "./identitaDocumento";
import type { MensilitaBusta } from "./mensilita";
/**
 * Lettura del PDF che manda il consulente del lavoro (Libro Unico del mese):
 * riconosce ogni pagina, la attribuisce a una persona e a un mese, raggruppa le
 * pagine della stessa busta e decide chi deve ricevere cosa.
 *
 * Funzioni pure sulle righe di testo di ogni pagina (le estrae pdfBustePaga.ts
 * con pdfjs): niente AI. I PDF dei programmi paghe sono testo vero, e il codice
 * fiscale stampato su ogni busta è un aggancio più sicuro di qualunque lettura.
 * Tarato su Zucchetti; le parole chiave sono quelle comuni agli altri programmi
 * (TeamSystem, Inaz, Paghe Web…), che si aggiungono qui quando arriva un PDF vero.
 */

export type TipoDocumentoPaghe = "cedolino" | "presenze" | "riepilogo" | "cu" | "f24" | "cassa_edile" | "unilav" | "altro";

export const TIPI_DOCUMENTO: Record<TipoDocumentoPaghe, { label: string; plurale: string; alDipendente: boolean }> = {
  cedolino: { label: "Busta paga", plurale: "buste paga", alDipendente: true },
  cu: { label: "Certificazione Unica", plurale: "certificazioni uniche", alDipendente: true },
  unilav: { label: "Comunicazione UniLav", plurale: "comunicazioni UniLav", alDipendente: true },
  presenze: { label: "Foglio presenze", plurale: "fogli presenze", alDipendente: false },
  riepilogo: { label: "Riepilogo azienda", plurale: "riepiloghi azienda", alDipendente: false },
  f24: { label: "F24", plurale: "F24", alDipendente: false },
  cassa_edile: { label: "Cassa Edile", plurale: "documenti Cassa Edile", alDipendente: false },
  altro: { label: "Da controllare", plurale: "da controllare", alDipendente: false },
};

export interface ImportiBusta {
  netto: number | null;
  lordo: number | null;
  trattenute: number | null;
  ritenute_irpef: number | null;
  contributi_dipendente: number | null;
}

/** La quota Cassa Edile trattenuta in busta: «C. edile NA | imponibile | contributo». */
export interface QuotaCassaEdile {
  /** Sigla della Cassa (provincia), come stampata. */
  ente: string;
  imponibile: number;
  contributo: number;
}

/** Un rateo come lo stampa il box «RATEI»: precedenti + maturati − goduti = residui (ore o giorni, come sulla busta). */
export interface RateoLetto {
  anniPrecedenti: number;
  maturati: number;
  goduti: number;
  residui: number;
}
export type NomeRateo = "ferie" | "permessi" | "rol" | "exFestivita" | "bancaOre";

/**
 * Ciò che la busta dice di accantonato: la quota di TFR del mese, i ratei (ferie, permessi, ROL…) e il
 * contributo al fondo di previdenza complementare. Valori stampati, mai calcolati: un campo che non si
 * legge con certezza resta fuori.
 */
export interface Accantonamenti {
  tfrMese: number | null;
  ratei: Partial<Record<NomeRateo, RateoLetto>>;
  fondo: { nome: string; importo: number } | null;
}

export interface PaginaLetta extends ImportiBusta {
  /** Solo se scritta nell'intestazione del periodo; assente = ordinaria o non detto. */
  mensilita?: MensilitaBusta;
  collettiva?: boolean;
  /** 0-based, nel file d'origine. */
  indice: number;
  cassaEdile?: QuotaCassaEdile | null;
  accantonamenti?: Accantonamenti | null;
  tipo: TipoDocumentoPaghe;
  codiceFiscale: string | null;
  nome: string | null;
  anno: number | null;
  mese: number | null;
}

export interface DocumentoLetto extends ImportiBusta {
  mensilita?: MensilitaBusta;
  collettiva?: boolean;
  tipo: TipoDocumentoPaghe;
  cassaEdile?: QuotaCassaEdile | null;
  accantonamenti?: Accantonamenti | null;
  /** Pagine (0-based) del file d'origine che compongono il documento. */
  pagine: number[];
  codiceFiscale: string | null;
  nome: string | null;
  anno: number | null;
  mese: number | null;
  /** Solo per i documenti F24: le righe di versamento lette. */
  f24?: LetturaF24;
}

const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
export const NOMI_MESI = MESI.map((m) => m[0].toUpperCase() + m.slice(1));

// Codice fiscale di persona fisica (con omocodie). Quello dell'azienda è numerico: non combacia.
const RE_CF = /\b[A-Z]{6}[0-9LMNPQRSTUV]{2}[A-EHLMPR-T][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]\b/;
const RE_MESE_ANNO = new RegExp(`\\b(${MESI.join("|")})\\b\\s*\\|?\\s*(20\\d{2})\\b`, "i");
// «1.611,00», «1611,00», «-14,33» e «14,33-» (Zucchetti stampa così i negativi).
// Senza cifre o punti a sinistra: «1611,00» non deve diventare «611,00».
const RE_IMPORTO_UNO = /\d,\d{2}(?!\d)/;
const RE_IMPORTO = /(?<![\d.,])-?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}(?!\d)-?/g;

/**
 * Le parole chiave si cercano sul testo «compattato» (senza spazi né separatori):
 * un PDF risalvato spezza le parole lettera per lettera («T | O | T | A | L | E»),
 * e Zucchetti stampa gli spazi delle intestazioni come «s» («NETTOsDELsMESE»).
 */
const compatta = (s: string) => s.replace(/[\s|]+/g, "").toUpperCase();
const intestazione = (parole: string) => new RegExp(parole.split(" ").join("S?"));
const RE_NETTO = intestazione("NETTO DEL MESE");
const RE_NETTO_ALTRI = /NETTO(INBUSTA|APAGARE|DAPAGARE|CORRISPOSTO)/;
const RE_COMPETENZE = intestazione("TOTALE COMPETENZE");
const RE_TRATTENUTE = intestazione("TOTALE TRATTENUTE");
// Ranocchi Software (visto su un Libro Unico vero, azienda edile): non stampa
// «NETTO DEL MESE» né «TOTALE COMPETENZE», ma ogni busta — operaio o
// collaboratore — ha sempre il box «TOTALE IRPEF MESE» e, più sotto, un «NETTO»
// da solo (seguito da ACCREDITO/FIRMA). Una busta edile cita anche la Cassa
// Edile fra i contributi: senza questo aggancio quella pagina veniva scambiata
// per un documento Cassa Edile a sé (classifica() in fondo), e la seconda
// facciata (dove stanno gli importi: la prima ha solo le voci) restava un
// documento diverso perché classificata con un altro tipo — la busta finiva
// spezzata in due invece di un cedolino solo.
const RE_IRPEF_MESE = intestazione("TOTALE IRPEF MESE");
// Una riga intera fatta solo dell'etichetta «... | NETTO» (non un'altra parola che la contiene).
const RE_NETTO_SOLO = /NETTO$/;
const RE_TOTALE_CONTRIBUTI = intestazione("TOTALE CONTRIBUTI");

/** «1.611,00» → 1611; «14,33-» e «-14,33» → -14.33. */
export function numeroIT(s: string): number {
  const negativo = s.startsWith("-") || s.endsWith("-");
  const n = Number(s.replace(/-/g, "").replace(/\./g, "").replace(",", "."));
  return negativo ? -n : n;
}

function ultimoImporto(riga: string): number | null {
  const m = riga.match(RE_IMPORTO);
  return m ? numeroIT(m[m.length - 1]) : null;
}

function classifica(testo: string): TipoDocumentoPaghe {
  const t = compatta(testo);
  if (/RIEPILOGOS?GENERALE|RIEPILOGOS?(AZIENDALE|DITTA)|PROSPETTOS?CONTABILE|TOTALIS?AZIENDA|RIEPILOGATIVOS?CONS?SELEZIONE/.test(t)) return "riepilogo";
  if (/CERTIFICAZIONES?UNICA/.test(t)) return "cu";
  // La ricevuta della comunicazione obbligatoria (assunzione, proroga, trasformazione,
  // cessazione). La seconda facciata non ripete l'intestazione: si riconosce dal
  // «Tipo comunicazione – Comunicazione Obbligatoria» in fondo.
  if (/UNIFICATOS?UNILAV|COMUNICAZIONES?OBBLIGATORIA|CODICES?COMUNICAZIONE/.test(t)) return "unilav";
  // Le parole dell'intestazione F24 non sono contigue nel testo estratto: «MODELLO
  // DI PAGAMENTO» e «UNIFICATO» stanno su due righe con altro in mezzo. Il «Mod. F24»
  // in testa e la delega irrevocabile alla banca, invece, sono righe intere.
  if (/MODELLOS?DIS?PAGAMENTOS?UNIFICATO|MODELLOS?F24|MOD\.?S?F24|DELEGAS?IRREVOCABILE/.test(t)) return "f24";
  // Il Libro Unico di Inaz intitola la pagina delle presenze, senza «giustificativi».
  if (/REGISTROS?DELLES?PRESENZE|FOGLIOS?(DI)?S?PRESENZE|CARTELLINOS?(DELLE)?S?PRESENZE/.test(t)) return "presenze";
  if (/GIUSTIFICATIVI/.test(t) && /TIMBRATURE|GIORNO/.test(t) && !RE_NETTO.test(t)) return "presenze";
  if (RE_NETTO.test(t) || RE_NETTO_ALTRI.test(t) || RE_COMPETENZE.test(t) || RE_IRPEF_MESE.test(t)) return "cedolino";
  // Una busta edile cita la Cassa Edile fra le voci: qui arriva solo ciò che busta non è
  // (il controllo sopra, RE_IRPEF_MESE, intercetta prima la busta vera e propria).
  if (/CASSAS?EDILE|EDILCASSA|DENUNCIAS?MENSILE/.test(t)) return "cassa_edile";
  return "altro";
}

// Le parole stampate accanto al nome, che nome non sono.
const RE_ETICHETTA = /^(CODICE|FISCALE|CODICEFISCALE|COGNOME|NOME|COGNOMEENOME|E|MATRICOLA|INPS|SEDE|DIPENDENTE|LAVORATORE|DATA|NASC|DATADINASCITA|DATANASCITA|RAGIONESOCIALE|DENOMINAZIONE|QUALIFICA|LIVELLO)$/;
/** «CODICE FISCALE» è un'etichetta come «CODICE»: si confronta senza spazi. */
const etichetta = (cella: string) => RE_ETICHETTA.test(compatta(cella));

/**
 * Sull'UniLav, accanto a quello del lavoratore, è stampato il codice fiscale del
 * consulente che ha spedito la comunicazione: il documento non è suo. I codici
 * sotto quell'etichetta si saltano. L'etichetta sta su due righe, col codice in
 * mezzo: si guarda l'intorno, non la sola riga.
 */
const RE_NON_INTESTATARIO = /SOGGETTOCHE|EFFETTUALACOMUNICAZIONE|INTERMEDIARIO|DELEGATO/;

function codiceFiscaleIntestatario(righe: string[]): { cf: string; riga: number } | null {
  for (let i = 0; i < righe.length; i++) {
    const m = righe[i].match(RE_CF);
    if (!m) continue;
    if (RE_NON_INTESTATARIO.test(compatta(righe.slice(Math.max(0, i - 2), i + 2).join(" ")))) continue;
    return { cf: m[0], riga: i };
  }
  return null;
}

/**
 * Dove il nome non sta accanto al codice fiscale ma sotto, su righe etichettate
 * («Cognome | XHEMALI», «Nome | ERMAL»): è il modo dell'UniLav. Si guarda da
 * riga `da` in giù, perché più su c'è il legale rappresentante dell'azienda.
 */
function nomeEtichettato(righe: string[], da: number): string | null {
  const valore = (cercata: RegExp) => {
    for (const riga of righe.slice(da, da + 8)) {
      const celle = riga.split("|").map((c) => c.trim());
      const i = celle.findIndex((c) => cercata.test(compatta(c)));
      const dopo = celle[i + 1];
      if (i >= 0 && dopo && /^[A-ZÀ-Ü' ]{2,}$/i.test(dopo)) return dopo.toUpperCase();
    }
    return null;
  };
  const cognome = valore(/^COGNOME$/);
  const nome = valore(/^NOME$/);
  return cognome && nome ? `${cognome} ${nome}` : cognome ?? nome;
}

/**
 * Il nome accanto al codice fiscale. Zucchetti lo stampa in una cella sola
 * («MARIO ROSSI | CF»); Inaz lo spezza parola per parola e fra nome e codice
 * mette l'etichetta: «COGNOME | E | NOME | DE | ROSA | ROSARIO | CODICE | FISCALE | CF».
 * Prima si prova la cella singola; se è un'etichetta, o non c'è, si cammina
 * all'indietro saltando le etichette e raccogliendo le parole del nome.
 */
function nomeVicinoAlCf(righe: string[], cf: string): string | null {
  // Nei prospetti collaboratori Ranocchi il nome precede la riga del CF.
  const indice = righe.findIndex(r=>r.includes(cf));
  if (indice>0 && righe.slice(Math.max(0,indice-5),indice).some(r=>compatta(r)==="PERCIPIENTEPERIODOCOMPENSO")) {
    const m=righe[indice-1].match(/^COGNOME\s*\|\s*E\s*\|\s*NOME\s*\|\s*([A-ZÀ-Ü' -]+)\s*\|\s*\d{2}\/\d{2}\/\d{4}$/i);
    if(m?.[1]?.trim()) return m[1].trim().toUpperCase();
  }
  for (const riga of righe) {
    if (!riga.includes(cf)) continue;
    const celle = riga.split("|").map((c) => c.trim());
    const i = celle.findIndex((c) => c.includes(cf));
    const prima = celle[i - 1];
    if (prima && /^[A-ZÀ-Ü' ]{5,}$/i.test(prima) && !MESI.includes(prima.toLowerCase()) && !etichetta(prima)) {
      return prima.toUpperCase();
    }
    const pezzi: string[] = [];
    for (let j = i - 1, etichette = 0; j >= 0 && pezzi.length < 4; j--) {
      const cella = celle[j];
      if (!cella) continue;
      const su = cella.toUpperCase();
      if (etichetta(cella)) {
        if (pezzi.length || ++etichette > 4) break;
        continue;
      }
      if (!/^[A-ZÀ-Ü' ]{2,}$/i.test(cella) || MESI.includes(cella.toLowerCase())) break;
      pezzi.unshift(su);
    }
    if (pezzi.join("").length >= 5) return pezzi.join(" ");
  }
  return null;
}

/**
 * Il valore di un box stampato come etichetta su una riga e numeri su una delle
 * successive (Ranocchi Software: le caselle NETTO/TOTALE IRPEF MESE/TOTALE
 * CONTRIBUTI sono etichette a sé, il valore è nella riga coi dati della stessa
 * colonna, 1-3 righe sotto — fra mezzo può esserci solo il numero di riga del
 * foglio presenze, che l'estrazione mescola sulla stessa altezza).
 */
/**
 * Sulle righe coi dati, l'estrazione impasta in coda un pezzo del foglio
 * presenze alla stessa altezza: l'indice di riga nudo («23») e a volte anche le
 * ore della giornata («8,00»). Si toglie solo quella coda, mai un importo vero:
 * un indice è sempre un intero di 1-2 cifre, le ore sempre a ore intere (,00).
 */
function spogliaCodaOre(riga: string): string {
  return riga.replace(/(?:\s*\|\s*\d{1,2}(?:,00)?)+\s*$/, "");
}

function valoreSottoEtichetta(righe: string[], minNumeri = 2): number | null {
  for (const r of righe) {
    const m = spogliaCodaOre(r).match(RE_IMPORTO);
    if (m && m.length >= minNumeri) return numeroIT(m[m.length - 1]);
  }
  return null;
}

/**
 * Il totale da solo su una riga: non quella col dettaglio ente per ente che lo
 * precede (più di un importo), e nemmeno una riga del foglio presenze che la
 * pulizia della coda non è riuscita a staccare del tutto (le sigle ferie/
 * malattia, «FE», «Z», «R», «CM», «MA», restano lettere in mezzo ai numeri: una
 * riga di soli importi non ne ha nessuna).
 */
function valoreTotaleSolo(righe: string[]): number | null {
  for (const r of righe) {
    const pulita = spogliaCodaOre(r);
    if (/[A-Za-z]/.test(pulita)) continue;
    const m = pulita.match(RE_IMPORTO);
    if (m?.length === 1) return numeroIT(m[0]);
  }
  return null;
}

function leggiImporti(righe: string[]): ImportiBusta {
  const out: ImportiBusta = { netto: null, lordo: null, trattenute: null, ritenute_irpef: null, contributi_dipendente: null };
  let contributi = 0;
  let trovatiContributi = false;
  righe.forEach((riga, i) => {
    const c = compatta(riga);
    if (out.netto == null && (RE_NETTO.test(c) || RE_NETTO_ALTRI.test(c))) {
      // Il netto sta sulla riga stessa o su una delle successive, con il simbolo €.
      for (const r of [riga, ...righe.slice(i + 1, i + 4)]) {
        if (/€/.test(r) || r !== riga) {
          const n = ultimoImporto(r);
          if (n != null) { out.netto = n; break; }
        }
      }
    }
    if (out.netto == null && RE_NETTO_SOLO.test(c)) out.netto = valoreSottoEtichetta(righe.slice(i + 1, i + 4));
    if (out.lordo == null && RE_COMPETENZE.test(c)) out.lordo = ultimoImporto(riga);
    if (out.trattenute == null && RE_TRATTENUTE.test(c)) out.trattenute = ultimoImporto(riga);
    if (out.ritenute_irpef == null && /RITENUTES?IRPEF/.test(c) && !/TASS/.test(c)) out.ritenute_irpef = ultimoImporto(riga);
    if (out.ritenute_irpef == null && RE_IRPEF_MESE.test(c)) out.ritenute_irpef = valoreSottoEtichetta(righe.slice(i + 1, i + 4), 3);
    // Contributi a carico del dipendente: le trattenute in percentuale (INPS, FIS, Cassa Edile…).
    if (/\|\s*%\s*\|/.test(riga) && !/IRPEF/i.test(riga)) {
      const n = ultimoImporto(riga);
      if (n != null) { contributi += n; trovatiContributi = true; }
    }
    // Dopo l'etichetta viene prima la riga col dettaglio ente per ente (INPS, Cassa
    // Edile…, più di un importo), poi quella col solo totale: si vuole quest'ultima.
    if (!trovatiContributi && out.contributi_dipendente == null && RE_TOTALE_CONTRIBUTI.test(c)) {
      const n = valoreTotaleSolo(righe.slice(i + 1, i + 6));
      if (n != null) out.contributi_dipendente = n;
    }
  });
  if (trovatiContributi) out.contributi_dipendente = Math.round(contributi * 100) / 100;
  // Ranocchi non scrive l'etichetta «Totale competenze»: il totale sta da solo, subito dopo
  // la riga «Realizzazione Grafica Ranocchi Software», prima dell'importo delle trattenute.
  // (Non vale per il compenso di un collaboratore: lì la riga dopo la firma è l'imponibile INPS.)
  if (out.lordo == null && !righe.some((r) => /PERCIPIENTEPERIODOCOMPENSO/.test(compatta(r)))) {
    const k = righe.findIndex((r) => /REALIZZAZIONEGRAFICARANOCCHI/.test(compatta(r)));
    if (k >= 0) {
      for (const r of righe.slice(k + 1, k + 3)) {
        const pulita = spogliaCodaOre(r);
        if (/[A-Za-z]/.test(pulita)) continue;
        const m = pulita.match(RE_IMPORTO);
        if (m?.length) { out.lordo = numeroIT(m[0]); break; }
      }
    }
  }
  return out;
}

/** Legge una pagina: tipo, persona, mese, importi. `righe` = celle unite da « | ». */
/**
 * Il mese di retribuzione: prima vicino all'intestazione «PERIODO…» (busta e
 * foglio presenze), solo dopo il primo «mese anno» della pagina. Una pagina può
 * citare altri mesi (tredicesima, conguagli, arretrati) che non sono il suo.
 */
function trovaPeriodo(righe: string[]): RegExpMatchArray | null {
  const i = righe.findIndex((r) => /PERIODO/.test(compatta(r)));
  if (i >= 0) {
    for (const r of righe.slice(i, i + 4)) {
      const m = r.match(RE_MESE_ANNO);
      if (m) return m;
    }
  }
  return righe.join("\n").match(RE_MESE_ANNO);
}

/** Il «mese anno» scritto accanto a «PERIODO», senza cercarlo nel resto della pagina. */
function periodoIntestazione(righe: string[]): RegExpMatchArray | null {
  const i = righe.findIndex((r) => /PERIODO/.test(compatta(r)));
  for (const r of i >= 0 ? righe.slice(i, i + 4) : []) {
    const m = r.match(RE_MESE_ANNO);
    if (m) return m;
  }
  return null;
}

// Come la scrivono i programmi paghe: «Tredicesima», «13.ma mensilità», «13^ mens.», «XIII mensilità», «Gratifica natalizia».
const ORDINALE = "[.°º]?(?:MA|ESIMA|A|[\\^ª°º])\\.?";
const RE_TREDICESIMA = new RegExp(`TREDICESIMA|(?:13${ORDINALE}|XIII(?:${ORDINALE})?)MENS|GRATIFICAS?(?:NATALIZIA|DIS?NATALE)`);
const RE_QUATTORDICESIMA = new RegExp(`QUATTORDICESIMA|(?:14${ORDINALE}|XIV(?:${ORDINALE})?)MENS`);
// Senza «mensilità» accanto, o senza l'ordinale, può essere un numero qualsiasi («13 mensilità» del contratto): vale solo nel mese giusto.
const RE_TREDICESIMA_BREVE = /13(?:\.?MA|[\^ª])\.?$|13MENS/;
const RE_QUATTORDICESIMA_BREVE = /14(?:\.?MA|[\^ª])\.?$|14MENS/;
const RE_AGGIUNTIVA = /MENS(?:ILIT(?:A|À|A'))?\.?AGG/;
// Ratei, conguagli e accantonamenti citano la tredicesima in ogni busta ordinaria. Nell'edilizia la gratifica natalizia matura
// in Cassa Edile insieme alle ferie, e il prospetto la nomina tutto l'anno.
const RE_NON_E_LA_MENSILITA = /RATE[OI]|MATURAT|ACCANT|ACCUMUL|CONGUAGL|FERIE|CASSA\s*EDILE/i;
const MESI_DELLA_MENSILITA: Partial<Record<MensilitaBusta, number[]>> = { tredicesima: [12, 1], quattordicesima: [6, 7, 8] };
const DATA_COMPATTA = `(?:${MESI.join("|").toUpperCase()})?/?(?:20\\d{2})?`;
const TITOLO_COMPATTO = "(?:BUSTAS?PAGA|FOGLIOS?PAGA|CEDOLINO(?:S?PAGA)?|PROSPETTOS?(?:DIS?)?PAGA|LIBROS?UNICO(?:S?DELS?LAVORO)?|RETRIBUZIONE|COMPETENZE|MENSILIT(?:A|À)'?|MESE)";
// Una riga fatta della sola dicitura, con davanti il titolo del foglio e accanto la data.
const RE_SOLA_DICITURA = new RegExp(`^(${TITOLO_COMPATTO}?)[-–:.]*(?:DI|DELLA|DEL|PER)?(${DATA_COMPATTA})[-–:.]*((?:13|14|XIII|XIV|TREDICESIMA|QUATTORDICESIMA|GRATIFICA)[A-ZÀ'’\\^ª°º.]*?)[-–:.]*(?:DI|DEL|ANNO)?(${DATA_COMPATTA})$`);

/**
 * La mensilità dell'intestazione («Periodo di retribuzione · Tredicesima 2026», «Dicembre 2026 Mens. agg.»).
 * Si guarda solo la riga del periodo e quelle subito sotto, o una riga fatta della sola dicitura: fra le voci
 * di una busta ordinaria «tredicesima» compare sempre (ratei, conguagli).
 *
 * `mese` è il mese della busta, se si legge: una dicitura isolata vale solo dove quella mensilità si paga
 * davvero. Se è scritta accanto al mese vale sempre.
 */
export function mensilitaBusta(righe: string[], mese: number | null = null): MensilitaBusta | null {
  const nelMese = (m: MensilitaBusta) => mese == null || (MESI_DELLA_MENSILITA[m]?.includes(mese) ?? true);
  const leggi = (r: string): MensilitaBusta | null => {
    if (RE_IMPORTO_UNO.test(r) || RE_NON_E_LA_MENSILITA.test(r)) return null;
    const c = compatta(r);
    const accantoAlMese = RE_MESE_ANNO.test(r);
    if (RE_TREDICESIMA.test(c)) return accantoAlMese || nelMese("tredicesima") ? "tredicesima" : null;
    if (RE_QUATTORDICESIMA.test(c)) return accantoAlMese || nelMese("quattordicesima") ? "quattordicesima" : null;
    if (RE_AGGIUNTIVA.test(c)) return "aggiuntiva";
    if (mese === 12 && RE_TREDICESIMA_BREVE.test(c)) return "tredicesima";
    if ((mese === 6 || mese === 7) && RE_QUATTORDICESIMA_BREVE.test(c)) return "quattordicesima";
    return null;
  };
  const i = righe.findIndex((r) => /PERIODO/.test(compatta(r)));
  for (const r of i >= 0 ? righe.slice(i, i + 4) : []) {
    const m = leggi(r);
    if (m) return m;
  }
  const primoImporto = righe.findIndex((r) => RE_IMPORTO_UNO.test(r));
  for (const [k, r] of righe.entries()) {
    const m = compatta(r).match(RE_SOLA_DICITURA);
    if (!m) continue;
    // La parola da sola è un titolo in testa al foglio; dopo il primo importo è un'etichetta dei ratei o degli accantonamenti.
    const nuda = !m[1] && !m[2] && !m[4] && !m[3]!.includes("MENS");
    if (nuda && primoImporto >= 0 && k > primoImporto) continue;
    const letta = leggi(r);
    if (letta) return letta;
  }
  return null;
}

/** «Tredicesima 2026» senza il mese: è dicembre di quell'anno. */
function periodoTredicesima(righe: string[]): { mese: number; anno: number } | null {
  for (const r of righe) {
    const m = compatta(r).match(/(?:TREDICESIMA|GRATIFICAS?NATALIZIA|13[.°º]?(?:MA|A|[\^ª°º])\.?MENS)(?:MENSILIT(?:A|À)'?|ILIT(?:A|À)'?)?[-–:.]*(?:DEL|ANNO)?(20\d{2})(?!\d)/);
    if (m && !RE_IMPORTO_UNO.test(r)) return { mese: 12, anno: Number(m[1]) };
  }
  return null;
}

/**
 * L'F24 non scrive il mese a parole: il periodo del versamento è quello della
 * sezione INPS, stampato «092026».
 *
 * L'«anno di riferimento» delle righe erario e regioni NON è il periodo: è
 * l'anno d'imposta, e su un F24 di settembre 2026 vale 2025 per il saldo delle
 * addizionali. Dedurlo da lì faceva risultare la seconda facciata di un altro
 * mese e la spezzava via dal documento.
 */
function periodoF24(righe: string[]): { mese: number; anno: number } | null {
  // Prima la riga dei dipendenti: artigiani e professionisti stanno nella stessa sezione, con un altro periodo.
  for (const riga of [...righe.filter((r) => /\bDM10\b/.test(r)), ...righe]) {
    for (const cella of riga.split("|")) {
      const m = cella.replace(/\s+/g, "").match(/^(0[1-9]|1[0-2])(20\d{2})$/);
      if (m) return { mese: Number(m[1]), anno: Number(m[2]) };
    }
  }
  return null;
}

/**
 * La quota Cassa Edile del lavoratore, dal box dei contributi: «C. edile NA | 900,89 | 14,82»
 * (imponibile e contributo, dopo la sigla della Cassa). Non c'è la parte del datore: sta
 * solo nella denuncia mensile che la Cassa riceve, e qui non si inventa.
 */
export function leggiCassaEdile(righe: string[]): QuotaCassaEdile | null {
  for (const r of righe) {
    const m = r.match(/C\.\s*edile\s+([A-Z]{2})\s*\|\s*(\d{1,3}(?:\.\d{3})*,\d{2})\s*\|\s*(\d{1,3}(?:\.\d{3})*,\d{2})/i);
    if (m) return { ente: m[1].toUpperCase(), imponibile: numeroIT(m[2]), contributo: numeroIT(m[3]) };
  }
  return null;
}

const RATEI_ETICHETTE: [RegExp, NomeRateo][] = [
  [/\bFERIE\b/i, "ferie"],
  [/\bPERMESSI\b/i, "permessi"],
  [/\bROL\b/i, "rol"],
  [/EX\s*FESTIVIT/i, "exFestivita"],
  [/BANCA\s*ORE/i, "bancaOre"],
];
const SOLO_IMPORTI = /^(?:\s*(?:-?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}-?)\s*\|?)+$/;

/**
 * La quota di TFR del mese, i ratei e il fondo di previdenza, dai box della busta Zucchetti/Ranocchi.
 *
 * - **TFR del mese**: la riga di valori sotto «FONDO TFR IN AZIENDA | TFR MESE / 0,50% | TFR SPETTANTE | ORE INPS |
 *   ORE LAV. | …». Le celle vuote non si stampano, quindi la posizione si riconosce dal numero di valori: con
 *   tre (TFR mese, ore INPS, ore lavorate) il primo è il TFR del mese; con qualunque altro numero non si sa quale
 *   colonna sia, e non si indovina.
 * - **Ratei**: «FERIE | anni prec. | maturati | goduti | residui», con l'etichetta e i valori anche su righe diverse.
 *   Un rateo si tiene solo se i conti tornano (precedenti + maturati − goduti = residui): altrimenti una colonna è
 *   stata letta al posto di un'altra.
 * - **Fondo**: «Fdo Prevedi | 12,00».
 */
export function leggiAccantonamenti(righe: string[]): Accantonamenti | null {
  let tfrMese: number | null = null;
  const iTfr = righe.findIndex((r) => /FONDO\s*\|?\s*TFR\s*\|?\s*IN\s*\|?\s*AZIENDA/i.test(r));
  if (iTfr >= 0) {
    const valori = righe[iTfr + 1]?.match(RE_IMPORTO) ?? [];
    if (valori.length === 3 && SOLO_IMPORTI.test(righe[iTfr + 1]!)) {
      const v = numeroIT(valori[0]!);
      if (v > 0 && v < 5000) tfrMese = v;
    }
  }

  const ratei: Accantonamenti["ratei"] = {};
  const iRatei = righe.findIndex((r) => /RATEI\s*\|\s*ANNI\s*PREC/i.test(r));
  if (iRatei >= 0) {
    let inAttesa: NomeRateo | null = null;
    for (const r of righe.slice(iRatei, iRatei + 14)) {
      if (/^(MINIMO|TRATT|TFR\b|ENTE)/i.test(r)) break;
      const etichetta = RATEI_ETICHETTE.find(([re]) => re.test(r))?.[1] ?? null;
      const celle = r.split("|").map((c) => c.trim());
      const isImporto = (c: string) => /^-?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}$/.test(c);
      let coda = celle.slice(-4);
      while (coda.length && !isImporto(coda[0]!)) coda = coda.slice(1);
      const letti = coda.length && coda.every(isImporto) ? coda.map(numeroIT) : null;
      // Le celle a zero non si stampano: con tre valori si accetta solo l'unica posizione vuota per cui i conti tornano.
      const quadra = (v: number[]) => Math.abs(v[0]! + v[1]! - v[2]! - v[3]!) <= 0.02;
      let quattro: number[] | null = null;
      if (letti?.length === 4 && quadra(letti)) quattro = letti;
      else if (letti?.length === 3) {
        const ipotesi = [0, 1, 2, 3].map((k) => [...letti.slice(0, k), 0, ...letti.slice(k)]).filter(quadra);
        if (ipotesi.length === 1) quattro = ipotesi[0]!;
      }
      const nome = etichetta ?? (quattro ? inAttesa : null);
      if (quattro && nome) {
        const [anniPrecedenti, maturati, goduti, residui] = quattro as [number, number, number, number];
        if (!ratei[nome]) ratei[nome] = { anniPrecedenti, maturati, goduti, residui };
        inAttesa = null;
      } else {
        inAttesa = etichetta;
      }
    }
  }

  let fondo: Accantonamenti["fondo"] = null;
  for (const r of righe) {
    const m = r.match(/(?:^|\|)\s*Fdo\s+([^|]+?)\s*\|\s*((?:\d{1,3}(?:\.\d{3})+|\d+),\d{2})(?!\d)/i);
    if (m) { fondo = { nome: m[1]!.trim(), importo: numeroIT(m[2]!) }; break; }
  }

  if (tfrMese == null && !Object.keys(ratei).length && !fondo) return null;
  return { tfrMese, ratei, fondo };
}

export function leggiPagina(righe: string[], indice: number): PaginaLetta {
  const testo = righe.join("\n");
  const tipo = classifica(testo);
  const intestatario = tipo === "riepilogo" ? null : codiceFiscaleIntestatario(righe);
  const cf = intestatario?.cf ?? null;
  const inParole = (m: RegExpMatchArray | null) => (m ? { mese: MESI.indexOf(m[1].toLowerCase()) + 1, anno: Number(m[2]) } : null);
  const vicino = inParole(periodoIntestazione(righe));
  const mensilita = tipo === "cedolino" ? mensilitaBusta(righe, vicino?.mese ?? null) : null;
  const aParole = vicino ?? (mensilita === "tredicesima" ? periodoTredicesima(righe) : null) ?? inParole(trovaPeriodo(righe));
  const quando = aParole ?? (tipo === "f24" ? periodoF24(righe) : null);
  return {
    indice,
    tipo,
    codiceFiscale: cf,
    nome: cf ? (nomeVicinoAlCf(righe, cf) ?? (tipo === "unilav" ? nomeEtichettato(righe, intestatario!.riga) : null)) : null,
    mese: quando?.mese ?? null,
    anno: quando?.anno ?? null,
    ...(mensilita ? { mensilita } : {}),
    ...(tipo === "cedolino" ? { cassaEdile: leggiCassaEdile(righe), accantonamenti: leggiAccantonamenti(righe) } : {}),
    ...(tipo === "cedolino" ? leggiImporti(righe) : { netto: null, lordo: null, trattenute: null, ritenute_irpef: null, contributi_dipendente: null }),
  };
}

/**
 * Le persone di una pagina. Il Libro Unico stampa due o tre registri presenze
 * sullo stesso foglio: una pagina sola, più dipendenti, e senza taglio solo il
 * primo verrebbe letto. Si taglia a ogni codice fiscale nuovo e l'intestazione
 * del foglio (la ditta, il mese) va in testa a ciascun pezzo.
 *
 * Solo per i fogli presenze: una busta paga cita il codice fiscale più volte, e
 * tagliarla vorrebbe dire perdere il netto, che sta in fondo.
 */
export function leggiPagine(righe: string[], indice: number): PaginaLetta[] {
  const intera = leggiPagina(righe, indice);
  if (intera.tipo !== "presenze") return [intera];
  const tagli: number[] = [];
  const visti = new Set<string>();
  righe.forEach((riga, i) => {
    const m = riga.match(RE_CF);
    if (m && !visti.has(m[0])) { visti.add(m[0]); tagli.push(i); }
  });
  if (tagli.length < 2) return [intera];
  const testata = righe.slice(0, tagli[0]);
  return tagli.map((inizio, k) => leggiPagina([...testata, ...righe.slice(inizio, tagli[k + 1] ?? righe.length)], indice));
}

/** Il PDF viene ritagliato per pagina fisica, non per blocco di testo. */
export function paginaArchivio(righe: string[], indice: number): PaginaLetta {
  const pagina = leggiPagina(righe, indice);
  if (pagina.tipo !== "presenze") return pagina;
  const codici = new Set(righe.join(" ").toUpperCase().match(new RegExp(RE_CF.source, "g")) ?? []);
  return codici.size > 1 ? { ...pagina, collettiva: true, nome: null, codiceFiscale: null } : pagina;
}

/**
 * Pagine consecutive dello stesso tipo, persona e mese diventano un documento
 * solo: una busta lunga sta su due pagine, e il netto è solo sull'ultima.
 */
export function raggruppaPagine(pagine: PaginaLetta[]): DocumentoLetto[] {
  const docs: DocumentoLetto[] = [];
  for (const p of pagine) {
    const ultimo = docs[docs.length - 1];
    // Una facciata di seguito può non ripetere il codice fiscale (il retro
    // dell'UniLav, la seconda pagina di una busta): resta col suo documento.
    const stesso = ultimo && !ultimo.collettiva && !p.collettiva && ultimo.tipo === p.tipo && (p.codiceFiscale == null || ultimo.codiceFiscale === p.codiceFiscale)
      && (p.mese == null || ultimo.mese === p.mese) && (p.anno == null || ultimo.anno === p.anno)
      && ultimo.pagine[ultimo.pagine.length - 1] === p.indice - 1
      && (p.mensilita == null || ultimo.mensilita === p.mensilita)
      // Il netto chiude la busta: dopo, una pagina con un altro netto, o senza codice fiscale, è un'altra
      // busta. Attaccarla a questa la farebbe arrivare alla persona sbagliata.
      && !(p.tipo === "cedolino" && ultimo.netto != null && p.netto !== ultimo.netto && (p.netto != null || p.codiceFiscale == null));
    if (stesso) {
      ultimo.pagine.push(p.indice);
      ultimo.nome ??= p.nome;
      if (p.cassaEdile) {
        ultimo.cassaEdile = ultimo.cassaEdile
          ? { ...ultimo.cassaEdile, imponibile: Math.round((ultimo.cassaEdile.imponibile + p.cassaEdile.imponibile) * 100) / 100, contributo: Math.round((ultimo.cassaEdile.contributo + p.cassaEdile.contributo) * 100) / 100 }
          : p.cassaEdile;
      }
      if (p.accantonamenti) {
        // Una busta su due pagine: i ratei stanno sulla prima, il TFR sull'ultima. Si tiene ciò che ogni pagina ha letto.
        const a = ultimo.accantonamenti;
        ultimo.accantonamenti = a
          ? { tfrMese: a.tfrMese ?? p.accantonamenti.tfrMese, ratei: { ...p.accantonamenti.ratei, ...a.ratei }, fondo: a.fondo ?? p.accantonamenti.fondo }
          : p.accantonamenti;
      }
      for (const k of ["netto", "lordo", "trattenute", "ritenute_irpef", "contributi_dipendente"] as const) {
        if (p[k] != null) ultimo[k] = k === "contributi_dipendente" ? Math.round(((ultimo[k] ?? 0) + p[k]!) * 100) / 100 : p[k];
      }
    } else {
      const { indice, ...resto } = p;
      docs.push({ ...resto, pagine: [indice] });
    }
  }
  return docs;
}

/** Il foglio presenze stampa il codice fiscale ma non sempre il nome: lo prende dalla busta della stessa persona. */
export function completaNomi<T extends Pick<DocumentoLetto, "codiceFiscale" | "nome">>(docs: T[]): T[] {
  const nomi = new Map<string, string>();
  for (const d of docs) if (d.codiceFiscale && d.nome) nomi.set(d.codiceFiscale, d.nome);
  return docs.map((d) => (d.nome || !d.codiceFiscale || !nomi.has(d.codiceFiscale) ? d : { ...d, nome: nomi.get(d.codiceFiscale)! }));
}

export interface ProfiloPerAbbinamento {
  id: string;
  nome: string | null;
  cognome: string | null;
  codice_fiscale: string | null;
  employee_id: string | null;
  user_id: string | null;
}

export function abbinaProfilo(doc: Pick<DocumentoLetto, "codiceFiscale" | "nome">, profili: ProfiloPerAbbinamento[]) {
  const profilo = profiloUnivoco(doc.codiceFiscale, profili);
  return profilo ? { profilo, per: "codice_fiscale" as const } : null;
}

/** Il mese prevalente fra i documenti (le buste di un caricamento sono di un mese). */
export function periodoPrevalente(docs: Pick<DocumentoLetto, "anno" | "mese">[]): { anno: number; mese: number } | null {
  const conti = new Map<string, number>();
  for (const d of docs) if (d.anno && d.mese) conti.set(`${d.anno}-${d.mese}`, (conti.get(`${d.anno}-${d.mese}`) ?? 0) + 1);
  const top = [...conti.entries()].sort((a, b) => b[1] - a[1])[0];
  if (!top) return null;
  const [anno, mese] = top[0].split("-").map(Number);
  return { anno, mese };
}

/** Il programma paghe che ha prodotto il file, se si riconosce. */
export function riconosciProgramma(testo: string): string | null {
  if (/ZUCCHETTI/i.test(testo)) return "Zucchetti";
  if (/TEAMSYSTEM|TEAM\s*SYSTEM/i.test(testo)) return "TeamSystem";
  // Non «\bINAZ\b»: senza un confine dopo la Z, «DenomINAZione» combacerebbe lo stesso.
  if (/(?<![A-Z])INAZ(?![A-Z])/i.test(testo)) return "Inaz";
  if (/PAGHE\s*WEB|DATAPAGHE|CENTRO\s+PAGHE/i.test(testo)) return "Paghe";
  if (/RANOCCHI\s*SOFTWARE/i.test(testo)) return "Ranocchi";
  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// F24: lettura delle righe, senza AI
// ─────────────────────────────────────────────────────────────────────────────

export type SezioneF24 = "erario" | "inps" | "regioni" | "locali" | "inail";

export interface RigaF24 {
  sezione: SezioneF24;
  /** Codice tributo (erario, regioni, locali), codice sede INPS, oppure «INAIL». */
  codice: string;
  /** INPS e INAIL: la causale del versamento («DM10», «CXX», «P»). */
  causale: string | null;
  /** Regione (due cifre), comune (codice catastale, es. «A024») o sede INAIL, dove c'è. */
  ente: string | null;
  /** Rateazione/mese di riferimento come stampato («0009»), numero di riferimento INAIL, o null. */
  rateazione: string | null;
  /** Mese e anno del periodo di riferimento. Per erario/regioni/locali l'anno è quello d'imposta. */
  mese: number | null;
  anno: number | null;
  debito: number;
  credito: number;
  /** 0-based, nel file d'origine. */
  pagina: number;
}

export interface LetturaF24 {
  righe: RigaF24[];
  codiceFiscale: string | null;
  /** Data di versamento stampata nel riquadro della banca, ISO (aaaa-mm-gg). */
  dataVersamento: string | null;
  /** Periodo del versamento: quello della sezione INPS; senza contributi, quello delle ritenute, dell'IVA o del versamento. */
  mese: number | null;
  anno: number | null;
  totaleDebiti: number;
  totaleCrediti: number;
  /** Somma dei «SALDO FINALE» stampati sulle facciate, null se nessuno è leggibile. */
  saldoFinale: number | null;
  /** Le righe lette quadrano coi totali stampati (debiti, crediti, saldo finale). */
  quadra: boolean;
  avvisi: string[];
}

const CENT = (a: string, b: string) => Number(a.replace(/\./g, "")) + Number(b) / 100;
const AMT = String.raw`(\d{1,9})\s(\d{2})`;
// La rateazione può mancare: IVA, IRES e rimborsi del 730 hanno solo l'anno di riferimento.
const CODICE_E_ANNO = String.raw`([1-9]\d{3})\s*\|\s*(?:(\d{4})\s*\|\s*)?(20\d{2})\s*\|\s*${AMT}(?!\d)`;
const RE_ERARIO = new RegExp(CODICE_E_ANNO);
const RE_REGIONI = new RegExp(String.raw`(\d)\s(\d)\s*\|\s*${CODICE_E_ANNO}`);
// Fra il comune e il codice, per l'IMU, ci sono le crocette (acconto, saldo…) e il numero degli immobili.
const RE_LOCALI = new RegExp(String.raw`([A-Z])\s(\d{2})\s(\d)\s*\|\s*(?:[Xx\d](?:\s?[Xx\d]){0,2}\s*\|\s*){0,6}?${CODICE_E_ANNO}`);
// Artigiani, commercianti e professionisti hanno due periodi (da, a): DM10 e CXX uno solo.
const RE_INPS = new RegExp(String.raw`^(\d{4})[\s|]+([A-Z0-9]{2,4})\b[^|]*(?:\|[^|]*)?\|\s*(0[1-9]|1[0-2])(20\d{2})\s*\|\s*(?:(?:0[1-9]|1[0-2])20\d{2}\s*\|\s*)?${AMT}(?!\d)`);
// INAIL: sede (5 cifre), codice ditta (7-9), controcodice (2), numero di riferimento (6), causale, importo.
const RE_INAIL = new RegExp(String.raw`(?:^|\|)\s*((?:\d[\s|]*){20,22})([A-Z])\s*\|\s*${AMT}(?!\d)`);
/** Codici che nell'F24 di un datore di lavoro sono crediti compensati (colonna B), quando il totale stampato non basta a stabilirlo. */
const CREDITI_NOTI = new Set(["1627", "1628", "1631", "1633", "1634", "1655", "1669", "1671", "1701", "1702", "1703", "1704", "3796", "3797", "6781", "6782"]);

function totaleStampato(righe: string[], lettera: string): number | null {
  const re = new RegExp(String.raw`\|\s*${lettera}\s*\|\s*(?:${AMT}|,)`);
  for (const r of righe) {
    if (!/^TOTALE\b/.test(r)) continue;
    const m = r.match(re);
    if (m) return m[1] ? CENT(m[1], m[2]) : 0;
  }
  return null;
}

/** Fra più righe, quali sono a credito: le ultime sulla pagina il cui importo, sommato, dà il totale stampato. */
function indiciACredito(importi: number[], codici: string[], creditoStampato: number): number[] | null {
  const noti = importi.map((_, i) => i).filter((i) => CREDITI_NOTI.has(codici[i]));
  const somma = (ix: number[]) => Math.round(ix.reduce((s, i) => s + importi[i], 0) * 100) / 100;
  if (somma(noti) === creditoStampato) return noti;
  if (importi.length > 16) return null;
  const trovati: number[][] = [];
  for (let mask = 1; mask < 1 << importi.length; mask++) {
    const ix = importi.map((_, i) => i).filter((i) => mask & (1 << i));
    if (somma(ix) === creditoStampato) trovati.push(ix);
  }
  // Più combinazioni possibili: non si indovina.
  return trovati.length === 1 ? trovati[0] : null;
}

/** L'IVA scrive il periodo nel codice tributo: 6001-6012 i mesi, 6031-6034 i trimestri, 6013 e 6035 l'acconto di dicembre. */
const MESE_DEL_CODICE_IVA: Record<string, number> = {
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(6001 + i), i + 1])),
  "6031": 3, "6032": 6, "6033": 9, "6034": 12, "6013": 12, "6035": 12,
};

/**
 * Il mese di un F24 senza contributi INPS: quello scritto fra le righe dell'erario (le ritenute «0009», l'IVA di
 * settembre 6009), il più recente. Se nessuna ce l'ha (IMU, imposte sui redditi) vale il mese prima del versamento,
 * come per ogni F24 del 16. L'anno da solo non dice niente: su un saldo è quello d'imposta.
 */
function periodoSenzaInps(righe: RigaF24[], dataVersamento: string | null): { mese: number; anno: number } | null {
  let scelto: { mese: number; anno: number } | null = null;
  for (const r of righe) {
    const mese = r.sezione === "erario" ? r.mese ?? MESE_DEL_CODICE_IVA[r.codice] : null;
    if (mese && r.anno && (!scelto || r.anno * 12 + mese > scelto.anno * 12 + scelto.mese)) scelto = { mese, anno: r.anno };
  }
  if (scelto || !dataVersamento) return scelto;
  const [anno, mese] = dataVersamento.split("-").map(Number);
  if (!(mese >= 1 && mese <= 12)) return null;
  return mese === 1 ? { mese: 12, anno: anno - 1 } : { mese: mese - 1, anno };
}

/** Legge un F24 (tutte le facciate, ciascuna come righe di celle unite da « | »). Solo regole: niente AI. */
export function leggiF24(facciate: { righe: string[]; indice: number }[]): LetturaF24 {
  const righeLette: RigaF24[] = [];
  const avvisi: string[] = [];
  let cf: string | null = null;
  let dataVersamento: string | null = null;
  let saldoFinale: number | null = null;
  let quadra = true;
  // Lo stesso modello stampato in più copie (banca, poste, contribuente) si conta una volta sola.
  const gia = new Set<string>();

  for (const { righe, indice } of facciate) {
    let sezione: SezioneF24 | null = null;
    let saldoPagina: number | null = null;
    const daPagina: RigaF24[] = [];

    for (const r of righe) {
      if (!cf) {
        const m = r.match(/^CODICE FISCALE\s*\|\s*((?:\d\s?){11})\b/);
        if (m) cf = m[1].replace(/\s/g, "");
      }
      if (!dataVersamento) {
        const m = r.match(/^(\d)\s(\d)\s(\d)\s(\d)\s(\d)\s(\d)\s(\d)\s(\d)\s*\|/);
        if (m) dataVersamento = `${m[5]}${m[6]}${m[7]}${m[8]}-${m[3]}${m[4]}-${m[1]}${m[2]}`;
      }
      const intestazione = r.match(/SEZIONE\s+(ERARIO|INPS|REGIONI|IMU|ALTRI ENTI)/);
      if (intestazione) {
        sezione = intestazione[1] === "ERARIO" ? "erario" : intestazione[1] === "INPS" ? "inps"
          : intestazione[1] === "REGIONI" ? "regioni" : intestazione[1] === "IMU" ? "locali" : "inail";
        continue;
      }
      const fin = r.match(new RegExp(String.raw`^EURO\s*\|\s*[+\-–]?\s*\|\s*${AMT}\s*$`));
      if (fin) { saldoPagina = Math.round(((saldoPagina ?? 0) + CENT(fin[1], fin[2])) * 100) / 100; continue; }
      if (!sezione) continue;

      let m: RegExpMatchArray | null;
      if (sezione === "erario" && (m = r.match(RE_ERARIO))) {
        daPagina.push({ sezione, codice: m[1], causale: null, ente: null, rateazione: m[2] ?? null, mese: null, anno: Number(m[3]), debito: CENT(m[4], m[5]), credito: 0, pagina: indice });
      } else if (sezione === "regioni" && (m = r.match(RE_REGIONI))) {
        daPagina.push({ sezione, codice: m[3], causale: null, ente: m[1] + m[2], rateazione: m[4] ?? null, mese: null, anno: Number(m[5]), debito: CENT(m[6], m[7]), credito: 0, pagina: indice });
      } else if (sezione === "locali" && (m = r.match(RE_LOCALI))) {
        daPagina.push({ sezione, codice: m[4], causale: null, ente: m[1] + m[2] + m[3], rateazione: m[5] ?? null, mese: null, anno: Number(m[6]), debito: CENT(m[7], m[8]), credito: 0, pagina: indice });
      } else if (sezione === "inps" && (m = r.match(RE_INPS))) {
        daPagina.push({ sezione, codice: m[1], causale: m[2], ente: null, rateazione: null, mese: Number(m[3]), anno: Number(m[4]), debito: CENT(m[5], m[6]), credito: 0, pagina: indice });
      } else if (sezione === "inail" && (m = r.match(RE_INAIL))) {
        const cifre = m[1].replace(/\D/g, "");
        const riferimento = cifre.slice(-6);
        // «902026» è l'autoliquidazione del 2026; gli altri numeri di riferimento non dicono l'anno.
        daPagina.push({ sezione, codice: "INAIL", causale: m[2], ente: cifre.slice(0, 5), rateazione: riferimento, mese: null, anno: /^9020\d{2}$/.test(riferimento) ? Number(riferimento.slice(2)) : null, debito: CENT(m[3], m[4]), credito: 0, pagina: indice });
      }
    }

    if (daPagina.length || saldoPagina != null) {
      const firma = JSON.stringify([saldoPagina, daPagina.map(({ pagina: _pagina, ...riga }) => riga)]);
      if (gia.has(firma)) continue;
      gia.add(firma);
    }
    if (saldoPagina != null) saldoFinale = Math.round(((saldoFinale ?? 0) + saldoPagina) * 100) / 100;

    // Mese di riferimento dalla rateazione «00MM»; l'anno è già quello della riga.
    for (const riga of daPagina) {
      if (riga.rateazione && /^00(0[1-9]|1[0-2])$/.test(riga.rateazione)) riga.mese = Number(riga.rateazione.slice(2));
    }

    // Debiti e crediti: il totale stampato in colonna B/D/F/H dice quanto vale la colonna a credito.
    const lettere: Record<SezioneF24, [string, string]> = { erario: ["A", "B"], inps: ["C", "D"], regioni: ["E", "F"], locali: ["G", "H"], inail: ["I", "L"] };
    for (const s of Object.keys(lettere) as SezioneF24[]) {
      const sue = daPagina.filter((x) => x.sezione === s);
      const deb = totaleStampato(righe, lettere[s][0]);
      const cred = totaleStampato(righe, lettere[s][1]);
      if (sue.length && cred != null && cred > 0) {
        const ix = indiciACredito(sue.map((x) => x.debito), sue.map((x) => x.codice), cred);
        if (ix) for (const i of ix) { sue[i].credito = sue[i].debito; sue[i].debito = 0; }
        else { quadra = false; avvisi.push(`F24 pagina ${indice + 1}: non si capisce quali righe della sezione ${s} sono a credito`); }
      }
      const sommaDeb = Math.round(sue.reduce((t, x) => t + x.debito, 0) * 100) / 100;
      if (deb != null && sommaDeb !== deb) { quadra = false; avvisi.push(`F24 pagina ${indice + 1}: i debiti letti in ${s} (${sommaDeb}) non sono quelli stampati (${deb})`); }
    }
    if (totaleStampato(righe, "M")) { quadra = false; avvisi.push(`F24 pagina ${indice + 1}: ci sono versamenti ad altri enti previdenziali, che non si leggono da soli`); }
    righeLette.push(...daPagina);
  }
  // Il mese è quello dei contributi dei dipendenti: artigiani e professionisti versano per trimestri.
  const inps = righeLette.filter((x) => x.sezione === "inps");
  const periodo = inps.find((x) => x.causale === "DM10") ?? inps.find((x) => x.causale === "CXX" || x.causale === "C10") ?? inps[0]
    ?? periodoSenzaInps(righeLette, dataVersamento);

  const totaleDebiti = Math.round(righeLette.reduce((t, x) => t + x.debito, 0) * 100) / 100;
  const totaleCrediti = Math.round(righeLette.reduce((t, x) => t + x.credito, 0) * 100) / 100;
  const saldoLetto = Math.round((totaleDebiti - totaleCrediti) * 100) / 100;
  if (saldoFinale != null && saldoFinale !== saldoLetto) {
    quadra = false;
    avvisi.push(`F24: il saldo finale stampato (${saldoFinale}) non è quello delle righe lette (${saldoLetto})`);
  }
  if (righeLette.length === 0) { quadra = false; avvisi.push("F24: nessuna riga di versamento riconosciuta"); }

  return {
    righe: righeLette, codiceFiscale: cf, dataVersamento,
    mese: periodo?.mese ?? null, anno: periodo?.anno ?? null,
    totaleDebiti, totaleCrediti, saldoFinale, quadra, avvisi,
  };
}

/** Riquadri Ranocchi in centesimi. Pubblica solo una scomposizione che spiega il residuo esatto. */
export function dettaglioTrattenute(righe: string[], residuo: number) {
  const etichette = righe.map(compatta);
  const a = etichette.findIndex(x => x.endsWith("TOT.ADDIZIONALI"));
  const t = etichette.findIndex(x => x.endsWith("TRATTENUTEDAVOCIARROTOND.PREC.ALTRETRATTENUTE"));
  const n = etichette.findIndex(x => x.endsWith("ARROTOND.ATT.NETTO"));
  if (a < 0 || t <= a || n <= t || !Number.isSafeInteger(residuo)) return null;
  const valori = (da: number, fino: number) => {
    for (const r of righe.slice(da + 1, fino)) {
      if (/[a-zA-Z-]/.test(r)) continue;
      const celle = r.split("|").map(x => x.trim());
      const giorno = celle.findIndex(x => /^\d{1,2}$/.test(x));
      const importi = (giorno < 0 ? celle : celle.slice(0, giorno)).filter(x => /^\d[\d.]*,\d{2}$/.test(x));
      if (importi.length) return importi.map(x => Math.round(numeroIT(x) * 100));
    }
    return [];
  };
  const trat = valori(t,n), netto = valori(n,n+3);
  const addizionali = valori(a,t).at(-1) ?? 0;
  if (trat.length < 2 || trat.length > 3 || netto.length < 2 || netto.length > 3) return null;
  const voci = trat[0], precedente = trat.length === 3 ? trat[1] : 0;
  const attuale = netto[netto.length - 2];
  if (precedente >= 100 || attuale >= 100 || voci + precedente !== trat.at(-1) ||
      voci + precedente - attuale + addizionali !== residuo) return null;
  return { voci, precedente, attuale, addizionali };
}
