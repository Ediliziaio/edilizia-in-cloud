# POS — modelli aziendali, salvataggio e variazioni delle fonti

Data: 2 dicembre 2026. Perimetro: prosecuzione locale della fase1 POS. Priorità desktop, come indicato dall’utente durante il collaudo.

## Esito e versione

**Collaudo con riserve** — ambiente locale: verifiche isolate, browser con dati sintetici e compilazione dell’app; nessun collaudo autenticato su aziende reali. Nessun commit, push o deploy. Migrazione preparata ma non applicata al database aziendale. I risultati definitivi e le impronte dei sorgenti sono in `verifiche-finali.json` e `manifest-sorgenti.json`.

Worktree: `/Users/andriciuc/worktrees/pos-evoluzione-20261202`, branch `codex/pos-evoluzione-20261202`, base `aec390b7149452a54de003e3985a7e9e68f4f714`. Le modifiche della fase1 sono state preservate. La nuova fase non modifica importi, documenti o anagrafiche delle aziende.

## Funzioni implementate

### Salvataggio delle bozze

Il contenuto di una bozza si salva dopo3 secondi senza digitazione e al massimo dopo15 secondi di digitazione continua. Le scritture manuali e automatiche attraversano un solo esecutore. Si riusa `useBoundedAutosave`; non esiste un secondo archivio locale di dati personali.

Il controllo ottimistico già presente usa `updated_at`. Modifiche introdotte durante una scrittura restano da salvare, anche se la risposta arriva nello stesso turno dell’input o se si ritorna a una versione precedente durante il pending. Un errore ferma gli automatismi e richiede un tentativo esplicito. Cambio azienda/documento, perdita del permesso, approvazione e revisione sospendono le nuove scritture nel contesto precedente.

Firme e consegne restano un salvataggio esplicito. Il contenuto approvato non viene autosalvato. La conferma d’uscita si chiude senza navigare se il salvataggio completa tutte le modifiche; un ripristino della cronologia viene prima completato.

### Modelli Word/PDF del consulente

Nell’anteprima della bozza è disponibile «Usa modello aziendale». Il catalogo viene letto soltanto aprendo il comando. Si riusano registro, storage privato, query, compilatori DOCX/PDF e mappatura visuale esistenti.

È possibile caricare un modello DOCX con segnaposti `{{nome_campo}}` o un PDF, associare i suoi campi alle variabili POS consentite e riusare la configurazione nei POS successivi. Le variabili espongono il dato e la sua fonte; non espongono firme, diagnosi o approvazioni. I valori manuali valgono soltanto per la copia corrente: i default di un precedente cantiere non sono riutilizzati automaticamente.

La compilazione avviene nel browser senza AI. Stili, intestazioni e contenuti del modello rimangono; le righe multiple diventano interruzioni Word effettive. I dati mancanti sono indicati esplicitamente. Word e PDF sono sempre copie di lavoro con marcaturaBOZZA; gli originali emessi non vengono sostituiti e le modifiche in Word non ritornano automaticamente nel POS.

Per i PDF viene prodotta una copia statica compilata senza campi o widget di modulo residui. L’originale resta intatto. I modelli POS non possono attraversare il compilatore generico dell’archivio documenti aggirando questi vincoli.

### Riesame delle fonti

Nuova azione di sola lettura `verifica_variazioni` in `genera-pos`, dopo autenticazione, accesso aziendale e controllo del permesso Sicurezza. Utilizza l’emissione originale completa della revisione attuale o precedente; ricostruzioni storiche prive di fonti non sono scambiate per baseline attendibili.

La baseline è `fonti.json` nell’archivio privato dell’emissione. Si verificano identità, azienda, POS, revisione, percorso esatto, dimensione e SHA-256 prima di leggere il documento. Si confrontano fonti conservate con fonti attuali, non il testo adattato dal tecnico con una precompilazione.

Il confronto riguarda dati del cantiere e dell’impresa, figure, nomine e loro validità, lavoratori, assegnazioni, formazione, attestati, mezzi, imprese, fasi e riferimentoPSC. L’ordine dei record e il solo `updated_at` delle nomine non creano allarmi. Le scadenze note superate dopo l’emissione vengono rilevate secondo il giorno di Roma. Non sono inventate date mancanti o validità documentali.

Gli avvisi restituiscono gruppi e sezioni da riesaminare, senza nominativi o percorsi HR. Il riesame non modifica il POS e non apre revisioni automaticamente: l’utente usa il dialogo di revisione già presente oppure il confronto esplicito con la bozza.

Lettura all’apertura e al ritorno sulla finestra se scaduta la cache di 60 secondi; controllo periodico ogni 5 minuti soltanto mentre il POS è aperto in primo piano. Non è stato introdotto un job globale. Un errore di refresh nasconde il precedente esito verde. Senza una baseline conservata l’esito è «non confrontabile».

