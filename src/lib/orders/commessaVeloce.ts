/**
 * Commessa veloce (29/11/2026): il minimo per far partire un cantiere dalla
 * Programmazione, quando la commessa ancora non esiste.
 *
 * Nessun secondo motore di creazione: il payload è per `create_order_atomic`,
 * la stessa RPC della pagina «Nuova Commessa». Il codice lo mette il trigger
 * `a_orders_codice_automatico`, lo stato iniziale lo sceglie la RPC dal
 * predefinito dell'azienda. Fasi, importi e rate si mettono dopo, dalla
 * commessa: ogni campo in più qui è un motivo per cui la creazione fallisce.
 */

export interface DatiCommessaVeloce {
  /** Cliente esistente, oppure null e `clienteNuovo` col nome da creare. */
  clienteId: string | null;
  clienteNuovo: string | null;
  descrizione: string;
  indirizzo: string | null;
  lat?: number | null;
  lng?: number | null;
  /** «2026-12-02»; di norma il giorno che si sta programmando. */
  dal: string | null;
  al: string | null;
}

export interface EsitoCommessaVeloce {
  orderId: string;
  /** Vero quando lo stesso tentativo era già andato a buon fine (doppio invio). */
  giaCreata: boolean;
}

export type ErroriCommessaVeloce = Partial<Record<"cliente" | "descrizione" | "date", string>>;

/** Controlla prima di toccare il server. Messaggi già pronti da mostrare sotto il campo. */
export function controllaCommessaVeloce(d: DatiCommessaVeloce): ErroriCommessaVeloce | null {
  const errori: ErroriCommessaVeloce = {};
  if (!d.clienteId && !d.clienteNuovo?.trim()) errori.cliente = "Scegli un cliente o scrivine uno nuovo.";
  if (!d.descrizione.trim()) errori.descrizione = "Scrivi cosa si fa: è il nome del cantiere.";
  if (d.dal && d.al && d.al < d.dal) errori.date = "La fine non può venire prima dell'inizio.";
  return Object.keys(errori).length ? errori : null;
}

/**
 * Il corpo di `create_order_atomic`. Fuori di proposito: `order_code` (trigger),
 * `current_status_id` (predefinito dell'azienda), articoli, rate e venditore.
 */
export function payloadCommessaVeloce(
  d: DatiCommessaVeloce,
  companyId: string,
  clienteId: string,
  requestId: string,
): Record<string, string | number> {
  const indirizzo = d.indirizzo?.trim() || null;
  return {
    company_id: companyId,
    customer_id: clienteId,
    description: d.descrizione.trim(),
    creation_request_id: requestId,
    ...(indirizzo ? { work_address: indirizzo } : {}),
    ...(typeof d.lat === "number" && typeof d.lng === "number" ? { work_lat: d.lat, work_lng: d.lng } : {}),
    ...(d.dal ? { work_start_date: d.dal } : {}),
    ...(d.al ? { work_end_date: d.al } : {}),
  };
}

/** Nome e cognome da un nome scritto di fila: «Mario Rossi» → {Mario, Rossi}. */
export function spezzaNome(testo: string): { first_name: string; last_name: string } {
  const pezzi = testo.trim().split(/\s+/);
  if (pezzi.length === 1) return { first_name: pezzi[0], last_name: "" };
  return { first_name: pezzi.slice(0, -1).join(" "), last_name: pezzi[pezzi.length - 1] };
}
