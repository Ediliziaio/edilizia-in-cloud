// Approfondimenti per viste informative o senza righe. Solo testi definiti qui.
export function suggerimentoVista(path: string) {
  if (/^\/campo\/merce\/arrivo\/[^/]+\/?$/.test(path))
    return "Controlla se ci sono pezzi su misura da spuntare. Se mancano, verifica il numero dell’ordine sulla bolla.";
  if (path === "/azienda/personale/timbratura")
    return "Chiedi all’ufficio di verificare che il tuo accesso sia collegato a un profilo attivo prima di timbrare.";
  const chiave = path
    .replace(/\/$/, "")
    .replace(
      /^\/(admin|azienda)\/marketing\/automazioni\/nuova$/,
      "/automazioni/nuova",
    )
    .replace(
      /^\/(admin|azienda)\/marketing\/automazioni\/[^/]+$/,
      "/automazioni/nuova",
    )
    .replace(
      /^\/(admin|azienda)\/marketing\/email\/campagna\/[^/]+\/(builder|editor)$/,
      "/campagna/editor",
    )
    .replace(
      /^\/(admin\/marketing|azienda)\/whatsapp\/broadcast\/[^/]+$/,
      "/whatsapp/broadcast",
    )
    .replace(/^\/azienda\/committenti\/[^/]+$/, "/committente")
    .replace(/^\/azienda\/sms\/.*$/, "/azienda/sms")
    .replace(/^\/campo\/lavoro\/[^/]+\/foto$/, "/campo/foto")
    .replace(/^\/campo\/mezzi\/scansione\/[^/]+$/, "/campo/scansione")
    .replace(
      /^\/azienda\/personale\/persone\/[^/]+$/,
      "/azienda/personale/persone",
    )
    .replace(
      /^\/azienda\/mezzi\/inventario\/[^/]+$/,
      "/azienda/mezzi/inventario",
    )
    .replace(/^\/commercialista\/clienti\/[^/]+$/, "/commercialista/clienti");
  return suggerimenti.get(chiave);
}

