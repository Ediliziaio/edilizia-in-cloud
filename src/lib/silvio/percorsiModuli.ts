// Le chiavi sono segmenti del router. Le frasi sono locali, mai ricavate dai dati della pagina.
type Vista = "elenco" | "analisi" | "modulo" | "agenda" | "config" | "messaggi" | "verifica";
export interface Percorso { titolo: string; vista: Vista; obiettivo: string; criterio: string; verifica: string }
const catalogo = new Map<string, Percorso>();
function registra(vista: Vista, chiavi: string, titolo: string, obiettivo: string, criterio: string, verifica: string) {
  for (const chiave of chiavi.split(" ")) {
    if (catalogo.has(chiave)) throw new Error("Percorso duplicato " + chiave);
    catalogo.set(chiave, { titolo, vista, obiettivo, criterio, verifica });
  }
}
registra("analisi","azienda cruscotto aziendale dashboards dashboard come-stiamo-andando","Quadro aziendale","Confronta l’andamento delle commesse nel periodo.","periodo e sede","Confronta consuntivo e obiettivo a parità di periodo.");
registra("elenco","ordini commesse commesse-generali","Commesse","Individua il lavoro e controlla a che punto è.","cliente o codice commessa","Verifica cantiere, responsabile e stato di avanzamento.");
registra("elenco","clienti committenti","Clienti","Trova la scheda corretta prima di collegarla a un lavoro.","ragione sociale o nominativo","Distingui i clienti omonimi confrontando sede e recapiti.");
registra("elenco","fornitori tipi-fornitori","Fornitori","Individua chi fornisce il materiale richiesto.","fornitore o categoria","Controlla condizioni di fornitura e contatto di riferimento.");
registra("elenco","subappaltatori sub","Subappalti","Individua la ditta incaricata della lavorazione.","impresa e cantiere","Verifica lavorazione affidata e documenti in scadenza.");
registra("agenda","cantieri cantieri-oggi","Cantieri","Individua il cantiere da seguire oggi.","cantiere e giornata","Verifica indirizzo, squadra e lavoro previsto.");
registra("agenda","gantt-ordini programmazione-operativa","Programmazione lavori","Organizza le fasi delle commesse in calendario.","periodo e squadra","Controlla sovrapposizioni e dipendenze tra lavorazioni.");
registra("agenda","calendari calendari-lavori calendario appuntamenti agenda","Calendario","Trova uno spazio disponibile per l’appuntamento.","data e responsabile","Verifica durata e sovrapposizioni prima di confermare.");
registra("analisi","attivita/registro","Report attività","Controlla le operazioni registrate per la giornata. Per creare un’attività torna alla scheda «Attività».","giorno e persona","Verifica la data e la persona prima di confrontare le operazioni.");
registra("agenda","attivita cs-tasks","Attività","Organizza il prossimo lavoro da svolgere.","assegnatario e scadenza","Verifica priorità e attività già completate.");
registra("agenda","sopralluoghi","Sopralluoghi","Prepara la visita sul posto.","cliente e giorno della visita","Controlla indirizzo, referente e misure da raccogliere.");
registra("agenda","interventi intervento manutenzione assistenza-lavori","Interventi","Prepara l’intervento tecnico richiesto.","impianto o commessa","Controlla appuntamento, tecnico assegnato e materiali.");
registra("modulo","rapportini rapportino rapportini-cantiere rapporto-fine-lavori","Rapportini","Registra le lavorazioni del giorno sul cantiere giusto.","data e commessa","Confronta ore, persone e materiali prima di chiudere il rapporto.");
registra("modulo","rapportino-vocale","Rapportino vocale","Prepara la dettatura per il cantiere selezionato.","giorno e lavorazione","Rileggi quantità e nomi trascritti prima di confermare.");
registra("modulo","giornale-lavori diario verbale","Giornale di cantiere","Ricostruisci gli eventi del giorno.","cantiere e data","Verifica presenze, lavorazioni e note del direttore.");
registra("verifica","avanzamento sal","Avanzamento lavori","Confronta le quantità eseguite con quelle previste.","commessa e periodo di avanzamento","Verifica importi già contabilizzati e importo residuo.");
registra("modulo","extra","Lavori extra","Distingui le lavorazioni aggiuntive dal contratto iniziale.","commessa e variante","Controlla prezzo e autorizzazione del committente.");
registra("elenco","foto foto-cantiere gallery","Foto di cantiere","Ritrova le immagini della fase di lavoro.","cantiere e data dello scatto","Verifica la fase e i destinatari prima di condividere.");
registra("verifica","sicurezza-cantiere sicurezza-squadra pos segnala","Sicurezza in cantiere","Individua la segnalazione o il documento di sicurezza.","cantiere e tipo di rischio","Controlla responsabile, scadenze e azioni ancora aperte.");
registra("modulo","ingressi tesserino","Accessi al cantiere","Controlla l’identificazione della persona in ingresso.","persona e cantiere","Confronta validità del tesserino e autorizzazione.");
registra("modulo","fermo","Fermo lavori","Identifica il periodo di sospensione dei lavori.","cantiere e inizio del fermo","Verifica causa e data prevista di ripresa.");
registra("elenco","mezzi furgone","Mezzi","Individua il veicolo in uso.","targa o mezzo","Controlla assegnazione e prossima manutenzione.");
registra("elenco","magazzino inventario","Magazzino","Cerca un articolo e verifica la disponibilità reale.","codice articolo o descrizione","Confronta giacenza, quantità impegnata e deposito.");
registra("elenco","fabbisogno-materiali acquisti-da-fare acquisti-materiali merce","Materiali da acquistare","Calcola cosa manca per il cantiere.","materiale e commessa","Sottrai disponibilità e ordini già aperti dal fabbisogno.");
registra("elenco","ordini-acquisto","Ordini di acquisto","Segui l’ordine inviato al fornitore.","numero ordine o fornitore","Confronta quantità ordinate, consegnate e residue.");
registra("elenco","ddt arrivo","Documenti di trasporto","Collega la consegna al movimento corretto.","numero DDT e fornitore","Controlla deposito di arrivo e quantità ricevute.");
registra("analisi","analisi-acquisti","Analisi acquisti","Confronta la spesa per materiale tra fornitori.","periodo e articolo","Usa la stessa unità di misura nel confronto dei prezzi.");
registra("elenco","richieste-offerta","Richieste di offerta","Confronta le risposte dei fornitori.","richiesta e scadenza","Confronta prezzo, consegna e condizioni a parità di quantità.");
registra("elenco","catalogo componenti famiglie prodotti-servizi template-articoli","Catalogo","Identifica il prodotto da utilizzare nel lavoro.","codice o famiglia di prodotto","Verifica variante, unità di misura e prezzo applicabile.");
registra("elenco","listino listino-manutenzione listini-serramenti prezzari-regionali","Listini","Individua il prezzo valido per la lavorazione.","codice voce e versione del listino","Controlla data di validità e unità di misura.");
registra("modulo","computo scomposizioni","Computo","Ricostruisci il costo della lavorazione.","voce e unità di misura","Controlla quantità, prezzo unitario e totale.");
registra("elenco","preventivi","Preventivi","Segui l’offerta dalla bozza all’accettazione.","cliente o numero preventivo","Verifica revisione, scadenza e totale offerto.");
registra("config","template-preventivi nuovo-template modelli-pdf template modello","Modelli","Scegli una base riutilizzabile per il documento.","tipo di documento e modello","Controlla intestazione e campi variabili in anteprima.");
registra("config","modelli-fasi stati-ordine","Fasi e stati","Definisci il passaggio tra le fasi della commessa.","fase o stato dell’ordine","Verifica sequenza e condizioni di avanzamento.");
registra("analisi","analisi-preventivi","Analisi preventivi","Misura quante offerte vengono accettate.","periodo e venditore","Confronta numero e valore delle offerte accettate.");
registra("config","scontistica","Sconti","Individua la regola di sconto applicabile.","fascia di prezzo e cliente","Controlla cumulabilità e margine residuo.");
registra("elenco","gare","Gare","Individua la gara e i requisiti di partecipazione.","bando e termine di presentazione","Controlla documenti richiesti e stato dell’offerta.");
registra("elenco", "fatturazione fatturazione-nativa fatturazione-elettronica fatture fatture-emesse fatture-ricevute emesse-importate cassetto-sdi", "Fatture", "Rintraccia il documento fiscale e il suo esito.", "numero fattura o controparte", "Controlla imponibile, IVA e stato di trasmissione.");
registra("modulo", "note-credito", "Note di credito", "Individua la fattura da rettificare.", "numero e data della fattura", "Verifica causale e importo della rettifica.");
registra("elenco", "proforma scontrini", "Documenti di vendita", "Rintraccia il documento di vendita.", "data e cliente", "Verifica le righe e il totale.");
registra("analisi", "contabilita-fiscale registro-iva", "Contabilità fiscale", "Riconcilia i documenti del periodo fiscale.", "registro e periodo IVA", "Controlla aliquote e imponibili per registro.");
registra("elenco", "contabilita-generale prima-nota", "Prima nota", "Ricostruisci la registrazione contabile.", "causale o data del movimento", "Verifica conti e corrispondenza tra dare e avere.");
registra("analisi", "controllo-gestione marginalita margini", "Controllo di gestione", "Confronta ricavi e costi delle commesse.", "commessa e periodo di competenza", "Individua gli scostamenti tra margine previsto e reale.");
registra("analisi", "tesoreria previsionale", "Tesoreria", "Valuta la liquidità nel periodo scelto.", "conto e orizzonte temporale", "Confronta saldo iniziale, entrate e uscite previste.");
registra("elenco", "banca banking banking-overview", "Banca", "Abbina un movimento al documento corrispondente.", "conto, data o causale", "Confronta importo e valuta prima della riconciliazione.");
registra("agenda", "scadenzario rate", "Scadenze", "Individua la prossima rata aperta.", "scadenza e stato del pagamento", "Controlla saldo residuo e pagamenti già registrati.");
registra("elenco", "crediti incassi", "Incassi", "Trova il credito del cliente.", "cliente e riferimento del documento", "Verifica il residuo prima di registrare un incasso.");
registra("elenco", "costi spese pedaggi", "Spese", "Attribuisci la spesa alla commessa corretta.", "fornitore e data della spesa", "Verifica categoria, giustificativo e importo.");
registra("config", "categorie-costi", "Categorie di costo", "Organizza le spese per categoria.", "voce o centro di costo", "Controlla quali spese ereditano la classificazione.");
registra("elenco", "finanziamenti", "Finanziamenti", "Esamina il piano delle rate.", "contratto e istituto", "Confronta capitale residuo e prossima rata.");
registra("elenco", "ritenute-garanzia", "Ritenute di garanzia", "Controlla le somme trattenute sulla commessa.", "contratto e data di svincolo", "Distingui ritenute aperte e già svincolate.");
registra("config", "modelli-pagamento", "Condizioni di pagamento", "Definisci le rate del documento.", "schema e decorrenza", "Verifica percentuali e scadenze di tutte le rate.");
registra("analisi", "fatturato revenue cohort", "Ricavi", "Confronta i ricavi dei periodi selezionati.", "periodo e coorte di clienti", "Separa ricavi ricorrenti e una tantum.");
registra("elenco", "insoluti dunning dunning-templates", "Insoluti", "Individua i pagamenti da sollecitare.", "azienda e giorni di ritardo", "Verifica incassi recenti e ultimo sollecito.");
registra("config", "abbonamento upgrade piani pacchetto-custom bundle feature-bundles", "Abbonamenti", "Verifica le funzioni incluse nel piano.", "piano e periodicità", "Controlla limiti, prezzo e decorrenza di eventuali modifiche.");
registra("config", "promo-codes", "Promozioni", "Controlla l’applicabilità di una promozione.", "codice e piano ammesso", "Verifica durata e utilizzi residui.");
registra("elenco", "documenti documenti-azienda cartelle-documenti archivio-sostitutivo", "Documenti", "Trova la versione corretta del documento.", "nome, categoria o cartella", "Verifica versione, scadenza e persone autorizzate.");
registra("verifica", "firma firma-elettronica condizioni-firma contratti-e-condizioni contratti", "Contratti e firma", "Individua il contratto da controllare.", "riferimento e firmatario", "Leggi le condizioni e verifica la versione prima di firmare.");
registra("verifica", "controllo-documento", "Controllo documento", "Confronta i dati estratti con l’originale.", "documento e campo segnalato", "Verifica importi e date prima di accettare i dati.");
registra("verifica", "approvazioni da-approvare azioni-proposte", "Approvazioni", "Esamina la richiesta e le modifiche previste.", "richiedente e stato", "Controlla l’impatto sui dati prima di approvare o rifiutare.");
registra("elenco", "personale persone team staff squadra operai-ditta operai utenti venditori", "Persone", "Individua la persona e la sua assegnazione.", "nominativo o squadra", "Verifica ruolo, sede e incarico della persona selezionata.");
registra("verifica", "permessi-team matrice", "Permessi", "Esamina i diritti effettivi della persona.", "ruolo e modulo", "Confronta i permessi di lettura e modifica prima di cambiarli.");
registra("agenda", "timbrature-personali timbratura presenze ore", "Presenze", "Ricostruisci le ore della giornata.", "giorno e persona", "Confronta ingresso, uscita e pause.");
registra("agenda", "ferie-personali ferie", "Ferie", "Controlla la disponibilità per il periodo di assenza.", "intervallo di date", "Verifica saldo e richieste sovrapposte.");
registra("elenco", "cedolini-personali cedolini", "Cedolini", "Individua il cedolino del periodo.", "mese e anno", "Verifica il periodo di competenza prima di aprire il documento.");
registra("analisi", "manodopera manodopera-tariffe tariffe coefficienti-tfr", "Manodopera", "Valuta il costo delle ore lavorate.", "qualifica e decorrenza", "Confronta ore e costo orario applicato.");
registra("elenco", "buoni-pasto", "Buoni pasto", "Controlla i buoni assegnati.", "mese e giornate lavorate", "Confronta numero di buoni e presenze.");
registra("elenco", "ordini-servizio", "Ordini di servizio", "Rintraccia le istruzioni della squadra.", "giorno e cantiere", "Controlla turni, mezzi e incarichi.");
registra("agenda", "percorso", "Percorso", "Organizza le tappe della giornata.", "data e destinazione", "Controlla ordine delle visite e tempi di spostamento.");
registra("messaggi", "assistenza ticket", "Assistenza", "Segui la richiesta di supporto.", "numero ticket o argomento", "Controlla l’ultima risposta e lo stato della richiesta.");
registra("messaggi", "chat conversazioni inbox", "Conversazioni", "Ritrova il messaggio nel canale giusto.", "canale o interlocutore", "Verifica i partecipanti prima di scrivere.");
registra("messaggi", "email posta-inviata email-triage esiti-email", "Posta", "Rintraccia una comunicazione e il suo esito.", "mittente, destinatario o oggetto", "Controlla la conversazione e la consegna.");
registra("messaggi", "whatsapp whatsapp-locale whatsapp-bot numeri", "WhatsApp", "Scegli il numero aziendale da utilizzare.", "numero o conversazione", "Verifica stato del collegamento e destinatario.");
registra("messaggi", "sms sms-marketing", "SMS", "Controlla il messaggio per il gruppo selezionato.", "campagna o destinatario", "Verifica consenso e numero di segmenti.");
registra("messaggi","marketing/editor","Editor della campagna email","Prepara il testo della campagna e controllane l’anteprima.","oggetto e formato del messaggio","Verifica la leggibilità del messaggio prima di proseguire.");
registra("messaggi", "broadcast campagne campagna messaggi-programmati", "Campagne", "Rivedi il pubblico della campagna.", "canale e data di invio", "Controlla esclusioni, orario e anteprima.");
registra("messaggi", "centralino call-center telefonia numeri-telefono collaudo-telefonia collaudo-lead collaudo-locale", "Telefonia", "Verifica come vengono gestite le chiamate.", "numero o interno", "Controlla instradamento e orari di risposta.");
registra("analisi", "marketing pubblicita ads google-ads meta-ads social reputazione", "Marketing", "Misura i risultati dei canali di acquisizione.", "canale e periodo", "Confronta spesa e contatti ottenuti.");
registra("elenco", "crm contatti lead lead-scraper", "Contatti", "Ritrova il contatto da seguire.", "nominativo o provenienza", "Controlla assegnatario e ultima interazione.");
registra("elenco", "opportunita pipeline commerciale sales-os", "Opportunità", "Individua la trattativa da aggiornare.", "cliente o fase commerciale", "Verifica valore e prossima azione concordata.");
registra("config", "motivi-perdita", "Motivi di perdita", "Classifica la chiusura della trattativa.", "motivo e fase commerciale", "Verifica la motivazione prima di archiviare.");
registra("config", "lead-forms form-builder facebook-forms builder embed", "Moduli di contatto", "Controlla i dati richiesti al contatto.", "modulo e canale di raccolta", "Verifica campi obbligatori, consensi e destinazione.");
registra("config", "sequenze automazioni automazioni-finanza automazioni-task ai-automazioni", "Automazioni", "Ricostruisci quando parte la sequenza.", "evento di avvio e stato", "Leggi condizioni, azioni e destinatari prima dell’attivazione.");
registra("analisi", "admin operazioni piattaforma", "Amministrazione", "Controlla lo stato dei servizi della piattaforma.", "servizio e intervallo temporale", "Parti dagli eventi aperti e verifica quali aziende coinvolgono.");
registra("elenco", "aziende companies anagrafiche", "Aziende", "Rintraccia l’azienda da gestire.", "ragione sociale o identificativo", "Controlla stato e piano prima di aprire la scheda.");
registra("analisi", "agenzia", "Agenzia", "Segui l’attività commerciale dei clienti gestiti.", "cliente e intervallo di analisi", "Confronta contatti generati e obiettivi concordati.");
registra("agenda", "campo dipendente", "Lavoro sul campo", "Prepara la giornata di lavoro.", "giorno e cantiere assegnato", "Controlla turno, squadra e attività previste.");
registra("agenda", "tecnico", "Area tecnica", "Organizza gli interventi assegnati.", "giorno e zona", "Verifica priorità degli interventi e indirizzi.");
registra("elenco", "cliente", "Area cliente", "Segui i lavori richiesti alla tua impresa.", "commessa o indirizzo", "Verifica l’ultimo aggiornamento e le prossime scadenze.");
registra("analisi", "commercialista quadro", "Studio contabile", "Organizza il lavoro sulle aziende dello studio.", "azienda e periodo fiscale", "Individua le scadenze e i documenti mancanti.");
registra("elenco", "commercialisti", "Commercialisti", "Individua lo studio collegato all’azienda.", "studio o azienda", "Controlla delega e aziende accessibili.");
registra("verifica", "chiusure", "Chiusure contabili", "Verifica la completezza del periodo contabile.", "azienda e mese da chiudere", "Controlla anomalie e documenti in sospeso prima della chiusura.");
registra("messaggi", "richieste", "Richieste dello studio", "Rintraccia i documenti richiesti all’azienda.", "cliente e stato della richiesta", "Confronta le risposte con i documenti ancora mancanti.");
registra("analisi", "partner performance", "Area partner", "Misura i risultati delle tue segnalazioni.", "periodo e provenienza", "Confronta segnalazioni e attivazioni concluse.");
registra("elenco", "referenze referral", "Segnalazioni", "Segui la segnalazione fino all’attivazione.", "referente e stato", "Controlla attribuzione e data di registrazione.");
registra("config", "link", "Link partner", "Individua il collegamento associato al partner.", "canale della segnalazione", "Verifica la destinazione prima di condividere il link.");
registra("analisi", "commissioni payout", "Commissioni", "Ricostruisci i compensi del partner.", "periodo di maturazione", "Separa provvigioni maturate, liquidate e in attesa.");
registra("elenco", "materiali contenuti-multimediali", "Materiali disponibili", "Scegli una risorsa adatta al destinatario.", "categoria e formato", "Controlla versione e destinazione d’uso.");
registra("elenco", "produttore produttori", "Produttori", "Controlla il catalogo associato al produttore.", "produttore e linea di prodotto", "Verifica disponibilità e aggiornamento del listino.");
registra("elenco", "agente-ai agente-interno agenti-ai ai-personas", "Agenti AI", "Scegli l’assistente adatto alla richiesta.", "agente e funzione", "Verifica istruzioni, strumenti autorizzati e limiti.");
registra("messaggi", "assistente-ai silvio silvio-ai silvio-hub", "Silvio", "Formula una domanda sul lavoro aperto.", "argomento o conversazione", "Verifica i riferimenti della risposta prima di agire.");
registra("config", "ai ai-config ai-operate", "Configurazione AI", "Esamina la configurazione del servizio AI.", "modello e funzionalità", "Controlla accessi e limiti di spesa prima di modificare il servizio.");
registra("config", "silvio-commesse", "Silvio nelle commesse", "Verifica quali attività richiedono la tua conferma e quali può eseguire Silvio.", "regole di autonomia e calendario", "Controlla le regole e i giorni di chiusura prima di salvare.");
registra("verifica", "ai-memoria", "Memoria AI", "Rivedi le informazioni disponibili per l’assistente.", "origine e ambito della memoria", "Controlla attendibilità e visibilità dei riferimenti.");
registra("verifica", "ai-test-lab simulazione-ai", "Collaudo AI", "Scegli uno scenario con dati di prova.", "scenario o modello", "Confronta risposta attesa, risultato e azioni proposte.");
registra("analisi", "ai-monitor ai-usage consumi", "Consumi AI", "Analizza le richieste al modello.", "azienda, modello e periodo", "Confronta richieste, errori e costo registrato.");
registra("verifica", "audit audit-log audit-legacy storico sync-logs", "Registro eventi", "Ricostruisci una modifica in ordine cronologico.", "evento e intervallo temporale", "Confronta autore, orario ed esito.");
registra("verifica", "errori failure-alerts salute", "Stato dei servizi", "Individua l’anomalia da esaminare.", "servizio e gravità", "Controlla ultima occorrenza e stato della risoluzione.");
registra("analisi", "cs cs-dashboard customer-success lifecycle clienti-servizio", "Assistenza clienti", "Individua i clienti che richiedono attenzione.", "azienda o fase di adozione", "Collega l’ultimo contatto alla prossima azione.");
registra("agenda", "implementazioni onboarding playbooks", "Avviamento", "Riprendi il percorso di attivazione dell’azienda.", "azienda e fase di avviamento", "Controlla i prerequisiti e la prossima attività da completare.");
registra("analisi", "report reportistica analytics obiettivi", "Report", "Scegli l’indicatore da verificare.", "periodo e dimensione di analisi", "Confronta il risultato con il periodo di riferimento.");
registra("analisi", "simulatore simulatore-roi calcolatore", "Simulazione", "Definisci le ipotesi del calcolo.", "scenario e valori di partenza", "Confronta la stima con i costi reali disponibili.");
registra("config", "impostazioni sezioni menu", "Impostazioni", "Individua la sezione da configurare.", "sezione o preferenza", "Verifica se la modifica interessa il profilo o l’intera azienda.");
registra("config", "mio-profilo profilo", "Profilo", "Controlla le informazioni del tuo account.", "dati del profilo", "Verifica i recapiti prima di aggiornarli.");
registra("config", "sedi", "Sedi", "Individua la sede operativa.", "sede o località", "Controlla indirizzo e persone assegnate.");
registra("config", "branding", "Identità aziendale", "Rivedi l’aspetto dei documenti aziendali.", "logo e colori", "Controlla la leggibilità nell’anteprima.");
registra("config", "tag campi-personalizzati", "Campi ed etichette", "Scegli i dati aggiuntivi per la scheda.", "modulo e tipo di campo", "Verifica obbligatorietà e opzioni disponibili.");
registra("config", "regole feature-flags", "Regole", "Controlla quali funzionalità sono attive.", "funzione e destinatari", "Verifica l’ambito prima di cambiare l’attivazione.");
registra("config", "dominio-email", "Dominio email", "Controlla il dominio del mittente.", "dominio di invio", "Verifica lo stato di autenticazione del dominio.");
registra("config", "notifiche preferenze-email", "Notifiche", "Scegli quando ricevere gli avvisi.", "evento e canale", "Verifica frequenza e destinatari.");
registra("verifica", "privacy gdpr sicurezza-privacy meta-lead-esclusioni", "Privacy", "Rivedi le autorizzazioni al trattamento dei dati.", "finalità e periodo", "Controlla consensi ed esclusioni prima di procedere.");
registra("verifica", "sicurezza security-dashboard ip-allowlist super-admin", "Sicurezza", "Esamina le regole di accesso attive.", "account e tipo di accesso", "Controlla privilegi e sessioni autorizzate.");
registra("config", "api api-mcp integrazioni collegamenti connessioni", "Integrazioni", "Individua il servizio da collegare.", "servizio e account", "Verifica stato e autorizzazioni senza condividere chiavi.");
registra("config", "webhook webhooks webhook-logs", "Webhook", "Controlla la consegna degli eventi.", "evento e destinazione", "Verifica risposta e orario dell’ultimo invio.");
registra("modulo", "import csv-import importata", "Importazione", "Controlla la corrispondenza tra file e campi.", "origine e tipo di dato", "Rivedi duplicati e righe non valide nell’anteprima.");
registra("modulo", "esporta-dati esportazioni", "Esportazione", "Prepara il perimetro dei dati da esportare.", "azienda, periodo e formato", "Controlla i campi inclusi e il destinatario autorizzato.");
registra("elenco", "annunci changelog", "Novità", "Rintraccia la comunicazione che ti interessa.", "argomento e data", "Verifica destinatari e data di pubblicazione.");
registra("elenco", "corsi formazione portale-formazione", "Formazione", "Individua il corso assegnato.", "titolo del corso e stato", "Controlla avanzamento e scadenza.");
registra("config", "siti siti-google sito portale", "Sito e portale", "Rivedi la presenza online dell’azienda.", "pagina o dominio", "Controlla l’anteprima prima della pubblicazione.");
registra("verifica", "qr-codici scansione", "Codici QR", "Individua il codice associato alla risorsa.", "risorsa o identificativo", "Verifica destinazione e validità del codice.");
registra("elenco", "render catalogo-render editor", "Render", "Organizza le varianti del progetto visivo.", "progetto e ambiente", "Confronta la proposta con le dimensioni originali.");
registra("modulo", "planimetrie modelli-cantiere", "Planimetrie", "Individua il disegno della lavorazione.", "cantiere e piano", "Verifica scala, misure e versione della tavola.");
registra("modulo", "bagni bagno", "Bagno", "Configura la disposizione del bagno.", "ambiente e dimensioni", "Controlla ingombri, scarichi e rivestimenti.");
registra("modulo", "pavimenti pavimenti-esterni pavimento", "Pavimenti", "Determina il materiale necessario alla posa.", "superficie e formato", "Controlla metri quadrati, sfrido e costo di posa.");
registra("modulo", "serramenti infissi bundle-serramentista persiane", "Serramenti", "Configura il vano e il serramento.", "modello e misure del vano", "Controlla apertura, finitura e accessori.");
registra("modulo", "porte-blindate porte-interne", "Porte", "Definisci la porta da installare.", "tipologia e dimensioni", "Verifica verso di apertura e telaio.");
registra("modulo", "piscine", "Piscina", "Configura la vasca per lo spazio disponibile.", "forma e dimensioni", "Controlla profondità e impianto di filtraggio.");
registra("modulo", "pergole giardini", "Esterni", "Definisci l’area esterna di intervento.", "posizione e dimensioni", "Verifica ingombri e confini dell’area.");
registra("modulo", "tetti tetto", "Coperture", "Configura le falde della copertura.", "superficie e pendenza", "Controlla stratigrafia e quantità dei materiali.");
registra("modulo", "fotovoltaico fv-modulo", "Fotovoltaico", "Valuta la configurazione dell’impianto solare.", "modulo e superficie disponibile", "Verifica potenza totale e numero di pannelli.");
registra("modulo", "ristrutturazione ristrutturazioni facciata stanza", "Ristrutturazione", "Definisci la parte dell’edificio da rinnovare.", "ambiente e lavorazione", "Confronta misure, materiali e finiture previsti.");
registra("modulo", "impianti impianto", "Impianti", "Individua l’impianto della commessa.", "tipo di impianto e ubicazione", "Verifica componenti e interventi di manutenzione.");
registra("modulo", "climatizzazione", "Climatizzazione", "Dimensiona la proposta per l’ambiente scelto.", "ambiente e unità", "Controlla potenza e posizione delle unità.");
registra("modulo", "termoidraulico", "Termoidraulica", "Configura il circuito da realizzare.", "impianto e zona servita", "Verifica terminali e collegamenti necessari.");
registra("modulo", "elettrico", "Impianto elettrico", "Organizza i punti dell’impianto.", "locale e circuito", "Controlla quantità e distribuzione dei punti elettrici.");
registra("elenco", "lavoro nuovo-lavoro-appaltatore", "Lavorazione", "Individua l’incarico sul cantiere.", "commessa e incaricato", "Verifica tempi e materiali previsti.");
registra("verifica", "invii invio", "Invii", "Segui la trasmissione della richiesta.", "destinatario e stato", "Controlla la conferma prima di ripetere l’invio.");
registra("verifica", "preview-demo", "Anteprima", "Esamina i dati della dimostrazione.", "scenario dimostrativo", "Controlla che la vista mostri solo dati di prova.");
registra("verifica","contratto","Contratto","Rintraccia l’accordo collegato al lavoro.","riferimento del contratto","Confronta le condizioni con l’offerta accettata.");
registra("verifica","bonifica verifica-completa","Verifica dati","Individua le anomalie da correggere.","tipo di anomalia","Controlla i dati di origine prima di applicare correzioni.");
registra("analisi","legacy","Area amministrativa","Controlla la destinazione del collegamento.","funzione amministrativa","Verifica la pagina di destinazione.");
registra("agenda","venditore","Agenda commerciale","Organizza le attività commerciali.","cliente e giorno","Controlla le prossime scadenze.");
registra("analisi","partner/materiali","Materiali partner","Scegli una risorsa per presentare il servizio.","formato e argomento","Verifica che il materiale sia aggiornato prima di condividerlo.");
registra("elenco","cliente/ordini","I tuoi lavori","Individua il lavoro affidato all’impresa.","indirizzo o numero della commessa","Verifica lo stato comunicato dall’impresa e i prossimi appuntamenti.");
registra("elenco","commercialista/clienti commercialista/aziende","Clienti dello studio","Apri la posizione contabile dell’azienda assistita.","ragione sociale o partita IVA","Verifica la delega e il periodo di competenza.");
registra("analisi","agenzia/clienti","Portafoglio agenzia","Ricostruisci i risultati del cliente.","cliente o canale di acquisizione","Confronta contatti gestiti e appuntamenti fissati.");
registra("agenda","agenzia/percorso","Percorso commerciale","Segui i passaggi del contatto fino alla vendita.","fase e commerciale","Individua i contatti che attendono la prossima azione.");
registra("verifica","campo/condividi","File condivisi","Scegli come usare i file ricevuti dal telefono.","bolla, scontrino o foto di cantiere","Per una spesa scegli una sola foto. Controlla i dati o il cantiere prima di inviare.");
registra("verifica","campo/sicurezza","Sicurezza della squadra","Verifica le comunicazioni del cantiere.","squadra e lavorazione","Controlla i rischi segnalati prima di iniziare.");
registra("config","campo/impostazioni","Preferenze sul campo","Controlla le preferenze operative del tuo dispositivo.","funzione e canale","Verifica gli avvisi per le variazioni di turno.");
registra("agenda","tecnico/interventi","Interventi assegnati","Scegli la prossima visita tecnica.","data e cliente","Verifica indirizzo, ricambi e finestra di accesso.");
registra("config","produttore/fatturazione","Fatturazione del produttore","Verifica i riferimenti per la fatturazione.","periodo e intestazione","Controlla i dati fiscali del produttore.");
registra("verifica","admin/servizi-imprese","Servizi alle imprese","Individua l’impresa e il servizio assegnato.","impresa e servizio","Controlla l’incarico prima di aggiornare la pratica.");
registra("elenco","azienda/servizi","Servizi assegnati","Trova il servizio richiesto dalla tua impresa.","servizio e stato della pratica","Controlla i documenti richiesti e quelli già disponibili.");
registra("verifica","admin/utenti","Utenti della piattaforma","Individua l’account da controllare.","utente e azienda di appartenenza","Verifica identità e ruolo senza cambiare sessione.");

