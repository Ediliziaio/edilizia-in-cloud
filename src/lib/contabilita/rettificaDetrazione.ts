/**
 * Rettifica della detrazione IVA e beni sotto sorveglianza.
 *
 * Norma: art. 19-bis2 DPR 633/1972, che dal 1° gennaio 2027 diventa l'art. 59 del Testo
 * unico IVA (D.Lgs. 19 gennaio 2026 n. 10; la decorrenza è nell'art. 171 dello stesso
 * decreto). Il testo dell'art. 59 è stato letto sulla **Gazzetta Ufficiale** — Supplemento
 * ordinario n. 4/L alla GU n. 24 del 30 gennaio 2026 — che in rubrica lo dichiara
 * corrispondente all'art. 19-bis2. Le citazioni fra virgolette qui sotto vengono da lì.
 *
 * Quello che il testo dice, e che conta per questo calcolo:
 *
 * - **Beni ammortizzabili (c. 2 e 3)**: la sorveglianza copre «l'anno della loro entrata in
 *   funzione ovvero [i] quattro anni successivi» — cinque anni in tutto, che decorrono
 *   dall'**entrata in funzione**, non dall'acquisto.
 * - **Fabbricati (c. 7)**: «il periodo di rettifica è stabilito in dieci anni, decorrenti da
 *   quello di acquisto o di ultimazione». Per le aree fabbricabili «l'obbligo di rettifica
 *   decennale decorre dalla data di ultimazione dei fabbricati insistenti sulle aree
 *   medesime».
 * - **Quanto si rettifica (c. 3)**: «aumentando o diminuendo l'imposta annuale in ragione di
 *   un quinto della differenza tra l'ammontare della detrazione operata e quello
 *   corrispondente alla percentuale di detrazione dell'anno di competenza». La base della
 *   differenza è dunque l'**imposta sull'acquisto**, non l'imposta detratta: la differenza è
 *   `imposta × (percentuale d'origine − percentuale dell'anno)`.
 * - **Soglia (c. 3)**: la rettifica è dovuta «in caso di variazione della percentuale di
 *   detrazione superiore a dieci punti». Dieci punti esatti non bastano: serve *superiore*.
 *   Sotto soglia «la rettifica può essere eseguita» per opzione, «a condizione che il
 *   soggetto passivo adotti lo stesso criterio per almeno cinque anni consecutivi e ne dia
 *   comunicazione con la dichiarazione annuale».
 * - **Acquisto ed entrata in funzione in anni diversi (c. 3)**: «la prima rettifica è
 *   eseguita, per tutta l'imposta relativa al bene, in base alla percentuale di detrazione
 *   definitiva di quest'ultimo anno anche se lo scostamento non è superiore a dieci punti».
 *   Non un quinto: tutta l'imposta, e senza soglia.
 * - **Beni rilevanti (c. 4)**: «non si considerano ammortizzabili i beni di costo unitario
 *   non superiore a euro 516,45, né quelli il cui coefficiente di ammortamento […] è
 *   superiore al venticinque per cento». I fabbricati sono «comunque considerati beni
 *   ammortizzabili» (c. 7), quindi la soglia non li riguarda.
 * - **Cessione nel periodo di sorveglianza (c. 5)**: rettifica «in unica soluzione per gli
 *   anni mancanti al compimento del periodo di rettifica», con percentuale al 100% se la
 *   cessione è imponibile, «ma l'ammontare dell'imposta detraibile non può eccedere quello
 *   dell'imposta relativa alla cessione del bene».
 * - **Quando (c. 8)**: le rettifiche «sono effettuate nella dichiarazione relativa all'anno
 *   in cui si verificano gli eventi che le determinano». Non nella liquidazione periodica.
 *
 * Quello che resta da chiedere al commercialista, e che qui non si decide:
 *
 * 1. **Quali acquisti sono promiscui** (§3.3 dell'analisi di conformità). La percentuale di
 *    detrazione dell'anno con cui confrontare quella d'origine è, qui, il pro-rata aziendale
 *    dell'anno. Per un bene specificamente afferente a operazioni imponibili il pro-rata non
 *    c'entra: lo si esclude con `proRataApplicabile = false`. Il valore predefinito
 *    «promiscuo» è prudente, non è la risposta.
 * 2. **La soglia in euro**: il DPR 633/72 la scrive in lire (un milione, cioè 516,46 € al
 *    cambio di legge), il Testo unico in euro (516,45 €). Un centesimo di differenza, che
 *    conta solo per un bene di costo esattamente 516,46 €. Qui si usa 516,46; vedi
 *    `SOGLIA_COSTO_UNITARIO_TESTO_UNICO`.
 * 3. **Il comma «per masse»** (mutamento di regime, oggi art. 19-bis2 c. 3): abrogato
 *    dall'art. 9 del D.Lgs. 4 dicembre 2025 n. 186, con l'abrogazione differita al 1° gennaio
 *    2027 in sede di conversione del milleproroghe. Nell'art. 59 non c'è più. Questo modulo
 *    non lo tratta.
 *
 * Il calcolo vive anche in SQL, in `iva_rettifica_detrazione_anno`, perché la dichiarazione
 * annuale avrà bisogno del totale dal database. Le due formule devono cambiare insieme:
 * `rettificaDetrazioneDatabase.test.ts` le confronta sugli stessi beni.
 */

