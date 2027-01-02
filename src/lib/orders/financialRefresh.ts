import type { Query, QueryClient } from '@tanstack/react-query';

// Un commit finanziario aggiorna tutti i lettori dello stesso fatto economico.
const prefixes = new Set([
  'spese-ricevute', 'cg', 'economics', 'tesoreria-controparti', 'appalto-sal', 'appalto-sal-collegabili', 'appalto-conti',
  'costi-ricorrenti', 'costi-ricorrenti-sintesi', 'uscite-stato', 'costs-andamento-base', 'riparto-fatturato',
  'dashboard-billing-kpi', 'top-clienti-fatturato', 'documenti-report-all',
  'storico-paghe', 'stipendi-mese', 'paghe-scadenze', 'paghe-scarto', 'paghe-mese', 'order-labor-cedolini', 'stipendi-pagati-dipendente', 'prima-nota-dipendenti', 'cedolini', 'paghe-documenti', 'f24-versamenti', 'contabilita-generale', 'documenti-fiscali', 'invoices', 'invoice', 'invoice-reconciliations',
  'rate-fatture-disponibili', 'rate-fattura-quote', 'rate-piano-da-verificare', 'ritenute-attive-commessa', 'ritenute-garanzia', 'commessa-iva', 'ordine-fatture', 'fattura-ordini', 'order-ritenute-for-invoice', 'order-documenti-for-invoice', 'order-sal-for-invoice',
  'incassi-fattura', 'incassi-importate', 'movimenti-cassa', 'ritenute-bonifici',
  'fatture-emesse-importate', 'emessa-importata-dettaglio', 'fatture-ricevute-pagamento', 'fatture-costi-commesse',
  'billing-doc-counts', 'billing-monthly-timeline', 'riba-fornitori', 'sal-matura', 'sal-presenza', 'uscite-senza-fattura', 'distinte-pagamenti',
  'costi-bank-saldi', 'costi-bank-debits', 'costi-verifica-banca', 'costi-verifica-iva', 'costs', 'company-costs', 'costo-annullo-anteprima', 'cashflow', 'prima-nota', 'primaNota', 'scadenzario', 'scadenza-dettaglio', 'fattura-conto-generale',
  'orders', 'ordini-variazione', 'order-supplier-payments', 'order-economics-canonical', 'order-subcontract-statistics',
  'marginalita-cantieri', 'marginalita-widget', 'marginalita-ore-senza-costo', 'orders-commissions-overview',
  'orders-registered-payables', 'orders-margin-scope', 'orders-margin-fuori-pagina', 'elenco-commesse-dettagli',
  'oda-contabilita', 'purchase-orders', 'fatture-ricevute', 'fattura-ricevuta-riepilogo', 'sal-sub', 'sal-sub-tutti',
  'contratti-sub', 'ritenute-sub', 'ritenute-sub-tutte', 'subappaltatori-page', 'subappalto-contratti',
  'mezzi-piano-fonti', 'fattura-collegamenti-pagamenti', 'pagamento-costo', 'pagamento-costo-banca', 'pagamento-costo-sal', 'pagamenti-sal-candidati', 'bank-transactions',
  'bank-workspace-accounts', 'bank-reconciliation', 'bank-lotto-movimenti', 'bank-lotto-candidati', 'bank-movimenti-workspace', 'bank-movimento', 'bank-candidati', 'bank-contesto-movimenti', 'esposizione-commessa', 'suppliers', 'commessa-fatture-fornitori',
  'generale-fatture-fornitori', 'generale-controllo-forniture', 'generale-cassa-effettiva', 'generale-piano-reale', 'generale-piano-unita',
  'generale-piano-scadenze-incasso', 'commessa-generale-riepilogo',
  'incassi-registrati', 'incassi-unita', 'generale-unita',
  'customer-installments', 'customer-installments-due', 'customer-order-installments',
  'commessa-importi-finanziari', 'orders-global-stats', 'orders-monthly-chart', 'orders-monthly-sales-chart', 'mappa-commesse-generali',
]);
// Gli acquisti cambiano insieme documento, quantità, prezzi e conto economico.
// Nessun polling globale: si avvisano le altre schede soltanto dopo un salvataggio.
const purchasingPrefixes = new Set([
  'commessa-consumi-acquisti', 'merce-da-fatturare', 'affidabilita-conto', 'commessa-costi-da-completare', 'order-supplier-payments',
  'oes-employees', 'oes-external-teams', 'oes-errors', 'oes-salespeople', 'order-economics-vehicles',
  'warehouse', 'warehouse-purchase-items', 'orders-pipeline-goods', 'calendar-warehouse-items', 'order-material-usage', 'prelievi-rendiconto', 'campo-materiali-cantiere', 'fabbisogno-materiali', 'piano-acquisti-computo',
  'costi-materiali-fasi', 'material-procurement', 'material-procurement-unmapped', 'po-item-coverage', 'po-item-coverage-panel',
  'linked-purchase-orders', 'commessa-bolle-ddt', 'commessa-fatture-fornitori',
  // I numeri accanto alle viste della commessa: contano gli stessi ordini.
  'order-conteggi-viste',
  'generale-controllo-forniture', 'generale-materiali-operazione', 'generale-piano-reale', 'commessa-generale-riepilogo',
  'ddt-ricezione', 'ddt-consegne', 'ddt-controllo-ordini', 'ddt-righe-ordine', 'oda-residui-destinazioni', 'ddt-righe-ordini-citati',
  'operazioni-eccezioni', 'verifica-prima-pagamento',
  'ddt-fatture-collegate', 'ddt-fatture-fornitore', 'ddt-valorizzazioni', 'ddt-fattura-righe',
  'fattura-collegamenti', 'fattura-ddt-riepilogo', 'fattura-collega-commesse', 'fattura-confronto', 'purchase-orders', 'purchase-order-items', 'purchase-order-detail',
  // Una destinazione DDT può aggiornare anche la ripartizione del costo della fattura.
  'company-costs', 'costs', 'scadenzario', 'fatture-ricevute', 'fattura-ricevuta-riepilogo',
  'order-items', 'order_items', 'materiali-per-fase', 'consumi-materiali', 'campo-materiali-gia-usati', 'materiali', 'oda-contabilita',
  'oda-pagamenti-riepilogo', 'commessa-impegni-acquisti', 'order-economics-canonical', 'orders',
]);
export function isPurchasingQuery(key: readonly unknown[]) {
  if (key[0] === "economics" && (key[1] === "company-structure" || key[1] === "riparto-attivi")) return true;
  if (key[0] === "cg" && key[1] === "analisi-mese") return true;
  if (key[0] === "generale-movimenti-operazione") return ["da-seguire", "acquisti", "ddt", "fatture"].includes(String(key[6]));
  return typeof key[0] === 'string' && purchasingPrefixes.has(key[0]);
}
// Il mittente non riceve il proprio messaggio solo se invia dallo stesso
// oggetto BroadcastChannel su cui ascolta. Una seconda istanza genera un eco.
const canali = new WeakMap<QueryClient, BroadcastChannel>();
export function ascoltaSalvataggi(client: QueryClient) {
  const channel = new BroadcastChannel('eic-financial-commit');
  canali.set(client, channel);
  channel.onmessage = ({ data }) => {
    if (data?.event === 'purchasing') refreshPurchasingQueries(client, false);
    else if (data?.event === 'expenses') void refreshExpenseQueries(client, false);
    else if (data?.event === 'commit') refreshFinancialQueries(client, false);
  };
  return () => {
    if (canali.get(client) === channel) canali.delete(client);
    channel.close();
  };
}
function avvisaSchede(client: QueryClient, event: 'commit' | 'purchasing' | 'expenses') {
  if (typeof BroadcastChannel === 'undefined') return;
  const attivo = canali.get(client);
  const channel = attivo ?? new BroadcastChannel('eic-financial-commit');
  try { channel.postMessage({ event }); }
  finally { if (!attivo) channel.close(); }
}
// Tra schede il riepilogo non deve contendersi la connessione con la lista.
// Un secondo commit aggiorna nuovamente la lista e assorbe i riepiloghi in attesa.
const pending = new WeakMap<QueryClient, symbol>();
// Se un salvataggio arriva durante una lettura pesante, non annullarla
// ripetutamente. Accoda una sola rilettura per tutti i salvataggi nel frattempo.
const accodate = new WeakSet<Query>();
function rinviaSeOccupata(client: QueryClient, q: Query) {
  const key = q.queryKey[0];
  if (key !== 'bank-movimenti-workspace' && key !== 'bank-candidati' &&
      key !== 'bank-workspace-accounts' && key !== 'bank-movimento' &&
      !(key === 'fatture-ricevute-pagamento' && q.queryKey[1] === 'saldi')) return false;
  if (q.state.fetchStatus !== 'fetching' || !q.promise) return false;
  if (!accodate.has(q)) {
    accodate.add(q);
    const dopo = () => {
      accodate.delete(q);
      // Mai ricreare una query rimossa al logout o al cambio azienda.
      if (client.getQueryCache().get(q.queryHash) !== q) return;
      void client.invalidateQueries({ predicate: current => current === q }, { cancelRefetch: false });
    };
    void q.promise.then(dopo, dopo);
  }
  return true;
}
function refreshReaders(client: QueryClient, matches: typeof isPurchasingQuery, remote: boolean) {
  const attive = client.getQueryCache?.().findAll?.({type: 'active'}) ?? [];
  const rinviate = new Set(attive.filter(q => matches(q.queryKey) && rinviaSeOccupata(client, q)));
  const aggiorna = (q: Query) => matches(q.queryKey) && !rinviate.has(q);
  const list = ['scadenzario', 'list'];
  if (!remote || !client.getQueryCache?.().find({ queryKey: list, exact: false, type: 'active' })) {
    void client.invalidateQueries({ predicate: aggiorna });
    return;
  }
  const token = Symbol();
  pending.set(client, token);
  const secondary = (key: readonly unknown[]) => key[0] === 'scadenzario' && key[1] !== 'list';
  void client.invalidateQueries({ predicate: q => secondary(q.queryKey), refetchType: 'none' });
  void client.invalidateQueries({ predicate: q => aggiorna(q) && q.queryKey[0] !== 'scadenzario' });
  void client.invalidateQueries({ queryKey: list }).then(() => {
    if (pending.get(client) !== token) return;
    pending.delete(client);
    return client.refetchQueries({ type: 'active', predicate: q => secondary(q.queryKey) }, { cancelRefetch: true });
  });
}
export function refreshPurchasingQueries(client: QueryClient, broadcast = true) {
  refreshReaders(client, isPurchasingQuery, !broadcast);
  if (broadcast) avvisaSchede(client, 'purchasing');
}
export function isFinancialQuery(key: readonly unknown[]) {
  return (typeof key[0] === 'string' && (prefixes.has(key[0]) || expenseReaders.has(key[0]))) || isPurchasingQuery(key);
}
export function refreshFinancialQueries(client: QueryClient, broadcast = true) {
  refreshReaders(client, isFinancialQuery, !broadcast);
  if (typeof window !== "undefined") window.dispatchEvent(new Event("eic-financial-refresh"));
  if (broadcast) avvisaSchede(client, 'commit');
}

// Stato degli anticipi condiviso da Campo, ufficio, Costi e Tesoreria.
const expenseReaders = new Set(['campo-mie-spese', 'ufficio-spese-cantiere', 'note-spese']);
export function refreshExpenseQueries(client: QueryClient, broadcast = true) {
  const update = client.invalidateQueries({
    predicate: q => typeof q.queryKey[0] === 'string' && expenseReaders.has(q.queryKey[0]),
  });
  if (broadcast) avvisaSchede(client, 'expenses');
  return update;
}
