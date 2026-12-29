/** Le guide della pagina in cui si è: prima quelle di questo indirizzo, poi quelle della sezione che la contiene. */
const pezzi = (indirizzo: string) => indirizzo.split(/[?#]/)[0].split("/").filter(Boolean);
const parametri = (indirizzo: string) => new URLSearchParams(indirizzo.split("#")[0].split("?")[1] ?? "");

/**
 * Dentro una commessa l'indirizzo è uno solo e cambiano le schede: qui c'è cosa si fa in ognuna.
 * La chiave è la vista aperta (`vista_cantiere`, `vista_economia`…) o, se manca, la scheda (`tab`).
 */
const SCHEDE_COMMESSA: Record<string, string[]> = {
  panoramica: ["comm-guadagno", "comm-responsabile-assegnare", "comm-fine-prevista-modificare", "comm-foto-documenti", "come-commessa"],
  cantiere: ["comm-fasi", "cant-selezionare-subappalto", "cant-stimare-ore-squadra", "comm-squadra-settimana", "cant-rapportino-ufficio"],
  lavorazioni: ["comm-fasi", "cant-selezionare-subappalto", "cant-stimare-ore-squadra", "comm-squadra-settimana"],
  cronoprogramma: ["comm-fasi", "comm-fine-prevista-modificare", "comm-squadra-settimana"],
  sopralluoghi: ["CAN-1831"],
  squadra: ["cant-rapportino-ufficio", "cant-stimare-ore-squadra", "cant-timbrare-ufficio"],
  diario: ["cant-rapportino-ufficio", "cant-rendiconti-da-confermare", "come-rapportini"],
  collaudo: ["ass-dopo-lavori", "comm-controlli-prima-chiusura"],
  sicurezza: ["comm-documenti-obbligatori", "doc-durc-scadenza"],
  articoli: ["comm-piano-acquisti", "acq-ordine-su-commessa", "mag-scarico-commessa", "mag-reso-cantiere"],
  offerte: ["acq-chiedere-prezzi"],
  acquisti: ["acq-ordine-su-commessa", "acq-ordine-fornitore", "acq-arrivo-parziale", "acq-annulla-ordine"],
  bolle: ["acq-bolla-ricevuta", "acq-arrivo-parziale", "acq-bolla-noleggio"],
  magazzino: ["mag-scarico-commessa", "mag-reso-cantiere"],
  costi: ["acq-spesa-ricevuta", "fatt-fornitore-su-commessa", "comm-guadagno"],
  fornitori: ["fatt-fornitore-su-commessa", "acq-fattura-confronto-ordine", "acq-spesa-ricevuta"],
  subappaltatori: ["cant-selezionare-subappalto", "costi-ditta-aggiungere-lavorazione", "costi-confronto-prezzi-ditte"],
  finanza: ["comm-guadagno", "fatt-commessa-acconto-sal-saldo", "comm-sal", "comm-variante"],
  margini: ["comm-guadagno", "fatt-ritenuta-garanzia"],
  pagamenti: ["fatt-commessa-acconto-sal-saldo", "fatt-registra-incasso", "fatt-quanto-resta-da-fatturare"],
  varianti: ["comm-variante", "comm-variante-firma"],
  sal: ["comm-sal", "comm-sal-emetti", "fatt-ritenuta-garanzia"],
  rendiconto: ["cant-rendiconti-da-confermare"],
};
export const GUIDE_DELLE_SCHEDE = [...new Set(Object.values(SCHEDE_COMMESSA).flat())];
const VISTE: Record<string, string> = { cantiere: "vista_cantiere", articoli: "vista_materiali", costi: "vista_costi", finanza: "vista_economia" };

function dellaScheda(indirizzo: string): string[] {
  const [azienda, ordini, id] = pezzi(indirizzo);
  if (azienda !== "azienda" || ordini !== "ordini" || !id || id === "nuovo") return [];
  const p = parametri(indirizzo), scheda = p.get("tab") ?? "panoramica";
  const vista = p.get(VISTE[scheda] ?? "") ?? "";
  if (Object.hasOwn(SCHEDE_COMMESSA, vista)) return SCHEDE_COMMESSA[vista];
  return Object.hasOwn(SCHEDE_COMMESSA, scheda) ? SCHEDE_COMMESSA[scheda] : [];
}

/** `indirizzo` è pagina più parametri («/azienda/ordini?tab=ddt»): con la scheda giusta si va più vicino. */
export function guideDellaPagina<G extends { percorso: string; id?: string }>(guide: G[], indirizzo: string, quante = 5): G[] {
  const qui = pezzi(indirizzo), aperti = parametri(indirizzo), scheda = dellaScheda(indirizzo);
  const punti = (g: G) => {
    const posto = g.id ? scheda.indexOf(g.id) : -1;
    if (posto >= 0) return 100 - posto;
    const p = pezzi(g.percorso);
    // «/azienda» da sola contiene tutto: vale soltanto quando si è proprio lì.
    if (p.length > qui.length || (p.length < 2 && p.length !== qui.length)) return 0;
    if (!p.every((s, i) => s.startsWith(":") || s === qui[i])) return 0;
    const base = p.length * 4 + (p.length === qui.length ? 2 : 0);
    // La scheda aperta avvicina le sue guide; quelle di un'altra scheda restano, ma dopo.
    const suoi = [...parametri(g.percorso)];
    if (!suoi.length || ![...aperti.keys()].length) return base;
    return base + (suoi.every(([k, v]) => v === "" || aperti.get(k) === v) ? 1 : -1);
  };
  return guide.map(g => [punti(g), g] as const).filter(([n]) => n > 0).sort(([a], [b]) => b - a).slice(0, quante).map(([, g]) => g);
}