/** «variazione della percentuale di detrazione superiore a dieci punti» (art. 59 c. 3). */
export const SOGLIA_PUNTI_PRO_RATA = 10;

/**
 * Costo unitario sotto il quale un bene non è ammortizzabile ai fini dell'articolo.
 * Il DPR 633/72 dice «un milione di lire»: 1.000.000 / 1.936,27 = 516,4569…
 */
export const SOGLIA_COSTO_UNITARIO = 516.46;

/** Lo stesso limite nel Testo unico, scritto in euro: «non superiore a euro 516,45». */
export const SOGLIA_COSTO_UNITARIO_TESTO_UNICO = 516.45;

/** «né quelli il cui coefficiente di ammortamento […] è superiore al venticinque per cento». */
export const COEFFICIENTE_AMMORTAMENTO_MASSIMO = 25;

export type NaturaBene =
  | "ammortizzabile"
  | "immateriale"
  | "fabbricato"
  | "area_fabbricabile";

export type StatoBene =
  | "sorvegliato"
  | "ceduto"
  | "destinazione_mutata"
  | "dismesso"
  | "chiuso";

/** Una riga di `iva_beni_sorvegliati`, nei nomi del frontend. */
export interface BeneSorvegliato {
  id: string;
  descrizione: string;
  natura: NaturaBene;
  /** ISO `YYYY-MM-DD`. */
  dataAcquisto: string;
  dataEntrataFunzione: string | null;
  dataUltimazione: string | null;
  costoUnitario: number;
  /** L'IVA sull'acquisto: la base del quinto o del decimo. */
  impostaAcquisto: number;
  /** Quanto se n'è effettivamente detratto all'origine. */
  impostaDetratta: number;
  percentualeDetrazioneOrigine: number;
  coefficienteAmmortamento: number | null;
  proRataApplicabile: boolean;
  opzioneSottoSoglia: boolean;
  stato: StatoBene;
  dataUscita: string | null;
  /** Solo per i beni ceduti: la vendita è soggetta a IVA? `null` finché non è stato indicato. */
  cessioneImponibile?: boolean | null;
  /** Solo per i beni ceduti: l'IVA sulla vendita, che fa da tetto all'aumento della detrazione. */
  impostaCessione?: number | null;
}

/**
 * La percentuale di detrazione DEFINITIVA di un anno (quella della dichiarazione annuale), o `null` se non
 * c'è. Serve per i beni entrati in funzione in un anno diverso da quello dell'acquisto.
 */
export type PercentualeDefinitiva = (anno: number) => number | null;

export type TipoRettifica =
  | "variazione_pro_rata"
  | "prima_rettifica_entrata_funzione"
  | "cessione";

