# Controllo di gestione · analisi del 15 dicembre 2026

**Decisione consigliata.** Mostrare per primi i dati economici del periodo e lo stato di aggiornamento di ciascuna fonte. Far arrivare in modo indipendente previsioni, confronti e analisi. Prima di intervenire sul database misurare su dati di prova quanto ciascuna elaborazione ritarda il primo valore utile.

## Evidenze e limiti

Il percorso aziendale carica il modulo tramite lazyWithRetry. Il parametro `_chunk_recovery` è coerente con un tentativo di recupero di un file JavaScript. Al momento del controllo sia la pagina pubblica sia ControlloGestione-DENcvpZr.js rispondevano con HTTP 200. Il file servito misurava 411.620 byte decodificati. Questo controllo non riproduce l'errore originale né conferma il funzionamento della sessione autenticata. Per distinguere un vecchio file dopo un rilascio da un errore di rete registrare versione, percorso del file, esito HTTP e tentativo di recupero, senza parametri aziendali.

Ho esaminato la pagina, i componenti delle 14 schede e i relativi hook. Le uniche misure online del database provengono dai contatori aggregati di pg_stat_statements. Nessuna lettura di documenti o importi aziendali. Medie ponderate per esecuzioni osservate, senza finestra temporale definita.

| Elaborazione | Chiamate | Media in secondi | Massimo in secondi |
|---|---:|---:|---:|
| Punto di pareggio | 53 | 2,71 | 6,09 |
| Marginalità commesse | 12 | 4,55 | 5,64 |
| Conto economico | 15 | 2,24 | 6,36 |
| Dettaglio imposte | 3 | 4,86 | 5,53 |
| Stato patrimoniale | 2 | 6,02 | 6,81 |
| Lavori in corso | 3 | 2,90 | 3,58 |
| Posizione finanziaria netta | 9 | 0,25 | 0,43 |
| Provenienza ricavi | 3 | 0,35 | 0,50 |

Le chiamate possono sovrapporsi o provenire da schermate diverse. Non si possono sommare queste durate per ottenere il tempo di apertura. Il campione dello stato patrimoniale è troppo piccolo per stabilire una priorità sulla sola media. Il punto di pareggio pesa di più sul tempo aggregato osservato, circa 144 secondi. Commesse e conto economico sono i candidati successivi per frequenza e attesa.

## Prima e dopo in locale

- Prima la pagina caricava il codice di tutte le schede insieme, lasciava uno spazio vuoto durante i controlli di accesso e poteva presentare un errore come assenza di dati. Ora mostra l'attesa, permette di riprovare i controlli falliti e carica le 13 sezioni secondarie su richiesta. Il cambio azienda ricrea la vista e il cambio anno azzera lo stato del riepilogo.
- Misura isolata con esbuild sul grafo statico iniziale del modulo, dipendenze condivise esterne escluse. Prima 491.515 byte minimizzati e 132.763 gzip, dopo 102.940 e 34.332 gzip. Riduzione del 74,1% dei byte gzip con più file iniziali, da 1 a 12 nel test. I file differiti si scaricano alla prima visita. Confronto distinto dal file Vite pubblico. Da misurare la latenza reale delle richieste aggiuntive.
- Le fonti secondarie del riepilogo possono ancora richiedere diversi secondi. Gli interventi locali evitano richieste superflue e rendono espliciti alcuni errori. Nessuna modifica sul database online. La seconda fase include una migrazione locale, descritta sotto.

## Esame delle 14 schede

