// Le frasi di aiuto sono locali. Nessun dato del documento entra nel testo del tour.
const casi: readonly [RegExp, RegExp, string][] = [
  [
    /^\/admin(?:\/salute|\/menu)?$/,
    /non riesco a leggere lo stato della piattaforma|impossibile caricare la panoramica/i,
    "Ricarica la panoramica prima di valutare i servizi. Un indicatore assente non conferma che il servizio sia attivo.",
  ],
  [
    /\/marketing\/contatti\/[^/]+$/,
    /errore nel caricamento di: WhatsApp|WhatsApp Business non configurato/i,
    "Verifica con chi gestisce WhatsApp se il numero è collegato. Prima di ripetere un invio controlla lo storico dei messaggi.",
  ],
  [
    /\/whatsapp-locale\/numeri$/,
    /accesso riservato/i,
    "La gestione dei numeri è riservata al Super Admin. Chiedi a chi amministra la piattaforma di controllare il numero.",
  ],
  [
    /^\/agenzia\/clienti\//,
    /report non è disponibile/i,
    "Verifica che il cliente sia ancora associato all’agenzia e che la condivisione del report sia attiva.",
  ],
  [
    /^\/agenzia\/report\//,
    /report non c[’']è più/i,
    "Il collegamento potrebbe essere superato. Cerca il report più recente per lo stesso cliente e periodo.",
  ],
  [
    /^\/azienda\/clienti\//,
    /impossibile caricare il riepilogo cliente/i,
    "Ricarica il riepilogo prima di creare una nuova scheda. Cerca il cliente per email per evitare doppioni.",
  ],
  [
    /\/contabilita-generale$/,
    /dati fiscali non disponibili/i,
    "Verifica azienda ed esercizio. Attendi che i dati fiscali siano disponibili prima di confrontare i saldi.",
  ],
  [
    /\/controllo-documento\//,
    /controllo non disponibile/i,
    "Verifica l’azienda e risali al documento dal relativo ordine di acquisto o dalla richiesta di offerta.",
  ],
  [
    /\/controllo-gestione(?:\/|$)|^\/commercialista\/aziende\//,
    /non sono riuscito a caricare i dati/i,
    "Verifica l’anno selezionato e riprova. Prima di confrontare i margini attendi che ricavi e costi siano visibili.",
  ],
  [
    /^\/azienda\/cruscotto(?:\/aziendale)?$/,
    /errore nel caricamento dei dati/i,
    "Ricarica il cruscotto e verifica il periodo. Gli importi mancanti non vanno conteggiati come zero.",
  ],
  [
    /\/documenti\/fatture-ricevute$/,
    /pagato e residuo non disponibili/i,
    "Prima di registrare un pagamento controlla i movimenti già associati alla fattura e attendi il saldo aggiornato.",
  ],
  [
    /\/documenti\/importata\//,
    /fattura non trovata/i,
    "Controlla in quale azienda è stata importata la fattura prima di ripetere l’importazione.",
  ],
  [
    /\/documenti\/report$/,
    /non riesco a caricare il registro/i,
    "Ricarica il registro completo e verifica l’intervallo di date prima di esportare i totali.",
  ],
  [
    /\/gare\//,
    /(?:gara|bozza|fascicolo) non disponibile/i,
    "Apri Le mie gare e controlla azienda e codice della procedura. Verifica la partecipazione prima di riaprire il fascicolo.",
  ],
  [
    /\/impostazioni\/automazioni$/,
    /non riesco a leggere: fornitori/i,
    "Verifica se il fornitore è già in anagrafica prima di riprovare l’aggiunta automatica.",
  ],
  [
    /\/impostazioni\/(cartelle-documenti|stati-ordine)$/,
    /area clienti non è attiva/i,
    "Questa scelta sarà visibile ai clienti solo dopo l’attivazione dell’area clienti. Controlla cosa condividere prima di attivarla.",
  ],
  [
    /\/contratti-e-condizioni\/modello\//,
    /modello non c[’']è più/i,
    "Verifica quale versione del modello è in uso prima di sostituirla nei nuovi preventivi.",
  ],
  [
    /\/impostazioni\/da-approvare$/,
    /stato della pausa non disponibile/i,
    "Ricarica lo stato dei collegamenti prima di approvare le azioni. La pausa potrebbe essere ancora attiva.",
  ],
  [
    /\/impostazioni\/esporta-dati$/,
    /^Da computer/m,
    "Da computer apri Impostazioni e scegli Esporta dati. Verifica lo spazio disponibile per l’archivio.",
  ],
  [
    /\/impostazioni\/fatturazione$/,
    /si imposta da computer/i,
    "Apri Impostazioni e poi Fatturazione da computer o tablet per scegliere come emettere le fatture.",
  ],
  [
    /\/impostazioni\/permessi-team(?:\/|$)/,
    /non è disponibile una delega/i,
    "Chiedi al titolare di verificare la delega per questo team. Riprova quando la delega risulta attiva.",
  ],
  [
    /^\/azienda\/magazzino$/,
    /errore di caricamento/i,
    "Ricarica le giacenze prima di registrare movimenti. Controlla che l’ultimo carico non sia già presente.",
  ],
  [
    /\/manodopera\/operai\//,
    /non riesco a caricare la scheda/i,
    "Verifica che la persona sia ancora in organico e riapri la sua scheda dall’elenco degli operai.",
  ],
  [
    /\/azienda\/marketing$/,
    /dato non disponibile/i,
    "Verifica periodo e filtri. Attendi il caricamento dei contatti prima di confrontare le campagne.",
  ],
  [
    /\/personale\/timbratura$/,
    /profilo HR non trovato/i,
    "Per timbrare serve un profilo del personale attivo. Comunica all’ufficio quale account stai usando.",
  ],
  [
    /\/planimetrie\/[^/]+\/stanza\//,
    /versione della pianta non esiste/i,
    "Cerca la stanza nella versione più recente della pianta. Il collegamento può riferirsi a una versione precedente.",
  ],
  [
    /\/sicurezza-cantiere\/pos\//,
    /dati della commessa non sono disponibili/i,
    "Prima di compilare il POS verifica quale commessa è collegata e riprova il caricamento dei dati.",
  ],
  [
    /\/sopralluoghi\/[^/]+\/firma$/,
    /impossibile caricare la firma/i,
    "Riapri il sopralluogo e verifica se la firma è già presente prima di richiederla di nuovo.",
  ],
  [
    /^\/azienda\/sopralluoghi\//,
    /sopralluogo non disponibile/i,
    "Verifica che il modello collegato alla visita sia disponibile prima di riaprire il sopralluogo.",
  ],
  [
    /\/subappaltatori\//,
    /subappaltatore non trovato/i,
    "Controlla l’azienda selezionata e cerca il subappaltatore per ragione sociale prima di aggiungerlo.",
  ],
  [
    /^\/campo\/cantieri\//,
    /non riesco a caricare questa sezione/i,
    "Verifica la connessione e riapri la scheda del cantiere assegnato prima di consultare le fasi.",
  ],
  [
    /^\/campo\/condividi$/,
    /allegato non disponibile/i,
    "Condividi di nuovo il file originale oppure seleziona la foto dalla galleria e controlla il cantiere di destinazione.",
  ],
  [
    /^\/campo\/intervento\//,
    /intervento non trovato/i,
    "Controlla gli interventi assegnati oggi. Se manca questo intervento verifica con l’ufficio se è stato spostato.",
  ],
  [
    /^\/campo\/lavoro\/[^/]+$/,
    /impossibile caricare il lavoro/i,
    "Ricarica l’elenco dei cantieri e verifica l’assegnazione della giornata prima di aprire il lavoro.",
  ],
  [
    /^\/campo\/lavoro\/[^/]+\/(rapportino|rapportino-vocale|rapporto-fine-lavori)$/,
    /non riesco a verificare i rapporti/i,
    "Mantieni aperta la bozza e riprova la verifica. Controlla i rapporti già inviati prima di ripetere l’invio.",
  ],
  [
    /^\/campo\/lavoro\/[^/]+\/verbale$/,
    /non riesco a leggere i collaudi/i,
    "Ripristina la connessione e verifica i collaudi già registrati prima di compilare un altro verbale.",
  ],
  [
    /^\/campo\/magazzino$/,
    /non riesco a verificare l.accesso al magazzino/i,
    "Verifica con l’ufficio l’accesso al magazzino e il furgone assegnato prima di considerare esaurite le scorte.",
  ],
  [
    /^\/campo\/sopralluoghi\//,
    /sopralluogo non disponibile/i,
    "Chiedi all’ufficio di controllare l’assegnazione della visita al tuo profilo e riapri l’elenco aggiornato.",
  ],
  [
    /^\/produttore\/fatturazione$/,
    /errore nel caricamento/i,
    "Ricarica il conto e controlla l’ultimo addebito prima di ripetere un pagamento.",
  ],
  [
    /^\/tecnico\/percorso$/,
    /GPS non disponibile/i,
    "Controlla il punto di partenza sulla mappa. Per una posizione precisa verifica il permesso di localizzazione del browser.",
  ],
];

export function recuperoVista(pagina: string, radice: HTMLElement) {
  const percorso = pagina.replace(/\/$/, "");
  const caso = casi.find(([url]) => url.test(percorso));
  if (!caso) return;
  if (!caso[1].test(radice.innerText ?? "")) return;
  // Individua la frase sullo schermo per tenere il pannello fuori dall’avviso.
  const nodi = radice.ownerDocument.createTreeWalker(radice, NodeFilter.SHOW_TEXT);
  for (let nodo = nodi.nextNode(); nodo; nodo = nodi.nextNode()) {
    const el = nodo.parentElement;
    if (!el || el === radice || !caso[1].test(nodo.nodeValue ?? "")) continue;
    if (el.closest("a,button,table,nav,aside,footer,[data-silvio-ui],[data-private],[data-sensitive]")) continue;
    if (el.querySelector("input,textarea,select,button,a") || el.offsetHeight > 180) continue;
    if (el.getClientRects().length) return { testo: caso[2], elemento: el };
  }
  return { testo: caso[2], elemento: undefined };
}