export interface RettificaAnnuale {
  beneId: string;
  descrizione: string;
  anno: number;
  annoInizio: number;
  annoFine: number;
  anniSorveglianza: 5 | 10;
  /** Quanti anni di sorveglianza restano, compreso quello in corso. */
  anniResidui: number;
  percentualeOrigine: number;
  percentualeAnno: number | null;
  /** Punti di scostamento, con segno: positivo = si detraeva più di quanto spetti oggi. */
  scostamentoPunti: number | null;
  /**
   * Variazione della **detrazione**, arrotondata al centesimo. Negativa = detrazione da
   * restituire, cioè imposta annuale in aumento e rettifica a sfavore del contribuente.
   */
  variazioneDetrazione: number | null;
  dovuta: boolean;
  tipo: TipoRettifica;
  motivo: string;
}

/** Arrotondamento al centesimo, mezzo lontano da zero: come `round(numeric, 2)` in Postgres. */
function arrotonda2(valore: number): number {
  const segno = valore < 0 ? -1 : 1;
  return (segno * Math.round(Math.abs(valore) * 100)) / 100;
}

function anno(data: string | null): number | null {
  if (!data) return null;
  const n = Number.parseInt(data.slice(0, 4), 10);
  return Number.isFinite(n) ? n : null;
}

/** Cinque anni per i beni ammortizzabili e immateriali, dieci per fabbricati e aree. */
export function anniSorveglianza(natura: NaturaBene): 5 | 10 {
  return natura === "fabbricato" || natura === "area_fabbricabile" ? 10 : 5;
}

/**
 * L'anno da cui decorre la sorveglianza, o `null` se non è ancora determinato: un bene non
 * ancora entrato in funzione, un'area i cui fabbricati non sono ultimati. In quel caso il
 * bene sta nel registro ma non produce rettifiche — l'entrata in funzione non si presume.
 */
export function inizioSorveglianza(bene: BeneSorvegliato): number | null {
  switch (bene.natura) {
    case "ammortizzabile":
    case "immateriale":
      return anno(bene.dataEntrataFunzione);
    case "fabbricato":
      return anno(bene.dataUltimazione) ?? anno(bene.dataAcquisto);
    case "area_fabbricabile":
      return anno(bene.dataUltimazione);
  }
}

export function fineSorveglianza(bene: BeneSorvegliato): number | null {
  const inizio = inizioSorveglianza(bene);
  return inizio === null ? null : inizio + anniSorveglianza(bene.natura) - 1;
}

/** Il bene è sotto sorveglianza nell'anno indicato? */
export function sottoSorveglianza(bene: BeneSorvegliato, annoRif: number): boolean {
  const inizio = inizioSorveglianza(bene);
  const fine = fineSorveglianza(bene);
  if (inizio === null || fine === null) return false;
  if (annoRif < inizio || annoRif > fine) return false;
  // Un bene uscito resta rilevante per l'anno dell'uscita: la rettifica di quell'anno si fa.
  if (bene.stato !== "sorvegliato") {
    const uscita = anno(bene.dataUscita);
    if (uscita !== null && uscita < annoRif) return false;
  }
  return true;
}

/** Anni di sorveglianza che restano, compreso quello in corso. Zero se è finita. */
export function anniResidui(bene: BeneSorvegliato, annoRif: number): number {
  const fine = fineSorveglianza(bene);
  if (fine === null) return 0;
  return Math.max(0, fine - annoRif + 1);
}

/**
 * Il bene rientra fra quelli sorvegliati? Soglia di costo unitario e coefficiente di
 * ammortamento (art. 59 c. 4). I fabbricati sono «comunque» ammortizzabili (c. 7): nessuna
 * soglia li esclude.
 */
export function beneRilevante(
  natura: NaturaBene,
  costoUnitario: number,
  coefficienteAmmortamento: number | null,
): { rilevante: boolean; motivo: string } {
  if (natura === "fabbricato" || natura === "area_fabbricabile") {
    return {
      rilevante: true,
      motivo: "Fabbricato o area: sempre sorvegliato, per dieci anni",
    };
  }
  if (costoUnitario <= SOGLIA_COSTO_UNITARIO) {
    return {
      rilevante: false,
      motivo: `Costo unitario non superiore a ${SOGLIA_COSTO_UNITARIO.toFixed(2)} €: fuori dalla sorveglianza`,
    };
  }
  if (
    coefficienteAmmortamento !== null &&
    coefficienteAmmortamento > COEFFICIENTE_AMMORTAMENTO_MASSIMO
  ) {
    return {
      rilevante: false,
      motivo: `Coefficiente di ammortamento superiore al ${COEFFICIENTE_AMMORTAMENTO_MASSIMO}%: non è bene ammortizzabile ai fini dell'articolo`,
    };
  }
  return { rilevante: true, motivo: "Bene ammortizzabile sorvegliato per cinque anni" };
}

