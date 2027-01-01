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
  const tab = new URLSearchParams(search).get("tab");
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
    return new URLSearchParams(search).get("tipo") === "preventivo"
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

export const soglie: Record<string, [string, number, number]> = {
  auto_credito: [
    "Giorni di ritardo oltre i quali proporre il recupero",
    60,
    3650,
  ],
  auto_margine: ["Margine inferiore a (%)", 10, 100],
  auto_campagna: ["Giorni senza nuove opportunità", 30, 3650],
  auto_fornitore: ["Giorni dalla creazione del fornitore", 7, 3650],
  auto_iban: ["Giorni dalla modifica delle coordinate", 7, 3650],
  auto_visura: ["Mesi dall’ultima visura aziendale", 6, 120],
};
export const eventi: Record<string, string[]> = {
  scadenze: ["auto_credito"],
  documenti: ["auto_credito"],
  fattura: ["auto_credito"],
  incassi: ["auto_credito"],
  gestione: ["auto_margine"],
  // Nella singola commessa il rischio è già indicato nella previsione economica.
  lavoro: ["auto_enea"],
  cantieri: ["auto_enea", "auto_margine"],
  opportunita: ["auto_campagna"],
  preventivi: ["auto_contratto"],
  fornitori: ["auto_iban", "auto_fornitore"],
  tesoreria: ["auto_iban"],
  azienda: ["auto_visura"],
};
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
