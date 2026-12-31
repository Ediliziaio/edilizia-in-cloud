/**
 * Riferimenti normativi IVA con una data di validità.
 *
 * Dal 1° gennaio 2027 il DPR 633/1972 è in gran parte abrogato e sostituito dal
 * Testo unico IVA, D.Lgs. 19 gennaio 2026, n. 10 (GU n. 24 del 30/01/2026, S.O. n. 4):
 * - art. 171 TU: «Le disposizioni del presente testo unico si applicano a decorrere
 *   dal 1° gennaio 2027»;
 * - art. 170 TU: abroga dalla stessa data gli artt. 1-17, 17-ter-27, 30, 30-bis,
 *   30-ter, 32, 34-36-bis, 38-39, 40-bis-40-sexies, 62, 67-74-octies, 76, 77, 78,
 *   80-94 del DPR 633/72 e le tabelle A, B e C. Il resto del DPR (per esempio gli
 *   articoli su accertamento e sanzioni) NON è abrogato dal TU.
 * - Nessuna norma transitoria: il TU non dice quale norma citare per le operazioni
 *   effettuate prima del 2027. Scegliamo per data dell'operazione (tempus regit
 *   actum): una fattura del 2026 ristampata nel 2027 continua a citare il DPR.
 *
 * Ogni corrispondenza qui sotto è presa dalla rubrica dell'articolo del TU su
 * Normattiva (ogni articolo riporta fra parentesi la norma da cui proviene) e, per
 * commi e lettere, dal testo dell'articolo letto il 30/11/2026; per le nature SDI
 * dalle Specifiche tecniche della fattura elettronica v1.10 dell'Agenzia delle
 * Entrate (20/11/2026). Verifica completa: docs/riferimenti-normativi-iva-tu-20261130.md.
 *
 * PERCHÉ UN MODULO E NON UNA TABELLA. I riferimenti sono legge, uguali per tutte le
 * aziende: non c'è niente da configurare per azienda, e un cambiamento arriva con una
 * norma nuova, cioè con un rilascio. Servono in modo sincrono sia al browser (PDF,
 * etichette) sia alle edge function (XML per lo SdI) e devono essere coperti da test
 * insieme al codice che li stampa. Una tabella avrebbe aggiunto una lettura in rete a
 * ogni stampa, RLS e una migrazione per ogni correzione, senza dare niente in cambio.
 * Se un giorno servirà in SQL (registri stampati dal database), si genera da qui.
 *
 * REGOLA. Una fattispecie senza corrispondenza verificata per una data NON restituisce
 * un articolo: restituisce `ok: false` col motivo. Chi stampa deve togliere la norma,
 * non inventarla né ripiegare su quella vecchia.
 */

export type DataOperazione = string | Date;

export interface VersioneRiferimento {
  /** Testo esteso, per i documenti. */
  norma: string;
  /** Testo corto, per l'XML (RiferimentoNormativo ≤ 100 caratteri) e le etichette. */
  breve: string;
  /** Primo giorno di validità (incluso), AAAA-MM-GG; null = da prima del periodo che ci interessa. */
  dal: string | null;
  /** Ultimo giorno di validità (incluso), AAAA-MM-GG; null = ancora in vigore. */
  al: string | null;
  /** Dove è stata verificata la corrispondenza. */
  fonte: string;
}

export interface VoceRiferimento {
  descrizione: string;
  versioni: VersioneRiferimento[];
  /** Perché manca la versione dal 2027, quando manca. */
  nonVerificato?: string;
}

const FINE_DPR = "2026-12-31";
const INIZIO_TU = "2027-01-01";
const TU = "D.Lgs. 10/2026";
const NT = "Normattiva, D.Lgs. 10/2026";
const SDI = "AdE, Specifiche tecniche FE v1.10 (20/11/2026)";

/** Coppia DPR → TU: la forma più comune. */
function coppia(
  descrizione: string,
  vecchio: { norma: string; breve: string },
  nuovo: { norma: string; breve: string; fonte: string },
): VoceRiferimento {
  return {
    descrizione,
    versioni: [
      { ...vecchio, dal: null, al: FINE_DPR, fonte: "DPR 633/1972 (testo vigente al 31/12/2026)" },
      { ...nuovo, dal: INIZIO_TU, al: null },
    ],
  };
}

