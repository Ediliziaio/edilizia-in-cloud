# Registro operativo · Prova locale del 13 dicembre 2026

## Progetti interni e squadra

[Apri Squadra](http://127.0.0.1:8202/azienda/attivita?vista=squadra) o [Progetti](http://127.0.0.1:8202/azienda/attivita?vista=progetti). Per una nuova demo avviare `REGISTRO_PORT=8202 node dev/registro-giorno/start.mjs` su porta libera. Le prove personalizzate spariscono al riavvio.

- Paolo può creare un progetto interno da **Nuovo progetto** e usare il pulsante + accanto al nome per assegnare il primo lavoro. Dal modulo di modifica si può spostare un’attività senza commessa fra progetti. La commessa e il progetto interno si escludono a vicenda. La partecipazione deriva dalle attività visibili. Il progetto non concede accesso alle altre schede.
- In **Organizzazione interna** aprire i commenti su **Aggiornare elenco dei fornitori** e aggiungere un elemento alla checklist. Cambiare profilo e verificare come Giulia che la voce sia visibile. Luca ha un altro incarico nello stesso progetto.
- In **Squadra** selezionare **Scadute** e aprire la riga di Giulia. I totali della persona restano visibili e il dettaglio mostra solo i lavori filtrati. Le scadenze e gli stati si sovrappongono. Le completate di oggi sono quelle attualmente chiuse con data di chiusura odierna in Italia. Il registro conta le operazioni per autore ed è disponibile solo con il relativo permesso.
- La visibilità di Squadra richiede il permesso sulle attività del team. Giulia ha la sola delega al registro nella simulazione. La checklist usa un archivio simulato in memoria nella demo e la tabella esistente nell’applicazione. I progetti usano la migrazione locale `20291213150000_progetti_interni.sql`. Prima del rilascio verificare policy e trigger con lo schema completo in staging.

## Progetti, Ufficio e pipeline

Avviare con `REGISTRO_PORT=8201 node dev/registro-giorno/start.mjs` dopo la preparazione descritta sotto. Il server usa dati sintetici in memoria. Scegliere Paolo dal selettore in basso.

1. In [Pipeline](http://127.0.0.1:8201/azienda/attivita?vista=pipeline) trascinare **Consegna dei serramenti** su **In corso**. Il menu di stato consente la stessa operazione da tastiera. Il trascinamento cambia stato e conserva la commessa. Le dipendenze bloccate restano protette.
2. In [Progetti](http://127.0.0.1:8201/azienda/attivita?vista=progetti) aprire **Ufficio** su C-018, completare la consegna e controllare il passaggio da 1/4 a 2/4. Tornare in pipeline e cercare la scheda in **Fatta**. Si usa lo stesso identificativo della task. Un’altra sessione attiva rilegge i dati ogni 30 secondi.
3. Provare i commenti sulla squadra di posa cambiando profilo tra Paolo e Giulia. Le viste rispettano i permessi di squadra e commessa. Il gruppo **Senza commessa** raccoglie i lavori privi di collegamento.
4. Nel [registro per persona](http://127.0.0.1:8201/azienda/attivita?tab=registro&riepilogo=persone) scegliere Excel o PDF. Il report include tutte le pagine del giorno per la persona e i filtri selezionati. I totali contano le righe. Le modifiche dello stesso autore allo stesso oggetto a meno di due minuti di distanza vengono accorpate dal registro esistente. Il moltiplicatore × indica quante modifiche comprende la riga.

## Prove precedenti

[Apri Demo Azienda 2 per persona](http://127.0.0.1:8196/azienda/attivita?tab=registro&riepilogo=persone) oppure [apri la cronologia](http://127.0.0.1:8196/azienda/attivita?tab=registro).

In **Attività → Registro** scegli la data. In **Per persona** seleziona Luca Serra per passare dal riepilogo al dettaglio con orario, oggetto e tipo di modifica. Scegli Acquisti per vedere l'ordine ODA-72. Azzera i filtri, seleziona Giulia Riva e torna indietro di un giorno. La persona resta selezionata. Per provare un salvataggio, crea un'attività personale dalla Regia e torna al Registro del giorno corrente. Il nome mostrato è quello dell'autore, anche se l'assegnatario è diverso.

## Confronto con gli strumenti richiesti

| Riferimento ufficiale | Funzione interessante | Stato di Edilizia in Cloud e scelta |
|---|---|---|
| [ClickUp · Activity view](https://help.clickup.com/hc/en-us/articles/6310079875095-Intro-to-Activity-view) | Cronologia aggregata e filtri sugli eventi | La Regia già mostra i lavori da fare. Si aggiunge una vista degli eventi effettivamente registrati, a prescindere da chi ha ricevuto un incarico. |
| [monday.com · Activity Log](https://support.monday.com/hc/en-us/articles/115005310745-The-Activity-Log) | Filtro per persona e periodo, azioni delle automazioni riconoscibili | Il database conserva già autore e modifiche. Il nuovo registro seleziona operazioni aziendali. Gli eventi senza utente autenticato sono esclusi. Resta da distinguere il processo automatico avviato con una sessione utente. |
| [Asana · Project updates](https://help.asana.com/s/article/share-project-updates?language=en_US) | Riepilogo dei progressi e dei blocchi | La vista per persona raggruppa le operazioni dell'intera giornata. Il riepilogo di progetto con risultati confermati, ostacoli e prossime decisioni resta da integrare. |
| [Slack · Search](https://slack.com/help/articles/202528808-Search-in-Slack-Search-in-Slack-) | Ricerca per autore, data e parole | I filtri sono combinabili con la ricerca per nome o etichetta. I messaggi privati e le conversazioni restano fuori dal registro. |

## Cosa certifica una riga

Il trigger esistente registra inserimento, modifica o eliminazione. Le modifiche ravvicinate allo stesso oggetto possono confluire in una sola voce entro due minuti, anche a cavallo della mezzanotte. La data è quella della voce risultante, con limiti di giornata in Europe/Rome. Una fattura creata non dimostra l'emissione. Una variazione di stato non documenta necessariamente un'approvazione. Nessun punteggio di produttività, tracciamento di click o deduzione di assenza.

La funzione SQL legge user_action_log in modalità SECURITY INVOKER, verifica azienda attiva, amministratore e utente non bloccato. L'elenco dei moduli è esplicito. Non vengono estratti snapshot, importi strutturati, valori precedenti, eventi tecnici o dati HR. Le etichette possono contenere dati personali e richiedono comunque verifica prima del rilascio. La scheda è riservata al ruolo company_admin. Il rinvio a task e commesse passa dalle pagine con le autorizzazioni ordinarie. Non è stato modificato il meccanismo che scrive il registro.

Il riepilogo è aggregato sul server prima della paginazione. La cronologia restituisce 40 righe per richiesta, con ordine deterministico. La ricerca è limitata a 100 caratteri. Non si aggiungono polling, abbonamenti realtime o copie persistenti lato client. Per vedere cambiamenti intervenuti a schermata aperta usare Aggiorna. Le pagine possono cambiare se arrivano scritture tra due richieste.

## Prove e limiti

- Chromium locale, desktop e 375 px. Cronologia, raggruppamento, autore, giorno, assenza dati, filtro modulo, ricerca, creazione dalla Regia, nuovo evento e ritorno alla scheda.
- PostgreSQL incorporato e PostgreSQL 17 in contenitore temporaneo. Prove con ruoli di laboratorio, operazioni annullate, esclusione HR, modifiche solo tecniche, due aziende, accesso non amministrativo, deduplicazione, cambio dell'ora e 45 righe su due pagine. Le nove prove del backend OS360 sono state ripetute su una copia con la sola porta portata da 6547 a 55486 per evitare un servizio preesistente.
- 199 test Vitest in sette file, controllo TypeScript mirato sui sorgenti modificati, ESLint senza errori con 19 avvisi sul file AttivitaStaff. Nessuna nuova build globale per questo incremento.
- Dati sintetici in memoria. L'identità e i permessi di laboratorio sono simulati. Alcuni servizi generali dell'app (chat, MFA, notifiche, AI) restituiscono 501 perché non collegati. Nessun invio esterno. Il caso con dati e autorizzazioni reali resta da provare in staging.
- Prima della produzione verificare policy e trigger installati, corrispondenza dei ruoli multi-azienda, copertura e conservazione dei dati, revisione privacy, costo dell'indice e tempi di esecuzione su storico ampio. Applicare prima la migrazione, poi la UI. Per tornare indietro ripristinare il frontend precedente e rimuovere soltanto RPC e indice introdotti, preservando il registro originale.

## Riproduzione

Dalla radice del worktree, con le dipendenze del frontend già installate, eseguire i comandi seguenti solo se il server su 8196 è spento. La demo riparte ogni volta da dati sintetici. Il test browser crea una task di prova.

```sh
npm install --prefix work/registro-demo --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.6.3
node --test dev/registro-giorno/database.test.mjs
node dev/registro-giorno/start.mjs
# Attendere l'indirizzo in work/registro-demo/server.log
node dev/registro-giorno/browser.mjs
```

Per l'arresto verificare che il PID in work/registro-demo/server.pid appartenga a node dev/registro-giorno/server.mjs in questo worktree, poi inviare SIGTERM solo a quel processo.

## Estensione per responsabili e report

[Demo con selettore di profilo](http://127.0.0.1:8197/azienda/attivita?tab=registro&riepilogo=persone). Per avviarla separatamente usare `REGISTRO_PORT=8197 node dev/registro-giorno/start.mjs`. Log e PID hanno suffisso 8197. La prima compilazione può richiedere un nuovo tentativo.

In Registro → Responsabile e report giornaliero un amministratore può nominare una persona interna e attivare separatamente il report. La delega comprende tutto lo storico dei cinque moduli, incluse le etichette dei documenti. Selezionare Nessuno e salvare per revocarla. Disattivare la sola notifica mantiene la lettura. Gli amministratori conservano l'accesso. Non esiste un filtro di autorizzazione per reparto.

La migrazione locale ancora da distribuire ora usa una funzione con privilegi del proprietario, azienda e delega verificate prima della lettura e proiezione esplicita dei campi. Non abilita la lettura diretta della tabella di audit. La verifica della delega avviene a ogni lettura e la scheda staff si aggiorna ogni minuto. Il job pg_cron effettua un controllo orario dalle 08 italiane, registra la data e crea la notifica interna nella stessa transazione. Conta eventi e persone della giornata precedente, anche a zero, con collegamento al riepilogo completo. Non invia email. In staging verificare anche la consegna nella campanella, i vincoli della tabella notifiche e il job reale.

Nella demo salvare Giulia Riva con la notifica attiva, premere Simula le 08:00, passare a Giulia nella barra inferiore e aprire il report. Luca Serra non ha la delega. La barra è un simulatore locale che legge le notifiche create nel database in memoria. I profili staff simulano il solo percorso di lettura del registro.

## Demo con tre postazioni e menu personale

[Apri Attività](http://127.0.0.1:8198/azienda/attivita). Questa prova riguarda la timbratura e il modulo attività. Per riavviare su porta libera usare `REGISTRO_PORT=8198 node dev/registro-giorno/start.mjs`. Il selettore in basso cambia profilo nella stessa scheda. Il riavvio azzera i dati sintetici.

1. Paolo Conti, titolare, apre Nuova. Inserisce Verificare consegna serramenti · Via Roma 18, sceglie Luca Serra, seleziona Domani e salva. La sua lista personale resta distinta dalle priorità del team.
2. Luca Serra, collaboratore, trova la consegna e il controllo delle misure. Dal pulsante in alto prova Entrata, Pausa, Riprendi e Uscita. Dal primo pulsante della riga della consegna passa a In revisione.
3. Giulia Riva, responsabile delegata, apre Registro → Cronologia. La creazione è di Paolo e la modifica dello stato di Luca. Il permesso di leggere il registro non abilita la Regia. Il riepilogo è distinto dalle timbrature personali.

La barra in alto richiede un solo profilo HR attivo per utente e azienda. In assenza del profilo lo staff e gli amministratori conservano Il mio stato senza comandi di timbratura. Se fallisce la lettura delle ore si può riprovare. I link precedenti alle tre schede HR aprono il menu personale. Per indagare una singola azienda verificare l'associazione utente, azienda attiva, stato attivo, duplicati e permessi di lettura. Nessuna correzione automatica delle anagrafiche.

Le presenze sono simulate in memoria, le attività e il registro usano PostgreSQL incorporato. Non ci sono cedolini reali, appuntamenti, commesse o richieste di ferie nei dati di prova. Meteo e servizi esterni sono scollegati.