/**
 * La percentuale della «detrazione operata» con cui si confronta l'anno `annoRif`, o `null` se non si sa.
 *
 * Di norma è quella dell'acquisto. Quando acquisto ed entrata in funzione cadono in anni diversi, la prima
 * rettifica riporta TUTTA l'imposta alla percentuale definitiva dell'anno di entrata in funzione (art. 59
 * c. 3): da lì in poi la detrazione operata è quella. Continuare a confrontare con l'acquisto toglieva di
 * nuovo, un quinto all'anno, quello che la prima rettifica aveva già restituito per intero.
 */
export function percentualeDiConfronto(
  bene: BeneSorvegliato,
  annoRif: number,
  definitivaDi: PercentualeDefinitiva,
): number | null {
  const entrata = anno(bene.dataEntrataFunzione);
  const quinquennale = bene.natura === "ammortizzabile" || bene.natura === "immateriale";
  if (!quinquennale || !bene.proRataApplicabile || entrata === null || entrata === anno(bene.dataAcquisto) || annoRif <= entrata)
    return bene.percentualeDetrazioneOrigine;
  return definitivaDi(entrata);
}

/**
 * La rettifica dell'anno per un bene, o `null` se il bene non è sotto sorveglianza in
 * quell'anno. `percentualeAnno` è la percentuale di detrazione definitiva dell'anno: con
 * `null` (non ancora impostata) il prospetto elenca il bene ma non calcola nulla.
 * `definitivaDi` dà le percentuali definitive degli anni prima.
 */
export function calcolaRettificaAnnuale(
  bene: BeneSorvegliato,
  annoRif: number,
  percentualeAnno: number | null,
  definitivaDi: PercentualeDefinitiva = () => null,
): RettificaAnnuale | null {
  if (!sottoSorveglianza(bene, annoRif)) return null;
  const annoInizio = inizioSorveglianza(bene) as number;
  const annoFine = fineSorveglianza(bene) as number;
  const quote = anniSorveglianza(bene.natura);
  const base = {
    beneId: bene.id,
    descrizione: bene.descrizione,
    anno: annoRif,
    annoInizio,
    annoFine,
    anniSorveglianza: quote,
    anniResidui: anniResidui(bene, annoRif),
    percentualeOrigine: bene.percentualeDetrazioneOrigine,
  } as const;

  if (percentualeAnno === null) {
    return {
      ...base,
      percentualeAnno: null,
      scostamentoPunti: null,
      variazioneDetrazione: null,
      dovuta: false,
      tipo: "variazione_pro_rata",
      motivo:
        "Percentuale di detrazione dell'anno non impostata: la rettifica non si calcola",
    };
  }
  if (!bene.proRataApplicabile) {
    return {
      ...base,
      percentualeAnno,
      scostamentoPunti: null,
      variazioneDetrazione: null,
      dovuta: false,
      tipo: "variazione_pro_rata",
      motivo:
        "Bene con afferenza specifica: non si rettifica per variazione del pro-rata",
    };
  }

  const operata = percentualeDiConfronto(bene, annoRif, definitivaDi);
  if (operata === null) {
    return {
      ...base,
      percentualeAnno,
      scostamentoPunti: null,
      variazioneDetrazione: null,
      dovuta: false,
      tipo: "variazione_pro_rata",
      motivo: `Manca il pro-rata definitivo del ${anno(bene.dataEntrataFunzione)}, l'anno di entrata in funzione: è con quello che si confronta`,
    };
  }
  const scostamentoPunti = operata - percentualeAnno;
  const differenza = (bene.impostaAcquisto * scostamentoPunti) / 100;

  // Art. 59 c. 3: se l'acquisto e l'entrata in funzione cadono in anni diversi, la prima
  // rettifica si fa su TUTTA l'imposta, alla percentuale definitiva dell'anno di entrata in
  // funzione, «anche se lo scostamento non è superiore a dieci punti».
  const annoEntrata = anno(bene.dataEntrataFunzione);
  const primaRettifica =
    (bene.natura === "ammortizzabile" || bene.natura === "immateriale") &&
    annoEntrata !== null &&
    annoEntrata === annoRif &&
    anno(bene.dataAcquisto) !== annoRif;
  if (primaRettifica) {
    return {
      ...base,
      percentualeOrigine: operata,
      percentualeAnno,
      scostamentoPunti,
      variazioneDetrazione: arrotonda2(-differenza),
      dovuta: true,
      tipo: "prima_rettifica_entrata_funzione",
      motivo:
        "Primo anno di entrata in funzione: rettifica su tutta l'imposta, soglia dei dieci punti esclusa",
    };
  }

  const oltreSoglia = Math.abs(scostamentoPunti) > SOGLIA_PUNTI_PRO_RATA;
  const dovuta = oltreSoglia || bene.opzioneSottoSoglia;
  return {
    ...base,
    percentualeOrigine: operata,
    percentualeAnno,
    scostamentoPunti,
    variazioneDetrazione: dovuta ? arrotonda2(-differenza / quote) : 0,
    dovuta,
    tipo: "variazione_pro_rata",
    motivo: oltreSoglia
      ? "Variazione superiore a dieci punti"
      : bene.opzioneSottoSoglia
        ? "Variazione entro i dieci punti, rettificata per opzione quinquennale"
        : "Variazione entro i dieci punti: nessuna rettifica dovuta",
  };
}