/** Solo la versione DPR: la corrispondenza nel TU non è stata verificata. */
function soloVecchio(descrizione: string, vecchio: { norma: string; breve: string }, motivo: string): VoceRiferimento {
  return {
    descrizione,
    versioni: [{ ...vecchio, dal: null, al: FINE_DPR, fonte: "DPR 633/1972 (testo vigente al 31/12/2026)" }],
    nonVerificato: motivo,
  };
}

/** Un testo senza articolo, che non cambia col TU. */
function senzaNorma(descrizione: string, testo: string): VoceRiferimento {
  return { descrizione, versioni: [{ norma: testo, breve: testo, dal: null, al: null, fonte: "nessun articolo citato" }] };
}

export const RIFERIMENTI_IVA = {
  // ── Nature SDI (titolo di inapplicabilità in fattura e nel registro) ──────────
  esclusa_base_imponibile: coppia(
    "Esclusa dalla base imponibile (N1)",
    { norma: "art. 15 DPR 633/1972", breve: "art. 15 DPR 633/72" },
    { norma: `art. 29 ${TU}`, breve: `art. 29 ${TU}`, fonte: `${NT}, art. 29 (rubrica: art. 15 DPR 633/72); ${SDI}, natura N1` },
  ),
  non_soggetta_territorialita: coppia(
    "Non soggetta per territorialità (N2.1)",
    { norma: "artt. da 7 a 7-septies DPR 633/1972", breve: "art. 7-7septies DPR 633/72" },
    { norma: `art. 2, c. 1, art. 15, artt. 17-20 e art. 22 ${TU}`, breve: `artt. 2 c.1, 15, 17-20, 22 ${TU}`, fonte: `${SDI}, natura N2.1` },
  ),
  esportazione: coppia(
    "Non imponibile – esportazione (N3.1)",
    { norma: "art. 8, c. 1, lett. a) e b), DPR 633/1972", breve: "art. 8 c.1 lett. a-b DPR 633/72" },
    { norma: `art. 45, c. 1, lett. a) e b), ${TU}`, breve: `art. 45 c.1 lett. a-b ${TU}`, fonte: `${NT}, art. 45 (rubrica: art. 8 DPR 633/72), testo delle lett. a) e b)` },
  ),
  cessione_intraunionale: coppia(
    "Non imponibile – cessione intraunionale (N3.2)",
    { norma: "art. 41 D.L. 331/1993", breve: "art. 41 DL 331/93" },
    { norma: `art. 39 ${TU}`, breve: `art. 39 ${TU}`, fonte: `${NT}, art. 39 (rubrica: art. 41 DL 331/93)` },
  ),
  cessione_san_marino: coppia(
    "Non imponibile – cessione verso San Marino (N3.3)",
    { norma: "art. 71 DPR 633/1972", breve: "art. 71 DPR 633/72" },
    { norma: `art. 50 ${TU}`, breve: `art. 50 ${TU}`, fonte: `${NT}, art. 50 (rubrica: art. 71 DPR 633/72)` },
  ),
  assimilata_esportazione: coppia(
    "Non imponibile – operazione assimilata all'esportazione (N3.4)",
    { norma: "artt. 8-bis, 9 e 72 DPR 633/1972", breve: "art. 8-bis, 9, 72 DPR 633/72" },
    { norma: `artt. 48, 49 e 52 ${TU}`, breve: `artt. 48, 49, 52 ${TU}`, fonte: `${NT}, artt. 48, 49, 52 (rubriche: artt. 8-bis, 9, 72 DPR 633/72)` },
  ),
  dichiarazione_intento: coppia(
    "Non imponibile – dichiarazione d'intento (N3.5)",
    { norma: "art. 8, c. 1, lett. c), DPR 633/1972", breve: "art. 8 c.1 lett. c DPR 633/72" },
    { norma: `art. 45, c. 1, lett. d), ${TU}`, breve: `art. 45 c.1 lett. d ${TU}`, fonte: `${NT}, art. 45 c. 1 lett. d) (esportatori abituali; la lett. c del TU è la vecchia b-bis)` },
  ),
  esente: coppia(
    "Esente (N4)",
    { norma: "art. 10 DPR 633/1972", breve: "art. 10 DPR 633/72" },
    { norma: `art. 37 ${TU}`, breve: `art. 37 ${TU}`, fonte: `${NT}, art. 37 (rubrica: art. 10 DPR 633/72)` },
  ),
  esente_cessione_fabbricato_abitativo: coppia(
    "Esente – cessione di fabbricato abitativo senza opzione",
    { norma: "art. 10, c. 1, n. 8-bis), DPR 633/1972", breve: "art. 10 c.1 n. 8-bis DPR 633/72" },
    { norma: `art. 37, c. 1, lett. i), ${TU}`, breve: `art. 37 c.1 lett. i ${TU}`, fonte: `${NT}, art. 37 c. 1 lett. i) e art. 64 c. 6 lett. b) («art. 37, comma 1, lettere i) e l)» = vecchi n. 8-bis e 8-ter)` },
  ),
  regime_margine: coppia(
    "Regime del margine (N5)",
    { norma: "artt. 36-40 D.L. 41/1995", breve: "artt. 36-40 DL 41/95" },
    { norma: `artt. 143-147 ${TU}`, breve: `artt. 143-147 ${TU}`, fonte: `${NT}, artt. 143-147 (rubriche: artt. 36, 37, 38, 40 DL 41/95)` },
  ),
  rc_rottami: coppia(
    "Inversione contabile – rottami (N6.1)",
    { norma: "art. 74, cc. 7 e 8, DPR 633/1972", breve: "art. 74 c.7-8 DPR 633/72" },
    { norma: `art. 139, cc. 7 e 8, ${TU}`, breve: `art. 139 c.7-8 ${TU}`, fonte: `${NT}, art. 139 cc. 7-8 (rubrica: art. 74 DPR 633/72)` },
  ),
  rc_oro: coppia(
    "Inversione contabile – oro (N6.2)",
    { norma: "art. 17, c. 5, DPR 633/1972", breve: "art. 17 c.5 DPR 633/72" },
    { norma: `art. 64, c. 5, ${TU}`, breve: `art. 64 c.5 ${TU}`, fonte: `${NT}, art. 64 c. 5 (rubrica: art. 17 DPR 633/72)` },
  ),
  rc_subappalto_edile: coppia(
    "Inversione contabile – subappalto nel settore edile (N6.3)",
    { norma: "art. 17, c. 6, lett. a), DPR 633/1972", breve: "art. 17 c.6 lett. a DPR 633/72" },
    { norma: `art. 64, c. 6, lett. a), ${TU}`, breve: `art. 64 c.6 lett. a ${TU}`, fonte: `${NT}, art. 64 c. 6 lett. a)` },
  ),
  rc_fabbricati: coppia(
    "Inversione contabile – cessione di fabbricati con opzione (N6.4)",
    { norma: "art. 17, c. 6, lett. a-bis), DPR 633/1972", breve: "art. 17 c.6 lett. a-bis DPR 633/72" },
    { norma: `art. 64, c. 6, lett. b), ${TU}`, breve: `art. 64 c.6 lett. b ${TU}`, fonte: `${NT}, art. 64 c. 6 lett. b)` },
  ),
  rc_cellulari: soloVecchio(
    "Inversione contabile – telefoni cellulari (N6.5)",
    { norma: "art. 17, c. 6, lett. b), DPR 633/1972", breve: "art. 17 c.6 lett. b DPR 633/72" },
    "Nel TU sono l'art. 64, c. 6, lett. e), ma l'art. 64, c. 8, le dichiara applicabili alle operazioni effettuate fino al 31/12/2026: dal 2027 l'inversione contabile non si applica, salvo proroga da verificare.",
  ),
  rc_elettronica: soloVecchio(
    "Inversione contabile – prodotti elettronici (N6.6)",
    { norma: "art. 17, c. 6, lett. c), DPR 633/1972", breve: "art. 17 c.6 lett. c DPR 633/72" },
    "Nel TU sono l'art. 64, c. 6, lett. f), ma l'art. 64, c. 8, le dichiara applicabili alle operazioni effettuate fino al 31/12/2026: dal 2027 l'inversione contabile non si applica, salvo proroga da verificare.",
  ),
  rc_completamento_edifici: coppia(
    "Inversione contabile – pulizia, demolizione, impianti, completamento di edifici (N6.7)",
    { norma: "art. 17, c. 6, lett. a-ter), DPR 633/1972", breve: "art. 17 c.6 lett. a-ter DPR 633/72" },
    { norma: `art. 64, c. 6, lett. c), ${TU}`, breve: `art. 64 c.6 lett. c ${TU}`, fonte: `${NT}, art. 64 c. 6 lett. c)` },
  ),
  rc_settore_edile: coppia(
    "Inversione contabile – settore edile (subappalto e completamento)",
    { norma: "art. 17, c. 6, lett. a) e a-ter), DPR 633/1972", breve: "art. 17 c.6 lett. a, a-ter DPR 633/72" },
    { norma: `art. 64, c. 6, lett. a) e c), ${TU}`, breve: `art. 64 c.6 lett. a, c ${TU}`, fonte: `${NT}, art. 64 c. 6 lett. a) e c)` },
  ),
  rc_settore_edile_generico: coppia(
    "Inversione contabile – richiamo generico al comma 6",
    { norma: "art. 17, c. 6, DPR 633/1972", breve: "art. 17 c.6 DPR 633/72" },
    { norma: `art. 64, c. 6, ${TU}`, breve: `art. 64 c.6 ${TU}`, fonte: `${NT}, art. 64 c. 6` },
  ),
  rc_energia: soloVecchio(
    "Inversione contabile – settore energetico (N6.8)",
    { norma: "art. 17, c. 6, lett. d-bis), d-ter) e d-quater), DPR 633/1972", breve: "art. 17 c.6 lett. d-bis, d-ter, d-quater DPR 633/72" },
    "Nel TU sono l'art. 64, c. 6, lett. g), h) e i), ma l'art. 64, c. 8, le dichiara applicabili alle operazioni effettuate fino al 31/12/2026: dal 2027 l'inversione contabile non si applica, salvo proroga da verificare.",
  ),
  rc_altri_casi: coppia(
    "Inversione contabile – altri casi (N6.9)",
    { norma: "art. 17 DPR 633/1972", breve: "art. 17 DPR 633/72" },
    { norma: `art. 64 ${TU}`, breve: `art. 64 ${TU}`, fonte: `${NT}, art. 64 (rubrica: art. 17 DPR 633/72)` },
  ),
  rc_non_residente: coppia(
    "Debitore il cessionario/committente per operazioni di non residenti",
    { norma: "art. 17, c. 2, DPR 633/1972", breve: "art. 17 c.2 DPR 633/72" },
    { norma: `art. 64, c. 2, ${TU}`, breve: `art. 64 c.2 ${TU}`, fonte: `${NT}, art. 64 c. 2; ${SDI}, TD19` },
  ),
  iva_assolta_altro_stato: {
    descrizione: "IVA assolta in altro Stato UE (N7)",
    versioni: [
      { norma: "IVA assolta in altro Stato UE", breve: "IVA assolta in altro Stato UE", dal: null, al: FINE_DPR, fonte: "testo in uso, senza articolo" },
      { norma: `IVA assolta in altro Stato UE – art. 23 e artt. 149-151 ${TU}`, breve: `IVA assolta in altro Stato UE art. 23, 149-151 ${TU}`, dal: INIZIO_TU, al: null, fonte: `${SDI}, natura N7` },
    ] as VersioneRiferimento[],
  },
  non_soggetta_altri_casi: senzaNorma("Non soggetta – altri casi (N2.2)", "Non soggette - altri casi"),
  non_imponibile_altri_casi: senzaNorma("Non imponibile – altre operazioni (N3.6)", "Non imponibili - altre operazioni"),

  // ── Altre norme che i documenti citano ──────────────────────────────────────
  iva_per_cassa: coppia(
    "IVA per cassa",
    { norma: "art. 32-bis del decreto-legge 22 giugno 2012, n. 83", breve: "art. 32-bis DL 83/2012" },
    { norma: `art. 132 ${TU}`, breve: `art. 132 ${TU}`, fonte: `${NT}, art. 132` },
  ),
  split_payment: coppia(
    "Scissione dei pagamenti",
    { norma: "art. 17-ter DPR 633/1972", breve: "art. 17-ter DPR 633/72" },
    { norma: `art. 65 ${TU}`, breve: `art. 65 ${TU}`, fonte: `${NT}, art. 65 (rubrica: art. 17-ter DPR 633/72)` },
  ),
  nota_variazione: coppia(
    "Variazioni dell'imponibile o dell'imposta (note di credito e di debito)",
    { norma: "art. 26 DPR 633/1972", breve: "art. 26 DPR 633/72" },
    { norma: `art. 92 ${TU}`, breve: `art. 92 ${TU}`, fonte: `${NT}, art. 92 (rubrica: art. 26 DPR 633/72)` },
  ),
  termine_emissione_fattura: coppia(
    "Fattura emessa entro dodici giorni / fattura differita",
    { norma: "art. 21, c. 4, DPR 633/1972", breve: "art. 21 c.4 DPR 633/72" },
    { norma: `art. 72, c. 4, ${TU}`, breve: `art. 72 c.4 ${TU}`, fonte: `${NT}, art. 72 c. 4; ${SDI}, TD24/TD25` },
  ),
  annotazioni_senza_imposta: coppia(
    "Annotazioni in fattura al posto dell'imposta",
    { norma: "art. 21, c. 6, DPR 633/1972", breve: "art. 21 c.6 DPR 633/72" },
    { norma: `art. 72, c. 6, ${TU}`, breve: `art. 72 c.6 ${TU}`, fonte: `${NT}, art. 72 c. 6 e art. 88 c. 3` },
  ),
  effettuazione_prestazioni: coppia(
    "Prestazioni di servizi effettuate all'atto del pagamento",
    { norma: "art. 6, c. 3, DPR 633/1972", breve: "art. 6 c.3 DPR 633/72" },
    { norma: `art. 24, c. 3, ${TU}`, breve: `art. 24 c.3 ${TU}`, fonte: `${NT}, art. 24 c. 3 (rubrica: art. 6 DPR 633/72)` },
  ),
  esigibilita_differita: coppia(
    "Esigibilità differita (IVA per cassa P.A., RF16)",
    { norma: "art. 6, c. 5, DPR 633/1972", breve: "art. 6 c.5 DPR 633/72" },
    { norma: `art. 24, c. 5, ${TU}`, breve: `art. 24 c.5 ${TU}`, fonte: `${NT}, art. 24 c. 5; ${SDI}, RF16` },
  ),
  detrazione: coppia(
    "Detrazione",
    { norma: "art. 19 DPR 633/1972", breve: "art. 19 DPR 633/72" },
    { norma: `art. 56 ${TU}`, breve: `art. 56 ${TU}`, fonte: `${NT}, art. 56 (rubrica: art. 19 DPR 633/72)` },
  ),
  percentuale_detrazione: coppia(
    "Percentuale di detrazione (pro-rata)",
    { norma: "art. 19-bis DPR 633/1972", breve: "art. 19-bis DPR 633/72" },
    { norma: `art. 57 ${TU}`, breve: `art. 57 ${TU}`, fonte: `${NT}, art. 57 (rubrica: art. 19-bis DPR 633/72)` },
  ),
  indetraibilita_oggettiva: coppia(
    "Esclusione o riduzione della detrazione per alcuni beni e servizi",
    { norma: "art. 19-bis1 DPR 633/1972", breve: "art. 19-bis1 DPR 633/72" },
    { norma: `art. 58 ${TU}`, breve: `art. 58 ${TU}`, fonte: `${NT}, art. 58 (rubrica: art. 19-bis1 DPR 633/72)` },
  ),
  rettifica_detrazione: coppia(
    "Rettifica della detrazione",
    { norma: "art. 19-bis2 DPR 633/1972", breve: "art. 19-bis2 DPR 633/72" },
    { norma: `art. 59 ${TU}`, breve: `art. 59 ${TU}`, fonte: `${NT}, art. 59 (rubrica: art. 19-bis2 DPR 633/72)` },
  ),
  fatturazione: coppia(
    "Fatturazione delle operazioni",
    { norma: "art. 21 DPR 633/1972", breve: "art. 21 DPR 633/72" },
    { norma: `art. 72 ${TU}`, breve: `art. 72 ${TU}`, fonte: `${NT}, art. 72 (rubrica: art. 21 DPR 633/72)` },
  ),
  fattura_semplificata: coppia(
    "Fattura semplificata",
    { norma: "art. 21-bis DPR 633/1972", breve: "art. 21-bis DPR 633/72" },
    { norma: `art. 73 ${TU}`, breve: `art. 73 ${TU}`, fonte: `${NT}, art. 73 (rubrica: art. 21-bis DPR 633/72)` },
  ),
  registro_fatture_emesse: coppia(
    "Registrazione delle fatture",
    { norma: "art. 23 DPR 633/1972", breve: "art. 23 DPR 633/72" },
    { norma: `art. 86 ${TU}`, breve: `art. 86 ${TU}`, fonte: `${NT}, art. 86 (rubrica: art. 23 DPR 633/72)` },
  ),
  registro_corrispettivi: coppia(
    "Registrazione dei corrispettivi",
    { norma: "art. 24 DPR 633/1972", breve: "art. 24 DPR 633/72" },
    { norma: `art. 87 ${TU}`, breve: `art. 87 ${TU}`, fonte: `${NT}, art. 87 (rubrica: art. 24 DPR 633/72)` },
  ),
  registro_acquisti: coppia(
    "Registrazione degli acquisti",
    { norma: "art. 25 DPR 633/1972", breve: "art. 25 DPR 633/72" },
    { norma: `art. 88 ${TU}`, breve: `art. 88 ${TU}`, fonte: `${NT}, art. 88 (rubrica: art. 25 DPR 633/72)` },
  ),
  versamenti_periodici: coppia(
    "Versamenti periodici",
    { norma: "art. 27 DPR 633/1972", breve: "art. 27 DPR 633/72" },
    { norma: `art. 109 ${TU}`, breve: `art. 109 ${TU}`, fonte: `${NT}, art. 109 (rubrica: art. 27 DPR 633/72)` },
  ),
  piu_attivita: coppia(
    "Esercizio di più attività",
    { norma: "art. 36 DPR 633/1972", breve: "art. 36 DPR 633/72" },
    { norma: `art. 63 ${TU}`, breve: `art. 63 ${TU}`, fonte: `${NT}, art. 63 (rubrica: art. 36 DPR 633/72); ${SDI}, TD26` },
  ),
  settori_particolari: coppia(
    "Disposizioni relative a particolari settori",
    { norma: "art. 74 DPR 633/1972", breve: "art. 74 DPR 633/72" },
    { norma: `art. 139 ${TU}`, breve: `art. 139 ${TU}`, fonte: `${NT}, art. 139 (rubrica: art. 74 DPR 633/72)` },
  ),

  // GU n. 24 del 30/01/2026, S.O. 4, Tabella A, pp. 148-149 e 155-156.
  aliquota_4_prima_casa: coppia(
    "Aliquota 4% – abitazione «prima casa»",
    { norma: "Tabella A, parte II, n. 21, DPR 633/1972", breve: "Tab. A, p. II, n. 21 DPR 633/72" },
    { norma: `Tabella A, parte II, n. 19, ${TU}`, breve: `Tab. A, p. II, n. 19 ${TU}`, fonte: `${NT}, Tabella A, parte II, n. 19` },
  ),
  aliquota_4_costruzione_prima_casa: coppia(
    "Aliquota 4% – appalto di costruzione «prima casa»",
    { norma: "Tabella A, parte II, n. 39, DPR 633/1972", breve: "Tab. A, p. II, n. 39 DPR 633/72" },
    { norma: `Tabella A, parte II, n. 30, ${TU}`, breve: `Tab. A, p. II, n. 30 ${TU}`, fonte: `${NT}, Tabella A, parte II, n. 30` },
  ),
  aliquota_10_abitazione_non_prima_casa: coppia(
    "Aliquota 10% – cessione di abitazione non di lusso",
    { norma: "Tabella A, parte III, n. 127-undecies, DPR 633/1972", breve: "Tab. A, p. III, n. 127-undecies DPR 633/72" },
    { norma: `Tabella A, parte IV, n. 114, ${TU}`, breve: `Tab. A, p. IV, n. 114 ${TU}`, fonte: `${NT}, Tabella A, parte IV, n. 114` },
  ),

  manutenzione_abitazioni: coppia(
    "Manutenzione ordinaria e straordinaria su immobili a prevalente destinazione abitativa privata",
    { norma: "art. 7, comma 1, lett. b), L. 488/1999", breve: "art. 7 c.1 lett. b L. 488/99" },
    { norma: `Tabella A, parte IV, n. 121, ${TU}`, breve: `Tab. A, p. IV, n. 121 ${TU}`, fonte: `${NT}, Tabella A, parte IV, n. 121` },
  ),
  beni_significativi: coppia(
    "Beni significativi negli interventi di recupero",
    { norma: "art. 7 comma 1 lett. b) L. 488/1999", breve: "art. 7 c. 1 lett. b L. 488/1999" },
    { norma: `art. 35, comma 4, ${TU}`, breve: `art. 35 c. 4 ${TU}`, fonte: `${NT}, art. 35, c. 4 e Tabella A, parte IV, n. 121` },
  ),
} satisfies Record<string, VoceRiferimento>;