| Scheda | Funzionamento e problema | Intervento locale o verifica successiva |
|---|---|---|
| Riepilogo | Combina conto economico, banca, cassa, budget, commesse e confronti. In caso di errore poteva proporre un avvio da zero o un messaggio rassicurante. | Corretto lo stato parziale, con riprova selettiva. Serie mensile solo a grafici aperti su desktop. Confronto dopo il conto economico corrente, senza richieste ridondanti per gli anni futuri o chiusi. Da differire le analisi sotto la prima schermata. |
| Conto economico | Periodo, vista mensile e confronto pluriennale hanno percorsi diversi. Il filtro del periodo riguarda questa scheda. | Aggiunto controllo sulla struttura delle voci. Verificare riuso della stessa annualità tra viste e distinguere ricavi fatturati da altre componenti. |
| Stato patrimoniale | Confronta annualità e verifica la quadratura. Tempi elevati su due osservazioni. | Misurare un esercizio alla volta e aprire i confronti su richiesta. Esporre subito data e scostamento della quadratura. |
| Cassa | Il riepilogo usa la previsione dal mese corrente. Il rendiconto distingue consuntivo e previsione. | Esplicitare origine, data del saldo e intervallo. Separare saldo mancante, saldo zero e previsione non applicabile agli anni passati. |
| PFN e debiti | Combina posizione finanziaria, prestiti e scadenze. La funzione PFN è relativamente veloce nel campione. | Conservare il dettaglio su richiesta e rendere leggibili segno, data e componenti del totale. Priorità bassa per ottimizzazioni SQL. |
| Commesse | La marginalità viene richiesta anche nel riepilogo. La scheda arricchisce i risultati con dati degli ordini. | Errore distinto dalla lista vuota nel riepilogo. Valutare un aggregato leggero iniziale e il dettaglio paginato quando si apre la scheda. Verificare che i margini coincidano. |
| Prodotti | Legge articoli e costi per pagine, poi dettagli per gruppi di 200. | Verificare il significato della data di creazione rispetto alle commesse aperte nell'anno. Misurare il numero di richieste prima di accorpare le letture. |
| Budget | Confronta piano e consuntivo dei mesi chiusi. | Evitata la richiesta del consuntivo senza mesi chiusi. Riprova solo le fonti fallite. Mostrare l'ultimo mese chiuso e distinguere un piano assente da un obiettivo zero. |
| Indici avanzati | Le stime della durata dei lavori usavano al massimo 300 righe senza ordine stabile. Il calcolo usa una finestra mobile di 12 mesi. | Lettura ordinata per data e ID, pagine da 500, esclusi eliminati e date future. Misurare il costo su grandi volumi, poi valutare aggregazione server. Etichettare chiaramente la finestra mobile rispetto all'anno scelto. |
| Verifica e riconciliazione | Una lettura fallita poteva mostrare un modulo vuoto modificabile. | Bloccata la compilazione in caso di errore, con riprova. Collaudare su dati sintetici errore, recupero e conservazione dei valori. |
| Piano industriale | Lo scenario determina l'anno di partenza locale. L'anno globale può generare aspettative diverse, anche in esportazione. | Scenari richiesti dal filtro solo nel piano. Esporre orizzonte e scenario nel titolo e nell'esportazione. |
| Rating bancario | La valutazione dipende dalla disponibilità e attendibilità delle fonti. | Risposta nulla segnalata come errore. Mostrare motivi e passaggi per completare eventuali dati mancanti. |
| Pacchetto banca | Poteva avviare il PDF prima del rating. | Attesa e riprova del rating, generazione bloccata in sua assenza. Applicato lo stesso permesso di visibilità dei saldi del rating. Verificare con i ruoli previsti e mantenere visibile lo stato di bozza. |
| Configurazione | Le classificazioni di cassa e di conto economico hanno finalità diverse. | Caricamento differito della configurazione cassa. Separare le due destinazioni con esempi e indicare quante voci restano da classificare. |

## Ordine di lavoro proposto