const suggerimenti = new Map<string, string>([
  [
    "/campagna/editor",
    "Verifica oggetto e anteprima della campagna prima di passare ai destinatari.",
  ],
  [
    "/whatsapp/broadcast",
    "Controlla lo stato dell’invio e il numero dei destinatari prima di riprovare.",
  ],
  [
    "/cliente/rate",
    "Qui compaiono le rate degli ordini. Se l’elenco è vuoto, verifica il piano di pagamento con l’impresa.",
  ],
  [
    "/azienda/impostazioni/sopralluoghi",
    "Controlla quanti modelli sono attivi prima di aggiungerne uno per le visite in cantiere.",
  ],
  [
    "/committente",
    "Controlla i recapiti del committente prima di collegare la scheda al contratto.",
  ],
  [
    "/campo/cantieri",
    "Verifica le assegnazioni di oggi e il codice del cantiere prima di aprire la scheda.",
  ],
  [
    "/azienda/impostazioni/listini-serramenti/fornitori",
    "Controlla il fornitore e la versione del listino prima di confrontare le voci.",
  ],
  [
    "/azienda/impostazioni/listini-serramenti/matrice",
    "Individua altezza e larghezza del serramento e verifica il prezzo all’incrocio delle due misure.",
  ],
  [
    "/automazioni/nuova",
    "Apri Disegno per scegliere l’evento che avvia l’automazione. Verifica le impostazioni prima di attivarla.",
  ],
  [
    "/admin/marketing/sms",
    "Controlla se il numero per gli SMS è attivo prima di preparare un invio.",
  ],
  [
    "/azienda/sms",
    "Verifica il numero mittente. Se manca, completa l’attivazione prima di programmare gli SMS.",
  ],
  [
    "/admin/marketing/whatsapp",
    "Controlla il numero collegato e lo stato del modello prima di scegliere i destinatari.",
  ],
  [
    "/agenzia/regole",
    "Controlla le segnalazioni di oggi e confrontale con la soglia impostata per ogni regola.",
  ],
  [
    "/agenzia/report",
    "Cerca nello storico il periodo che ti serve. Se lo storico è vuoto, prepara il primo report.",
  ],
  [
    "/azienda/call-center",
    "Controlla chi ha il ruolo di operatore prima di assegnare le telefonate.",
  ],
  [
    "/azienda/email/documenti",
    "Controlla se ci sono allegati da confermare. Se l’elenco è vuoto, non occorre intervenire.",
  ],
  [
    "/azienda/impostazioni/abbonamento",
    "Controlla il piano attivo e la prossima scadenza. Per i versamenti apri Pagamenti.",
  ],
  [
    "/azienda/impostazioni/bundle",
    "Raggruppa le voci che inserisci spesso insieme e controlla le quantità del pacchetto.",
  ],
  [
    "/azienda/impostazioni/bundle-serramentista",
    "Prima di creare il pacchetto verifica che accessori e posa non siano già inclusi nel prezzo del serramento.",
  ],
  [
    "/azienda/impostazioni/campi-personalizzati",
    "Distingui i campi aziendali dalle variabili di sistema. Cerca tra i campi eliminati prima di ricrearne uno.",
  ],
  [
    "/azienda/impostazioni/catalogo-render",
    "Scegli la categoria che corrisponde al prodotto fotografato prima di caricare le immagini.",
  ],
  [
    "/azienda/impostazioni/categorie-costi",
    "Controlla a quale voce del conto economico confluiscono i costi della categoria.",
  ],
  [
    "/azienda/impostazioni/documenti-azienda",
    "Controlla quali documenti risultano già presenti prima di aggiungere una nuova copia.",
  ],
  [
    "/azienda/impostazioni/sedi",
    "Verifica l’indirizzo della sede prima di collegarla alle persone che ci lavorano.",
  ],
  [
    "/azienda/impostazioni/whatsapp-bot",
    "Controlla il collegamento del numero in Integrazioni prima di configurare le risposte.",
  ],
  [
    "/azienda/impostazioni/silvio-commesse",
    "Verifica se la funzione è attiva per l’azienda selezionata. Le regole di autonomia sono disponibili solo dopo l’attivazione.",
  ],
  [
    "/azienda/marketing/preventivi/computo",
    "Controlla l’azienda selezionata. Se non viene riconosciuta, torna ai preventivi e riapri il computo.",
  ],
  [
    "/azienda/marketing/preventivi/nuovo",
    "Verifica di essere nell’azienda giusta prima di aprire la bozza del preventivo.",
  ],
  [
    "/azienda/mezzi/inventario",
    "Se la scheda non si apre, torna agli inventari e cerca il mezzo per codice.",
  ],
  [
    "/azienda/onboarding/vertical",
    "Scegli il lavoro che svolgi più spesso. Controlla la categoria prima di confermare.",
  ],
  [
    "/azienda/ordini/simulatore",
    "Scegli un’ipotesi salvata da confrontare. Se mancano le opzioni di modifica, apri il simulatore da computer.",
  ],
  [
    "/azienda/personale/persone",
    "Se non trovi la scheda, torna all’elenco delle persone e controlla il nominativo.",
  ],
  [
    "/azienda/upgrade",
    "Confronta il piano attivo con la funzione richiesta prima di valutare un cambio di piano.",
  ],
  [
    "/campo/avanzamento",
    "Scegli la fase del cantiere di oggi. Segna solo il lavoro realmente completato.",
  ],
  [
    "/campo/buoni-pasto",
    "Verifica se l’azienda gestisce i buoni pasto. Se sono attivi, confronta il totale con i giorni lavorati.",
  ],
  [
    "/campo/cedolini",
    "Scegli il mese di competenza. Se manca il cedolino, chiedi all’ufficio se è stato pubblicato.",
  ],
  [
    "/campo/documenti",
    "Controlla la scadenza di visite e corsi. Se manca un certificato, chiedi all’ufficio di verificarlo.",
  ],
  [
    "/campo/interventi",
    "Verifica la data del prossimo intervento. Se l’elenco è vuoto, controlla con l’ufficio le assegnazioni.",
  ],
  [
    "/campo/invii",
    "Distingui le bozze dagli invii completati prima di riprovare, per evitare duplicati.",
  ],
  [
    "/campo/foto",
    "Verifica il cantiere e le foto già presenti prima di scattare le nuove immagini.",
  ],
  [
    "/campo/menu",
    "Apri Lingua per scegliere la lingua delle schermate di lavoro.",
  ],
  [
    "/campo/scansione",
    "Confronta il codice letto con l’etichetta del mezzo. Se non coincide, ripeti la scansione.",
  ],
  [
    "/campo/operai-ditta",
    "Verifica i nomi degli operai assegnati alla ditta. Segnala all’ufficio eventuali assenze dall’elenco.",
  ],
  [
    "/campo/ordini-servizio",
    "Leggi la data e il cantiere dell’ordine prima di seguire le indicazioni dell’impresa.",
  ],
  [
    "/campo/profilo",
    "Confronta il numero di rapportini del mese con i giorni in cui hai lavorato.",
  ],
  [
    "/campo/rapportino-vocale",
    "Scegli il cantiere a cui attribuire le ore prima di dettare il rapportino.",
  ],
  [
    "/campo/sub/documenti",
    "Controlla che i documenti richiesti dall’impresa siano presenti e ancora validi.",
  ],
  [
    "/campo/tesserino",
    "Controlla azienda e mansione prima di mostrare il codice QR per la verifica.",
  ],
  [
    "/cliente/appuntamenti",
    "Controlla giorno e ora del prossimo intervento. Se non compare, verifica la conferma ricevuta dall’impresa.",
  ],
  [
    "/cliente/documenti",
    "Individua il documento per data e cantiere prima di scaricarlo.",
  ],
  [
    "/cliente/firma",
    "Controlla se hai documenti in attesa. Leggi la versione completa prima di firmare.",
  ],
  [
    "/cliente/menu",
    "Cerca Ordini e pagamenti per controllare i lavori e le relative scadenze.",
  ],
  [
    "/commercialista/clienti",
    "Verifica la ragione sociale del cliente prima di consultare i documenti contabili.",
  ],
  [
    "/commercialista/esportazioni",
    "Controlla azienda e periodo contabile prima di preparare il file.",
  ],
  [
    "/commercialista/inbox",
    "Controlla quale azienda ha inviato l’invito e quali dati condividerà con lo studio.",
  ],
  [
    "/commercialista/scadenzario",
    "Controlla il periodo delle scadenze prima di stampare o esportare l’elenco.",
  ],
  [
    "/commercialista/team",
    "Verifica chi è già collegato allo studio prima di inviare un altro invito.",
  ],
  [
    "/tecnico/furgone",
    "Confronta le quantità con quelle a bordo. Se non vedi scorte, verifica con il responsabile quale furgone ti è assegnato.",
  ],
]);