const aree: Record<string,string> = {
  azienda:"Azienda",admin:"Amministrazione",campo:"Campo",tecnico:"Tecnico",cliente:"Cliente",
  partner:"Partner",produttore:"Produttore",dipendente:"Dipendente",commercialista:"Studio",agenzia:"Agenzia",
};

export function percorsoModulo(path: string, search = ""): Percorso | undefined {
  const [area, modulo, ...resto] = path.toLowerCase().split("/").filter(Boolean);
  if (!Object.hasOwn(aree,area)) return;
  let p = modulo ? catalogo.get(area+"/"+modulo) ?? catalogo.get(modulo) : catalogo.get(area);
  if (!p) return;
  const parametri = new URLSearchParams(search);
  const tab = parametri.get("tab") ?? parametri.get("section") ?? parametri.get("tipo");
  if (tab && !resto.length) p = catalogo.get(modulo+"/"+tab) ?? p;
  for (const sezione of resto) p = catalogo.get(modulo+"/"+sezione) ?? catalogo.get(sezione) ?? p;
  const fine = resto.at(-1);
  const nuova = fine && ["nuovo","nuova","new"].includes(fine);
  const modifica = fine === "modifica";
  const azione = nuova ? "Nuova scheda" : modifica ? "Modifica" : "";
  return {
    ...p,
    titolo:[aree[area],p.titolo,azione].filter(Boolean).join(" · "),
    vista:azione ? "modulo" : p.vista,
    obiettivo:nuova ? "Prima di creare la scheda, verifica " + p.criterio + "." :
      modifica ? "Controlla di aver aperto la scheda corretta. " + p.verifica : p.obiettivo,
  };
}

