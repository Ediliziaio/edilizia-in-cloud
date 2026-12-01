/**
 * Il titolo di inapplicabilità dell'imposta nel registro IVA (30/11/2026, L17).
 *
 * Artt. 23 e 25 DPR 633/1972 (testo vigente fino al 31/12/2026, letto su
 * Normattiva con vigenza al 30/11/2026): per le operazioni dell'art. 21 c. 6 e
 * 6-bis «devono essere indicati, in luogo dell'ammontare dell'imposta, il
 * titolo di inapplicabilità di essa» e, eventualmente, la relativa norma. Vale
 * per il registro delle fatture emesse (art. 23) e per quello degli acquisti
 * (art. 25).
 *
 * La natura SDI (N1, N4, N6.3…) non è un titolo: è un codice del tracciato
 * della fattura elettronica. Resta sul foglio, accanto, perché serve a chi
 * confronta col file; il titolo è la parola di legge («Operazione esente»)
 * più la norma («art. 10 DPR 633/1972»).
 *
 * Da dove vengono:
 * - il TITOLO dal regime del codice IVA (le annotazioni dell'art. 21 c. 6), o,
 *   se la riga non ha un codice, dalla natura SDI: è una categoria, non un
 *   articolo, e dedurla non inventa niente;
 * - la NORMA dal campo `norma` del codice IVA dell'azienda (`iva_codici`), o
 *   dall'insieme standard quando l'azienda quel codice non l'ha. Mai dalla
 *   sola natura: N2.2 «non soggette – altri casi» non ha un articolo, e un
 *   articolo scelto da noi sarebbe peggio di un campo vuoto.
 *
 * Data: la norma è il testo del DPR 633/1972. Dal 1° gennaio 2027 il DPR è
 * abrogato dal Testo unico (D.Lgs. 10/2026); quale testo citare a quale data lo
 * decide il modulo dei riferimenti datati (lotto L10). Il punto di aggancio è
 * `opzioni.normaAllaData`: riceve codice, norma salvata e data dell'operazione
 * e restituisce il testo da stampare. Senza, si stampa la norma salvata.
 */
import { deduciCodiceIva, type CodiceIva, type RegimeIva } from "./ivaCodici";

/** Il minimo di un codice IVA che serve qui. */
export type CodiceIvaNorma = Pick<CodiceIva, "codice" | "regime" | "natura_sdi"> & {
  norma?: string | null;
};

/**
 * L'insieme standard, come lo carica `iva_codici_standard()` in SQL
 * (migrazione 20290722100000): i soli codici che hanno un titolo. Chi cambia
 * una norma là la cambia anche qui; il test `titoloInapplicabilita` confronta.
 */
export const NORME_STANDARD: Readonly<Record<string, CodiceIvaNorma>> = {
  "4RE": { codice: "4RE", regime: "reverse_charge", natura_sdi: "N6.7", norma: "art. 17, c. 6, lett. a) e a-ter), DPR 633/1972" },
  "10RE": { codice: "10RE", regime: "reverse_charge", natura_sdi: "N6.7", norma: "art. 17, c. 6, lett. a) e a-ter), DPR 633/1972" },
  "22RE": { codice: "22RE", regime: "reverse_charge", natura_sdi: "N6.7", norma: "art. 17, c. 6, lett. a) e a-ter), DPR 633/1972" },
  CE22: { codice: "CE22", regime: "intra_beni", natura_sdi: null, norma: "artt. 46 e 47 D.L. 331/1993" },
  CS22: { codice: "CS22", regime: "intra_servizi", natura_sdi: null, norma: "art. 17, c. 2, DPR 633/1972" },
  ES10: { codice: "ES10", regime: "esente", natura_sdi: "N4", norma: "art. 10 DPR 633/1972" },
  EL15: { codice: "EL15", regime: "escluso", natura_sdi: "N1", norma: "art. 15 DPR 633/1972" },
  // Fuori campo: casi diversi (artt. 2, 3, 4, 5, 7-bis…), nessun articolo comune.
  FCI: { codice: "FCI", regime: "fuori_campo", natura_sdi: "N2.2", norma: null },
};

/** Le annotazioni dell'art. 21 c. 6 e 6-bis, per regime. */
const TITOLO_PER_REGIME: Partial<Record<RegimeIva, string>> = {
  esente: "Operazione esente",
  non_imponibile: "Operazione non imponibile",
  escluso: "Esclusa dalla base imponibile",
  fuori_campo: "Operazione non soggetta",
  reverse_charge: "Inversione contabile",
  intra_beni: "Inversione contabile",
  intra_servizi: "Inversione contabile",
};

/** Lo stesso, dalla natura SDI, quando la riga non ha un codice. */
function titoloDaNatura(natura: string): string | null {
  const n = natura.trim().toUpperCase();
  if (n.startsWith("N1")) return "Esclusa dalla base imponibile";
  if (n.startsWith("N2")) return "Operazione non soggetta";
  if (n.startsWith("N3")) return "Operazione non imponibile";
  if (n.startsWith("N4")) return "Operazione esente";
  if (n.startsWith("N5")) return "Regime del margine";
  if (n.startsWith("N6")) return "Inversione contabile";
  if (n.startsWith("N7")) return "IVA assolta in altro Stato UE";
  return null;
}