/**
 * Rettifica in unica soluzione per cessione nel periodo di sorveglianza (art. 59 c. 5):
 * «per gli anni mancanti al compimento del periodo di rettifica», con percentuale al 100% se
 * la cessione è imponibile, e con il tetto dell'imposta sulla cessione.
 *
 * `impostaCessione` è l'IVA sulla cessione del bene; serve al tetto, e solo in aumento della
 * detrazione. Senza quel dato (`null`) il tetto non si applica e la riga lo dice.
 */
export function calcolaRettificaCessione(
  bene: BeneSorvegliato,
  annoCessione: number,
  cessioneImponibile: boolean,
  impostaCessione: number | null,
  definitivaDi: PercentualeDefinitiva = () => null,
): RettificaAnnuale | null {
  if (!sottoSorveglianza(bene, annoCessione)) return null;
  const annoInizio = inizioSorveglianza(bene) as number;
  const annoFine = fineSorveglianza(bene) as number;
  const quote = anniSorveglianza(bene.natura);
  const residui = anniResidui(bene, annoCessione);
  const percentualeCessione = cessioneImponibile ? 100 : 0;
  const operata = percentualeDiConfronto(bene, annoCessione, definitivaDi);
  if (operata === null) {
    return {
      beneId: bene.id, descrizione: bene.descrizione, anno: annoCessione, annoInizio, annoFine,
      anniSorveglianza: quote, anniResidui: residui, percentualeOrigine: bene.percentualeDetrazioneOrigine,
      percentualeAnno: percentualeCessione, scostamentoPunti: null, variazioneDetrazione: null, dovuta: false,
      tipo: "cessione",
      motivo: `Manca il pro-rata definitivo del ${anno(bene.dataEntrataFunzione)}, l'anno di entrata in funzione: è con quello che si confronta`,
    };
  }
  const scostamentoPunti = operata - percentualeCessione;
  let variazione = arrotonda2((-(bene.impostaAcquisto * scostamentoPunti) / 100 / quote) * residui);
  let motivo = cessioneImponibile
    ? `Cessione imponibile: rettifica in unica soluzione per ${residui} ${residui === 1 ? "anno" : "anni"} residui, percentuale al 100%`
    : `Cessione non imponibile: rettifica in unica soluzione per ${residui} ${residui === 1 ? "anno" : "anni"} residui`;
  if (variazione > 0) {
    if (impostaCessione === null) {
      motivo += ". Imposta sulla cessione non indicata: il tetto di legge non è stato applicato";
    } else if (variazione > impostaCessione) {
      variazione = arrotonda2(impostaCessione);
      motivo += `. Limitata all'imposta sulla cessione (${impostaCessione.toFixed(2)} €)`;
    }
  }
  return {
    beneId: bene.id,
    descrizione: bene.descrizione,
    anno: annoCessione,
    annoInizio,
    annoFine,
    anniSorveglianza: quote,
    anniResidui: residui,
    percentualeOrigine: operata,
    percentualeAnno: percentualeCessione,
    scostamentoPunti,
    variazioneDetrazione: variazione,
    dovuta: true,
    tipo: "cessione",
    motivo,
  };
}

