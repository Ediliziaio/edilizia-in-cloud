# Completamento locale della Programmazione — 2 dicembre 2026

## Ambito e vincoli

Worktree `/Users/andriciuc/worktrees/programmazione-multipla-20261202`, base `9fb8d3d79984661198b3c35aad35d44087f7eb13`. Le modifiche restano non committate. Nessun push, deploy, anteprima Cloudflare, collegamento a database aziendali, messaggio reale o chiamata AI a pagamento.

La prima fase aveva realizzato gli incarichi continuativi, l’assegnazione multipla e la protezione dei salvataggi giornalieri. Questa fase completa ruoli aziendali, preferenze/promemoria, periodo personalizzato e operazioni ricorrenti, settimana per cantiere, comandi deterministici, riepiloghi e area personale. Si riutilizzano le operazioni native del gestionale, senza creare un secondo registro delle ore o dei costi.

## Funzioni e architettura

- **Ruoli personalizzati:** dizionario nella governance aziendale esistente. Ogni ruolo eredita una funzione operativa; non modifica i ruoli amministrativi. Una funzione già utilizzata non viene reinterpretata retroattivamente; la disattivazione conserva storico e possibilità di revoca.
- **Impostazioni:** pannello nella Programmazione, salvataggio con versione, preferenze personali e simulazione. Reset completo al cambio azienda, anche quando entrambe le configurazioni sono già in cache.
- **Promemoria:** riuso di `notifications`, preferenze e coda email esistenti. Preparazione, acquisizione e consegna separate, deduplicazione e controllo dell’autorizzazione del servizio. I canali non collegati sono indisponibili; nessun cron remoto è stato creato.
- **Periodo:** intervalli fino a62 giorni; lettura7 giorni per pagina e massimo50 attività visibili. Spostamento, sostituzione e ripetizione selettivi con anteprima, controllo versioni, conferma atomica e annullamento. Preset lunedì/lun–ven, copia della settimana precedente, termine previsto letto dalla commessa; nessuna scadenza inventata.
- **Settimana:** raggruppamento per persona o cantiere, conservando il salvataggio nativo e la gestione delle disponibilità.
- **Comandi:** assegnazione a selezionati/aperti/indirizzo, squadre, ruoli e scadenze; sostituzione degli incarichi; spostamento delle attività di un giorno. Le richieste ambigue vengono rifiutate. Per sostituire attività future su un intervallo si usa la selezione esplicita nella vista Periodo.
- **Riepilogo:** settimana o mese della data selezionata, KPI cliccabili, dettaglio persona/giorno, incarichi e ruoli, distribuzione per cantiere, capacità quando configurata, anomalie con evidenza e pagina di origine. HR consolidata e rapportini sono confrontati, non sommati per la stessa persona/giornata. Dati sconosciuti rimangono null, non diventano zero.
- **Area personale:** oggi, domani, prossimi, assegnati e attenzione. Gli incarichi futuri mostrano soltanto i metadati consentiti, senza anticipare l’accesso operativo. Le azioni già disponibili del Campo restano native.
- **Permessi:** azienda, visibilità dei cantieri, visibilità del personale, costi e moduli fonte delle anomalie sono controllati sul server. L’applicazione disabilita anche i comandi di modifica in sola lettura.

## Migrazioni locali e dipendenze

La fase precedente aggiungeva il registro degli incarichi (`20290803100000`) e le chiavi di idempotenza delle giornate (`20290804110000`). Questa fase aggiunge due file:

- `20290805100000_programmazione_ruoli_promemoria.sql`: governance/configurazione e ultimo giro periodico, preferenze personali, metadati/ricevute/visibilità delle notifiche, indici, guardie e RPC di configurazione/consegna. Riutilizza la coda email, senza nuove tabelle di messaggistica. Solo il servizio acquisisce e conferma le consegne; l’utente può leggere/archiviare, senza alterare destinatari o ricevute.
- `20290805130000_programmazione_cruscotto.sql`: funzioni di lettura aggregate del riepilogo e dell’area personale; le sorgenti restano quelle native.

