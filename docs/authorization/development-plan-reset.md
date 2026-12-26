# Piano di consegna — priorità corrette il 5 dicembre

Obiettivo invariato: completare i permessi frontend/server preservando gli accessi legittimi attuali, soprattutto di SampleTenant e delle altre aziende operative. Stato reale:19/410 azioni certificate su tre risorse;391 azioni ancora da completare. Il lavoro non è pronto per il rilascio complessivo.

## Errore da correggere

Il tempo è stato assorbito da infrastruttura comune, casi laterali e verifiche ripetute prima di completare i moduli principali. Sedi, GPS e QR sono conclusi sul candidato; proseguire ora con altre configurazioni secondarie non risponde alla priorità del lavoro quotidiano. Le bozze esistenti si conservano, senza continuare ad ampliarle fuori dal modulo attivo.

## Consegne in ordine

| Ordine | Modulo | Risultato concreto |
| --- | --- | --- |
| 1 | Commesse e lavoro operativo | Chiudere prima elenco/dettaglio, creazione, modifica, archiviazione ed eliminazione vincolata; anagrafica cliente minima e dati economici indipendenti. Poi completare fasi, assegnazioni, rapportini e gli altri flussi operativi. |
| 2 | Amministrazione e finanza | Lettura/modifica documenti, fatture, pagamenti, scadenze e contabilità; conservare i poteri effettivi degli utenti SampleTenant, inclusa SampleAccount. |
| 3 | Email, comunicazioni e documenti | Posta operativa, caselle autorizzate, mittenti, invii e allegati; mantenere proprietà e visibilità dei messaggi. |
| 4 | Organizzazione e configurazioni | Completare aree, responsabili, deleghe limitate, persone/accessi e le configurazioni ancora aperte. Riutilizzare la struttura HR esistente. |
| 5 | Clienti e vendite | CRM, opportunità, preventivi, listini, sconti e provvigioni con ambiti distinti. |
| 6 | Automazioni e AI | Azioni manuali e lavori accodati verificati per attore e autorizzazioni al momento dell'esecuzione. |

Prossima unità concreta: risorsa «Ordini e Commesse». Si completano insieme i suoi ingressi UI, API/RPC e scritture dirette. La preparazione precedente di fasi e rapportini si riusa quando è necessaria; non si aggiungono altre funzionalità laterali.

## Condizione di chiusura di ogni modulo

- Tutte le operazioni reali del modulo sono censite e collegate al server, comprese API dirette e storage pertinenti.
- Gli accessi precedenti rimangono ereditati. Nessun aggiornamento massivo dei diritti, nessuna cancellazione di dinieghi salvati o autorizzazione ricavata dal ruolo di un'altra azienda.
- Le concessioni e i dinieghi sono verificati per azienda, ruolo, sola lettura, assegnazione e revoca. I vincoli di business rimangono attivi.
- Il browser verifica i percorsi modificati, la conservazione delle bozze e i caricamenti pertinenti. Una pagina dimostrativa non certifica il server.
- Il confronto prima/dopo riguarda i poteri effettivi. La baseline disponibile copre247 righe,191 utenti,39 aziende e118 configurazioni, comprese quattro configurazioni staff SampleTenant. Va aggiornata prima del rilascio.
- Soltanto dopo queste prove il contratto viene registrato. Il tabellone misura azioni chiuse, non file o quantità di test.

Per SampleAccount restano da preservare consultazione/modifica commesse, fatturazione, pagamenti, email e acquisti, inclusa la visibilità dei costi derivata dagli acquisti. La verifica delle configurazioni anonimizzate non equivale a login e salvataggi reali su tutti gli account.

## Verifiche e pubblicazione

Test mirati durante la costruzione; verifica integrata sul modulo congelato quando cambiano confini condivisi; controllo completo finale del candidato. Le correzioni locali già coperte non generano una nuova serie completa di verifiche.

Un modulo completato può essere consegnato separatamente solo dopo averne isolato codice e dipendenze e verificato il commit esatto. Le parti incomplete dell'editor e dei controlli server restano escluse. Il gate di completezza dell'intero modello rimane attivo: non si eliminano azioni dal conteggio e non si dichiarano pronte attività non verificate.

## Rilasci già eseguiti e limiti

Il solo ponte compatibile dei QR pubblici è online: migrazione0750, main48703b021, CI47459725580 con20/20 controlli verdi e browser pubblico verificato senza sessione o scansioni reali. Nessun permesso utente, grant delle tabelle o policy RLS modificato da quel rilascio.

Il modello completo e le nuove restrizioni delle risorse restano sul ramo candidato. La baseline dei permessi reali non è stata riscritta. UI locale: Email raggiungibile direttamente, selezione rapida per letture/operazioni/tutte, selezioni nascoste cancellate al cambio filtro e bozze conservate.

Fonti dello stato: `delivery-plan.json`, tabellone generato `delivery-board.md`/`delivery-board.json`, registro `shared/authorization/resource-contracts.json` e cronologia `progress.md`. Comando di controllo: `bun scripts/authorization/delivery-board.ts --check`.