export const ordine = {
  elenco: ["titolo","ricerca","filtro","schede","risultati","azioni","comando"],
  analisi: ["titolo","filtro","data","schede","ricerca","risultati","azioni"],
  modulo: ["titolo","errore","filtro","campo","data","quantita","note","azioni"],
  agenda: ["titolo","data","filtro","ricerca","schede","risultati","comando"],
  config: ["titolo","schede","ricerca","filtro","interruttore","campo","azioni"],
  messaggi: ["titolo","ricerca","schede","filtro","risultati","note","azioni"],
  verifica: ["titolo","errore","ricerca","filtro","schede","risultati","azioni","comando"],
} as const;

registra("agenda","ordini/programmazione","Programmazione commesse","Distribuisci le lavorazioni nel calendario.","squadra e settimana","Verifica disponibilità e sovrapposizioni delle squadre.");
registra("elenco","ordini/acquisto","Acquisti per commessa","Segui il materiale dalla richiesta alla consegna.","commessa e fornitore","Verifica quantità da ordinare, già richieste e ricevute.");
registra("config","automazioni/marketing","Automazioni marketing","Controlla la sequenza inviata ai contatti.","evento e segmento","Verifica esclusioni e consenso per ciascun canale.");
registra("agenda","calendario/commerciali","Agenda commerciale","Prepara le visite commerciali.","venditore e data","Controlla appuntamenti e recapiti dei contatti.");
registra("config","agenti-ai/custom","Agenti personalizzati","Esamina le istruzioni dell’agente creato in azienda.","nome agente e reparto","Verifica gli strumenti concessi e prova una domanda di esempio.");
registra("config","agenti-ai/platform","Agenti di piattaforma","Confronta le funzioni degli agenti disponibili.","funzione e area","Verifica i requisiti prima dell’attivazione.");
registra("elenco","whatsapp/numeri","Numeri WhatsApp","Identifica il numero associato al canale.","numero e stato","Verifica la connessione prima di iniziare una conversazione.");
registra("config","whatsapp/notifiche","Notifiche WhatsApp","Seleziona gli eventi da notificare.","evento e destinatario","Controlla modello di messaggio e autorizzazione del destinatario.");
registra("elenco","whatsapp/template","Modelli WhatsApp","Individua il modello adatto al messaggio.","lingua e stato di approvazione","Controlla i valori delle variabili prima dell’invio.");
registra("verifica","ai/approvals","Approvazioni AI","Controlla le richieste in attesa di decisione.","agente e stato","Verifica destinatario ed effetti prima di autorizzare la proposta.");
registra("analisi","ai/monitor","Monitor AI","Controlla le chiamate dei modelli.","modello e periodo","Individua errori, durata e costo delle chiamate.");
registra("verifica","ai/memoria","Memoria AI","Rivedi le informazioni disponibili per il modello.","azienda e origine","Controlla se i riferimenti sono ancora validi.");
registra("elenco","documenti/fatture-ricevute","Fatture ricevute","Individua la fattura del fornitore.","fornitore o numero fattura","Confronta importi e scadenze con l’ordine di acquisto.");
registra("elenco","documenti/fatture-emesse","Fatture emesse","Individua il documento del cliente.","cliente o progressivo","Controlla consegna e saldo della fattura.");