1. **P1 · Affidabilità.** Verificare in ambiente isolato letture lente, errori, assenza effettiva di movimenti e valori pari a zero. Il cambio azienda non deve lasciare risultati o suggerimenti precedenti. Verificare indisponibilità del rating e della riconciliazione.
2. **P2 · Tempi.** Misurare apertura a cache vuota e calda su aziende sintetiche piccole e grandi. Registrare primo indicatore utile, completamento, richieste e byte. Raccogliere almeno 30 prove per scenario prima di confrontare mediana e 95° percentile. Analizzare i piani di esecuzione su copia isolata per punto di pareggio, commesse e conto economico. Controllare parità dei valori prima di cambiare query.
3. **P3 · Navigazione.** Raggruppare le schede mantenendo i link esistenti. Gestione quotidiana comprende riepilogo, cassa, commesse e prodotti. Bilanci e banca comprende conto economico, stato patrimoniale, PFN, indici, verifica, rating e PDF. Pianificazione e impostazioni comprende budget, piano e configurazione.
4. **P4 · Filtri.** Mostrare solo controlli applicabili alla vista. Indicare il periodo effettivo su ogni scheda, distinguere esportazione della scheda e di tutto l'anno e indicare l'ultimo aggiornamento per fonte.
5. **P5 · Mobile e accessi.** Su mobile oggi sono disponibili riepilogo, cassa e commesse. Un link verso altre schede può riportare al riepilogo senza spiegazioni. Mostrare la ragione e un'alternativa consentita. Provare larghezze da 375 px, Safari e profili senza visibilità sui saldi.
6. **P6 · Rilascio.** Riallineare con main, ripetere test e compilazione. Simulare una vecchia scheda browser dopo un aggiornamento. Verificare che il recupero avvenga una sola volta e conservi il percorso. Dopo un eventuale rilascio confrontare i tempi osservati con la base di partenza.

## Verifiche e ripristino

Prima fase con 13 suite e 174 test superati. I test di percorso importano i moduli e verificano la selezione delle schede con componenti sostitutivi. Non interrogano il database di aziende reali. Controllo TypeScript mirato con setup Vitest superato. ESLint sui file modificati senza errori, con un avviso preesistente sul componente del conto economico. git diff --check regolare. npm audit non eseguibile senza package-lock, il progetto usa bun.lock.

Le modifiche sono locali nel ramo codex/controllo-gestione-1512. Nessuna migrazione da invertire. Per il ripristino dopo un eventuale rilascio ripubblicare la build precedente mantenendo disponibili i file delle sessioni già aperte. Non sono stati verificati i tempi di una sessione autenticata o la correttezza contabile su dati reali.

Build Vite della prima fase completata con npm run build:bundle. Il file principale ControlloGestione pesa 106,86 kB e sono presenti file separati per le schede, ad esempio 27,47 kB per Commesse e 46,18 kB per Conto economico. Il peso del file principale non include i moduli condivisi. La generazione delle pagine pubbliche della build di riferimento è separata da questa verifica.

## Seconda fase · controlli e prestazioni

Lavoro locale allineato al riferimento main 0ed73343d. Questo aggiornamento sostituisce le indicazioni precedenti sulle attività ancora da svolgere.

- Per il confronto di tre esercizi, conto economico e stato patrimoniale riutilizzano la lettura annuale già eseguita o in corso. Il test esegue tre richieste per tre anni, anche con la scheda annuale aperta. I periodi parziali restano distinti. Se un anno fallisce, la riprova richiede solo quello. I metadati che segnalano un’altra azienda o un altro esercizio causano un errore.
- Mensile e Confronto del conto economico evitano di attivare i cinque caricamenti del Consuntivo. I controlli per mese e periodo sono visibili solo nel Consuntivo. Nel piano e in configurazione è indicato che l'anno serve all'esportazione.
- Nel menu Altro le viste sono raggruppate per attività, con accessi diretti invariati. Su telefono i collegamenti alle viste solo desktop spiegano perché viene mostrata una scheda diversa. All'ingresso generico chi non può vedere i saldi apre Commesse. Il calcolo della durata media considera le commesse completate negli ultimi 12 mesi, escludendo durate negative e superiori a 730 giorni.
- Il calcolo SQL del pareggio utilizza un unico raggruppamento dei ricavi per giorno sia per il totale sia per il primo superamento della soglia. Il calcolo dei costi fissi usa ancora il conto economico. La migrazione 20291215171500 è solo preparata. Non scrive movimenti e interrompe la modifica se non riconosce i blocchi della funzione.

### Prova riproducibile

