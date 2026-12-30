export const pagine: Record<string, string> = {
  contratti: "Contratti e condizioni",
  documenti: "Fatturazione",
  gestione: "Controllo di gestione",
  fornitori: "Fornitori",
  committenti: "Committenti",
  preventivi: "Preventivi",
  marketing: "Marketing",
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
  if (p === "documenti")
    return new URLSearchParams(search).get("tipo") === "preventivo"
      ? "preventivi"
      : "documenti";
  if (/^controllo-gestione(\/|$)/.test(p)) return "gestione";
  return new Map([
    ["impostazioni/fornitori", "fornitori"],
    ["committenti", "committenti"],
    ["marketing", "marketing"],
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
export const pulsanti: Record<string, string> = {
  marketing: "Marketing Edile",
  sito: "Sito web",
  legale: "Consulenza legale",
  numeri: "Controllo di gestione",
  fisco: "Consulenza fiscale",
  enea: "Pratica ENEA",
  incassi: "Recupero crediti",
  visure: "Richiedi visura",
  rischio: "Verifica impresa",
  invii: "Firme e PEC",
};
