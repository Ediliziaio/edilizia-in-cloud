/**
 * Che cosa è una riga di fattura ricevuta: merce, servizio, spesa, sconto, cauzione, descrizione.
 *
 * Serve al magazzino (piano magazzino-bolla-fattura, F12 e L4b): solo la MERCE si confronta con
 * le bolle e può entrare in giacenza. Un trasporto, un nolo, le spese d'incasso, uno sconto o una
 * riga di sole parole non sono materiale, anche quando l'XML porta una quantità.
 *
 * Regole fisse, senza AI. Misurate il 07/12/2026 su 800 fatture vere (4.812 righe): decidono da
 * sole circa l'86% delle righe. Il resto esce «da_decidere» e lo risolve chi conosce il fornitore
 * (dizionario del fornitore, L3), non un'altra regola inventata qui.
 *
 * L'ordine conta: prima ciò che non può essere merce in nessun caso (prezzo zero, sconti, spese),
 * poi cauzioni e servizi, infine la merce, che vuole quantità E unità di misura.
 */

export type TipoRigaFattura =
  | "merce"
  | "merce_probabile"
  | "servizio"
  | "spesa"
  | "sconto"
  | "cauzione"
  | "descrittiva"
  | "da_decidere";

export interface RigaDaClassificare {
  descrizione?: string | null;
  /** La quantità SCRITTA nell'XML: null se il file non la porta. */
  quantita?: number | null;
  unita_misura?: string | null;
  prezzo_unitario?: number | null;
  /** PrezzoTotale della riga. */
  imponibile?: number | null;
  codice_articolo?: string | null;
  /** TipoCessionePrestazione: SC sconto, PR premio, AB abbuono, AC spesa accessoria. */
  tipo_cessione?: string | null;
}

export interface Classificazione {
  tipo: TipoRigaFattura;
  /** Perché: va mostrato a chi controlla, e finisce nella riga salvata. */
  motivo: string;
}

/** Le righe che possono entrare in magazzino o confrontarsi con una bolla. */
export function eMerce(tipo: TipoRigaFattura | null | undefined): boolean {
  return tipo === "merce" || tipo === "merce_probabile";
}

