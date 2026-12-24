/**
 * Quali lavori si possono ancora proporre in giornata (24/12/2026).
 *
 * La pagina guardava il vecchio campo `status`, che non cambia quando si sposta la fase: una commessa passata a
 * «Completata» continuava a comparire ogni mattina, con le sue persone, e quando la si copiava su un altro giorno il
 * server la rifiutava. Qui c'è la stessa regola della funzione SQL `commessa_aperta`: decide la fase della commessa
 * (l'ultima operativa e quelle di dopo-vendita chiudono); chi non usa le fasi la chiude con l'evasione.
 * La prova `programmazioneLavoriAperti` confronta le due regole caso per caso.
 *
 * «Bozza» e «sospeso» non sono lavori finiti: una commessa creata da un'automazione resta «bozza» per sempre.
 */
import { STATI_COMMESSA_CHIUSA } from "@/lib/campo/cantieriAperti";
import { statiCheChiudono, type StatoCommessa } from "@/lib/controlloGestione/strutturaCommessa";
import { TICKET_STATI_CHIUSI } from "@/types/tickets";

/** Quanti cantieri si propongono al massimo in un giorno; quelli che restano fuori la pagina li conta e lo dice. */
export const MAX_IN_CALENDARIO = 200;
/**
 * E quanti di quelli senza una data di fine, che resterebbero in proposta per sempre: i più recenti. Alla prima modifica
 * tutta la proposta diventa la giornata salvata, e chi ha cento commesse mai chiuse si troverebbe cento schede vuote.
 */
export const MAX_SENZA_FINE = 20;

/** Il vecchio stato, dove dice che il lavoro è finito: gli stessi nomi che il server rifiuta. */
const STATI_FINITI = [
  ...STATI_COMMESSA_CHIUSA, "canceled",
  "completata", "chiusa", "annullata", "cancellato", "cancellata", "archiviato", "archiviata",
];

export interface StatoLavoro { status?: string | null; current_status_id?: string | null; fulfillment_status?: string | null }

/**
 * Le fasi dell'azienda che chiudono una commessa: l'ultima operativa e quelle di dopo-vendita.
 * Con una sola fase operativa quella non può voler dire «finita»: non si proporrebbe più niente.
 */
export function fasiCheChiudono(fasi: readonly StatoCommessa[]): string[] {
  const dopoVendita = fasi.filter((f) => f.is_support_phase === true);
  return [...statiCheChiudono(fasi.length - dopoVendita.length > 1 ? fasi : dopoVendita)];
}

/** Completata, chiusa o annullata: in giornata non si propone più. `fasiChiuse` sono gli id di `fasiCheChiudono`. */
export function commessaFinita(c: StatoLavoro, fasiChiuse: readonly string[]): boolean {
  if (STATI_FINITI.includes(String(c.status ?? "").trim().toLowerCase())) return true;
  return c.current_status_id ? fasiChiuse.includes(c.current_status_id) : c.fulfillment_status === "completed";
}

/** La stessa regola come filtro della lettura (`or`), così il tetto di righe conta solo i lavori aperti. */
export function filtroCommesseAperte(fasiChiuse: readonly string[]): string {
  const senzaFase = "and(current_status_id.is.null,or(fulfillment_status.is.null,fulfillment_status.neq.completed))";
  const conFase = fasiChiuse.length ? `current_status_id.not.in.(${fasiChiuse.join(",")})` : "current_status_id.not.is.null";
  return `and(or(status.is.null,status.not.in.(${STATI_FINITI.join(",")})),or(${senzaFase},${conFase}))`;
}

/** Accanto alla proposta, quando i cantieri aperti sono più di quelli che ci stanno (`null`: non si è riusciti a contarli). */
export function testoCantieriFuori(quanti: number | null): string {
  if (quanti === 1) return "Un altro cantiere aperto non è nella proposta.";
  return `Altri ${quanti === null ? "" : `${quanti} `}cantieri aperti non sono nella proposta.`;
}

/** Perché manca un cantiere che ci si aspettava: ha ancora quel giorno in calendario, ma la commessa è finita. */
export function testoConclusi(nomi: readonly string[]): string {
  const elenco = nomi.length > 4 ? `${nomi.slice(0, 3).join(", ")} e altri ${nomi.length - 3}` : nomi.join(", ");
  return nomi.length === 1
    ? `Un cantiere previsto per questo giorno risulta concluso o annullato, quindi non è proposto: ${elenco}.`
    : `${nomi.length} cantieri previsti per questo giorno risultano conclusi o annullati, quindi non sono proposti: ${elenco}.`;
}

/** Assistenze dove non c'è più da andare: risolte, annullate, rifiutate, oppure eseguite e da fatturare. */
export const STATI_TICKET_FUORI = `(${[...TICKET_STATI_CHIUSI, "da_fatturare"].join(",")})`;
