# Collaudo delle cinque fasi · 31 dicembre 2026

**Ambito** — ramo locale `codex/automazioni-3112`, in partenza da `eebd821dd`. Nessun messaggio inviato a persone e nessun rilascio. Tutti gli effetti dei test restano in database temporanei, servizi simulati o browser con rete bloccata. La lettura iniziale di Supabase ha riguardato soltanto metadati, registro delle migrazioni e definizioni delle funzioni.

## Esito per fase

| Fase | Verifica | Risultato e limite |
|---|---|---|
| 1. Salvataggio, pubblicazione ed esecuzione | Migrazioni in ordine e riapplicazione su schema sintetico. Transazioni, revisioni obsolete, concorrenza, permessi, isolamento e ripristino dopo errori | 17 test superati su PostgreSQL 17 nativo, inclusi i due riservati alla concorrenza. 28 controlli supplementari sul motore SQL in PGlite. I test su bozze e diagnosi usano tabelle ridotte |
| 2. Creazione guidata | Selezione collaboratore, assegnazione su entrambi i rami, proposta modificabile, salvataggio esplicito, conferma manuale | Verifiche automatiche dei componenti con collaboratore fittizio. Non sono state lette rubriche reali |
| 3. Modelli edili | Galleria, validazione, prove alla soglia e oltre, titoli e assegnazioni di 14 modelli compresi i 4 con biforcazione | Provate nel motore le 18 azioni di creazione attività con variabili sintetiche. Non sono stati provocati eventi su commesse vere |
| 4. AI | Funzione HTTP, piani malformati, accesso negato, proposta non supportata, revisione da 3 a 5 giorni, attesa omessa o eliminata intenzionalmente | 9 test superati con il gestore effettivo e risposte AI controllate. Autenticazione, pagamento e fornitore simulati. Nessun credito utilizzato per generare proposte |
| 5. Diagnosi e invii | Visualizzazione su richiesta, navigazione al registro, assenza permessi, errore e ripresa, conteggi per azienda, esiti incerti e concorrenza | 10 nuovi test del motore per SMS, Meta e notifiche. 132 prove su 8 file PostgreSQL per canali e flussi commerciali. Nessun invio su reti esterne, nessuna prova di recapito reale |

I numeri si riferiscono a esecuzioni parzialmente sovrapposte. Non vanno sommati. Il banco SQL nativo ha usato il driver pg in una directory temporanea, PostgreSQL in ascolto solo sul socket privato e copie dei test adattate al percorso del driver e del socket. Dopo le prove il server è stato arrestato.

## Correzioni

| Problema | Intervento |
|---|---|
| Registro remoto più avanti dei file della prima patch | La versione massima osservata era `20300207120500`, senza le tre versioni locali. Nuove versioni `20300208100000`, `20300208110000`, `20300208120000`. Le tre funzioni SQL precedenti risultavano allineate al repository, inclusa la correzione dei conflitti PT409 |
| Documento non verificato quando il blocco vale per commessa | Controllo dell’azienda, della commessa e della corrispondenza tra evento e dati elaborati prima di scegliere la chiave di iscrizione. Prove negative per ID diverso e documento esterno |
| Errore nella lettura dei destinatari interpretato come elenco vuoto | Il motore segnala l’errore. Una notifica senza destinatari resta distinta in diagnosi |
| Risposta SMS positiva priva di ricevuta e risposte Meta incomplete | Sospensione per verifica manuale degli esiti incerti prima di altri tentativi. I rifiuti espliciti restano errori distinti |
| Possibile sollecito ripetuto se il registro non è leggibile | L’elaborazione si arresta se il controllo del precedente sollecito fallisce |
| Identificativo assente in attività da rapportino respinto e collaudo | Il motore deriva `cantiere.id` dalla commessa origine, conservando il valore esplicito se presente |
| Risposte AI incoerenti e revisioni che non potevano eliminare un’attesa | Controllo del catalogo, della struttura, delle richieste non supportate e del singolo numero di giorni espresso in cifre nell’ultima richiesta sul preventivo. Riconoscimento dei comandi espliciti di rimozione |
| Verifica SQL storica incompatibile con la migrazione sui permessi | Allineati il ruolo, la tabella dei permessi e l’ordine di creazione delle regole. Il test esegue la funzione effettiva di sola lettura |
| Dipendenze condivise prive delle correzioni previste e timeout di Tailwind | Installazione isolata con `bun install --frozen-lockfile`. Verificate tutte e quattro le copie di picomatch. Opzione locale `EIC_SLOW_BUILD=1` per alzare il limite di compilazione CSS da 120 a 600 secondi. Nessun cambio del limite ordinario |

## Prima del rilascio

