# Incremento 07 — Programmazione più chiara e prontezza nella Commessa

Sessione 4–5 dicembre 2026. Baseline `141274c3a` più lavoro locale preservato.
Allegati invariati: ricontrollati tutti i17 SHA256 dell'inventario. Nessun push,
deploy, invio, servizio a pagamento, migrazione o modifica di dati clienti.
Il piano OS360 resta unitario e parziale: questo è un incremento verificabile.

## Problema e soluzione nell'interfaccia

La vista «Tutti i cantieri» mescolava contesto giornaliero e incarichi continuativi:
selettore giorno e promemoria «Prepara domani» suggerivano un filtro temporale
sulla tabella globale. Quattro grandi schede numeriche, filtri e comandi avanzati
sottraevano spazio ai cantieri. La testata e i comandi cambiavano tra le viste.

Ora la testata Programmazione è stabile. Tre viste principali: Giornata,
Settimana e Mappa. Orari, Persone, Periodo e Riepilogo restano nel menu Altre
viste. «Cantieri e incarichi» è un accesso distinto per chi segue ciascun cantiere
nel tempo, senza equiparare incarico, presenza, ore o costo. Link profondi e
valori `vista_programmazione` precedenti rimangono compatibili.

Nella vista globale spariscono promemoria e pubblicazione giornalieri; la data
serve esplicitamente alla giornata da preparare, non filtra gli incarichi.
Riepiloghi compatti filtrabili, ricerca subito accessibile, filtri aggiuntivi e
comando rapido progressivi; tabella più compatta. Assegnazioni di più cantieri,
anteprima/versione, conferma nativa e selezione attraverso le pagine conservate.

Durante i test è stato individuato e corretto il propagarsi delle frecce di
navigazione delle viste all'hotkey che cambia giorno. La revisione indipendente
ha inoltre riprodotto la chiusura del dialogo di un comando per indirizzo:
la riscrittura automatica dei filtri innescava un rinnovo che cancellava la
proposta stessa. Ora il comando conserva i filtri espliciti della tabella,
prepara la selezione da letture native fresche e mostra indirizzo/numero dei
cantieri nel dialogo. Niente eccezioni ai controlli di autorità o conferma e
nessuna query di rinnovo superflua. Il difetto è stato ricontrollato con il
caso che prima falliva e con ricerca iniziale diversa dalla destinazione.

## Autorità e cache degli incarichi

La revisione indipendente ha riprodotto sul vero hook/QueryClient il recupero
di risposte precedenti dopo errore, revoca o cambio view-as. Il normale
login/logout ha già una pulizia globale in AuthContext: non viene dichiarato
un leak E2E al cambio account sulla base del solo test del consumer.

`useAssegnazioniCantieri` ora include attore, ruolo, view-as e permessi nella
chiave, controlla il tenant corrente e canViewOrders prima della lettura,
canEditOrders e sola lettura prima delle modifiche. RPC con header azienda e
AbortSignal; niente payload precedente durante refetch/errore/permesso negato,
nessuna cache residua al dismount, rinnovo in primo piano e al focus. La vista
azzera selezioni/anteprime al cambio di autorità. Il cambio pagina mantiene la
selezione autorizzata del medesimo ambito, senza usare il caricamento come una
nuova conferma di scrittura. Il server mantiene le procedure e le RLS originali.

Runner read-only `test-incarichi-native.mjs`: reader prodotto effettivo, GoTrue
reale e API locale, non una risposta RPC simulata; admin/sola lettura, tenant
estraneo, paginazione e richiesta annullata. Nessuna scrittura business.

## Avanzamento B23 — scheda Commessa

La sola Panoramica monta in lazy loading il nuovo wrapper ProntezzaCommessa.
Il riquadro «Prima di partire» è chiuso inizialmente e indica già il giorno;
finché rimane chiuso non legge nuovi dati né avvia polling. L'apertura riusa
hook, badge e dettaglio dell'incremento06: un solo calcolo, nessun altro planner.

Badge, etichetta e motivi richiedono l'ID attualmente confermato dal server,
ordine/tenant/giorno coincidenti e fonte corrente. Nessun dato precedente con
permesso revocato, errore, richiesta in volo o DTO di altro ambito. Cambio
identità/commessa/permessi chiude e azzera il modulo; cambio giorno sostituisce
il reader. Chiusura interrompe il polling. Link a Programmazione e Mappa
conservano la stessa data; il collegamento dal pannello di Programmazione alla
Commessa conserva il giorno di partenza.

Non è la chiusura di tutto MP07: timeline generale, impedimenti di ogni dominio,
checklist di chiusura e riepiloghi integrali rimangono da completare.

## Correzione del confine di giornata nella Regia

La run aggregata dopo mezzanotte ha scoperto una fixture UTC in un test della
Regia; ora usa il giorno operativo Roma. Una prova aggiuntiva con browser UTC,
istante04/12/2026 ore23:30UTC e lavori nei giorni04/05/11/18/19 ha riprodotto
anche una divergenza reale della finestra legacy dell'agenda: giorno iniziale,
quattordicesimo giorno e settimana usavano il fuso del browser. Ora derivano
tutti da oggiRoma(), come la prontezza comune. Il test verifica gli eventi
inclusi/esclusi e il conteggio della settimana, non soltanto una chiave cache.
Classifiche ritardi e formule HR/ore/costi legacy non sono state modificate.

## Verifiche e limiti

Autori e revisore indipendente hanno ownership separate. Run, esiti definitivi,
file congelati, TypeScript mirato, lint, test applicativi, build completa e prove
browser sono registrati in `work/operations-os360/increment07-validation.json`.
Rapporti degli autori e revisore in `20261204-increment07-{programmazione,
commessa,independent-review}.md` nella stessa cartella work; prefisso04 indica
l'inizio della sessione, conclusa il05.

Fixture Programmazione del **4 dicembre2026**, bozza versione1 non pubblicata:
passare `giorno=2026-12-04` per riprodurre i due cantieri col mezzo guasto anche
quando il giorno corrente è cambiato. La Demo è sintetica, non una copia dei
clienti online. Backend nativo isolato in rete none, invii esterni disabilitati.
Sicurezza/prerequisiti ancora ignoti; cartografia/routing esterni e Realtime
non collaudati. Nessun benchmark p50/p95 dell'intera applicazione dichiarato.

Per tornare indietro rimuovere soltanto i diff di questo incremento e il nuovo
wrapper/test, preservando gli incrementi precedenti. Nessun rollback SQL o dati
necessario, perché non sono stati introdotti schema o scritture business.