export function riferimenti(path: string): readonly (readonly [string,string])[] {
  if (/^\/azienda\/gare\/procedure\/[^/]+\/modifica\/?$/.test(path)) return [
    ['[data-guida-gara="avviso"]',"Verifica di aver selezionato l’impresa che partecipa alla gara."],
    ['[data-guida-gara="elenco"]',"Riapri l’elenco e cerca la gara per CIG o oggetto."],
  ];
  if (/^\/campo\/sopralluoghi\/[^/]+\/?$/.test(path)) return [
    ['[data-guida-rilievo="avviso"]',"Chiedi all’ufficio di verificare a chi è assegnato il sopralluogo."],
    ['[data-guida-rilievo="elenco"]',"Torna ai sopralluoghi e scegli una visita assegnata a te."],
  ];
  if (/^\/azienda\/controllo-documento\/[^/]+\/?$/.test(path)) return [
    ['[data-guida-documento="avviso"]',"Verifica di essere nell’azienda che ha ricevuto il documento del fornitore."],
    ['[data-guida-documento="acquisto"]',"Se hai già emesso un ordine, cercalo per numero o fornitore."],
    ['[data-guida-documento="offerte"]',"Se stai ancora confrontando le offerte, riapri la richiesta inviata al fornitore."],
  ];
  if (/^\/(?:admin|azienda)\/marketing\/email\/campagna\/[^/]+\/editor\/?$/.test(path)) return [
    ['[data-guida-mail="paragrafo"]',"Seleziona il testo e scegli qui se usarlo come titolo o paragrafo."],
    ['[data-guida-mail="font"]',"Scegli il carattere del testo selezionato."],
    ['[data-guida-mail="dimensione"]',"Regola la dimensione e controlla che il testo sia leggibile anche su telefono."],
    ['[data-guida-mail="anteprima"]',"Apri Anteprima per rileggere il messaggio senza inviarlo."],
  ];
  switch(path.replace(/\/$/,"")) {
    case "/azienda/impostazioni/esporta-dati": return [
      ['[data-guida-mobile="esporta"]',"Per preparare l’esportazione, apri questa stessa pagina da computer."],
      ['[data-guida-mobile="archivio"]',"Verifica lo spazio libero per l’archivio. Da computer potrai scegliere quali dati includere."],
    ];
    case "/azienda/impostazioni/fatturazione": return [
      ['[data-guida-mobile="configura"]',"Da telefono puoi consultare la scelta attuale. Per cambiarla usa un computer o un tablet."],
      ['[data-guida-mobile="stato"]',"Controlla se è già indicato il programma con cui emetti le fatture."],
    ];
    case "/campo/condividi": return [
      ['a[href="/campo/ddt"]',"Se hai una bolla, apri Bolla e scegli di nuovo il documento dalla galleria."],
      ['a[href="/campo/spese"]',"Per uno scontrino o una ricevuta, scegli Le mie spese e allega la foto."],
    ];
    case "/azienda/impostazioni/silvio-commesse": return [
      ['[aria-label="Chiusura estiva dal"]',"Inserisci il primo giorno di chiusura nel formato GG/MM."],
      ['[aria-label="Chiusura estiva al"]',"Indica anche l’ultimo giorno di chiusura. Se non chiudi, lascia vuote entrambe le date."],
      ['[aria-label="Giorno del patrono"]',"Se il cantiere osserva la festa del patrono, controlla il giorno e il mese."],
      ['[aria-label="Si lavora il sabato"]',"Controlla se il sabato va contato tra i giorni lavorativi del cantiere."],
    ];
    case "/azienda/impostazioni/sedi": return [
      ['a[href="/azienda/personale?tab=sedi"]',"Apri Personale → Sedi per gestire il controllo GPS delle timbrature."],
      ['[data-guida-sede]',"Usa Nuova sede per aggiungere un ufficio, uno showroom o un magazzino."],
    ];
    case "/azienda/clienti/nuovo": return [
      ["#notes","Inserisci solo le informazioni utili alla gestione del cliente."],
      ["#toggle-portal","Verifica se il cliente deve avere accesso al portale."],
      ["#toggle-welcome","Verifica il recapito del cliente prima dell’eventuale invito."],
    ];
    case "/azienda/fornitori": return [
      ['[aria-label="Filtra per categoria"]',"Seleziona la categoria merceologica dei fornitori."],
      ['[aria-label="Filtra per stato"]',"Controlla se stai includendo anche fornitori inattivi."],
      ['[aria-label="Ordina i fornitori"]',"Scegli l’ordinamento per confrontare i fornitori."],
    ];
    case "/azienda/magazzino": return [['[aria-label="Filtra per magazzino"]',"Seleziona il deposito di cui vuoi verificare le giacenze."]];
    case "/azienda/whatsapp": return [['button[aria-label="Tab Numeri"]',"Apri Numeri per controllare quale utenza è collegata."]];
    default: return [];
  }
}
