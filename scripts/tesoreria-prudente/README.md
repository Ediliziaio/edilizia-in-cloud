# Riconciliazione bancaria · verifica locale

La versione applicabile è `supabase/migrations/20300207180000_tesoreria_chiusura_mese.sql`. I file verifica.sql e controlli.sql qui presenti sono i prototipi storici per le prove ridotte e i confronti. Non sovrascrivere con questi file le definizioni migrate. Il nuovo client richiede la migrazione completa. Consultare [verifiche e ritorno](../chiusura-mese/rilascio/README.md).

## Otto interventi

1. Il solo importo non autorizza la registrazione. Una proposta debole resta consultabile. La conferma manuale lega operatore, fonte, dettaglio, movimento, documento e quota alla stessa transazione e ricontrolla il residuo.
2. Per effetti e Ri.Ba. serve la distinta. Quando riconoscibile viene confrontato il numero. Occorre trascrivere il numero completo con serie anche per le rate e le scadenze collegate alla fattura.
3. Il nome parziale non autorizza l’automatismo. Per i documenti servono IBAN verificato esclusivo alla data contabile, riferimento registrato univoco, importo esatto e controlli di compatibilità. In caso di discordanza sul nome è necessario verificare l’anagrafica o documentare un alias.
4. La decisione SQL è condivisa fra classificatore, lotto e percorso di scrittura. Un elemento documentale non verificato annulla il lotto. Un controllo prima dell’inserimento protegge le quote documentali. Le prove di pagamenti preesistenti e le scadenze senza fattura seguono percorsi distinti.
5. Il connettore Distyra recupera anche campi strutturati di controparte e riferimento distinguendo entrate e uscite. Vale per importazioni successive. Nessuna chiamata a banche durante i test.
6. Solo il titolare può registrare un riscontro mediante `public.tes_registra_riscontro`. Servono azienda, documento, riferimento completo, fonte e data di validità. L’alias è facoltativo. Con `p_revoca=true` lo stesso riferimento viene disabilitato e resta in storico. Nessuna schermata amministrativa inclusa. Una scelta precedente non certifica l’identità.
7. L’inserimento di una fattura rende prioritari al ciclo successivo gli esiti aperti compatibili per azienda, verso e importo esatto. Non riapre rifiuti o movimenti già collegati. Non esegue un incasso all’inserimento.
8. Il dialogo mostra i dati disponibili, le informazioni mancanti e i documenti da controllare. L’operatore può lasciare in attesa. Cambiare movimento o residuo invalida la richiesta.

## Ripetere la prova su macOS

Dalla radice del worktree, con PostgreSQL 17 nel PATH, Python 3 e utente locale non privilegiato. Usare esclusivamente un cluster nuovo e temporaneo. Il test richiede un socket sotto /private/tmp e non deve essere eseguito con Python in modalità ottimizzata.

```sh
(
  set -eu
  base=$(mktemp -d /private/tmp/tesoreria.XXXXXX)
  mkdir "$base/sock"
  initdb -D "$base/pg" -A trust -E UTF8 --locale=C >/dev/null
  pg_ctl -D "$base/pg" -l "$base/log" -o "-h '' -k $base/sock -p 5432" start
  trap 'pg_ctl -D "$base/pg" stop -m fast' EXIT
  python3 -B scripts/tesoreria-prudente/prova.py "$base/sock"
)
```

Il programma crea ed elimina il database di prova, riproduce la registrazione debole iniziale, applica due volte la proposta SQL e verifica i percorsi di incasso e pagamento. Il cluster resta arrestato nella cartella temporanea. Le funzioni contabili sono estratte dalle migrazioni locali. Lo schema è ridotto, con identità e permessi simulati.

## Limiti residui prima di qualsiasi rilascio

