// Percorsi che arrivano fino ai pulsanti e ai campi veri. Il primo valore è il
// marcatore data-silvio-passo scritto sul controllo. «premi»: il clic sul
// controllo porta al passo dopo, anche quando apre un'altra pagina.
export type PassoGuidato = readonly [string, string, "premi"?];

const SALVA_CONTROLLA = "Rileggi tutto, poi salva. La guida non salva niente al posto tuo.";

const nuovaCommessa: PassoGuidato[] = [
  ["nuova-commessa", "Per aprire una commessa premi «Nuova commessa». Se ti chiede il tipo, scegli quello che ti serve: la guida riprende nella pagina dopo.", "premi"],
];

const formCommessa: PassoGuidato[] = [
  ["cliente", "Scegli il cliente in «Seleziona un cliente». Se non è in elenco, usa il pulsante + per aggiungerlo."],
  ["cantiere", "Verifica l’indirizzo del cantiere. Scrivi via e città e scegli il suggerimento corretto."],
  ["descrizione", "Scrivi in poche parole il lavoro da eseguire, ad esempio «Rifacimento bagno piano terra»."],
  ["importo", "Metti l’importo in «Importo Totale». Scegli «Imponibile» per il prezzo senza IVA oppure «IVA Inclusa» per il totale. Verifica l’aliquota."],
  ["pagamento-commessa", "Apri «Tipo Pagamento» e scegli la modalità concordata con il cliente. Controlla gli importi delle rate e il saldo."],
  ["crea-commessa", "Verifica che il riepilogo indichi «Tutto pronto». Premi «Crea commessa» solo se vuoi salvare. «Fine» chiude la guida."],
];

const rapportino: PassoGuidato[] = [
  ["scrivi-rapportini", "Premi «Scrivi rapportini».", "premi"],
  ["scegli-lavoro", "Scegli «lavori» o «trasporti», poi la commessa e il giorno."],
  ["continua-lavoro", "Premi «Continua»: si apre il rapportino.", "premi"],
  ["rapportino-giorno", "Controlla che il giorno sia quello del lavoro."],
  ["rapportino-persone", "Aggiungi chi ha lavorato e le ore di ognuno."],
  ["rapportino-lavoro", "Scrivi cosa si è fatto in cantiere."],
  ["rapportino-salva", "Salva il rapportino: entra da approvare. " + SALVA_CONTROLLA],
];

const nuovaFattura: PassoGuidato[] = [
  ["nuovo-documento", "Premi «Nuovo documento». Quando si apre il menu ti indico il tipo di fattura.", "premi"],
  ["nuova-fattura", "Scegli «Fattura (TD01)» solo se vuoi creare una bozza. Per uscire senza crearla premi «Fine».", "premi"],
];

const formFattura: PassoGuidato[] = [
  ["fattura-cliente", "Cerca il cliente e controlla partita IVA o codice fiscale e indirizzo."],
  ["fattura-dati", "Controlla numero e data del documento."],
  ["fattura-righe", "Scrivi le righe: descrizione, quantità, prezzo e aliquota IVA."],
  ["fattura-pagamento", "Scegli come e quando deve essere pagata."],
  ["fattura-totali", "Controlla imponibile, IVA e totale. Se compaiono errori, correggili da qui."],
  ["fattura-salva", "Salva la bozza. L’emissione è un passo a parte, da fare solo dopo aver controllato."],
];

const attivita: PassoGuidato[] = [
  ["attivita", "Premi Nuova attività, inserisci il titolo e verifica assegnatario e scadenza prima di salvare."],
];

export function passiGuidati(pagina: string, ricerca = ""): PassoGuidato[] | undefined {
  const parametri = new URLSearchParams(ricerca);
  const scheda = parametri.get("tab");
  switch (pagina.replace(/\/$/, "")) {
    case "/azienda/ordini":
      if (scheda === "rapportini") return rapportino;
      return !scheda || scheda === "commesse" ? nuovaCommessa : undefined;
    case "/azienda/ordini/nuovo": return formCommessa;
    case "/azienda/documenti":
      // La pagina mostra le fatture anche con una scheda che non riconosce (es. un vecchio «ricevute»).
      return !/^(rubrica|incassi|sdi|fiscalita)$/.test(scheda ?? "") && /^(fattura)?$/.test(parametri.get("tipo") ?? "") ? nuovaFattura : undefined;
    case "/azienda/documenti/nuovo":
      return /^(fattura|fattura_pa)?$/.test(parametri.get("tipo") ?? "") ? formFattura : undefined;
    case "/azienda/attivita": return !scheda || scheda === "attivita" || scheda === "regia" ? attivita : undefined;
    // Scelto il tipo, il gestionale crea subito la bozza: l'editor sta all'indirizzo col suo codice.
    default: return /^\/azienda\/documenti\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(pagina.replace(/\/$/, "")) ? formFattura : undefined;
  }
}
