# Collaudo MCP del 15 dicembre 2026

## Cosa è stato verificato

Il catalogo locale registra 182 nomi distinti. Di questi, 24 hanno ambito `platform:*`. I 158 rimanenti includono azioni condivise, riservate agli amministratori e `lista_aziende`, che richiede il contesto piattaforma. Non sono 158 permessi concessi a ogni dipendente. Il CSV Strumenti elenca le definizioni statiche. Un campo di regola personale nullo non concede accesso. Contano anche consenso, ambito, modalità, piano, visibilità degli importi, assegnazioni, eventuale pilota e controlli sui dati.

- Nel client interrogare `guida_piattaforma` con `cerca` per vedere ruolo, azienda, modalità, strumenti visibili e fino a 20 risultati dettagliati. Ripetere dopo il cambio di permessi.
- La suite mirata ha superato 414 prove in 30 file. Le ulteriori 27 prove locali sui documenti originali includono le copie personalizzate FV e serramenti, con archiviazione e firma simulate. Due asserzioni editoriali cercavano nel modello Finestre un titolo dei sanitari. Ora verificano il riferimento alla scheda tecnica del produttore del campione.
- PGlite ha provato il salvataggio dei 602 interventi con schema parziale e identità simulate. La prova della generazione è separata dal salvataggio. Le 595 copie dei nove moduli React PDF contengono la fornitura di prova e 244,00 euro. Per gli altri sette modelli il servizio Chromium locale ha convertito gli HTML FV del test nativo. Verifica visiva a campione su bagno, finestre e nuovo impianto FV. Il CSV Collaudo-602 riporta le impronte SHA-256. I preventivi classici dipendono dai modelli di ogni impresa e sono esclusi dal conteggio.
- Deno ha controllato le due funzioni e generato un campione per ciascuno dei nove motori React PDF. Le risposte MCP per risorsa incorporata e collegamento sono state provate con Storage simulato, compresi rifiuto della simulazione economica, isolamento, revisione modificata e importi nascosti.
- Claude web ha chiesto la riconnessione di EIC ADMIN. La chat temporanea di ChatGPT non ha esposto i due strumenti richiesti. Nessuna prova del download via connettore reale è conclusa. Anche il caricamento manuale del campione è rimasto senza esito verificabile.

## Prima del rilascio

1. Integrare gli aggiornamenti di main e rigenerare il bundle con `node scripts/bgn-render/build.mjs --mcp` se cambiano i generatori o i modelli. Ripetere `node scripts/test-mcp-personale.mjs`, `TUTTI=1 node scripts/test-mcp-pdf.mjs /tmp/eic-mcp-pdf` e la suite descritta in services/preventivi-pdf/README.md. Il test locale delle immagini legge public. In staging controllare APP_URL, autorizzazioni Storage e disponibilità di foto, loghi, condizioni e schede reali.
2. Applicare le migrazioni del piano personale e poi 20291215183000_mcp_pdf_chat. Verificare che il bucket sia privato e inaccessibile senza autorizzazione. Pubblicare prima fv-genera-pdf con la verifica della copia commerciale, poi platform-mcp con renderModelli.mjs. Verificare PREVENTIVI_PDF_RENDER_URL e PREVENTIVI_PDF_TOKEN e le origini abilitate. Misurare tempi, memoria e limiti di risposta sul runtime ospitato.
3. Collegare un'impresa dimostrativa con due utenti e due client. Tenere separata la connessione super admin. Provare lettura, modifica, pagina nascosta, revoca immediata, ripetizione della richiesta e aziende diverse. Confrontare il PDF con la revisione del gestionale, provare link scaduto, documento grande, foto private, IVA, condizioni legali e prezzo reale. Controllare se il client visualizza il file o solo il collegamento.
4. Per gli interventi usare `pdf_preventivo_chat` con chiave e progetto_id. Per il classico usare `pdf_preventivo`. Il collegamento firmato dura 15 minuti per gli interventi e un'ora per il classico. Chi possiede il link può usarlo fino alla scadenza. Con `incorpora=true` il server allega anche una risorsa MCP binaria fino a 2 MiB se disponibile. Negli altri casi offre il link. Il file scaricato resta nel client. Nessun invio al cliente. Per i moduli specializzati sono esclusi progetti senza modello congelato valido, documenti riconosciuti come firmati o accettati e file oltre 20 MiB. Le copie tecniche più vecchie di un giorno vengono ripulite alla successiva generazione con EdgeRuntime e storage_oggetti_scaduti, fino a 500 per volta. Verificare la pulizia e programmare un controllo indipendente in caso di inattività.

## Copertura residua rispetto al piano

| Area | Funzioni presenti nel codice | Prova o sviluppo ancora necessario |
|---|---|---|
| Collegamenti personali | Consenso e revoca personali, controllo pagina e importi, guida filtrata | Collaudare più utenti reali e i ruoli con sole assegnazioni. Alcune operazioni restano bloccate quando manca un filtro per assegnatario |
| Super admin | Aziende, piani, indicatori, assistenza, funzioni di posta condivise | Controllare casella, allegati, destinatari e accessi temporanei alle imprese. Completare il confronto pagina per pagina delle impostazioni |
| Preventivi e prodotti | Catalogo, prodotti, bozze, copie PDF, percorsi classico e FV | Verificare dati reali, versioni, loghi, preventivi preesistenti senza modello, recupero dell'originale firmato e varianti. Le personalizzazioni locali vanno sincronizzate |
| Opportunità, agenda e CRM | Contatti, fasi, attività, sopralluoghi | Provare lead da email fino alla commessa senza duplicati e con ruoli distinti |
| Computi e planimetrie | 133 modelli di lavorazioni, lettura, importazione e disegno | Rendere modificabile e versionato il computo completo. Verificare scala, misure e tracciabilità delle varianti |
| Ordini, magazzino e DDT | Lettura righe, verifica residui e preavviso | Chiudere ricezioni parziali, resi, lotti e riconciliazione con fattura e costi |
| Commesse, rapportini e personale | Ricerca, fasi, registrazione, approvazione e lettura dei rapportini per commessa | Provare rettifiche, allegati, doppia approvazione e costi. La lettura non comprende GPS, firme o paghe |
| Posta, WhatsApp, social | Lettura, risposte, stato, bozze, revisione e pianificazione social | Verificare allegati, canale e destinatari, esito esterno e annullamenti. Nessun invio reale nel collaudo |
| Gare | Archivio, fascicolo e avvio pratica nel pilota | Verificare requisiti e scadenze con fonti, responsabilità e gestione documenti |
| Amministrazione, documenti, mezzi | Fatture, incassi, scadenze e strumenti di consultazione | Provare scarti, anomalie, rinnovi e accesso ai documenti per singolo cantiere |
| Attività su più passaggi | Ricevute, stato proposta, controlli al nuovo tentativo | Manca una gestione unitaria del lavoro persistente, con ripresa dopo errori, cronologia e approvazioni per passaggio |
