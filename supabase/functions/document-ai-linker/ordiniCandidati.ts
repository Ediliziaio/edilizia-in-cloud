/**
 * Gli ordini d'acquisto da proporre per un documento di trasporto.
 *
 * Fino al 24/12/2026 li cercava la funzione SQL `ddt_find_purchase_order_candidates`, chiamata col ruolo di servizio.
 * Nelle aziende con le regole commerciali il servizio non può chiamarla e chi è collegato nemmeno, apposta: dà i totali
 * di tutti gli ordini. Così chi lavora in ufficio e non è amministratore riceveva un errore al posto delle proposte.
 *
 * Qui le due domande sono separate:
 * - QUALI ordini si possono proporre lo dice il database, col token di chi importa. È la lettura della pagina degli
 *   ordini, con le sue stesse regole: aree, regole commerciali, azienda scelta nella scheda.
 * - QUANTO somigliano al documento si calcola qui. I totali li legge il servizio, solo per quegli ordini, e servono al
 *   punteggio anche quando chi importa non li vede: a chi mostrarli lo decide `index.ts`.
 */
import { giorniFra } from "../../../shared/acquisti/normalizza.ts";
import { numeroDocumento } from "../../../shared/documenti/numeri.ts";

/** Un ordine aperto aspetta ancora merce: una bozza non è partita, un arrivato o un annullato non aspetta niente. */
const STATI_APERTI = ["inviato", "confermato", "parziale"];
/** Quanti ordini aperti dello stesso fornitore si confrontano, dai più recenti. */
const MAX_CONFRONTATI = 100;
/** Quanti se ne propongono. */
const MAX_PROPOSTI = 5;

export interface OrdineAperto {
  id: string;
  oda_number: string | null;
  status: string;
  total: number | null;
  issue_date: string | null;
  expected_delivery_date: string | null;
  order_id: string | null;
  orders: { description: string | null; customer_id: string | null } | null;
}

export interface OrdineCandidato {
  purchase_order_id: string;
  oda_number: string | null;
  status: string;
  total_eur: number | null;
  expected_delivery_date: string | null;
  order_id: string | null;
  order_description: string | null;
  customer_id: string | null;
  amount_match_score: number | null;
  date_match_score: number | null;
  combined_score: number;
}

/**
 * Gli ordini aperti del fornitore che può vedere chi importa.
 *
 * Una lettura non riuscita è un errore, mai un elenco vuoto: «nessun ordine» farebbe creare un doppione.
 */
export async function ordiniApertiVisibili(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  chiamante: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  servizio: any,
  companyId: string,
  supplierId: string,
): Promise<OrdineAperto[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const aperti = (client: any, tabella: string, colonne: string) => client.from(tabella).select(colonne)
    .eq("company_id", companyId).eq("supplier_id", supplierId).in("status", STATI_APERTI);
  const riuscita = ({ data, error }: { data: unknown; error: { message: string } | null }) => {
    if (error) throw new Error(`oda match: ${error.message}`);
    return (data ?? []) as OrdineAperto[];
  };

  // Chi vede i prezzi legge la tabella, chi non li vede la vista senza prezzi: a ognuno una delle due risponde vuota.
  const letture = await Promise.all(["purchase_orders", "purchase_orders_senza_prezzi"].map(async (tabella) =>
    riuscita(await aperti(chiamante, tabella, "id").order("issue_date", { ascending: false }).order("id").limit(MAX_CONFRONTATI))));
  const visibili = [...new Set(letture.flat().map((ordine) => ordine.id))];
  if (visibili.length === 0) return [];

  return riuscita(await aperti(
    servizio, "purchase_orders",
    "id, oda_number, status, total, issue_date, expected_delivery_date, order_id, orders(description, customer_id)",
  ).in("id", visibili));
}

/** 1 entro il 5% del totale dell'ordine, 0,5 entro il 15%, poi 0. In centesimi: in euro 0,15 di 100 non è 15 esatto. */
function somiglianzaImporto(totaleOrdine: number | null, totaleDocumento: number | null): number | null {
  if (!totaleOrdine || totaleDocumento === null) return null;
  const ordine = Math.round(totaleOrdine * 100);
  const scarto = Math.abs(ordine - Math.round(totaleDocumento * 100)) * 100, base = Math.max(ordine, 100);
  return scarto <= 5 * base ? 1 : scarto <= 15 * base ? 0.5 : 0;
}

/** 1 entro quindici giorni dalla consegna attesa (o dall'emissione, se non è indicata), 0,5 entro sessanta, poi 0. */
function somiglianzaData(ordine: OrdineAperto, dataDocumento: string | null): number | null {
  const giorni = giorniFra(ordine.expected_delivery_date ?? ordine.issue_date, dataDocumento);
  if (giorni === null) return null;
  return Math.abs(giorni) <= 15 ? 1 : Math.abs(giorni) <= 60 ? 0.5 : 0;
}

/**
 * I più simili al documento, dal primo. È la formula della vecchia funzione SQL: un ordine aperto parte da 0,60,
 * l'importo ne aggiunge fino a 0,25 e la data fino a 0,15. Un dato che manca vale la metà: non aiuta e non penalizza.
 * A pari punteggio viene prima l'ordine più recente.
 */
export function ordiniPiuSimili(ordini: OrdineAperto[], totaleDocumento: unknown, dataDocumento: unknown): OrdineCandidato[] {
  // Totale e data li ha trascritti un modello, o li ha corretti una persona: se non si leggono è come se mancassero.
  const totale = numeroDocumento(totaleDocumento, true);
  const data = typeof dataDocumento === "string" ? dataDocumento : null;
  return ordini
    .map((ordine) => {
      const importo = somiglianzaImporto(ordine.total, totale), giorno = somiglianzaData(ordine, data);
      return { ordine, importo, giorno, punti: 600 + 250 * (importo ?? 0.5) + 150 * (giorno ?? 0.5) };
    })
    .sort((a, b) => b.punti - a.punti
      || (b.ordine.issue_date ?? "").localeCompare(a.ordine.issue_date ?? "")
      || a.ordine.id.localeCompare(b.ordine.id))
    .slice(0, MAX_PROPOSTI)
    .map(({ ordine, importo, giorno, punti }) => ({
      purchase_order_id: ordine.id,
      oda_number: ordine.oda_number,
      status: ordine.status,
      total_eur: ordine.total,
      expected_delivery_date: ordine.expected_delivery_date,
      order_id: ordine.order_id,
      order_description: ordine.orders?.description ?? null,
      customer_id: ordine.orders?.customer_id ?? null,
      amount_match_score: importo,
      date_match_score: giorno,
      combined_score: punti / 1000,
    }));
}
