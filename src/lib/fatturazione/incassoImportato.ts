import { preparaChiaveOperazione } from './richiestaIncasso';

export interface DatiIncassoImportato { importo: number; data: string; metodo: string }
interface Risposta { data: unknown; error: { message?: string } | null }
export type RpcIncassoImportato = (nome: string, args: Record<string, unknown>) => PromiseLike<Risposta>;

/** La stessa richiesta sopravvive a rete interrotta, chiusura del dialog e reload.
 * Cambiare importo richiede prima il recupero/sigillo dell'operazione precedente. */
export async function preparaIncassoImportato(rpc: RpcIncassoImportato, company: string, invoice: string, actor: string, dati: DatiIncassoImportato) {
  if (!company || !invoice || !actor) throw new Error('Sessione non disponibile. Accedi di nuovo.');
  const contenuto = { importo: dati.importo, data: dati.data, metodo: dati.metodo };
  const richiesta = await preparaChiaveOperazione(['incasso-importato', actor, company, invoice], contenuto,
    key => rpc('recupera_incasso_importato_pendente', { p_company: company, p_invoice: invoice, p_key: key }));
  const { data, error } = await rpc('registra_incasso_importato_idempotente', {
    p_company: company, p_invoice: invoice, p_key: richiesta.id,
    p_importo: dati.importo, p_data: dati.data, p_metodo: dati.metodo,
  });
  if (error) throw new Error(error.message ?? 'Incasso non registrato.');
  const esito = data as { esito?: string; pagamento_id?: string; replayed?: boolean } | null;
  if (esito?.esito !== 'registrato' || typeof esito.pagamento_id !== 'string'
    || typeof esito.replayed !== 'boolean') throw new Error('Esito dell’incasso non confermato. Riprova per recuperare la stessa registrazione.');
  // Il chiamante completa solo dopo aver aggiornato le letture e comunicato l'esito.
  return { pagamentoId: esito.pagamento_id, recuperato: esito.replayed, completa: richiesta.completa };
}