Il worker periodico esistente seleziona soltanto aziende con promemoria attivi e modalità `automatico` esplicitamente salvata. Il valore iniziale è `simulazione`. Ogni giro è limitato a20 aziende e5 notifiche per azienda, con rotazione sull’ultimo giro. Prima dell’acquisizione vengono rivalutate data, programma, rapporto pertinente, stato del cantiere e connettori. Una risposta esterna incerta non viene ritentata automaticamente, per evitare duplicazioni.

## Mappa del master

| Sezione | Esito funzionale locale | Implementazione o riuso |
|---|---|---|
|1–2 Audit e architettura|Completati nel perimetro Programmazione|Dati/relazioni native distinti da incarichi organizzativi; mappa fase1|
|3A Giornata e periodo|Implementato/integrato|Giornata nativa, settimana, nuovo Periodo|
|3B Tutti i cantieri|Implementato|Elenco paginato, filtri persistenti, indicatori e selezione massiva; ultima attività anche nel Riepilogo|
|3C Persona|Integrato|Agenda nativa e Riepilogo persona con giorni, fonti, incarichi e ruoli|
|3D Settimana|Esteso|Persona/cantiere, drag & drop con controlli e annullamento|
|4–5 Assegnazioni e separazione degli stati|Implementato e preservato|Incarichi continuativi distinti da attività giornaliere, ore e accessi amministrativi|
|6 Ruoli|Esteso|Ruoli operativi base e personalizzati per azienda|
|7 Pannello rapido|Implementato|Selezione persone/squadre/cantieri, durata, notifica opzionale, anteprima e conferma|
|8 Comandi|Esteso senza AI|Grammatica deterministica e controllo delle ambiguità|
|9 Area personale|Estesa|Cinque viste, limiti e permessi effettivi|
|10 Azioni sul cantiere|Riuso delle funzioni native|Rapportini, fotografie, DDT, materiali, attività e timbrature contestuali|
|11 HR e ore|Integrato|Fonte consolidata e rapportini senza somma duplicata; costi solo da fotografia approvata autorizzata|
|12 Squadre|Riuso/integrazione|Composizione attuale per accesso, senza riscrivere rapportini storici|
|13 Massive e ricorrenze|Completate|Copia settimana, giorni scelti, range e termine documentato; preflight e transazione|
|14 Anomalie|Estese|Sovrapposizioni, capacità, assenze native, materiali, rapportini e differenze ore con evidenza; viaggi stimati/routing già nativi preservati|
|15 WhatsApp|Integrazione nativa estesa nella fase1|Risoluzione dei cantieri per identità verificata, gestione del contesto ambiguo|
|16 Notifiche|Estese|Eventi giornalieri nativi, riepilogo incarichi opzionale e nuovi promemoria; invii esterni reali esclusi dal collaudo|
|17 Indicatori|Implementati|KPI filtranti settimana/mese, dettaglio persone/cantieri e capacità non inventata|
|18 Sicurezza|Verifiche locali dedicate|Tenant, ACL, visibilità fonte, versioni, audit e assenza di escalation finanziaria|
|19 UX|Integrata|Cinque viste principali; viste secondarie raccolte nel menu; impostazioni uniche; elenchi limitati|
|20 Scenari|Regressioni mirate|Suite applicativa, SQL effettivo in PGlite e concorrenza PostgreSQL nativo|
|21 Prestazioni|Verificate sul dataset sintetico|Paginazione, query aggregate, limiti di lotto e benchmark locale|
|22 Consegna|Locale, con evidenze|Report, log, manifest e copia delle modifiche; nessuna pubblicazione|

## Tabella1 — Piano di collaudo

