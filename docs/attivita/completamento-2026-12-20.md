# Attività · completamento e collaudo locale

Ramo `codex/attivita-2012`. Questa nota aggiorna i limiti e le istruzioni di ripristino di [Collaborazione](collaborazione-2026-12-20.md). Per le prove sulla selezione multipla, i conteggi e la pianificazione vedere la [verifica iniziale](verifica-2026-12-20.md).

## Uso della scheda

1. In Elenco aprire la freccia accanto all’attività per vedere gli incarichi accessibili. Ogni livello carica i dati su richiesta. La selezione multipla rimane indipendente dai figli. Le preferenze di colonna restano nel browser per utente e azienda.
2. Aprire il titolo. Sul computer usare **Espandi** per affiancare dettagli e collaborazione. Sul telefono passare da **Dettagli** a **Collaborazione**.
3. In **Messaggi** scrivere un commento, scegliere le persone o l’ufficio attivo collegato. Il comando **Delega** copia il messaggio in una proposta modificabile. Prima della conferma verificare titolo, destinatario, data e vincolo di chiusura. La bozza del commento si recupera nella stessa scheda del browser entro 24 ore se lo spazio di sessione è disponibile. I destinatari vanno scelti di nuovo.
4. In **Esterni** selezionare il cliente della commessa o un fornitore degli ordini collegati. I permessi determinano i contatti visibili. Si apre la conversazione aziendale esistente. Nessun inoltro automatico dei commenti interni.
5. In **Cantiere** scegliere un modello e aggiungere le voci di checklist oppure creare incarichi in gruppo. Scegliere una persona e la prima scadenza. Le date successive avanzano di un giorno di calendario, festivi inclusi. Controllare l’anteprima e confermare.
6. L’amministratore può attivare un controllo sulla fonte collegata. Per la fattura si verifica il saldo, per l’ordine le quantità ricevute, per il DDT lo stato di conferma e le righe aperte. La chiusura viene rifiutata se il controllo attivo fallisce. La conferma manuale è distinta. Nessuna registrazione di pagamenti, movimentazione o modifica del documento.
7. Per i vocali si può scegliere la trascrizione prima della registrazione o richiederla sul singolo audio. L’uso di Silvio può consumare crediti. Rivedere il testo prima di delegare.

## Esiti

- Vitest con fuso Europe/Rome. 241 test in 21 file e altri 99 in 17 file, tutti superati.
- PostgreSQL 17 temporaneo con quattro accessi, dati sintetici e schema ridotto. Verificati notifiche senza doppioni, isolamento aziendale, rifiuto dei ruoli senza permesso, vincoli sulle tre fonti, concorrenza fra delega e chiusura su due connessioni e ripristino. La funzione di stato DDT è simulata. Verificato un inserimento nella pubblicazione Realtime con decodifica logica. Il test React simula separatamente la consegna e controlla la rimozione del canale.
- Prove SQL in memoria su Regia e collaborazione, inclusi 1001 record, approvazioni, deleghe e ripristino.
- Verifica TypeScript mirata su 47 file, dizionari esclusi, zero errori. ESLint sui sorgenti modificati in questa fase fuori dai dizionari, zero errori e 30 avvisi su tipi any. Dizionari aggiornati in inglese, tedesco, spagnolo, francese, romeno, albanese e arabo. Le due varianti arabe condividono le nuove frasi.
- Build locale Rolldown riuscita con avvisi sulle dimensioni dei pacchetti. Endpoint e chiave di test, bundle da non pubblicare. Chromium a 390 e 1366 px sul markup React generato con dati sintetici, senza scorrimento orizzontale.

## Riproduzione

PostgreSQL 17 richiede i binari locali e il permesso di creare memoria condivisa. Impostare PG_BIN se i binari sono fuori dal percorso Homebrew previsto.

```sh
python3 scripts/attivita/prova_utenti.py
node scripts/attivita/collaborazione.mjs
node scripts/attivita/regia.mjs
TZ=Europe/Rome node_modules/.bin/vitest run --maxWorkers=3 --testTimeout=30000  taskOperations.test taskWorkspace.test taskCollaboration.test dashboardAgenda.test dashboardTaskManager.test /piano.test taskServerPage.test platformTaskPage.test taskStatFilters.test taskAssignment.test attivitaUfficioPersona.test attivitaTeamVisibility.test documentiDaConfermare.test unifiedTasksLocal.test automazioniOperative.test ufficioLingua.test attivitaAllegati.test taskDependencySearch.test taskDialogSalvataggioConferma.test taskLink.test
TZ=Europe/Rome node_modules/.bin/vitest run --maxWorkers=2 --testTimeout=30000 acceptanceTaskActions.test adminAttivitaNavigation.test adminTaskCompanyLinks.test attivitaAnteprima.test attivitaMediaPreview.test collegamentoAttivitaErrore.test linkedTasksLoading.test orderTaskSummaryRefresh.test pianificazioneCommessa.test giornataAttivita.test durataGantt.test spostaGantt.test contractOfficeTasks.test dashboardAgendaQueries.test taskActivityPayload.test taskRiepilogoEmail.test bozzaPianificazioneCommessa.test
VITE_SUPABASE_URL=http://127.0.0.1:54321 VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_local_test_only EIC_BUILD_RUNTIME=rolldown npm run build:fast
```