export interface ProspettoRettificheAnno {
  anno: number;
  percentualeAnno: number | null;
  righe: RettificaAnnuale[];
  /**
   * Il totale che va in dichiarazione annuale. Negativo = detrazione da restituire.
   * Questo è il numero da passare alla dichiarazione: vedi la relazione per il punto in cui
   * va chiamato. Non entra nella liquidazione periodica.
   */
  totale: number;
  /** Beni il cui periodo di sorveglianza non è ancora determinato o non calcolabile. */
  nonCalcolabili: number;
}

/**
 * La riga dell'anno per un bene: di norma la variazione del pro-rata; nell'anno in cui il bene è stato
 * venduto, la rettifica in unica soluzione per gli anni che mancano (c. 5), che prende il posto della prima.
 */
function rigaDelProspetto(
  bene: BeneSorvegliato,
  annoRif: number,
  percentualeAnno: number | null,
  definitivaDi: PercentualeDefinitiva,
): RettificaAnnuale | null {
  if (bene.stato !== "ceduto" || anno(bene.dataUscita) !== annoRif)
    return calcolaRettificaAnnuale(bene, annoRif, percentualeAnno, definitivaDi);
  if (bene.cessioneImponibile !== null && bene.cessioneImponibile !== undefined)
    return calcolaRettificaCessione(bene, annoRif, bene.cessioneImponibile, bene.impostaCessione ?? null, definitivaDi);
  const riga = calcolaRettificaCessione(bene, annoRif, true, null, definitivaDi);
  return riga && {
    ...riga,
    percentualeAnno: null,
    scostamentoPunti: null,
    variazioneDetrazione: null,
    dovuta: false,
    motivo: "Bene venduto: indica se la vendita è soggetta a IVA (riapri e registra di nuovo l'uscita), la rettifica dipende da quello",
  };
}

/** Il prospetto dell'anno: le righe e il totale. */
export function prospettoRettificheAnno(
  beni: BeneSorvegliato[],
  annoRif: number,
  percentualeAnno: number | null,
  definitivaDi: PercentualeDefinitiva = () => null,
): ProspettoRettificheAnno {
  const righe: RettificaAnnuale[] = [];
  for (const bene of beni) {
    const riga = rigaDelProspetto(bene, annoRif, percentualeAnno, definitivaDi);
    if (riga) righe.push(riga);
  }
  const totale = arrotonda2(
    righe.reduce((acc, r) => (r.dovuta ? acc + (r.variazioneDetrazione ?? 0) : acc), 0),
  );
  return {
    anno: annoRif,
    percentualeAnno,
    righe,
    totale,
    nonCalcolabili: righe.filter((r) => r.variazioneDetrazione === null).length,
  };
}

/**
 * Il totale della rettifica dell'anno, da solo. È l'aggancio per la dichiarazione annuale:
 * la rettifica si fa lì (art. 59 c. 8), non nella liquidazione periodica, e per questo non è
 * cablato in `liquidazione_iva_periodo`.
 */
export function totaleRettificaAnno(
  beni: BeneSorvegliato[],
  annoRif: number,
  percentualeAnno: number | null,
  definitivaDi: PercentualeDefinitiva = () => null,
): number {
  return prospettoRettificheAnno(beni, annoRif, percentualeAnno, definitivaDi).totale;
}