| Area | Verifica prevista | Ambiente |
|---|---|---|
|Incarichi e ruoli|Anteprima senza scritture, ripetizione senza duplicati, revoca selettiva, persone senza account, ruoli custom|SQL effettivo PGlite e PostgreSQL17|
|Concorrenza|Due sessioni autentiche SQL: attesa del lock, una versione vincente, rifiuto della versione superata|PostgreSQL17 temporaneo|
|Giornate|Lotto atomico, errore nel secondo giorno, retryUUID, nessun incremento duplicato di audit/versione|SQL effettivo e due sessioni native|
|Periodo/settimana|Fonti osservate, merge, assenze, ricorrenze, copia precedente, annullamento, sola lettura|Componenti React e SQL batch|
|Impostazioni/promemoria|Versione, isolamento aziende, canali disponibili, simulazione senza invii, deduplica e gestione errori|UI, worker con trasporti simulati e SQL|
|Riepilogo/Campo|Ore8+8=8, null per dati assenti, fotografie contabili incomplete, permessi fonte, futuri e revoche|SQL, DTO e componenti|
|Navigazione|Viste reali del parent, callback, date civili/mese bisestile, cambio azienda|React con servizi di test|
|Browser|Creazione ruolo, salvataggio, simulazione, incarico con anteprima, KPI e dettaglio persona|Chrome isolato, componenti effettivi e PGlite locale|
|Prestazioni|1002 cantieri e6000 incarichi aggiuntivi,7 giorni, pagine limitate|PostgreSQL17 sintetico|
|Regressione tecnica|Controllo dei tipi completo, lint e compilazione bundle applicativo|Solo computer locale|

## Tabella2 — Problemi individuati e correzioni

| Problema | Correzione | Prova |
|---|---|---|
|Bozza impostazioni conservata al cambio azienda con stessa versione|Rimontaggio per identità azienda e versione, reset pannello e stato|Test due aziende entrambe già in cache|
|Stato email del connettore non corrispondente al contratto reale|Controllo sullo stato previsto dalla tabella e dal consumer nativo|Schema e casi del connettore conformi|
|Anomalie materiali potevano includere ticket non visibili in Solo i propri|Riutilizzo del controllo di visibilità del ticket oltre a quello del cantiere|Caso ticket assegnato al collega|
|Rapportino atteso su programma modificato dopo la pubblicazione|Esclusione delle versioni non effettivamente pubblicate|Regressione su modificata_dopo|
|Fallback poteva nascondere una dipendenza SQL interna mancante|Fallback limitato alla mancanza della RPC precisa|Errore interno42883 propagato|
|Comando privo di ruolo applicava un ruolo implicito|Scelta esplicita nel pannello prima della verifica|Test comando senza ruolo|
|Comando con indirizzo poteva allargare i destinatari|Confronto sui soli indirizzi effettivi e sui token completi|Civico15 diverso da150; nessun indirizzo non corrisponde|
|Comandi/scelte mantenuti al cambio azienda o data|Chiavi di componente, reset e confronto dell’identificativo del comando|Navigazione e rimontaggio|

## Tabella3 — Risultati definitivi

| Controllo | Esito | Evidenza e limite |
|---|---|---|
|Suite funzionale e regressioni Programmazione/Campo/WhatsApp|399/399 superati,29 file|`test-integrati.json`; codice applicativo e SQL con identità/dati sintetici|
|Sicurezza e flussi collegati|115/115 superati,11 file|`test-sicurezza.json`; insieme disgiunto dalla suite funzionale|
|Totale delle due suite applicative|514/514 superati|I106 retest indipendenti e le esecuzioni ripetute non sono sommati|
|PostgreSQL17 nativo|13/13 controlli superati|`postgres-verifica/native-results.json`: sessioni reali, ACL, lock, retry e rollback; non è il replay completo Supabase|
|Browser Chrome isolato|8 flussi superati,0 errori browser,0 richieste esterne|`collaudo-browser.json`: componenti reali→hook→RPC SQL in PGlite; utente e azienda fittizi|
|Benchmark del riepilogo|1002 cantieri,6000 incarichi aggiuntivi,7 giorni,50 righe per pagina;8,0/5,8/5,7 ms, mediana5,8 ms|PostgreSQL locale sintetico; nessuna baseline comparabile e nessuna stima di produzione|
|TypeScript mirato|0 errori|`typecheck-mirato.log`, exit0|
|TypeScript dell’intera applicazione|0 errori, soglia0, exit0|`typecheck-completo.log`; nessuna modifica alle soglie o alla baseline|
|Lint dei file applicativi/test modificati|0 errori,5 avvisi in righe preesistenti|`lint.log`; i file server ignorati dal lint del frontend sono esercitati dai test e dal controllo dei tipi|
|Bundle completo dell’applicazione|Exit0,13560 moduli,417,17 s; picco6,84 GiB sotto il limite8 GiB|`build-bundle.log` e `build-metriche.json`; Bun1.4.4, nessun arresto del controllo risorse|
|Revisione indipendente|106/106 retest,8 difetti corretti,nessun problema alto/medio aperto dimostrato|`revisione-indipendente.md`; esito sul perimetro esaminato, non garanzia universale|