### Schema, permessi e lingue

La migrazione `20290802100000_pos_modelli_documento.sql` estende il CHECK `tipo_doc` con `pos` e aggiunge `fonte_pos` nullable con formato sicuro, senza default, backfill, nuove tabelle o aggiornamenti di record esistenti. RLS, privilegi, storage e FK aziendale rimangono invariati.

624 aggiunte in8 dizionari coprono le nuove frasi e label; nessuna traduzione preesistente sostituita. Non sono stati aggiunti servizi esterni o dipendenze AI obbligatorie.

## Copertura test

| Flusso | Ambiente e ruolo | Prova svolta | Esito ed evidenza |
|---|---|---|---|
| Regressione POS complessiva | Vitest, dati sintetici, ruoli simulati | Editor, salvataggio, approvazione, fonti, PDF/DOCX, permessi, firme, emissioni e nuovi flussi | `test-pos-finale.log`, esito definitivo in `verifiche-finali.json` |
| Motore server esistente | Deno nativo, storage/DB isolati | 115 test di regressione | 115 superati, `deno-regressione.log` |
| Nuovo monitoraggio | Logica server reale e UI con DB simulato | Hash, tenant, file mancanti/eccessivi, PSC, nomine, scadenze, errore di refresh, nessuna scrittura | `posVariazioni.test.ts`, `posVariazioni.test.tsx` e suite definitiva |
| Autosave e uscita | Hook/editor nativi, clock e server simulati | Serializzazione, maxwait, pending, conflitti, revoca, contatori input, A/B/A, firme esplicite, cronologia | Suite POS e `autosave-review-retest.log` |
| Modelli nativi | Compilatori e componenti reali; permessi simulati | Word stili/run/header/XML, PDF posizioni/moduli, tenant, caricamento, download, sorgenti e default | `template-test.log`, suite POS |
| Migrazione | PGlite isolato derivato dal DDL esistente | 6 test SQL: dati invariati, tipi precedenti, chiavi valide/invalide, FK cross tenant, RLS e policy | `posModelliDocumentoDatabase.test.ts`, suite POS |
| Desktop: modelli e download | Chrome1365 ×1000 e desktop ridotto, account sintetico; HTTP Supabase intercettato in memoria | Componenti reali, autosave, retry, selezione modello, download Word/PDF effettivi | `browser-test.json`, `modelli-desktop.png`; nessun servizio aziendale contattato |
| Apertura dei file | LibreOffice e Poppler | Word aperto e convertito; PDF estratto e pagine rese inPNG e ispezionate | `word-apertura.log`, `word-preview/`, `pdf-modello-pagina-*.png` |
| Tipi, lint e build | Worktree locale, configurazione sintetica | Controlli mirati dei tipi frontend/server e compilazione app completa | Log dedicati e `verifiche-finali.json` |
| Rilascio e prova con aziende reali | Non eseguiti | Migrazione, funzione remota, accessi reali e revisione effettiva non esercitati | Riserva esplicita, nessun dato reale mutato |

## Problemi e correzioni

| Gravità | Difetto e causa | Modifica applicata | Retest |
|---|---|---|---|
| P2 | Risposta del salvataggio contemporanea a un nuovo input poteva considerare salvate modifiche successive | Contatori sincroni distinti contenuto/iter oltre al confronto dello snapshot | Test nello stesso batch React |
| P2 | A→Bpending→A conservava lo snapshot storico A, fermando il successivo autosave | Invalidazione dello snapshot salvato all’inizio della scrittura | Regressione dedicata hook, revisore indipendente |
| P2 | Modello POS visibile nel percorso di compilazione generico privo di marcatura di bozza | Esclusione dal percorso generico e guardia difensiva prima di lettura file/campi | Test UI del bypass |
| P2 | Cambiamenti alla validità delle nomine non rilevati se la precompilazione restava uguale | Proiezioni di incarichi/figure, esclusione dei soli timestamp tecnici | Test con stessa precompilazione e date modificate |
| P1 | Accesso a `lettura.nomi` quando file non ancora caricato: confronto undefined===undefined | Guardia esplicita sulla lettura corrente | Browser desktop con HTTP reale intercettato e test undefined→bytes |
| P2 | Alcuni widget PDF potevano sopravvivere al flatten | Pulizia della sola copia statica, conservando gli altri tipi di annotazione e l’originale | Test su output e originale |
| P3 | Conferma d’uscita rimasta aperta dopo autosave riuscito | Chiusura senza navigare dopo ripristino cronologia completo | Test link e Indietro del browser |

Nessun problema bloccante o grave noto rimasto nel perimetro locale. La verifica remota resta da svolgere al rilascio; questo non equivale a certificazione tecnica o normativa del POS.

## Performance