/** Le due nature dell'edilizia che i codici xRE standard coprono insieme (lett. a e a-ter). */
const NATURE_EDILIZIA = new Set(["N6.3", "N6.7"]);

/**
 * La norma del codice vale per questa riga? Un codice con natura dichiarata
 * copre quella natura; i codici RE dell'edilizia coprono N6.3 e N6.7. Un
 * rottame in reverse charge (N6.1) dedotto come «22RE» NON prende la norma
 * dell'edilizia: resta senza, e il registro lo dice.
 */
function normaCompatibile(codice: CodiceIvaNorma, natura: string): boolean {
  const cn = String(codice.natura_sdi ?? "").trim().toUpperCase();
  const rn = natura.trim().toUpperCase();
  if (!cn || !rn) return true;
  if (cn === rn) return true;
  return NATURE_EDILIZIA.has(cn) && NATURE_EDILIZIA.has(rn);
}

export interface RigaPerTitolo {
  side: "vendite" | "acquisti";
  rate: string | null;
  nature: string;
  /** In centesimi. */
  tax: number | null;
  base: number | null;
  date?: string;
  synthetic?: boolean;
}

export interface TitoloRiga {
  /** «Operazione esente». NULL = non si sa che operazione sia. */
  titolo: string | null;
  /** «art. 10 DPR 633/1972». NULL = nessuna norma (per legge è «eventuale»). */
  norma: string | null;
  /** Il codice da cui vengono (salvato o dedotto). */
  codice: string | null;
  /**
   * L'imposta non c'è: per legge il titolo DEVE esserci. Le righe con imposta
   * (reverse charge integrato) il titolo lo mostrano se c'è, ma non lo devono.
   */
  obbligatorio: boolean;
  /** Che cosa manca, per la segnalazione sul foglio. */
  manca: "titolo" | "norma" | null;
  /** Il testo della cella del registro. */
  testo: string;
}

export interface OpzioniTitolo {
  /** I codici IVA dell'azienda. Assenti = si usa l'insieme standard. */
  codici?: readonly CodiceIvaNorma[] | null;
  /**
   * Aggancio per il lotto L10: il testo della norma alla data dell'operazione.
   * Riceve la norma salvata; restituisce quella da stampare (o null).
   */
  normaAllaData?: (codice: string, normaSalvata: string | null, dataOperazione: string | undefined) => string | null;
}

/**
 * Il reverse charge edile arrivato senza aliquota (l'integrazione non è ancora
 * confermata): il codice non si deduce, perché la sigla porta l'aliquota, ma
 * la norma è la stessa per tutte le aliquote. Si prende da un codice RE
 * dell'azienda che copre quella natura, o dallo standard.
 */
function codiceReverseChargeEdilizia(natura: string, codici: readonly CodiceIvaNorma[] | null | undefined): CodiceIvaNorma | null {
  const n = natura.trim().toUpperCase();
  if (!NATURE_EDILIZIA.has(n)) return null;
  // Se l'azienda ha i suoi codici RE, comandano loro (anche se la norma l'ha tolta).
  const propri = (codici ?? []).filter((c) => c.regime === "reverse_charge" && normaCompatibile(c, n));
  return propri.find((c) => String(c.norma ?? "").trim()) ?? propri[0] ?? NORME_STANDARD["22RE"];
}

const senzaImposta =(r: RigaPerTitolo): boolean =>
  (r.tax === null || Math.round(r.tax) === 0) && r.base !== null && Math.round(r.base) !== 0;

/** Il titolo di inapplicabilità di una riga del registro. */
export function titoloInapplicabilita(r: RigaPerTitolo, opzioni: OpzioniTitolo = {}): TitoloRiga {
  const natura = String(r.nature ?? "").trim();
  const obbligatorio = !r.synthetic && senzaImposta(r);
  const aliquota = r.rate === null || r.rate === "" ? null : Number(r.rate);
  const codiceDedotto = deduciCodiceIva({ aliquota, natura, lato: r.side });
  const codice = codiceDedotto
    ? (opzioni.codici?.find((c) => c.codice.toUpperCase() === codiceDedotto) ?? NORME_STANDARD[codiceDedotto] ?? null)
    : codiceReverseChargeEdilizia(natura, opzioni.codici);

  // Un codice imponibile (22, ND10…) non dà titolo: l'imposta c'è.
  const titoloCodice = codice ? (TITOLO_PER_REGIME[codice.regime as RegimeIva] ?? null) : null;
  const titolo = titoloCodice ?? (natura ? titoloDaNatura(natura) : null);
  const normaSalvata =
    codice && titoloCodice && normaCompatibile(codice, natura) ? (String(codice.norma ?? "").trim() || null) : null;
  const norma =
    titolo && codice && opzioni.normaAllaData
      ? opzioni.normaAllaData(codice.codice, normaSalvata, r.date)
      : normaSalvata;

  if (!titolo && !obbligatorio) {
    return { titolo: null, norma: null, codice: codice?.codice ?? codiceDedotto, obbligatorio, manca: null, testo: "" };
  }
  const manca: TitoloRiga["manca"] = !titolo ? "titolo" : !norma ? "norma" : null;
  const testo = !titolo ? "Titolo da indicare" : norma ? `${titolo} — ${norma}` : `${titolo} — norma non indicata`;
  return { titolo, norma, codice: codice?.codice ?? codiceDedotto, obbligatorio, manca, testo };
}