1. Ricontrollare il registro delle migrazioni e la disponibilità di una preview dedicata. Lo stato iniziale segnalava MIGRATIONS_FAILED anche sulla sola preview disponibile, di un altro modulo. Non è attribuibile alle nuove migrazioni, che non erano applicate.
2. Per integrare la proposta usare il ramo della pull request. Non sovrapporre le precedenti patch locali. Se in un ambiente separato sono già state applicate le migrazioni con i vecchi numeri, confrontare gli oggetti effettivi e riconciliare il registro prima di procedere.
3. Validare una copia completa dello schema con gli stessi ruoli, trigger e criteri RLS dell’ambiente di destinazione. Applicare prima i tre file SQL in ordine, poi le funzioni server, infine il frontend. Controllare i flussi già attivi sui rapportini e scegliere consapevolmente il criterio per commessa o per singolo documento.
4. Per confermare il recapito o la qualità delle risposte del fornitore serve una prova separata su servizi di test autorizzati. Nelle prove locali la ricevuta è sintetica. Non riattivare automaticamente un caso con esito incerto.
5. Se occorre tornare indietro, fermare i flussi interessati, verificare gli invii pendenti e conservare bozze e ricevute. Ripristinare insieme client e funzioni compatibili. Evitare di eliminare le colonne aggiunte o cancellare gli eventi per riprovare.

## Baseline e risultato

| Metrica | Prima | Dopo |
|---|---|---|
| Errori TypeScript | 0 nel comando radice con riferimenti | 0 nel controllo mirato che include anche i test modificati |
| Dipendenze | Build interrotta al controllo picomatch | 4 copie verificate dopo installazione dal lockfile |
| Avvisi sulle dipendenze | 64 sul lockfile Bun | 64, di cui 26 alti, 31 moderati e 7 bassi. Nessun aggiornamento massivo delle dipendenze |
| File rimossi | — | Nessuno. Le tre migrazioni locali sono state rinumerate |
| Lighthouse prestazioni e accessibilità | — | Non misurato |
| Codice di diagnostica, tipi generici e note censiti in src | 1.779 righe | Nessuna pulizia trasversale fuori dal modulo |

### Controlli finali

- **Regressioni** — 1.288 test superati in Vitest e 8 riservati a PostgreSQL nativo superati separatamente. La verifica mirata degli ultimi cambiamenti ha superato 33 casi su endpoint AI, ricevute e attività dei modelli.
- **Compilazione** — Deno ha verificato entrambe le funzioni. ESLint ha riportato 0 errori e 122 avvisi, inclusi i 3 file server esclusi dalla configurazione. Il codice server è stato verificato separatamente con Deno. I 9 controlli del lanciatore di build sono passati.
- **Dati e sicurezza** — nessuna scrittura remota. Non sono state aggiornate automaticamente librerie condivise dal gestionale. Analizzare gli avvisi del lockfile prima del rilascio, distinguendo dipendenze di compilazione da quelle usate in produzione.
- **Accessibilità e interfaccia** — componenti reali montati in un banco Playwright con servizi simulati e richieste di rete bloccate. In Chromium e WebKit, a 375 e 1280 pixel, hanno funzionato la selezione del responsabile per due rami, la generazione della proposta, l’annullamento, la modifica della priorità e il recupero della diagnosi dopo un errore simulato. Nessun errore JavaScript non gestito o scorrimento orizzontale delle finestre nei percorsi provati. Nessuna certificazione di accessibilità o prova Safari su dispositivo.
- **Browser da riprovare** — Firefox non ha aperto il profilo di test con le due versioni locali disponibili. Non è stato osservato un errore della pagina in Firefox.
- **Prestazioni** — nessuna stima di tempi di risposta o throughput in produzione. Sulla macchina di collaudo la compilazione è stata condizionata da forte pressione di memoria.

## Verdetto sul rilascio

**Collaudo locale delle cinque fasi superato nei percorsi provati. Rilascio sospeso.**

La compilazione mirata con esbuild di AutomazioniUnified e FlowBuilderPage si è conclusa con 3.943 moduli di ingresso e 26 file in uscita, circa 929 KiB gzip complessivi, inclusi i caricamenti differiti. Questa misura non rappresenta il peso iniziale della pagina nell’app completa. Il file JavaScript dell’editor supera 1 MiB prima della compressione.

La build completa con Vite ha superato i controlli preliminari e la compilazione CSS con limite esteso. Ho interrotto la fase di bundle dopo circa 28 minuti per pressione di memoria sulla macchina. Il prerender e i successivi controlli di rilascio non sono stati completati. Restano da verificare la build su un ambiente con risorse sufficienti, Firefox, lo schema completo e gli avvisi del lockfile. L’AI e gli invii sono stati verificati esclusivamente in sandbox come richiesto.
