# Controllo economico mensile · laboratorio

Percorso nel gestionale con contabilità attiva e piano dei conti configurato: **Contabilità generale → Situazione → Apri controllo**. Scegliere il mese nell'esercizio selezionato e premere **Leggi i dati del mese**. Il pannello completo richiede il titolare con permessi contabili e di tesoreria. Le altre viste già autorizzate restano separate. Non si amplia il perimetro di accesso del capocantiere, del dipendente o del consulente.

## Configurazione isolata

Dopo il replay delle migrazioni su PostgreSQL temporaneo senza rete, verificare le funzioni migrate con `scripts/tesoreria-prudente/collaudo.py`. Passare lo stesso nome di container a `python3 -B scripts/chiusura-mese/prova.py NOME_CONTAINER`. La prova verifica rete, cron e tabelle vuote, usa le funzioni già migrate e annulla i dati sintetici. Eseguire il carico soltanto alla fine perché necessita di dati visibili fra sessioni. Rimuovere il container dedicato dopo le prove. La migrazione 20300207180000 sostituisce le proposte sperimentali integrita.sql, quadro.sql e accessi.sql. Consultare [verifiche e ritorno](rilascio/README.md). La versione dell'interfaccia richiede anche il nuovo schema F24.

Con le dipendenze disponibili, eseguire dalla radice `node_modules/.bin/vitest run src/test/logic/chiusuraIntegrita.test.ts src/test/logic/chiusuraMese.test.ts src/test/logic/costoDaCedolini.test.ts src/test/ui/coefficientiTfrPagina.test.tsx`. Dopo la build locale eseguire `node scripts/chiusura-mese/browser.cjs`. Chromium e WebKit montano il componente con un servizio sostitutivo, senza collegarsi alla rete.

## Formato di scambio

Il modello scaricabile contiene riferimenti dell'azienda e dati retributivi. Custodirlo in un ambiente autorizzato. Il file [esempio.json](esempio.json) contiene solo dati inventati e mostra il profilo completo di un fascicolo. Usare il modello dell'azienda, completarlo con il consulente e mantenere gli identificativi della versione in esame.

- **Importi** in centesimi di euro. Ore in centesimi di ora, quindi 750 indica 7 ore e 30 minuti. Date ISO e periodo AAAA-MM. I dati non disponibili richiedono verifica e non vanno sostituiti con zero.
- **Conti** richiede UUID del conto bancario e degli eventuali sottoconti contabili distinti, saldo di fine mese in EUR e riferimento della fonte. Un unico mastro per banche diverse non permette la verifica distinta. Un saldo ricostruito su conto manuale presuppone che il saldo iniziale e l'importazione siano completi. Per un conto collegato serve un saldo della data richiesta. La versione attestata prevale sul saldo ricostruito.
- **Paghe** prevede una riga per persona, rapporto e mensilità. Inserire il documento attivo e gli identificativi sostituiti. Le quote hanno riferimento univoco e conto corrispondenti al file bancario. I conteggi dei dipendenti attivi sono indicativi per i mesi storici. Confermare il perimetro con il consulente. Le regole identificano fonte, contratto, livello, territorio, Cassa, validatore e intervallo di validità. Non contengono aliquote legali calcolate dal programma.
- **Costi** segue il profilo esemplificato. Lordo più contributi aziendali più altri costi netti già validati. Inserire in altriCosti solo importi non compresi nel resto, inclusi eventuali ratei e quote TFR pertinenti. Gli indiretti sono già parte del totale. La parte diretta si ripartisce per ore con arrotondamento progressivo. Sospendere la quota non spiegata. Verificare che in questo profilo la Cassa sia compresa nei contributi, prima di sottrarla nella verifica di competenza previdenziale. Le voci dei debiti sono riconciliazioni indipendenti, non valori da sommare tra loro. Si assume un saldo creditore positivo per i debiti, a fronte di un mastro espresso in Dare meno Avere.
- **Cantieri** distingue ordine, MUT, CUC, Cassa, impresa, subappalto, ore dichiarate e riferimento dell'attestazione. La soglia opzionale è un valore gestionale in centesimi. Non è una percentuale normativa e non sostituisce una certificazione.
- **Tributi e denunce** usano un formato JSON normalizzato. Una ricevuta identifica ente, modello o denuncia, versione, stato, protocollo, data e fonte. Il riscontro controlla i riferimenti dichiarati. Non autentica la ricevuta, non legge direttamente tutti i formati degli enti, non compila o invia denunce. Per F24 ogni riga corrisponde a un debito del registro. Tutte le righe dello stesso modello usano la medesima versione e lo stesso riferimento di addebito. A saldo zero non si inserisce un riferimento bancario.
- **Eventi** possono essere già presenti nel fascicolo. In alternativa caricare dopo il JSON un estratto CAMT.053, una notifica CAMT.054 o un rapporto PAIN.002 nel sottoinsieme EUR riconosciuto. Usare gli stessi riferimenti EndToEndId e lo stesso identificativo del conto. Sono richiesti dettaglio, data contabile e riferimento della registrazione per CAMT, importo e conto debitore originali per PAIN. La sola accettazione non vale come addebito. Un riferimento discordante richiede verifica. I file XML sono analizzati localmente. Nei profili bancari reali gli identificativi possono includere IBAN. Le righe normalizzate fanno parte della versione salvata.
- **Revisioni** il caricamento è un'anteprima. Per salvare, indicare il motivo e attestare gli estratti. Il salvataggio sostituisce tutte le prove del periodo e conserva le versioni precedenti. Il pannello elenca le ultime 20. Il registro non chiude l'esercizio, non paga e non trasmette file. Un errore di risposta richiede una rilettura prima di riprovare. Gli avvisi vengono ricalcolati e raggruppati al caricamento. Nessun invio periodico è attivo.