function normale(s: string | null | undefined): string {
  return (s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const SCONTO = /\b(sconto|sconti|abbuono|storno|stornato|a dedurre|da dedurre|trattenuta|anticipazione|acconto ricevuto|nota (di )?credito|premio)\b/;
// «incasso» da solo no: «distanziatore a incasso» è un pezzo; le spese d'incasso hanno «spese».
const SPESA =
  /\b(spese|spesa|bollo|bolli|contributo|contributi|imposta|imposte|oneri|onere|canone|canoni|abbonamento|commissione|commissioni|interessi|diritti|rivalsa|cassa previdenza|enasarco|accisa|accise|fognatura|depurazione|quota fissa|quota energia|quota potenza|assicurativa|assicurazione|polizza)\b/;
/** Carburante: solo in testa («Gasolio», «Erogazione»); «Filtro gasolio» è un ricambio. */
const CARBURANTE = /^(gasolio|benzina|carburante|gpl|adblue|ad blue|erogazione)\b/;
const CAUZIONE = /^(bancal[ei]|pallet|pedan[ae]|vuot[oi] a rendere|cauzione|cauzioni|cassa a rendere|casse a rendere)\b/;
const CAUZIONE_IN_REALTA_MERCE = /\b(sacc(o|hi)|kg|chilogramm)/;
const SERVIZIO =
  /\b(trasporto|trasporti|nolo|noleggio|noli|pompaggio|piazzamento|manodopera|mano d'opera|posa in opera|servizio|servizi|prestazione|prestazioni|consulenza|consulenze|visita|sopralluogo|conferimento|smaltimento|formulario|manutenzione|riparazione|tariffa oraria|gru|autogru|consegna|spedizione|progettazione|collaudo|assistenza|intervento|interventi|ore di|ora di|lavori|lavorazione|fornitura e posa|installazione|montaggio|riparazioni)\b/;
/** Canoni e abbonamenti: «dal 01/08/2026 al 31/08/2026». */
const PERIODO = /\bdal \d{1,2}[/.-]\d{1,2}[/.-]\d{2,4} al \d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/;
/** Riferimenti, non lavori: «documento di trasporto n. 12» non è un trasporto. */
const RIFERIMENTO = /\b(documento di trasporto|doc\. di trasporto|d\.d\.t\.?|ddt)\b[^a-z]*(n|nr|num)?/g;
const UM_SERVIZIO = new Set([
  "h", "hh", "ora", "ore", "hr", "gg", "g", "giorno", "giorni", "gio", "mese", "mesi", "anno", "anni",
  "a corpo", "corpo", "acorpo", "forfait", "forf", "forfettario", "euro", "eur", "€", "servizio", "serv", "viaggio", "viaggi", "nolo",
]);

/** Bollette: energia e gas sono un costo, non materiale da magazzino. */
const UM_SPESA = new Set(["kwh", "kw", "smc", "kvarh"]);

function umNormale(um: string | null | undefined): string {
  return normale(um).replace(/\.$/, "");
}

/**
 * @param citaDdt la fattura cita almeno una bolla (DatiDDT): rende «merce» una riga con quantità e
 *   unità anche senza codice articolo.
 */
export function tipoRigaFattura(r: RigaDaClassificare, citaDdt = false): Classificazione {
  const d = normale(r.descrizione);
  const tcp = (r.tipo_cessione ?? "").trim().toUpperCase();
  const prezzo = r.prezzo_unitario ?? 0;
  const totale = r.imponibile ?? 0;
  const um = umNormale(r.unita_misura);
  const haQuantita = r.quantita != null && Number.isFinite(r.quantita) && r.quantita !== 0;

  if (prezzo === 0 && totale === 0) return { tipo: "descrittiva", motivo: "importo zero" };
  if (tcp === "SC" || tcp === "PR" || tcp === "AB") return { tipo: "sconto", motivo: `tipo ${tcp} nell'XML` };
  if (totale < 0 || prezzo < 0) return { tipo: "sconto", motivo: "importo negativo" };
  // «Sale … *sconto particolare del 50%*» è un prodotto in sconto: la parola conta se apre la riga,
  // o se la riga non ha quantità e unità di una merce.
  if (SCONTO.test(d) && (!(haQuantita && um) || SCONTO.test(d.split(" ").slice(0, 2).join(" "))))
    return { tipo: "sconto", motivo: "descrizione di sconto o storno" };
  if (tcp === "AC") return { tipo: "spesa", motivo: "spesa accessoria nell'XML (AC)" };
  if (SPESA.test(d)) return { tipo: "spesa", motivo: "descrizione di spesa" };
  if (CARBURANTE.test(d)) return { tipo: "spesa", motivo: "carburante" };
  if (UM_SPESA.has(um) || /^(euro?|eur|€)\s*\//.test(um)) return { tipo: "spesa", motivo: `unità «${r.unita_misura}» da bolletta` };
  if (PERIODO.test(d)) return { tipo: "spesa", motivo: "canone di un periodo" };
  if (CAUZIONE.test(d) && !CAUZIONE_IN_REALTA_MERCE.test(d)) return { tipo: "cauzione", motivo: "bancale o vuoto a rendere" };
  if (UM_SERVIZIO.has(um)) return { tipo: "servizio", motivo: `unità «${r.unita_misura}»` };
  // «Kit di servizio», «kit manutenzione» sono prodotti.
  if (!/\bkit\b/.test(d) && SERVIZIO.test(d.replace(RIFERIMENTO, " "))) return { tipo: "servizio", motivo: "descrizione di un servizio" };
  if (haQuantita && um) {
    if (citaDdt) return { tipo: "merce", motivo: "quantità e unità, la fattura cita una bolla" };
    if (r.codice_articolo?.trim()) return { tipo: "merce", motivo: "quantità, unità e codice articolo" };
    return { tipo: "merce_probabile", motivo: "quantità e unità, ma né bolla né codice" };
  }
  if (haQuantita && (citaDdt || r.codice_articolo?.trim())) {
    return { tipo: "merce_probabile", motivo: "quantità senza unità, ma con bolla o codice" };
  }
  return { tipo: "da_decidere", motivo: haQuantita ? "quantità senza unità di misura" : "nessuna quantità nel file" };
}
