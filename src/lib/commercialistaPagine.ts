/**
 * Le pagine di un'azienda cliente che lo studio può aprire. I dati li decide il database (delega attiva)
 * e la singola pagina il suo permesso: questo elenco tiene pulito il menu e ferma gli indirizzi scritti a
 * mano verso vendita, automazioni e impostazioni.
 */
export const COMMERCIALISTA_ALLOWED_URLS = new Set([
  // Cruscotto
  "/azienda",
  "/azienda/cruscotto",
  // Controllo gestione
  "/azienda/controllo-gestione",
  // Cantieri & Lavori
  "/azienda/ordini",
  "/azienda/magazzino",
  "/azienda/clienti",
  "/azienda/subappaltatori",
  // Manodopera e Mezzi: al commercialista resta la sola scheda Subappaltatori
  // (operai e mezzi sono spenti nei suoi permessi).
  "/azienda/manodopera",
  // "/azienda/firma-elettronica" rimosso — richiede ora canViewFirmaElettronica (non per il commercialista).
  "/azienda/assistenza",
  "/azienda/manutenzione",
  "/azienda/calendario",
  "/azienda/sicurezza-cantiere",
  "/azienda/giornale-lavori",
  // Finanza
  "/azienda/documenti",
  "/azienda/fatturazione",
  "/azienda/scadenzario",
  "/azienda/prima-nota",
  "/azienda/contabilita-generale",
  "/azienda/tesoreria",
  "/azienda/costi",
  "/azienda/previsionale",
  // Persone & HR
  "/azienda/personale",
  // NB: "/azienda/personale/portale" rimosso — la gestione Portale corsi richiede
  // ora canManagePortal (il commercialista esterno non deve gestirla).
]);

/**
 * Pagine senza voce di menu a cui si arriva da un collegamento: la fattura ricevuta apre il suo DDT o il
 * suo ordine, il Previsionale apre la Fiscalità. Le rotte le aprivano al commercialista già prima, ma
 * mancando nell'elenco il clic lo riportava alla pagina iniziale, senza una parola.
 */
const PAGINE_COLLEGATE = [
  "/azienda/contabilita-fiscale",
  "/azienda/ritenute-garanzia",
  "/azienda/archivio-sostitutivo",
  "/azienda/ordini-acquisto",
  "/azienda/richieste-offerta",
  "/azienda/ddt",
  "/azienda/controllo-documento",
  "/azienda/fabbisogno-materiali",
];

/** Vale la pagina e quelle sotto (`/azienda/ordini/123`); `/azienda` da sola non apre tutto il resto. */
export function paginaApertaAlCommercialista(pathname: string): boolean {
  const pagina = pathname.split(/[?#]/)[0].replace(/\/$/, "");
  if (COMMERCIALISTA_ALLOWED_URLS.has(pagina)) return true;
  return [...COMMERCIALISTA_ALLOWED_URLS, ...PAGINE_COLLEGATE]
    .some((p) => p !== "/azienda" && (pagina === p || pagina.startsWith(`${p}/`)));
}
