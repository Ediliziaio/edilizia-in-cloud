/**
 * La riga appena pagata cambia subito (28/12/2026). Rileggere lo scadenzario richiede secondi: nel frattempo restava
 * «da pagare», col pulsante attivo. Qui si scrive nelle righe già lette l'esito che il database ha appena confermato;
 * la rilettura arriva dopo e ha l'ultima parola.
 */
import type { QueryClient } from "@tanstack/react-query";
import type { Scadenza } from "@/hooks/useScadenzario";

export interface EsitoPagamento { new_status?: Scadenza["status"]; paid_amount?: number; gia_registrato?: boolean }

const dopo = (s: Scadenza, importo: number, esito: EsitoPagamento | null): Scadenza => {
  const pagato = esito?.paid_amount ?? Math.round((Number(s.paid_amount || 0) + importo) * 100) / 100;
  const stato = esito?.new_status ?? (s.amount !== null && pagato >= Number(s.amount) ? "pagata" : "parziale");
  return { ...s, paid_amount: pagato, status: stato };
};

export async function segnaPagataInCache(client: QueryClient, id: string, importo: number, esito: EsitoPagamento | null) {
  // Un doppio invio riconosciuto dal database non ha aggiunto niente: non si somma a mano.
  if (esito?.gia_registrato) return;
  const aggiorna = (righe: Scadenza[]) => righe.map((s) => (s.id === id ? dopo(s, importo, esito) : s));
  // Una lettura partita prima del pagamento non deve rimettere la riga di prima.
  await client.cancelQueries({ queryKey: ["scadenzario"] });
  client.setQueriesData<{ data: Scadenza[]; totalCount: number }>({ queryKey: ["scadenzario", "list"] }, (v) => v && { ...v, data: aggiorna(v.data) });
  client.setQueriesData<Scadenza[]>({ queryKey: ["scadenzario", "ricerca"] }, (v) => v && aggiorna(v));
}
