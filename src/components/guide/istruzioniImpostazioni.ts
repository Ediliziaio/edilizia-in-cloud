export const istruzioniImpostazioni: Record<string, string[]> = {
  "/azienda/impostazioni/profilo": [
    "In «Sede legale» verifica indirizzo, città e provincia dell’azienda.",
    "Se la sede operativa coincide, seleziona «Uguale alla sede legale». Se è diversa, deseleziona la casella e compila il secondo indirizzo.",
    "Salva i dati e riapri il profilo per confrontare i due indirizzi. Gestisci eventuali altri uffici o magazzini in «Sedi»."
  ],
  "/azienda/impostazioni/sedi": [
    "Cerca il nome della sede con il filtro «Tutti gli stati» per evitare di duplicare una sede non attiva.",
    "Se manca, scegli «Nuova sede», indica nome e tipo, poi completa indirizzo e recapiti. Inserisci la sigla della provincia in due lettere.",
    "Salva e cerca la nuova voce nella lista. Usa «Rendi principale» solo se vuoi cambiare la sede di riferimento e controlla il contrassegno «Principale»."
  ],
  "/azienda/impostazioni/persone": [
    "In «Utenti» cerca la persona e controlla quali ruoli possiede già. Se l’accesso è in sola lettura, chiedi all’amministratore di intervenire.",
    "Per un impiegato che svolge anche attività commerciali, apri il menu della sua riga e scegli «Diventa Venditore»: diventa il ruolo principale e i permessi d’ufficio restano.",
    "Controlla i dati prima di confermare. Passa a «Venditori» e verifica che la persona compaia senza un secondo account."
  ],
  "/azienda/impostazioni/branding": [
    "Nella scheda «Aspetto», se hai il White-Label, scegli una combinazione di colori oppure inserisci un codice come #1E40AF.",
    "Controlla in «Anteprima» che nome e comandi restino leggibili. Le immagini si salvano subito al caricamento.",
    "Per applicare i colori scegli «Salva marchio». Attendi «Marchio aggiornato» e controlla il risultato riaprendo la scheda."
  ],
  "/azienda/impostazioni/documenti-azienda": [
    "Cerca per nome, ente o numero. Con «Senza data» e «Senza file» individua le schede incomplete.",
    "Se il documento manca, usa «Aggiungi documento». Per più allegati scegli «Carica più file» e verifica le associazioni suggerite prima di procedere.",
    "Controlla la data riportata sul documento e la frequenza di rinnovo. Usa «Rinnovato» solo quando hai la nuova versione.",
    "Riapri la scheda, verifica il file e controlla quanti giorni mancano alla scadenza."
  ],
  "/azienda/impostazioni/sicurezza-privacy": [
    "Consulta «Accessi» per individuare l’accesso da verificare. Prendi nota del momento in cui è avvenuto.",
    "Apri «Registro attività» e confronta gli eventi dello stesso periodo con le operazioni attese.",
    "Per i criteri comuni consulta «Regole aziendali». Per cambiare la tua password o la verifica in due passaggi segui «Sicurezza personale»."
  ],
  "/azienda/impostazioni/mio-profilo": [
    "Controlla nome e cognome del tuo account. Compila entrambi e aggiorna «Telefono» se necessario.",
    "Salva e attendi «Profilo salvato». Se hai cambiato anche la foto, verifica separatamente l’anteprima dell’immagine.",
    "Riapri il profilo e confronta il numero salvato con il tuo recapito. Per i dati della società usa «Profilo aziendale»."
  ],
  "/azienda/impostazioni/notifiche": [
    "In «Le mie notifiche» attiva i canali disponibili. Per ricevere gli avvisi a un recapito diverso compila «Email alternativa».",
    "Usa le frecce in «Ordine di preferenza» per portare in alto il canale che vuoi usare per primo.",
    "Se imposti gli «Orari di silenzio», compila sia «Dalle» sia «Alle».",
    "Scegli «Salva preferenze», attendi «Preferenze salvate» e riapri la scheda per verificare l’ordine."
  ],
  "/azienda/impostazioni/ai-memoria": [
    "Apri «Conversazioni precedenti» e individua lo scambio che vuoi ricontrollare.",
    "Passa a «Memoria» per verificare quali informazioni sono disponibili all’assistente. Consulta «Mappa della memoria» per esaminare i collegamenti.",
    "In «Attività AI» verifica se ci sono ancora operazioni in corso prima di ripetere la richiesta in «Chat»."
  ],
  "/azienda/impostazioni/abbonamento": [
    "In «Il tuo abbonamento» leggi lo stato e verifica se hai una data di fine prova, una scadenza o una prossima fattura.",
    "Confronta il ciclo indicato con quello desiderato. Per l’annuale considera l’importo dovuto in un’unica soluzione e l’IVA indicata.",
    "Per modifiche usa «Gestisci abbonamento» quando disponibile. Controlla importo e decorrenza prima di confermare qualsiasi pagamento.",
    "Torna al riepilogo e verifica il ciclo e la prossima data. In caso di cancellazione controlla fino a quando il piano resta attivo."
  ],
  "/azienda/impostazioni/stati-ordine": [
    "Confronta l’elenco con il percorso di una commessa reale. Per una fase mancante scegli «Aggiungi stato» e inserisci il nome.",
    "Prima di togliere uno stato sposta le commesse che lo usano. Devono restare almeno due stati e lo stato Assistenza è protetto.",
    "Premi «Salva modifiche» e verifica la sequenza riaprendo l’elenco. L’interruttore delle email al cliente si salva subito."
  ],
  "/azienda/impostazioni/commesse-generali": [
    "In «Quali commesse crei?» confronta «Per un cliente», «Lavoro per appaltatore» e le altre opzioni disponibili.",
    "Accendi i tipi da proporre all’apertura di un lavoro. Mantieni attiva almeno una scelta tra commessa cliente e commesse generali.",
    "Apri «Nuova commessa» e verifica le opzioni senza creare un lavoro. I tipi disattivati restano nelle commesse già create."
  ],
  "/azienda/impostazioni/modelli-fasi": [
    "In «Modelli di fasi» verifica se esiste già una sequenza adatta. Per partire dai modelli forniti usa «Importa modelli standard» se disponibile.",
    "Scegli «Nuovo modello» per una sequenza diversa. Definisci le fasi e le eventuali sottofasi nell’ordine dei lavori, poi salva.",
    "Controlla il modello in «Lavorazioni» → «Aggiungi fasi» di una commessa. Le modifiche al modello lasciano invariate le commesse già avviate.",
    "Prima di cambiare le regole comuni, considera che si salvano subito per tutte le commesse."
  ],
  "/azienda/impostazioni/rapportini-cantiere": [
    "Decidi chi racconta il lavoro svolto e chi registra le ore. Verifica prima se nel cantiere è assegnato un responsabile.",
    "Per affidare il resoconto al responsabile scegli il flusso in cui gli operai comunicano solo le proprie ore, oppure quello con timbrature di entrata e uscita.",
    "Leggi il riepilogo del flusso scelto, salva e riapri le regole. Controlla in particolare chi deve confermare le presenze della squadra."
  ],
  "/azienda/impostazioni/programmazione-operativa": [
    "In «Come vuoi programmare?» scegli tra trascinamento su schede, scrittura libera o entrambe le modalità.",
    "Decidi se partire da calendario e squadre, da una giornata vuota o da suggerimenti separati. Seleziona i pannelli da mostrare.",
    "Premi «Salva per l’azienda» e controlla la vista di una nuova giornata. Le assegnazioni già salvate restano visibili."
  ],
  "/azienda/impostazioni/calendari-lavori": [
    "Parti da «Squadre» e identifica la squadra di cui vuoi verificare le pose.",
    "Passa a «Google Calendar» e controlla «Account Google» e «Calendari collegati dal team». Ogni persona collega il proprio calendario dal profilo personale.",
    "Confronta i collegamenti tra risorse e calendari con le squadre. Per riunire le pose in un solo calendario verifica l’opzione facoltativa «Calendario di tutte le pose»."
  ],
  "/azienda/impostazioni/acquisti-materiali": [
    "In «Ordini ai fornitori» verifica chi possiede il permesso «Valida distinta» prima di limitare gli acquisti ai materiali validati.",
    "Attiva «Ordina solo i materiali validati dal tecnico» solo se vuoi escludere dagli ordini anche i materiali fuori da una fase.",
    "In «Consegne e promemoria» indica i giorni di consegna da usare per i fornitori privi di un valore proprio. Riapri la sezione e controlla il numero registrato."
  ],
  "/azienda/impostazioni/cartelle-documenti": [
    "Controlla le cartelle attive e il numero di file associati. L’elenco è comune alle commesse dell’azienda.",
    "Per correggere un nome scegli «Rinomina», modifica il testo e premi «Salva nome». Con le frecce cambia la posizione.",
    "Prima di attivare «Visibile al cliente» verifica quali nuovi file finiranno nella cartella. Decidi separatamente se renderla obbligatoria.",
    "Attendi la fine del salvataggio e verifica nome e posizione nell’elenco delle cartelle di una commessa."
  ],
  "/azienda/impostazioni/sopralluoghi": [
    "Scegli «Anteprima» per verificare campi e foto richiesti al tecnico durante il sopralluogo.",
    "Per personalizzare un modello conservando l’originale, seleziona «Copia», assegna un nome riconoscibile e premi «Copia e crea».",
    "Apri «Modifica» sulla copia e adatta i campi. Ricontrolla l’anteprima e verifica lo stato «Attivo» prima di proporre il modello ai tecnici."
  ],
  "/azienda/impostazioni/qr-codici": [
    "In «QR con link» scegli «Nuovo QR», indica un nome riconoscibile e inserisci la destinazione. Per un sito usa un indirizzo HTTPS.",
    "Verifica se il contenuto è destinato a chiunque o a chi ha accesso. Imposta una scadenza se il collegamento è temporaneo.",
    "Premi «Crea QR», cerca il nome e controlla accesso e stato. Prova la destinazione prima di scaricare e stampare il codice."
  ],
  "/azienda/impostazioni/listino": [
    "In «Prodotti e varianti» seleziona l’area e la tipologia del prodotto. Per una voce di manodopera o materiale usa «Materiali e servizi».",
    "Controlla se il prodotto è attivo e se viene proposto nei preventivi. Per togliere la voce dalle offerte usa l’opzione di visibilità nei preventivi.",
    "Attendi la conferma «Nascosto dai preventivi» oppure «Proposto nei preventivi» e verifica il risultato nella scelta degli articoli di un preventivo."
  ],
  "/azienda/impostazioni/template-preventivi": [
    "In «Identità aziendale» controlla il logo e apri «Profilo commerciale». Aggiorna i dati da usare nella generazione dei testi delle offerte.",
    "Premi «Salva profilo» e attendi «Profilo salvato». Le offerte già create mantengono i contenuti precedenti.",
    "Passa a «Libreria modelli» e controlla il modello che intendi usare. I modelli con logo o colori personalizzati mantengono le proprie scelte."
  ],
  "/azienda/impostazioni/contratti-e-condizioni": [
    "In «Clausole» verifica se il testo esiste già. Per aggiungerlo scegli «Nuova clausola», compila titolo e testo e premi «Salva».",
    "Controlla che la clausola compaia in libreria. Passa a «Modelli» e cerca per nome il documento che deve contenerla.",
    "Verifica nell’anteprima del modello scelto che il testo sia effettivamente presente prima di usare quel documento per una firma."
  ],
  "/azienda/impostazioni/modelli-pdf": [
    "Nella «Libreria modelli PDF» seleziona il tipo di documento e controlla se usa un modello standard o personalizzato.",
    "In «Aspetto e logo» scegli lo stile di partenza. Per riutilizzare una struttura usa «Copia l’impaginazione da» e indica il modello di origine.",
    "Controlla titolo e piè di pagina nell’anteprima. Premi «Salva modello» e attendi «Modello salvato per questa azienda».",
    "Se la modifica riguarda un solo documento evita di applicare l’aspetto a tutti."
  ],
  "/azienda/impostazioni/sequenze": [
    "Seleziona «Nuova pipeline» e assegna un nome diverso da quelli presenti. Scegli una sequenza di partenza adatta al processo commerciale.",
    "Controlla le fasi in ordine di avanzamento. Tieni almeno una fase valida e usa un nome diverso per ciascuna.",
    "Premi «Salva», riapri la pipeline e verifica la sequenza. Prima di rimuovere una pipeline controlla le opportunità e le prenotazioni collegate."
  ],
  "/azienda/impostazioni/motivi-perdita": [
    "In «Motivi standard» scegli «Mostra» per verificare se il motivo è già previsto.",
    "Per un motivo specifico dell’azienda inserisci il testo in «Nuovo motivo…» e premi «Aggiungi».",
    "Controlla la voce in «Della tua azienda». Prima di rinominarla o toglierla, usa «Ricalcola utilizzi» e verifica quante opportunità la usano."
  ],
  "/azienda/impostazioni/finanziamenti": [
    "Scegli «Finanziamenti» o «Noleggio operativo» e individua la tabella del prodotto da controllare.",
    "Confronta decorrenza e scadenza con lo stato «Attiva». Una tabella scaduta può risultare ancora proposta nei preventivi.",
    "Se la tabella non va più proposta, scegli «Disattiva» e verifica il contrassegno «Disattivata». Per correggere i dati della tabella usa «Apri»."
  ],
  "/azienda/impostazioni/calendari": [
    "Assegna al calendario un nome univoco e una parte finale del link riconoscibile, per esempio sopralluogo-milano.",
    "Imposta la durata e completa gli orari dei giorni attivi. Per un calendario di squadra scegli almeno un calendario personale.",
    "Salva, ricontrolla le fasce orarie e apri il link di prenotazione per verificare le disponibilità senza confermare un appuntamento."
  ],
  "/azienda/impostazioni/form-builder": [
    "Scegli «Nuovo modulo» e inserisci nome e descrizione. Se compare «Bozza recuperata», controllane il contenuto prima di scartarla.",
    "Completa i campi del modulo, salva e usa «Guarda il modulo» per verificare l’aspetto dal punto di vista del visitatore.",
    "Pubblica solo quando la raccolta dei contatti è pronta. Verifica lo stato «Pubblicato» e copia il link della riga corretta.",
    "Dopo la pubblicazione confronta visualizzazioni e invii nella stessa riga."
  ],
  "/azienda/impostazioni/lead-forms": [
    "Se i canali non risultano collegati scegli «Configura Meta». Altrimenti individua il modulo dell’annuncio in «Moduli collegati».",
    "Controlla lo stato «Attivo», il numero di contatti e la data dell’ultimo arrivo. Confrontali con il riepilogo degli ultimi sette giorni.",
    "Se mancano contatti attesi apri «Integrazioni» → «Facebook e Instagram» → «Risolvi problemi». Usa «Importa i contatti passati» solo se vuoi trasferire nel CRM i dati già raccolti."
  ],
  "/azienda/impostazioni/fatturazione": [
    "Da computer o tablet leggi in alto se l’azienda fattura con Edilizia in Cloud o con un altro programma.",
    "Per i collegamenti esterni apri «Recupero fatture e programmi collegati». Le impostazioni della fatturazione interna sono in sola lettura se usi un altro programma.",
    "Se l’azienda ha deciso di cambiare modalità, usa «Cambia» e controlla la scelta prima di confermare. Per uscire senza cambiare seleziona «Chiudi».",
    "Torna alle impostazioni e verifica che la modalità indicata in alto sia quella attesa."
  ],
  "/azienda/impostazioni/banca": [
    "Controlla «Conti collegati» per evitare duplicati. Per gestire un conto senza collegamento bancario, apri «Conti manuali» e scegli «Aggiungi conto» come amministratore.",
    "Inserisci un nome riconoscibile e, se disponibile, l’IBAN. In «Saldo di apertura €» riporta il saldo precedente al primo movimento registrato.",
    "Verifica «Conto in uso» e premi «Salva conto». Controlla il saldo nella scheda e usa «Movimenti in Tesoreria» per esaminare le registrazioni."
  ],
  "/azienda/impostazioni/modelli-pagamento": [
    "In «Come si paga» seleziona un modello e controlla l’anteprima. Se l’elenco aziendale è vuoto puoi partire da «Importa modelli standard».",
    "Per uno schema diverso scegli «Nuovo modello» oppure «Crea da questo standard» quando disponibile. Imposta le rate e verifica la suddivisione prima di salvare.",
    "Usa la stella sul modello da proporre alle nuove commesse. Riapri la sezione e verifica quale modello è contrassegnato. Le commesse esistenti conservano le proprie condizioni."
  ],
  "/azienda/impostazioni/categorie-costi": [
    "Cerca la categoria per nome. Se compare un avviso su categorie già usate, scegli «Importa da costi e fornitori» e controlla l’elenco prima di premere «Importa categorie».",
    "Per una voce nuova inserisci un nome distinto e premi «Aggiungi».",
    "Cerca di nuovo il nome e verifica gli utilizzi. Il nome di una categoria già usata nei costi è bloccato."
  ],
  "/azienda/impostazioni/fornitori": [
    "Cerca il fornitore e confronta ragione sociale e partita IVA prima di scegliere «Nuovo fornitore».",
    "Completa l’anagrafica, assegna la categoria e verifica i recapiti del referente. Salva e attendi «Fornitore creato».",
    "Riapri la scheda e controlla «Ordini e pagamenti» e «Accordi di pagamento». Per verificare le modifiche consulta «Cosa è cambiato»."
  ],
  "/azienda/impostazioni/automazioni-finanza": [
    "In «Avvisi sulle scadenze» verifica di poter modificare i costi. Con il permesso in sola lettura puoi soltanto consultare le scelte.",
    "Se vuoi predisporre il riepilogo delle scadenze, attiva «Prepara gli avvisi email» e completa «Email per avvisi».",
    "Premi «Salva impostazioni», attendi «Impostazioni salvate» e controlla il recapito riaprendo la pagina.",
    "L’invio automatico delle email non è ancora attivo. Gli amministratori ricevono già in campanella i promemoria dei pagamenti in uscita."
  ],
  "/azienda/impostazioni/automazioni": [
    "Apri «Come funziona» sull’automazione che ti interessa e controlla se l’interruttore governa più voci insieme.",
    "Se sei amministratore cambia lo stato solo dopo aver verificato le voci coinvolte. Controlla l’indicazione «Acceso» o «Spento».",
    "Consulta «Cosa ha fatto da sola · ultime operazioni». Se compare «Aspetta te», cerca la verifica in «Da fare».",
    "Per valutare i risultati nel tempo consulta «Quanto lavorano da sole · ultimi 30 giorni»."
  ],
  "/azienda/impostazioni/integrazioni": [
    "Attendi il controllo dei collegamenti e individua il servizio segnalato. Se lo stato non è verificabile riprova prima di modificare la connessione.",
    "Per una connessione scaduta usa «Ricollega» e verifica l’account da autorizzare. Per una configurazione incompleta segui «Risolvi».",
    "Torna alla pagina e verifica che l’avviso sia scomparso per quel servizio e che il numero di collegamenti da ripristinare sia aggiornato."
  ],
  "/azienda/impostazioni/dominio-email": [
    "Scegli il dominio da configurare e leggi le righe con tipo, nome, valore ed eventuale priorità.",
    "Nel pannello DNS del dominio riporta i dati di ogni riga. Se il pannello completa automaticamente il nome, evita di ripetere il dominio.",
    "Ripeti la verifica e controlla le righe «Da correggere» o «In attesa». Quando il dominio è pronto selezionalo in «Mittente e aspetto».",
    "Per una prova controlla mittente e destinatario prima di premere «Invia prova». Il messaggio viene spedito davvero."
  ],
  "/azienda/impostazioni/numeri-telefono": [
    "In «Numeri aziendali (SMS e voce)» controlla prima se l’azienda possiede già il numero da usare.",
    "Per cercare un nuovo numero scegli «Acquista un numero», seleziona il Paese e, se serve, il prefisso. Premi «Cerca».",
    "Esamina i numeri disponibili e il costo mensile. Per la sola consultazione fermati prima di «Conferma l’acquisto».",
    "Dopo un acquisto autorizzato controlla che il numero compaia nell’elenco aziendale."
  ],
  "/azienda/impostazioni/tag": [
    "Usa «Cerca tag» per controllare se l’etichetta esiste già. Se compare tra quelle fuori elenco puoi aggiungerla da quella riga.",
    "Per una nuova etichetta scrivi il nome in «Nuovo tag», scegli un colore e premi «Aggiungi».",
    "Attendi «Tag aggiunto» e cerca il nome per controllare il colore. Per un tag già usato puoi modificare solo il colore."
  ],
  "/azienda/impostazioni/campi-personalizzati": [
    "Scegli il tipo di scheda interessato, per esempio «Contatto» o «Appuntamento», e premi «Aggiungi campo».",
    "Inserisci un nome riconoscibile e scegli il formato del dato. Per un elenco compila «Opzioni» e controlla la riga «Opzioni valide».",
    "Se è disponibile «Posizione», usa un intero da zero in su. Premi «Aggiungi» e verifica il campo su una scheda del tipo scelto."
  ],
  "/azienda/impostazioni/catalogo-render": [
    "Seleziona il tipo di prodotto e filtra per categoria per controllare se la foto è già presente.",
    "Scegli «Carica foto» e seleziona le immagini del prodotto. Per ciascuna indica una categoria e un’etichetta descrittiva, per esempio «Mobile sospeso rovere 120 cm».",
    "Premi «Salva nel catalogo» e confronta il numero di foto aggiunte con quelle selezionate. Verifica le immagini filtrando la categoria scelta."
  ],
  "/azienda/impostazioni/da-approvare": [
    "Nella sezione «In attesa» leggi il riepilogo della richiesta e controlla quale operazione verrebbe eseguita.",
    "Approva solo una richiesta riconosciuta e autorizzata. Se la richiesta è errata scegli «Rifiuta» e, se utile, scrivi il motivo prima di confermare.",
    "In «Decise di recente» controlla l’esito. «Approvata, in esecuzione» indica che devi attendere lo stato finale prima di ripetere l’operazione."
  ],
  "/azienda/impostazioni/api": [
    "In «Chiavi» cerca per nome o funzione e filtra per stato. Per ChatGPT e Claude sul sito usa «Integrazioni».",
    "Per un programma che richiede una chiave, scegli «Nuova chiave», assegna solo i permessi necessari e controlla durata e limiti di utilizzo.",
    "Conserva la chiave in un luogo protetto senza mostrarla in video o chat. Verifica le richieste nella scheda «Utilizzo».",
    "Prima di scegliere «Sostituisci» prepara l’aggiornamento del programma collegato. Al termine verifica se la vecchia chiave risulta revocata."
  ],
  "/azienda/impostazioni/webhook": [
    "Apri «Nuovo webhook», inserisci un nome riconoscibile e l’indirizzo HTTPS del servizio autorizzato a ricevere gli avvisi.",
    "Se usi una chiave di firma, generala e trasferiscila in modo sicuro al servizio destinatario. Seleziona solo gli eventi che deve ricevere.",
    "Il comando «Prova» invia subito una richiesta all’indirizzo indicato. Controlla la destinazione prima di usarlo e leggi l’esito.",
    "Premi «Crea webhook» o «Salva modifiche» e verifica nome, eventi e stato nell’elenco."
  ],
  "/azienda/impostazioni/esporta-dati": [
    "Da computer scegli «Per il commercialista» per un Excel contabile, «Per cambiare gestionale» per i CSV oppure «Scelgo io» per personalizzare l’esportazione.",
    "Con «Scelgo io» indica gli elenchi, il periodo e il formato. Per molte righe preferisci i CSV.",
    "Premi «Scarica l’Excel» o «Scarica i CSV (zip)». In «Ultimo archivio» verifica il numero di righe e gli eventuali elenchi non esportati.",
    "Conserva il file in uno spazio protetto. L’archivio può contenere dati personali."
  ]
};
