# Attività · Collaudo del 13 dicembre 2026

## Verifica successiva agli interventi

[Squadra](http://127.0.0.1:8203/azienda/attivita?vista=squadra) · [Gantt](http://127.0.0.1:8203/azienda/attivita?vista=gantt) · [Registro per persona](http://127.0.0.1:8203/azienda/attivita?tab=registro&riepilogo=persone&periodo=7). Ambiente locale Demo Azienda 2 con dati sintetici in memoria. Riavvio dalla radice del worktree con `REGISTRO_PORT=8203 node dev/registro-giorno/start.mjs` a porta libera.

| Prova | Risultato |
|---|---|
| Paolo, Gantt → modifica → riapertura | Su “Aggiornare elenco dei fornitori” le ore effettive passano da 1 a 2. Inizio 11 dicembre, scadenza 13 dicembre e preventivo PRE-103 restano invariati. |
| Paolo, Squadra | Residuo di Giulia da 10 a 9 ore sulle scadenze dei prossimi 7 giorni incluso oggi. Disponibilità simulata 8 ore, 3 schede senza stima. Il residuo somma solo le stime disponibili al netto del consuntivo di ciascuna attività, con minimo zero. |
| Paolo, Registro | Prima della modifica 32 operazioni. Dal 7 al 13 dicembre avviati e rilevati i download Excel di Luca e PDF di Paolo. |
| Giulia, responsabile delegata | Registro con 32 operazioni e report per persona. La delega non assegna il permesso Squadra. |
| Luca, collaboratore | Cinque attività personali, timbratura, Progetti. Registro e Gantt di squadra assenti dalla navigazione. |
| Test locali | 306 prove applicative su 26 suite, 6 prove PGlite e verifica TypeScript sui file modificati superate. Inclusi conflitto di versione, stati personalizzati, menzione, riapertura, delega e invio unico settimanale simulato. |

Il registro conserva i riferimenti dei nuovi eventi di collaborazione senza copiare messaggi o allegati. I passaggi di stato, assegnatario e progetto interno sono consultabili dalla conversazione o dalla Regia. Lo storico parte dall’installazione della migrazione e viene eliminato insieme alla relativa attività. Gli allegati e le dipendenze completi restano in Regia. Il riepilogo del lunedì considera la settimana precedente da lunedì a domenica nel fuso di Roma. L’opzione è disattivata per impostazione iniziale.

### Prima della distribuzione

- Provare la migrazione 20291213180000 su staging con due aziende, permessi reali, documenti archiviati, file e revoca delle deleghe. Verificare anche la consegna pianificata. Nessun invio esterno eseguito.
- Provare tutti i percorsi di ritorno dai documenti. Il rapportino rimanda alla commessa quando disponibile. Il menu mostra al massimo 50 schede. La demo simula solo una parte dei moduli.
- Ripetere le prove su telefono e con due sessioni simultanee, incluse le modifiche massive. Il test aggiuntivo su PostgreSQL esterno alla demo richiede la porta 6547. Il server era assente e l’avvio isolato ha incontrato il limite di memoria condivisa del sistema. Il test di scrittura concorrente su PGlite usa la stessa funzione writeTask.
- La disponibilità è temporanea. Silvio prepara una bozza su dati aggregati. Le menzioni sono limitate all’assegnatario. Le nuove etichette italiane vanno completate nelle altre lingue. Non è stato eseguito il collaudo di produzione.

## Rilievi iniziali prima delle modifiche

**Decisione consigliata** — proseguire con la demo. Prima del rilascio risolvere date, conteggi, conferma delle modifiche e collegamento ai progetti.

Versione locale `b0a11522a`. [Squadra](http://127.0.0.1:8202/azienda/attivita?vista=squadra) · [Progetti](http://127.0.0.1:8202/azienda/attivita?vista=progetti) · [Registro](http://127.0.0.1:8202/azienda/attivita?tab=registro). Dati sintetici in memoria. I nomi delle schede create durante la simulazione si perdono al riavvio.

## 1. Problemi che incidono sul lavoro quotidiano

| Priorità | Prova ed esito | Criterio di accettazione |
|---|---|---|
| Alta | **Calendario di Regia**. Nel browser, selezionando il 14 dicembre il modulo propone 13/12/2026. La conversione della mezzanotte italiana in UTC anticipa anche 13 dicembre, 9 luglio e 29 marzo nelle prove isolate. | Usare la data civile selezionata. Dopo salvataggio e riapertura, il lavoro deve apparire sul giorno scelto, compresi i cambi d’ora. |
| Alta | **Modifica da Progetti**. “Aggiornare elenco dei fornitori” mostra 13 dic in tabella e una scadenza vuota nel modulo. La demo serializza una data con orario. Non ho salvato sopra la scheda. | Provare sia la data semplice sia il timestamp, modificare soltanto la nota e verificare la scadenza. Da riprovare con Supabase reale. |
| Alta | **Due bacheche**. La Pipeline personale controlla assegnatario, versione e conferma della scrittura. Il Kanban in Regia rende trascinabile anche “Preparare offerta integrativa”, in attesa. Nel codice aggiorna per solo ID e considera sufficiente l’assenza di errore. | Usare la stessa procedura con verifica di azienda, ruolo, dipendenza e versione. Se nessuna riga cambia, ricaricare e spiegare il conflitto. Non è stato dimostrato un aggiramento dei permessi. |
| Alta | **Modifiche simultanee**. Nel database locale isolato, su una scheda appena aggiornata la vecchia versione ha modificato zero righe. Una scrittura per solo ID ne ha modificata una. | Due utenti aprono la stessa scheda, uno cambia assegnatario. L’altro deve ricevere un avviso prima di sovrascrivere. Ripetere per cambio stato, rinvio e operazioni multiple. |
| Media | **Progetto assente nel dettaglio**. Registro → “Prenotare aula per il corso” apre la scheda corretta. In Regia “Nessuna correlazione” anche se la scheda è in “Formazione sicurezza”. | Mostrare il nome progetto in Regia, Elenco e Agenda, con ritorno alla vista filtrata. Gestire esplicitamente il passaggio da progetto interno a commessa. |
| Media | **Assegnazione**. Con filtri Organizzazione interna e Giulia, il + conserva il progetto ma propone Paolo, utente attivo. Il nuovo incarico può sparire dal filtro appena salvato. | Proporre la persona filtrata quando consentito oppure evidenziare il destinatario prima del salvataggio. |
| Media | **Avanzamento**. Il totale del progetto passa da 0/2 a 0/1 filtrando Giulia. I filtri restano passando da Progetti a Pipeline e tornando da Squadra. | Distinguere “1 visibile su 2” dal progresso complessivo autorizzato. |
| Media | **Schermo stretto**. Con larghezza richiesta 375, la pagina riportava 521 pixel CSS effettivi. La tabella Squadra richiedeva 896 pixel in 495 disponibili, Registro 809 e Per persona 793. | Mantenere visibile il nome durante lo scorrimento. Su telefono mostrare prima persona, scadenze e blocchi. Distinguere la striscia personale “0 oggi” dai conteggi di squadra. Ripetere su un telefono fisico. |

Riferimenti nel codice — [calendario di Regia](../../src/pages/azienda/UnifiedTasks.tsx), [modulo personale](../../src/pages/azienda/AttivitaStaff.tsx), [Kanban](../../src/components/attivita/TaskKanbanBoard.tsx), [Pipeline](../../src/components/attivita/VisteLavoro.tsx), [dettaglio completo](../../src/components/attivita/TaskDetailPanel.tsx).

## 2. Simulazione dei conteggi

Ho eseguito le funzioni reali [lavoroSquadra](../../src/lib/attivita/squadra.ts), [dashboardTaskStats](../../src/lib/attivita/dashboardTasks.ts) e [officeCounts](../../src/lib/orders/officeWorkspace.ts) sulle stesse schede. Data di riferimento 13 dicembre, scadenza 12 dicembre, eventuale chiusura 13 dicembre. Ogni cella indica **ritardi / chiuse**.

| Stato | Squadra | Elenco | Ufficio |
|---|---:|---:|---:|
| In corso | 1 / 0 | 1 / 0 | 1 / 0 |
| In attesa | 1 / 0 | 0 / 0 | 0 / 0 |
| Completata standard | 0 / 1 | 0 / 1 | 0 / 1 |
| Consegnata, stato di tipo Chiusura | 0 / 1 | 0 / 1 | 1 / 0 |

Applicare una sola regola a Squadra, Ufficio, badge, Elenco e report. Separare le attività in attesa oltre scadenza da quelle su cui la persona può agire.

Squadra considera le chiusure di oggi sulle attività ancora chiuse e attribuisce il lavoro all’assegnatario attuale. Il registro attribuisce la modifica all’autore. Se Paolo chiude un incarico di Luca, i due numeri rispondono a domande diverse. Per ricostruire risultati storici servono autore della chiusura, assegnatario al momento della chiusura e successive riaperture.

## 3. Copertura del registro e collegamenti

- Nella simulazione isolata due progetti creati hanno generato zero eventi di creazione nel registro. Spostando la scheda da A a B è comparsa una modifica con elenco campi vuoto. Il cambio di stato immediatamente successivo è confluito nella stessa voce con moltiplicatore 2 e solo il campo Stato.
- La [funzione del registro](../../supabase/migrations/20291213120000_attivita_registro_giorno.sql) comprende cinque aree. Progetti interni, checklist, commenti e allegati non sono fonti dirette. Per questi eventi registrare tipo, autore, orario e riferimento autorizzato, evitando testo privato e contenuti dei file.
- Nel registro solo attività e commesse ricevono un ID navigabile, se consentito e presente. Preventivi, ticket, ordini di acquisto, DDT, fatture e rapportini possono comparire come testo. Estendere i link solo dopo verifica del permesso sul documento e della sua disponibilità. Un delegato al registro non acquisisce accesso ai moduli.
- Il [selettore delle correlazioni](../../src/components/attivita/TaskCorrelationPicker.tsx) propone commessa, contatto, opportunità, magazzino e costo. I ticket già collegati compaiono nel dettaglio. Aggiungere prima progetto interno, ticket, preventivo, ordine d’acquisto, DDT e fattura. Ogni scheda origine dovrebbe mostrare anche le attività aperte collegate.
- Nel registro le modifiche ravvicinate possono essere raggruppate entro due minuti. I totali rappresentano righe. Se serve la sequenza precisa, preservare le singole transizioni prima del raggruppamento. Verificare anche la mezzanotte e la riapertura.
- Oggi la delega prevede un destinatario per azienda e un riepilogo interno della giornata precedente. L’email esistente per le proprie scadenze ha uno scopo diverso. Per il titolare proporrei riepilogo settimanale con avanzamenti, ostacoli e prossime scadenze, più report Excel/PDF per intervallo.

## 4. Prove riuscite e limiti

| Prova | Risultato |
|---|---|
| Browser, filtri combinati | Progetto e assegnatario mantenuti tra Progetti e Pipeline. La scheda corretta è raggiungibile da Registro. |
| Database locale, giorno del ritorno all’ora solare | 1.201 record sintetici con lo stesso orario, 31 pagine, 1.201 ID distinti. Prova di paginazione, non di latenza di rete o dimensione massima PDF. |
| Test applicativi | 299 superati su 305, 25 suite interamente verdi su 26. Inclusi assegnazione, filtri, report, dipendenze, timbratura, collegamenti e carico. |
| Test database | 3 su 3 superati. Delega, revoca, consegna unica, visibilità dei progetti e separazione per azienda nella simulazione. |

**Sei verifiche da ripristinare.** [flussiUfficioAudit.test.ts](../../src/test/logic/flussiUfficioAudit.test.ts) estrae frammenti di sorgente. Due prove PDF clienti e una nota spese falliscono per la funzione di traduzione assente, una sul rapportino per useConfirm, una sulle automazioni per checkOperationsExecution. Il test di selezione massiva cerca ancora toggleSelectAll, ora sostituito da selectPage. I file relativi a questi sei casi risultano invariati rispetto al punto di partenza 67acf707d. Ripetere le prove su componenti o funzioni effettive prima di giudicare i comportamenti.

**Prima del rilascio** — verificare su staging due aziende con ruoli distinti, compreso un responsabile con permesso squadra senza delega registro e il caso inverso. Provare salvataggi simultanei, perdita di rete, revoca a scheda aperta, accesso ai file, notifiche reali e job pianificato. La demo locale simula identità e alcuni servizi. Nessuna email reale, distribuzione o modifica a dati di produzione.

## 5. Ordine di intervento consigliato

1. Uniformare date, stati, scritture e aggiornamento delle viste. Ripristinare le sei prove e aggiungere i quattro casi di conteggio della tabella.
2. Rendere navigabili i progetti da ogni vista, poi collegare i documenti nei due sensi. Completare il registro delle transizioni.
3. Separare i risultati storici dal carico attuale. Aggiungere filtro per periodo, riepilogo dei blocchi e dettagli per commessa.
4. Adattare le tabelle al telefono. Unificare le funzionalità già presenti in Regia, incluse dipendenze, etichette, allegati e viste salvate, prima di estendere menzioni e pianificazione.