| Flusso | Prima | Dopo | Condizioni e limiti della prova |
|---|---|---|---|
| Salvataggio bozza | Solo azione manuale nel flusso precedente | Debounce3 s, maxwait15 s, una scrittura alla volta | Clock controllato; prova browser con risposta simulata 200 ms; non è latenza di produzione |
| Catalogo modelli | Nessun flusso POS dedicato | Nessuna query prima di aprire il comando; download soltanto sul modello selezionato | Browser: richieste HTTP intercettate, conteggiate nelJSON |
| Controllo variazioni | Nessun confronto con baseline emessa | Una emissione candidata, un file con limite8 MiB, query paginate esistenti; polling5 min in primo piano | Nessuna scansione dell’intero archivio emissioni; scalabilità multi-azienda non misurata |
| Compilazione Word/PDF da modello | Non disponibile nel percorso POS | Elaborazione nativa senza chiamateAI | File sintetici; byte e tempi negli esempi; non dichiarata un’accuratezza statistica |
| Build applicazione | Baseline non direttamente confrontabile | Tempi e piccoRAM nel log della build definitiva | Host locale; non benchmark del server o del gestionale live |

Non sono dichiarate percentuali di accuratezza, risparmi o prestazioni live non misurate.

## Sintesi quantitativa

721 test POS in 75 file superati; ulteriori 115 test Deno superati. Cinque passaggi browser sul desktop, con zero errori JavaScript e zero richieste verso servizi esterni; tutte le richieste al catalogo e allo storage sono intercettate dal simulatore locale. Sette difetti confermati e corretti, zero problemi bloccanti o gravi noti rimasti nel perimetro locale. La suite generica dei modelli comprende ulteriori nove test di regressione già verificati con quelli dedicati; i conteggi parziali sovrapposti non sono sommati alla suite POS.

## Coordinamento e revisione

Quattro sottoagenti Codex effettivamente utilizzati: `pos_audit_ux` per autosave e traduzioni; `pos_audit_engine` per modelli; `pos_revisione` per migrazione isolata; `pos_fase2_revisione` per revisione indipendente in sola lettura. Il coordinatore ha implementato monitoraggio, integrazione, prove browser e raccolta finale. Il modello Codex è ereditato dall’ambiente; nomi/versioni e consumi per agente non sono esposti, quindi non sono inventati token o costi.

Il revisore indipendente ha individuato e verificato le correzioni indicate nel suo rapporto; i conteggi parziali delle sue prove si sovrappongono alla suite complessiva e non vanno sommati.

## Limiti dei modelli

Sono supportati PDF e DOCX non firmati, fino a 10 MB. I DOCX richiedono segnaposti configurati in lettere minuscole, numeri e underscore; modelli senza segnaposti, macro, oggetti incorporati o collegamenti automatici esterni vengono rifiutati. I PDF richiedono posizioni configurate manualmente: questa funzione non ricostruisce un modulo da una scansione. Il motore PDF esistente segnala overflow, geometrie non supportate e caratteri non rappresentabili dal font; non riduce silenziosamente il testo per farlo entrare.

## Rilascio e ripristino

1. Prima di un futuro rilascio, riallineare il worktree con main e verificare lo schema effettivo, preservando il lavoro delle altre sessioni. Nessun commit intermedio o preview Cloudflare introdotto in questa attività.
2. Applicare la migrazione additiva nel processo di rilascio autorizzato; poi pubblicare `genera-pos` con la nuova azione e il frontend coordinato. Un vecchio backend segnala controllo non disponibile, senza mostrare un falso esito positivo.
3. Verificare su un tenant autorizzato: upload di un modello vuoto, configurazione, bozza senza firme, salvataggio ottimistico, copia personalizzata e riesame di una revisione. Qualsiasi scrittura di prova richiede un contesto autorizzato separato dai dati operativi delle aziende.
4. Ripristino applicativo: tornare alla versione precedente. Conservare la nuova colonna nullable e il tipo aggiuntivo; non cancellare o riclassificare modelli eventualmente creati. La migrazione contiene la procedura conservativa. Il nuovo controllo non crea scritture da annullare.
5. I contenuti già emessi restano immutati. I file scaricati sono copie di lavoro: la generazione da un modello esterno non convalida i contenuti tecnici minimi e non costituisce firma o approvazione.

## Consegne

Evidenza principale: `POS-modello-personalizzato-bozza.docx` e `POS-modello-personalizzato-bozza.pdf`, scaricati premendo il pulsante del componente reale nel laboratorio desktop, con dati sintetici. I modelli originali sono forniti separatamente. Non sono un POS operativo da usare in cantiere.

Resta da sviluppare, se si decide un successivo incremento: questionario guidato del cantiere, quadro aziendale delle scadenze con notifiche fuori dall’editor, impaginazione Word avanzata con indice automatico e adattamento di specifici modelli reali del consulente. Non sono dichiarate completate queste funzioni.