## Controlli prima di un rilascio futuro

Verificare il profilo di scambio con una Cassa, un consulente e un commercialista su dati fittizi. Validare eventuali formati aggiuntivi, permessi, criteri di conservazione, periodi e tipi di rapporto. Prima di un'eventuale migrazione censire separatamente gli F24 storici pagati con origine assente. Non attribuirli automaticamente. Predisporre ripristino coordinato delle funzioni precedenti e del client senza cancellare registri, versioni o chiavi di provenienza.

Implementazione autonoma, senza inclusione di codice esterno. Riferimenti di progetto: [OCA CAMT](https://github.com/OCA/bank-statement-import), [Prowide ISO 20022](https://github.com/prowide/prowide-iso20022), [OCA Italia](https://github.com/OCA/l10n-italy/tree/18.0), [Frappe HRMS e riparto degli arrotondamenti](https://github.com/frappe/hrms/issues/5138). Verificare i tracciati applicabili con [INPS](https://www.inps.it/it/it/dettaglio-scheda.it.schede-servizio-strumento.schede-servizi.50252.trasmissione-uniemens-per-datori-di-lavoro-di-aziende-private.html), [CNCE](https://mutssl2.cnce.it/SpecificheMUT/mut_tec_v452.pdf) e [Agenzia delle Entrate](https://telematici.agenziaentrate.gov.it/Main/Versamenti.jsp).

## Dicembre 2025 e gennaio 2026

Lavorare esclusivamente su un container appena creato dal replay, con rete assente e cron spento. Il controllo registra prove e confronta i valori, senza produrre le scritture fiscali di fine esercizio. Lo scenario riproduce due saldi di periodo con registrazioni sintetiche di apertura e contropartite di controllo. La preparazione dei dati usa la modalità replica solo per inserire le basi sintetiche. Le chiamate al gestionale vengono eseguite con i trigger attivi e con il ruolo autenticato. Per ripetere sul laboratorio, dopo la prova bancaria di collaudo.py e prima del carico, eseguire dalla radice del progetto con DB impostato al nome del container isolato e OUT a una cartella temporanea privata.

```sh
python3 -B scripts/chiusura-mese/due.py "$DB" "$OUT/quadri.json"
node scripts/chiusura-mese/verifica-due.cjs "$OUT/quadri.json"
node scripts/chiusura-mese/browser.cjs "$OUT/quadri.json"
python3 -B scripts/tesoreria-prudente/carico.py "$DB"
python3 -B scripts/chiusura-mese/simultanee.py "$DB"
```

La prima prova comprende prova.py e verifica anche settore, delega e revoca. La seconda usa le risposte SQL effettive come input del calcolo. La terza richiede gli stili già compilati in dist e riproduce le risposte con un ponte locale senza rete. Le ultime due lasciano dati sintetici nel container da eliminare. Nessuno script consente di usare la connessione applicativa di produzione per il test SQL.

### Contratti, deleghe e documenti

- Il codice versione della regola deve identificare sempre lo stesso insieme di livello, CCNL, territorio, Cassa, fonte, validatore e date per l'azienda. Rinnovi e rettifiche richiedono un codice nuovo. Nello stesso fascicolo non sovrapporre due intervalli per identica combinazione contrattuale. Mantenere separati i casi con più Casse e verificare manualmente i riparti sospesi.
- Solo il titolare autorizzato può registrare il fascicolo. Nella sezione delle deleghe usare l'identificativo del profilo dell'azienda e, per il capocantiere, quello della commessa. Durata di sette giorni, sostituzione o revoca esplicita, senza link. Chi può raggiungere il pannello consulta la sintesi prima di caricare il fascicolo. La delega non modifica le autorizzazioni di navigazione. Le proiezioni restituiscono il conteggio delle righe F24, delle denunce, dei propri cedolini emessi o dei rapportini approvati della commessa. Non contengono file, stipendi o note. La revoca impedisce nuove consultazioni. Verificare sempre l'incarico professionale esterno separatamente.
- In «Confronta denuncia» selezionare insieme XML e JSON di raccordo. Esempio del secondo file con dati fittizi per l'esempio di marzo.

```json
{"azienda":"11111111-1111-4111-8111-000000000001","periodo":"2025-03","cfAzienda":"00000000000","persone":[{"persona":"11111111-1111-4111-8111-000000000002","cf":"ZZZZZZZZZZZZZZZZ"}]}
```

Il raccordo non viene aggiunto al fascicolo. Il confronto UniEmens richiede un'azienda, AnnoMeseDenuncia, CFAzienda e una sola DenunciaIndividuale per persona ordinaria. Il confronto MUT richiede una denuncia ordinaria, una Cassa, il codice d'impresa, righe individuali e ore ordinarie per progressivo di cantiere. Scartare i casi non coperti e verificare separatamente straordinari, rettifiche e più posizioni. Le prove sono estratti sintetici. Nessuna validazione XSD o autenticazione di protocolli. Riferimenti tecnici su [UniEmens individuale](https://www.inps.it/content/dam/inps-site/pdf/prestazioni-e-servizi/UniEMENSind.pdf) e [MUT 4.5.2](https://mutssl2.cnce.it/SpecificheMUT/mut_tec_v452.pdf).

### Riepilogo periodico e ripristino

Per simulare un'esecuzione giornaliera ripetere il comando variando la data di controllo. Usare soltanto l'ultimo insieme completo delle risposte di prova. Il comando esamina i mesi anteriori alla data, produce un file per azienda e mese con i soli conteggi per responsabile e area, sostituisce atomicamente il riepilogo modificato e non riscrive quelli uguali. Non invia nulla. Nessun servizio pianificato viene installato.

```sh
node scripts/chiusura-mese/riepilogo.cjs "$OUT/quadri.json" "$OUT/avvisi" 2026-02-20
```

Per interrompere la prova basta arrestare il processo locale. Per il ripristino conservare le evidenze sintetiche separate, eliminare il solo container del replay e ritornare alla revisione precedente nel ramo di laboratorio. Non ripristinare il solo client su uno schema modificato. Una futura migrazione avrebbe bisogno di un piano separato di conservazione, revoca deleghe e ripristino coordinato delle funzioni.

Per il confronto locale UniEmens è ammessa una sola PosContributiva, dentro l'azienda attesa. Tutte le denunce individuali devono appartenere a quella posizione. Nel flusso MUT i dati di periodo, Cassa e impresa e le righe dei lavoratori e dei cantieri devono appartenere alla stessa denuncia. Se il file comprende più posizioni o denunce, richiedere estratti separati. Un confronto positivo non attesta la validità formale o l'accettazione dell'invio.
