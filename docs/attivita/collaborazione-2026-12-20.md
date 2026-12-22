# Collaborazione nelle attività · 20 dicembre 2026

Sviluppo locale sul ramo `codex/attivita-2012`. Le prove usano dati sintetici. La migrazione è nel repository e non è stata applicata a database aziendali.

## Percorso operativo

1. Aprire un’attività esistente da Elenco. Su un telefono scegliere **Collaborazione**. Sul desktop si può espandere la finestra. Le modifiche ai campi si confermano con **Salva modifiche**. I comandi di collaborazione salvano subito.
2. In **Messaggi** scrivere @ e scegliere un destinatario tra assegnatario, autori della conversazione e partecipanti. Verificare le caselle di notifica prima di inviare. Le menzioni sono interne. Gli osservatori possono seguire la scheda nella Posta. I permessi sulle attività rimangono quelli dell’azienda.
3. Per un amministratore aziendale, **Delega** sul messaggio o sulla voce della checklist prepara un incarico con origine registrata. Verificare il titolo che verrà condiviso. Scegliere responsabile, scadenza, priorità e vincolo di chiusura. Alla conferma vengono creati attività e collegamento nella stessa transazione. La commessa è ereditata. Se la delega è bloccante viene registrato anche il predecessore della principale nel Gantt. La voce originale della checklist rimane autonoma.
4. In **Incarichi** consultare l’avanzamento o chiedere una risposta o approvazione. Scegliere una persona che può già aprire la scheda. L’approvazione blocca la chiusura finché il destinatario approva o un amministratore ritira la richiesta. Dopo una richiesta di modifiche occorre ritirare e riproporre la verifica. La rimozione dell’arco dal solo Gantt non annulla il vincolo registrato.
5. In **Posta attività** usare Da leggere, Menzioni, Assegnate a me, Da approvare, Da rispondere, In attesa, Delegate, Scadute o Seguite. La lettura è esplicita. Il comando di presa visione di un singolo messaggio è separato.
6. In **File** aprire immagini e note vocali. **Annota** aggiunge punti e una didascalia a una copia JPEG. In **Cantiere** l’amministratore può richiedere una foto, aggiungere una checklist da modello, impostare una ripetizione del gestionale e simulare i costi orari. Il verbale è una bozza TXT. Il controllo foto verifica la presenza di un allegato classificato come immagine. Materiali, documenti e pagamento richiedono conferma umana.
7. Le proposte per Silvio includono identificativi e fino a sei estratti di messaggi visibili, al massimo 240 caratteri ciascuno. Rivedere il testo prima di aprire la bozza. L’app non invia automaticamente la richiesta.

## Risultati locali

- 232 test superati in 20 file. Tra le prove dedicate figurano delega con ripetizione dopo errore, sola lettura, approvazione, paginazione e anteprima Silvio.
- TypeScript mirato su 39 file senza diagnostiche. ESLint sui sorgenti modificati in questa fase senza errori, con 30 avvisi. Build locale con Rolldown riuscita, configurazione Supabase fittizia e avvisi sulle dimensioni dei pacchetti. Non distribuire questo bundle.
- PostgreSQL in memoria con utenti simulati. Verificati vincoli, doppio invio, appartenenza, menzioni dopo rimozione, approvazione, richiesta respinta, dipendenza, foto e ripristino con conservazione dei dati. La pubblicazione è stata verificata nel catalogo locale, senza connessione WebSocket esterna.
- Chromium sul markup della scheda React con dati sintetici a 390 e 1366 px, senza allargamento orizzontale. I controlli delle interazioni sono in Vitest.

```sh
node scripts/attivita/regia.mjs
node scripts/attivita/collaborazione.mjs
TZ=Europe/Rome node_modules/.bin/vitest run --maxWorkers=3 --testTimeout=30000  taskWorkspace.test taskCollaboration.test dashboardAgenda.test dashboardTaskManager.test /piano.test taskServerPage.test platformTaskPage.test taskStatFilters.test taskAssignment.test attivitaUfficioPersona.test attivitaTeamVisibility.test documentiDaConfermare.test unifiedTasksLocal.test automazioniOperative.test ufficioLingua.test attivitaAllegati.test taskDependencySearch.test taskDialogSalvataggioConferma.test taskLink.test
```

## Verifiche prima di distribuire

Applicare prima in ambiente di prova le migrazioni del branch in ordine, inclusa `20291224120000_attivita_collaborazione.sql`. Verificare che la funzione preesistente `task_replies_guard` coincida con la versione attesa del 13 dicembre e che il database abbia le policy previste sulle attività, gli allegati e i commenti. Controllare la pubblicazione Realtime e la consegna tra due browser. Verificare gli accessi incrociati di due aziende, anche dopo revoca, la visibilità delle commesse, la concorrenza sulla chiusura e l’apertura da notifica. Provare microfono, foto, tastiera e rete intermittente su un telefono. Verificare una ricorrenza completa e le regole dei crediti Silvio con account di prova. Misurare i tempi della Posta su volumi reali anonimizzati.

Per tornare indietro, verificare prima le richieste e i vincoli attivi con l’interfaccia nuova. Evitare scritture durante il cambio versione. Dopo il ritorno al client precedente eseguire `scripts/attivita/ripristino_collaborazione.sql` in transazione come proprietario. Se ci sono vincoli aperti lo script si ferma. In tal caso mantenere disponibile il client nuovo per gestirli. Il registro è trasferito in `archivio_attivita`. Incarichi e dipendenze rimangono nel gestionale. Prima di riapplicare la migrazione pianificare il recupero del registro archiviato. Per la Regia seguire anche il documento di verifica precedente.

## Limiti della versione

Elenco, Regia e Progetti condividono il pannello di collaborazione e mantengono editor differenti. Le preferenze di colonna dell’Elenco durano per la sessione del componente. Mancano ancora la gerarchia espandibile direttamente in lista, le menzioni di interi reparti, le conversazioni esterne separate, la persistenza delle bozze dopo ricarica e la traduzione integrale dei nuovi testi. I modelli generano voci di checklist. La creazione automatica di intere commesse, la convalida contabile, la trascrizione dei vocali e l’esecuzione di azioni da Silvio restano fuori da questa versione.