Eseguire `node scripts/test-cg-pareggio.mjs` dalla radice. Il test usa PGlite in memoria, la funzione originale e il selettore delle implementazioni del progetto. Le tabelle, i controlli esterni e il conto economico a monte sono simulati. Verificati 50 risultati JSON completi identici, primo superamento con storno successivo, rifiuto di un'altra azienda nel caso simulato e rifiuto di una seconda applicazione della migrazione. Non sono coperte le implementazioni commerciali ristrette né le autorizzazioni reali di Supabase.

| Serie locale di 30 anni | Mediana prima | Mediana dopo | P95 prima | P95 dopo |
|---|---:|---:|---:|---:|
| 1 | 88,07 ms | 19,79 ms | 164,29 ms | 82,51 ms |
| 2 | 24,45 ms | 11,99 ms | 30,25 ms | 24,39 ms |

Le misure sono variabili, con una compilazione sullo stesso computer. Escludono il costo effettivo delle viste e del conto economico. Il risultato più solido è il passaggio da due letture dei ricavi a una quando la soglia è calcolabile. Nessuna stima del guadagno online.

Controlli aggiornati con 17 suite e 188 test superati, TypeScript mirato superato e un avviso preesistente del lint. Il controllo lingua copre le nuove frasi. La generazione delle pagine pubbliche della prima fase ha segnalato un titolo duplicato su 251 percorsi, da verificare separatamente.

### Prima della pubblicazione

Confrontare i piani della funzione completa e della marginalità su un ambiente con viste, ruoli e volumi realistici. Verificare anche la variante commerciale ristretta e l'accesso autenticato da desktop e telefono. Per ripristinare il database dopo un eventuale rilascio, salvare prima le definizioni delle funzioni restituite da private.fattura_rpc_implementazioni per cg_get_bep(uuid,integer) e riapplicare quelle stesse definizioni in transazione. La migrazione iniziale del 2029 da sola non contiene tutti i controlli aggiunti successivamente.

Build Vite della seconda fase completata. Il file principale del modulo pesa 108,57 kB, esclusi i moduli condivisi.

## Verifica successiva · Demo Azienda 2 e preparazione del rilascio

Con ruolo aziendale di prova, interrogazioni in transazioni di sola lettura chiuse con rollback, esercizio 2026. Gli esiti vengono riportati senza importi o nominativi.

- Coincidono i ricavi tra conto economico e punto di pareggio. I costi fissi corrispondono alla formula del conto economico meno i costi variabili, con minimo zero. L'utile dopo le imposte coincide con il dettaglio fiscale.
- Lo stato patrimoniale non quadra. Il rating risulta provvisorio per lo stesso motivo. Il riepilogo segnala la necessità di riconciliare i dati. Non è stato registrato alcun aggiustamento.
- Sulle 177 commesse la vista della marginalità e la lettura separata della manodopera coincidono in ogni riga. La migrazione 20291215172500 aggiunge il costo della vista al risultato della funzione. Il client interroga il percorso precedente solo quando il campo manca. Con i dati di prova questo elimina quattro chiamate a economia_commesse. Sono ancora necessarie le letture di ore e fasi.
- I confronti temporali non hanno mostrato un vantaggio apprezzabile disabilitando JIT. La configurazione è rimasta invariata. Le funzioni di stato patrimoniale e imposte richiedono ancora analisi specifica. La lettura diretta della vista dei costi non è consentita al ruolo di prova. I controlli economici usano le funzioni autorizzate.
- La dashboard consente l'aggiornamento manuale, mostra l'orario locale di lettura per fonte, segnala componenti di cassa mancanti e non richiede un esercizio parziale per un budget assente. Gli orari indicano la lettura da parte del gestionale, non la data di chiusura contabile.
- Controlli locali con 193 test su 17 suite, verifica TypeScript mirata, lint senza errori e un avviso preesistente. Entrambi gli script SQL di collaudo funzionano su PGlite. Per il ripristino includere anche le due implementazioni di cg_get_marginalita_commesse(uuid,integer,text). Prima dell'intervento sono state salvate le definizioni delle quattro funzioni interessate.
