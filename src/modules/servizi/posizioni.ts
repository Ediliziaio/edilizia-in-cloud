export const pagine: Record<string, string> = {
  contatti: "Contatti commerciali",
  social: "Gestione social",
  report: "Report marketing",
  azienda: "Profilo azienda",
  subappaltatori: "Subappaltatori",
  acquisti: "Ordini di acquisto",
  lavoro: "Dettaglio cantiere",
  fattura: "Dettaglio documento",
  bilancio: "Contabilità generale",
  incassi: "Incassi",
  nuovo_lavoro: "Nuovo cantiere",
  auto_credito: "Suggerimento · Incasso scaduto",
  auto_margine: "Suggerimento · Margine basso",
  auto_campagna: "Suggerimento · Nessuna opportunità",
  auto_contratto: "Suggerimento · Preventivo accettato",
  auto_enea: "Suggerimento · Fine lavori",
  auto_fornitore: "Suggerimento · Nuovo fornitore",
  auto_iban: "Suggerimento · IBAN modificato",
  auto_visura: "Suggerimento · Visura da aggiornare",
  cantieri: "Cantieri e lavori",
  tesoreria: "Tesoreria",
  contratti: "Contratti e condizioni",
  documenti: "Fatturazione",
  gestione: "Controllo di gestione",
  fornitori: "Fornitori",
  committenti: "Committenti",
  preventivi: "Preventivi",
  marketing: "Marketing",
  opportunita: "Opportunità",
  scadenze: "Scadenzario",
  fisco: "Contabilità fiscale",
};
export function posizione(path: string, search: string) {
  const p = path.replace(/^\/azienda\//, "").replace(/\/$/, "");
  if (
    /^committenti\/[^/]+\/contratto\/[^/]+$/.test(p) ||
    /^impostazioni\/contratti-e-condizioni(\/|$)/.test(p)
  )
    return "contratti";
  if (/^marketing\/preventivi(\/|$)/.test(p)) return "preventivi";
  const params = new URLSearchParams(search);
  const tab = params.get("tab");
  if (p === "clienti" && params.get("tipo") === "committenti") return "committenti";
  if (p === "documenti" && tab === "fiscalita") return "fisco";
  if (
    (p === "ordini" && tab === "acquisto") ||
    p.startsWith("ordini-acquisto/")
  )
    return "acquisti";
  if (p === "ordini" && tab === "marginalita") return "gestione";
  if (p === "ordini/nuovo") return "nuovo_lavoro";
  if (/^ordini\/[a-f0-9-]{36}$/i.test(p)) return "lavoro";
  if (/^documenti\/[a-f0-9-]{36}(\/dettaglio)?$/i.test(p)) return "fattura";
  if (/^marketing\/contatti(\/|$)/.test(p)) return "contatti";
  if (
    (p === "manodopera" && tab === "subappaltatori") ||
    p.startsWith("subappaltatori/")
  )
    return "subappaltatori";
  if (p === "documenti" && tab === "incassi") return "incassi";
  if (p === "documenti")
    return params.get("tipo") === "preventivo"
      ? "preventivi"
      : "documenti";
  if (/^controllo-gestione(\/|$)/.test(p)) return "gestione";
  return new Map([
    ["marketing/social", "social"],
    ["marketing/reportistica", "report"],
    ["impostazioni/profilo", "azienda"],
    ["impostazioni/documenti-azienda", "azienda"],
    ["contabilita-generale", "bilancio"],
    ["impostazioni/fornitori", "fornitori"],
    ["ordini", "cantieri"],
    ["tesoreria", "tesoreria"],
    ["committenti", "committenti"],
    ["marketing", "marketing"],
    ["marketing/opportunita", "opportunita"],
    ["scadenzario", "scadenze"],
    ["contabilita-fiscale", "fisco"],
  ]).get(p);
}
export const azioni: Record<string, string> = {
  marketing: "Richiedi una consulenza",
  sito: "Richiedi un preventivo",
  legale: "Consulta un avvocato",
  numeri: "Richiedi un’analisi",
  fisco: "Richiedi una consulenza",
  enea: "Avvia la pratica",
  incassi: "Valuta il recupero",
  visure: "Richiedi documento",
  rischio: "Richiedi verifica",
  invii: "Richiedi il servizio",
};
export type Pulsante = {
  servizio: string;
  titolo: string;
  voce: string | null;
};
export function collegamento({ servizio, titolo, voce }: Pulsante) {
  const query = new URLSearchParams({ vista: "catalogo", servizio });
  if (voce) query.set("voce", voce);
  return { titolo, url: "/azienda/servizi?" + query };
}

// Le vecchie origini restano leggibili nello storico delle richieste.
export const paginePulsante = Object.fromEntries(
  Object.entries(pagine).filter(([pagina]) => !pagina.startsWith("auto_")),
);

export function riferimento(pagina: string, path: string) {
  if (!["fattura", "lavoro", "contatti"].includes(pagina)) return;
  return path.match(
    /\/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})(?:\/|$)/i,
  )?.[1];
}
export function collegamentoDa(p: Pulsante, origine: string, id?: string) {
  const link = collegamento(p);
  link.url += "&origine=" + encodeURIComponent(origine);
  if (id) link.url += "&rif=" + encodeURIComponent(id);
  return link;
}