- Ripetere il collaudo integrale se cambiano le migrazioni dopo la base verificata. Le sostituzioni di codice SQL dipendono dalle definizioni presenti nella base Git. Controllare le funzioni risultanti e le varianti dei percorsi storici.
- Provare il job pianificato e l’interfaccia insieme al server. Verificare anche bonifici parlanti, ritenute, storni e collegamenti preesistenti. Il controllo sugli inserimenti può bloccare percorsi che non passano dalla verifica. Non protegge da aggiornamenti diretti eseguiti da ruoli privilegiati.
- Misurare la variabilità su altri portafogli sintetici e con più operatori simultanei. Il test non misura la precisione su un portafoglio reale. Il contenuto della contabile o della distinta è attestato dall’operatore, senza verifica indipendente del file.

## Collaudo integrale del 31 dicembre 2026

Eseguire dalla radice con Docker locale. Usare unicamente il nome del nuovo container riportato come `local_fixture` dal primo comando. L'opzione KEEP conserva il container per le prove successive. La rete deve restare disabilitata.

```sh
EIC_LOCAL_KEEP_FIXTURE=1 python3 -B scripts/test-migration-history.py
python3 -B scripts/tesoreria-prudente/collaudo.py "$nome_container"
```

Dopo le verifiche eliminare esclusivamente il container usa e getta creato per il test e i suoi volumi anonimi. Il collaudo rifiuta versioni diverse da quelle della copia locale, rete attiva e tabelle utenti o movimenti già popolate. Il caricamento iniziale disabilita i trigger solo per la preparazione dei record sintetici. Le prove applicative ripristinano i trigger e usano i ruoli PostgreSQL. Il test esegue il rollback delle scritture, mentre le definizioni SQL restano nel container fino alla sua eliminazione.

Il 31 dicembre il replay si è interrotto per timeout alla versione 20290801124900. È ripreso da quella versione con un timeout di sessione di 600 secondi. Poi sono stati eseguiti i controlli finali del repository. Non occorre riscrivere le migrazioni. Per riprodurre le misure su macchine lente prevedere più tempo per i test sulle autorizzazioni.

Il test del budget importato verifica sia il rifiuto della chiamata senza prova che la conferma attestata da 200 euro. Il collaudo usa esclusivamente le funzioni installate dal migratore.

La classificazione accumula i candidati in array, confronta i nomi ripetuti entro il singolo movimento e filtra gli incassi con causali generiche privi di controparte. Conserva note di credito, numeri rilevabili e importi compatibili. Il processo riduce il lotto solo dopo un timeout esplicito di PostgreSQL (57014). La ricerca manuale resta disponibile. Il riepilogo distingue importo ancora da abbinare e saldo di ciascun documento.

## Concorrenza e lettura dei documenti

Usare un nuovo container usa e getta del replay completo, con rete assente, cron disattivato e database senza utenti o movimenti. Dopo `collaudo.py` eseguire `python3 -Bu scripts/tesoreria-prudente/carico.py NOME_CONTAINER`. La prova **conferma i dati sintetici** per renderli visibili nelle altre sessioni. Alla fine eliminare soltanto la fixture dedicata. Non riutilizzarla per altri test. I tempi sono misurati dal server fra due letture dell’orologio e non includono il trasporto HTTP o il commit. Le sessioni usano lo stesso titolare sintetico.

Per il browser servono la build locale con CSS in dist/assets-cb3, Playwright con Chromium e WebKit, Deno con cache locale, Tesseract e macOS con Foundation Models disponibile. Dalla radice del progetto eseguire

```sh
lab=$(mktemp -d)
swiftc -module-cache-path "$lab/cache" scripts/tesoreria-prudente/modello.swift -o "$lab/modello"
node scripts/tesoreria-prudente/browser.cjs "$lab/modello"
```

La prova monta il componente di ripartizione con dati sintetici e blocca la rete dei browser. Usa il lettore PDF del progetto e passa la trascrizione OCR al modello locale con le istruzioni della funzione. Il provider remoto, l’autenticazione, il registro degli addebiti e il rimborso sono sostituiti da adattatori di prova. Per Silvio controlla il contenuto dell’evento prima dell’invio. Il modello locale può dare risposte diverse fra versioni.

## Tempi della prima ondata