## Prima del rilascio

Applicare solo in ambiente di prova le migrazioni del ramo in ordine, con 20291224130000 dopo 20291224120000. Collaudare con due browser autenticati la consegna WebSocket e la revoca dei permessi, con documenti di prova la riapertura di una consegna e con telefono fisico la registrazione. Provare gli invii esterni solo con destinatari di test e Silvio con crediti autorizzati. Verificare testi e impaginazione nelle diverse lingue. Non è stata applicata alcuna migrazione remota.

## Ripristino

Sospendere le scritture e verificare i controlli attivi con il nuovo client. Lo script si interrompe se ne trova di abilitati. Disattivarli solo dopo la verifica delle attività interessate. Riportare il client alla versione precedente ed eseguire come proprietario prima `scripts/attivita/ripristino_riscontri.sql`, che archivia controlli e menzioni e conserva la colonna storica. Solo se si ritira anche la collaborazione seguire poi `scripts/attivita/ripristino_collaborazione.sql`. Prima di riapplicare le migrazioni pianificare il recupero dei dati archiviati.

## Aggiornamento grafico delle assegnazioni

- **Assegna a** e **Destinatario** mostrano la scelta attuale. Fino a cinque opzioni si usa il menu breve. Oltre questa soglia cercare per nome anche senza accenti. Freccia giù apre il menu e Invio sceglie la persona. Per salvare usare il comando del modulo. Nel pannello di dettaglio con modifica immediata la scelta aggiorna direttamente il responsabile, come prima.
- In **Messaggi** aprire **Notifica** o scrivere @. I destinatari scelti restano visibili sopra il testo. La × rimuove una notifica lasciando invariato il testo. Il menu con i tre puntini contiene le azioni secondarie.
- **Delega** mostra temporaneamente il modulo al posto della conversazione. Annullando si ritrova la bozza. Confermare la delega e salvare i dettagli dell’attività sono due azioni separate.
- Per ripetere i test usare i due comandi Vitest sopra con l’aggiunta di `ufficioCreazioneProtetta.test`. Nell’esecuzione congiunta sono passati 348 test in 39 file. TypeScript mirato su 50 file senza diagnostiche. Verificate le anteprime React con conversazione e delega a 390 e 1366 px, su dati di esempio. Nessuna migrazione aggiuntiva per questa revisione grafica.

## Navigazione di Collaborazione

Le sei sezioni principali sono Messaggi, Incarichi, Allegati, Checklist, Persone e Cronologia. Cantiere ed Esterni restano direttamente accessibili nella riga sotto. I numeri indicano messaggi caricati, deleghe registrate e partecipanti espliciti. Oltre 99 si vede 99+. Il progresso delle deleghe è in Incarichi e appare solo se sono disponibili gli stati di tutti i figli.

Verifica locale su dati sintetici a 390 e 1366 px. La griglia si adatta alla larghezza del pannello. Verificata la conservazione del testo del messaggio al cambio di sezione. Vitest ha superato 349 test in 39 file. TypeScript mirato su 52 file senza errori. ESLint sui sorgenti di questa revisione senza errori e con tre avvisi preesistenti su any. La modifica riguarda il client e si può annullare ripristinando il commit precedente senza intervenire sul database.

## Pannello compatto e messaggi

Il menu usa una riga di sei voci quando il pannello offre almeno 460 px interni e due righe nei pannelli stretti. In Messaggi, il comando con la busta segna la conversazione come letta. La doppia spunta sotto un commento conferma la presa visione di quel singolo messaggio. Rispondi porta il cursore nella bozza senza cancellare il testo. Notifica e Invio si trovano nella stessa area di scrittura.

Prova locale con dati sintetici. Verificato il markup React in Chromium a 11 larghezze da 320 a 1440 px, senza scorrimento orizzontale del pannello o delle sei voci. Vitest ha superato 352 test in 39 file inclusi risposta, lettura e presa visione. Controllo TypeScript mirato su 52 file senza errori. ESLint sui file modificati ha riportato 20 avvisi su any e nessun errore. Nessuna modifica al database.