Il primo tentativo del bundle aveva completato la compilazione ma il processo di verifica non poteva misurare/chiudere i propri processi nel contesto ristretto; risultava quindi exit1. È conservato come `build-bundle-misura-bloccata.log`/`build-metriche-misura-bloccata.json`. La ripetizione definitiva con il monitor abilitato è terminata exit0 e ha misurato correttamente il picco di memoria. Non viene riportato come risultato valido il falso valore iniziale di0 byte. Il tempo del bundle è stato raccolto mentre era attivo anche il controllo dei tipi; non viene confrontato con una baseline in condizioni differenti.

I report registrano514 casi eseguiti in40 file disgiunti e513 nomi completi univoci. Un test parametrizzato preesistente in `ruoloCantiereCampo.test.tsx` registra due righe con lo stesso nome/valore `undefined`; il conteggio non lo nasconde e non somma le esecuzioni ripetute della revisione.

## Limiti della verifica e rilascio

I test utilizzano dati interamente sintetici. Eseguono le nuove funzioni SQL effettive e i ruoli PostgreSQL autenticati, ma l’identità e le dipendenze amministrative di base sono fixture: non costituiscono un collaudo con l’autenticazione di produzione. Non è stato eseguito il replay integrale della cronologia Supabase con tutti i servizi della piattaforma. Non sono stati verificati invii reali email, push o WhatsApp, consensi, template Meta o disponibilità dei provider.

I nuovi promemoria periodici consentono di scegliere, per azienda, il programma del giorno successivo oppure i rapportini mancanti. Gli altri eventi riutilizzano le notifiche native; questo report non dichiara nuove regole multicanale granulari per ogni possibile evento urgente.

Il bundle applicativo e il controllo dei tipi riguardano il gestionale completo; il prerender delle pagine pubbliche SEO non è una prova di queste schermate interne e non viene utilizzato come evidenza funzionale.

Le migrazioni sono soltanto file locali. Un eventuale rilascio richiederà un’autorizzazione successiva e un collaudo dell’ambiente effettivo: nessuna attivazione, migrazione o invio remoto viene compiuto qui. Per annullare il lavoro locale conservare prima il pacchetto completo delle modifiche e ripartire dalla base indicata, evitando di sovrascrivere il lavoro delle altre sessioni. Nessun rollback dei dati aziendali è necessario perché non sono stati toccati.

## Evidenze e ripetibilità

- `test-integrati.json` e `test-sicurezza.json`: risultati macchina e nomi dei casi.
- `postgres-verifica/native-results.json`: verifiche PostgreSQL17, hash dei sorgenti SQL e benchmark. Il relativo script locale è `scripts/test-programmazione-native.mjs`; richiede PostgreSQL17 disponibile e non accetta credenziali aziendali. Avvia e ferma un cluster temporaneo.
- `collaudo-browser.json`, `riepilogo-persona.png`, `riepilogo-verifiche.png`, `impostazioni-ruoli-promemoria.png`: percorso browser sui componenti reali, con identità sintetica e RPC SQL locali.
- `revisione-indipendente.md`: otto difetti corretti e106 retest indipendenti, già compresi nelle suite del coordinatore e non sommati.
- `manifest-locale.json`, `modifiche-locali-complete.patch`, `sorgenti-locali-modificati.tar.gz`: inventario e copia delle sole modifiche locali, senza credenziali o dati aziendali.
- `sorgenti-freeze.json`: hash dei56 file applicativi, SQL, fixture, test e script congelati prima degli ultimi controlli. Verifica finale: nessuna variazione di questi sorgenti.

La pagina di verifica dei componenti Cantieri/Riepilogo/Impostazioni è disponibile soltanto sul computer in `http://127.0.0.1:49538`. Il banner distingue esplicitamente i dati fittizi dal gestionale aziendale. Il controllo della navigazione della pagina ordinaria è separato e renderizza il contenitore reale con servizi di test; questa pagina di verifica non viene spacciata per una sessione autenticata completa della demo.
