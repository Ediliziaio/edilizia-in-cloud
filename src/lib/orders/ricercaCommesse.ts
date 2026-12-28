import { filtriRicercaParole } from "@/lib/ricerca/ricercaContatti";

/** Il cliente collegato alla commessa: la pagina «Nuova Commessa» scrive questo e lascia `client_name` vuoto. */
export const CLIENTE_COLLEGATO = "customer:profiles!orders_customer_id_fkey(first_name,last_name,business_name)";
export type ClienteCollegato = { first_name: string | null; last_name: string | null; business_name?: string | null } | null;
/** La ragione sociale, se c'è: in un'azienda nome e cognome sono quelli del referente. */
export const nomeClienteCollegato = (c: ClienteCollegato | undefined): string | null =>
  c?.business_name?.trim() || [c?.first_name, c?.last_name].map((v) => v?.trim()).filter(Boolean).join(" ") || null;

interface Interrogazione { or(filtri: string, opzioni?: { referencedTable?: string }): this }

/**
 * Cerca le commesse: ogni parola in uno dei campi della commessa, oppure nel nome del cliente collegato. Il cliente si
 * filtra dentro la stessa richiesta (un'unione vuota per parola): un elenco di clienti letto a parte andrebbe tagliato,
 * e con tanti «Mario» quello giusto poteva restare fuori.
 */
export function ricercaCommesse(testo: string, campi: readonly string[]) {
  const condizioni = filtriRicercaParole(testo, campi);
  const clienti = filtriRicercaParole(testo, ["first_name", "last_name", "business_name"]);
  return {
    /** Da aggiungere in coda alle colonne chieste. */
    colonne: condizioni.map((_, i) => `,cerca_cliente_${i}:profiles!orders_customer_id_fkey()`).join(""),
    applica<Q extends Interrogazione>(query: Q): Q {
      return condizioni.reduce((q, c, i) => q
        .or(clienti[i], { referencedTable: `cerca_cliente_${i}` })
        .or(`${c},cerca_cliente_${i}.not.is.null`), query);
    },
  };
}