## Uso delle sei sezioni dopo la revisione interna

- **Incarichi** ordina le deleghe aperte dando precedenza a quelle in ritardo, poi al vincolo di chiusura e alla scadenza. Quelle concluse restano in fondo. Il calcolo dei giorni segue Europe/Rome. Filtrare le deleghe o cercare per titolo e persona. La percentuale si riferisce all’intera attività e appare solo se tutte le schede collegate sono disponibili. Un errore di rete permette di riprovare. Le schede inaccessibili non forniscono titoli o dettagli nell’elenco.
- **Persone** comprende il responsabile e i partecipanti espliciti, una volta per persona. Dalla riga si possono aprire gli incarichi ancora da concludere o precompilare una delega. Per l’amministratore il menu contiene richieste, cambio ruolo e rimozione con conferma. La rimozione di un ruolo di collaborazione lascia invariata l’assegnazione della scheda. Scegliere Collaboratore o Osservatore non concede diritti di accesso.
- **Messaggi** cerca testo o autore. **Allegati** combina ricerca per nome e filtro per tipo. **Checklist** distingue voci da fare, proprie ancora aperte e concluse. **Cronologia** cerca negli eventi della collaborazione per persona, azione e contenuto. Le modifiche di stato e progetto rimangono in una sezione dedicata. Per contenere l’ingombro, la ricerca compare da tre elementi, da quattro nel caso delle persone.
- Le attività concluse non propongono nuove deleghe o richieste di approvazione. Le attività bloccate rimangono distinte dalle concluse.

### Simulazioni della revisione interna

Usati esclusivamente dati sintetici. In Chromium sono state controllate le larghezze dei sei pannelli estratti dal rendering React a 320, 360, 375, 390, 414, 430, 768, 1024, 1180, 1366 e 1440 px. Nessun pannello eccedeva la propria larghezza. Le anteprime mostrano i pannelli per intero. Nell’app lo scorrimento verticale rimane disponibile.

In memoria sono passati Regia fino a 1001 record, ripristino, deleghe, dipendenze, approvazioni e quattro identità simulate su due aziende. Verificati anche la visibilità della presa visione e il carattere privato della lettura della conversazione. La simulazione è sequenziale. Due tentativi di avviare PostgreSQL 17 per il test concorrente non hanno superato initdb per esaurimento degli identificativi di memoria condivisa del Mac. La precedente verifica su connessioni distinte è storica. Ripetere la prova concorrente prima del rilascio, insieme al collaudo con browser autenticati. Nessuna modifica alle migrazioni o ai dati remoti.

Vitest ha superato 505 test in 50 file. Verificati anche 101 incarichi in tre pagine, recupero dopo errore, assenza di percentuali parziali e passaggio da Persone agli incarichi aperti. TypeScript mirato su 57 file senza diagnostiche. ESLint sui sorgenti modificati ha riportato 30 avvisi su any e nessun errore. Build locale con Rolldown riuscita con avvisi sulle dimensioni dei pacchetti e configurazione fittizia. Per riprodurre le prove della suite estesa dalla radice del progetto si può eseguire il comando seguente.

```sh
TZ=Europe/Rome node_modules/.bin/vitest run --maxWorkers=3 --testTimeout=30000  taskWorkspaceDates.test taskOperations.test taskWorkspace.test taskCollaboration.test dashboardAgenda.test dashboardTaskManager.test /piano.test taskServerPage.test platformTaskPage.test taskStatFilters.test taskAssignment.test attivitaUfficioPersona.test attivitaTeamVisibility.test documentiDaConfermare.test unifiedTasksLocal.test automazioniOperative.test ufficioLingua.test attivitaAllegati.test taskDependencySearch.test taskDialogSalvataggioConferma.test taskLink.test  ufficioCreazioneProtetta.test acceptanceTaskActions.test adminAttivitaNavigation.test adminTaskCompanyLinks.test attivitaAnteprima.test attivitaMediaPreview.test collegamentoAttivitaErrore.test linkedTasksLoading.test orderTaskSummaryRefresh.test pianificazioneCommessa.test giornataAttivita.test durataGantt.test spostaGantt.test contractOfficeTasks.test dashboardAgendaQueries.test taskActivityPayload.test taskRiepilogoEmail.test bozzaPianificazioneCommessa.test  attivitaAiWhatsApp.test anteprimaAppuntamentiAttivita.test ditteAttivitaPercorso.test registroAttivitaPagina.test registroAttivitaInItaliano.test logAttivitaUtente.test hrRuoloTaskKpi.test fasiUfficio.test campoCrewAgenda.test
```