Eseguire solo sul container di replay vuoto, con rete assente, cron disattivato e le proposte del laboratorio applicate. Avviare i test dopo il replay integrale, senza sovrapporre compilazione o altre suite. Tutti gli importi sono sintetici.

1. Prima del test concorrente, eseguire `python3 -B scripts/tesoreria-prudente/piani.py "$DB"`. Il processo inserisce nella transazione il campione sintetico, usa auto_explain sulla sola sessione, registra anche i piani interni alle funzioni e annulla la transazione. Leggere i blocchi di buffer del nodo superiore di ciascuna query. I valori dei figli sono già inclusi.
2. Eseguire `python3 -Bu scripts/tesoreria-prudente/carico.py "$DB" --confronta` per confrontare la revisione 516821382 e quella in esame. Il comando usa Git solo in locale e verifica l'impronta del file di partenza. Prima di ogni misura ripristina le condizioni delle bozze e dell'analisi di prova, rimuove l'indice sperimentale per la versione iniziale e riavvia esclusivamente il container temporaneo. Le quattro misure seguono l'ordine iniziale, nuova, nuova, iniziale. Il riavvio azzera i buffer condivisi di PostgreSQL, senza svuotare la cache del sistema operativo. Non si può desumere il tempo a disco completamente freddo.
3. Il comando ripristina la nuova proposta, esegue tre ondate, una gara tra conferme e la classificazione in concorrenza. Senza l'opzione di confronto si eseguono soltanto queste prove, senza riavvii. Il carico richiede un seed confermato per permettere la visibilità tra sessioni. Per ripartire dopo un'interruzione usare un laboratorio nuovo.
4. Eseguire `python3 -B scripts/chiusura-mese/simultanee.py "$DB"` prima di eliminare il laboratorio.

Le sessioni annunciano la disponibilità prima della partenza comune. Il tempo di avvio di Docker e psql è misurato separatamente dal lavoro SQL. I tempi SQL comprendono le attese sui blocchi e non comprendono il commit finale. La sovrapposizione è misurata dagli orologi del server. I numeri da 0 a 3 nel campionamento delle attese indicano rispettivamente riepilogo aggiornato, ricerca per commessa, bozza e dettaglio. I campioni, a intervalli nominali di 50 ms, non sono durate esatte. La voce esecuzione significa che PostgreSQL non ha segnalato un evento di attesa in quel campione. Una query veloce può non comparire.

Per controllare il recupero se manca il servizio IA usare `node scripts/tesoreria-prudente/browser.cjs --ia-indisponibile`. Tesseract legge la distinta sintetica. La prova simula un errore del modello e verifica il blocco della conferma e la ripresa da CSV. Il test con il modello Apple resta separato.

Dopo che la gara fra conferme ha registrato un solo pagamento, usare `python3 -Bu scripts/tesoreria-prudente/carico.py "$DB" --ripeti-confronto` per ogni ulteriore ciclo di quattro riavvii. Il test riusa il campione, controlla che la fattura saldata sia esclusa e usa un altro movimento aperto. Non mescolare le misure precedenti e successive al pagamento. In ogni ondata controllare quante richieste di analisi sono state accorpate. Queste richieste leggono l'ultimo risultato disponibile mentre una sola analisi procede.

### Confronto del classificatore

Serve la cronologia Git con il commit 0707246c7e disponibile in locale. Sul replay vuoto, prima di carico.py, eseguire `python3 -B scripts/tesoreria-prudente/profilo_classificatore.py "$DB"`. Confronta nove esiti JSON e misura tempi e accessi ai buffer sulla stessa chiamata autenticata per cinque movimenti. Dopo carico.py usare lo stesso comando con `--concorrente` per confrontare il classificatore con undici lettori. Le versioni si alternano in ordine precedente, nuova, nuova, precedente. Le operazioni misurate sono annullate. Il secondo comando sostituisce temporaneamente la funzione nel laboratorio dedicato e ne reinstalla la versione corrente alla fine. In caso di interruzione scartare il laboratorio.