export type FattispecieIva = keyof typeof RIFERIMENTI_IVA;

export type EsitoRiferimento =
  | { ok: true; fattispecie: FattispecieIva; norma: string; breve: string; dal: string | null; al: string | null; fonte: string }
  | { ok: false; fattispecie: string; motivo: string };

/** «AAAA-MM-GG» dalla data dell'operazione. Le stringhe ISO con ora tengono il giorno scritto, non quello UTC. */
export function giornoOperazione(data: DataOperazione): string | null {
  if (data instanceof Date) {
    if (Number.isNaN(data.getTime())) return null;
    const p = (n: number) => String(n).padStart(2, "0");
    return `${data.getFullYear()}-${p(data.getMonth() + 1)}-${p(data.getDate())}`;
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(data ?? "").trim());
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

/**
 * Il riferimento in vigore alla data dell'operazione (non alla data di stampa).
 * Se per quella data non c'è una corrispondenza verificata, `ok: false`.
 */
export function riferimentoNormativo(fattispecie: string, data: DataOperazione): EsitoRiferimento {
  const voce = (RIFERIMENTI_IVA as Record<string, VoceRiferimento>)[fattispecie];
  if (!voce) return { ok: false, fattispecie, motivo: `Fattispecie sconosciuta: «${fattispecie}».` };
  const giorno = giornoOperazione(data);
  if (!giorno) return { ok: false, fattispecie, motivo: `Data dell'operazione non valida: «${String(data)}».` };
  const v = voce.versioni.find((x) => (x.dal === null || x.dal <= giorno) && (x.al === null || giorno <= x.al));
  if (!v) {
    return {
      ok: false,
      fattispecie,
      motivo: `Nessun riferimento verificato per «${voce.descrizione}» al ${giorno}.${voce.nonVerificato ? " " + voce.nonVerificato : ""}`,
    };
  }
  return { ok: true, fattispecie: fattispecie as FattispecieIva, norma: v.norma, breve: v.breve, dal: v.dal, al: v.al, fonte: v.fonte };
}

/**
 * Una dicitura che cita la norma in vigore alla data: `conNorma(norma)` se c'è una
 * corrispondenza verificata, altrimenti `senzaNorma` — il testo senza articolo.
 */
export function dicituraAllaData(
  fattispecie: FattispecieIva,
  data: DataOperazione,
  conNorma: (norma: string) => string,
  senzaNorma: string,
): string {
  const n = normaAllaData(fattispecie, data);
  return n ? conNorma(n) : senzaNorma;
}

/** Comodità per i testi: la norma (estesa o breve) oppure null. Mai un articolo inventato. */
export function normaAllaData(fattispecie: FattispecieIva, data: DataOperazione, forma: "norma" | "breve" = "norma"): string | null {
  const e = riferimentoNormativo(fattispecie, data);
  return e.ok ? e[forma] : null;
}

// ── Nature SDI ────────────────────────────────────────────────────────────────

/** Natura SDI → fattispecie. Accetta «N6.3» e «N6_3». N2 e N3 senza sottocodice sono dismessi dal 2021. */
export const FATTISPECIE_PER_NATURA: Record<string, FattispecieIva> = {
  "N1": "esclusa_base_imponibile",
  "N2.1": "non_soggetta_territorialita",
  "N2.2": "non_soggetta_altri_casi",
  "N3.1": "esportazione",
  "N3.2": "cessione_intraunionale",
  "N3.3": "cessione_san_marino",
  "N3.4": "assimilata_esportazione",
  "N3.5": "dichiarazione_intento",
  "N3.6": "non_imponibile_altri_casi",
  "N4": "esente",
  "N5": "regime_margine",
  "N6.1": "rc_rottami",
  "N6.2": "rc_oro",
  "N6.3": "rc_subappalto_edile",
  "N6.4": "rc_fabbricati",
  "N6.5": "rc_cellulari",
  "N6.6": "rc_elettronica",
  "N6.7": "rc_completamento_edifici",
  "N6.8": "rc_energia",
  "N6.9": "rc_altri_casi",
  "N7": "iva_assolta_altro_stato",
};

/** Prefisso dell'XML: cosa è l'operazione, prima dell'articolo. */
const PREFISSO_NATURA: Record<string, string> = {
  "N1": "Escluse ex",
  "N2.1": "Non soggette",
  "N3.1": "Non imponibili",
  "N3.2": "Non imponibili",
  "N3.3": "Non imponibili",
  "N3.4": "Non imponibili",
  "N3.5": "Non imponibili",
  "N4": "Esenti",
  "N5": "Regime del margine",
  "N6.1": "Inversione contabile",
  "N6.2": "Inversione contabile",
  "N6.3": "Inversione contabile",
  "N6.4": "Inversione contabile",
  "N6.5": "Inversione contabile",
  "N6.6": "Inversione contabile",
  "N6.7": "Inversione contabile",
  "N6.8": "Inversione contabile",
  "N6.9": "Inversione contabile",
};

export function normalizzaNatura(natura: string | null | undefined): string {
  return String(natura ?? "").trim().toUpperCase().replace("_", ".");
}

export function riferimentoPerNatura(natura: string, data: DataOperazione): EsitoRiferimento {
  const n = normalizzaNatura(natura);
  const f = FATTISPECIE_PER_NATURA[n];
  if (!f) return { ok: false, fattispecie: n, motivo: `Natura «${n}» senza riferimento normativo noto.` };
  return riferimentoNormativo(f, data);
}

/**
 * Il testo per <RiferimentoNormativo> dell'XML (≤ 100 caratteri), alla data della
 * fattura. Stringa vuota se la natura non ha una norma verificata per quella data:
 * meglio un campo vuoto che un articolo abrogato.
 */
export function riferimentoNormativoXml(natura: string, data: DataOperazione): string {
  const n = normalizzaNatura(natura);
  const e = riferimentoPerNatura(n, data);
  if (!e.ok) return "";
  const pref = PREFISSO_NATURA[n];
  const testo = pref ? `${pref} ${e.breve}` : e.breve;
  return testo.slice(0, 100);
}

// ── Codici IVA standard del lotto L1 (iva_codici) ─────────────────────────────

/**
 * Codici standard di `iva_codici_precarica` → fattispecie. I codici imponibili
 * (4, 10, 22, ND*) e il fuori campo generico (FCI: N2.x, la norma dipende dal caso)
 * non hanno un titolo di inapplicabilità: non compaiono qui.
 */
export const FATTISPECIE_PER_CODICE_IVA: Record<string, FattispecieIva> = {
  "4RE": "rc_settore_edile",
  "10RE": "rc_settore_edile",
  "22RE": "rc_settore_edile",
  "CS22": "rc_non_residente",
  "ES10": "esente",
  "EL15": "esclusa_base_imponibile",
};

export function riferimentoPerCodiceIva(codice: string, data: DataOperazione): EsitoRiferimento {
  const c = String(codice ?? "").trim().toUpperCase();
  const f = FATTISPECIE_PER_CODICE_IVA[c];
  if (!f) return { ok: false, fattispecie: c, motivo: `Codice IVA «${c}» senza riferimento normativo noto.` };
  return riferimentoNormativo(f, data);
}

export function dicituraIvaPerCassa(data: DataOperazione): string {
  return dicituraAllaData("iva_per_cassa", data, n => `Operazione con IVA per cassa ai sensi dell'${n}`, "Operazione con IVA per cassa");
}

/** D.Lgs. 117/2026, artt. 232, 234 e 235 c. 4 (GU 152 del 03/07/2026).
 * I riferimenti del TUIR sono distinti da quelli del Testo unico IVA. */
export function dicitureForfettario(data: DataOperazione) {
  const giorno = giornoOperazione(data);
  if (!giorno) return { regime: "Regime forfettario", ritenuta: "Ricavi e compensi non assoggettati a ritenuta d'acconto" };
  if (giorno < INIZIO_TU) return {
    regime: "Operazione effettuata ai sensi dell'art. 1, commi da 54 a 89, della legge 23 dicembre 2014, n. 190 - Regime forfettario",
    ritenuta: "Ricavi e compensi non assoggettati a ritenuta d'acconto ai sensi dell'art. 1, comma 67, L. 190/2014",
  };
  return {
    regime: "Operazione in regime forfettario ai sensi degli artt. 232 e 234 del D.Lgs. 117/2026",
    ritenuta: "Ricavi e compensi non assoggettati a ritenuta d'acconto ai sensi dell'art. 235, comma 4, D.Lgs. 117/2026",
  };
}

export function notaForfettario(data: DataOperazione): string {
  const giorno = giornoOperazione(data);
  if (giorno && giorno < INIZIO_TU) return "Operazione effettuata ai sensi dell'art. 1, commi da 54 a 89, L. n. 190/2014. Non soggetta a ritenuta d'acconto ai sensi del comma 67, L. n. 190/2014.";
  const { regime, ritenuta } = dicitureForfettario(data);
  return `${regime}. ${ritenuta}.`;
}
