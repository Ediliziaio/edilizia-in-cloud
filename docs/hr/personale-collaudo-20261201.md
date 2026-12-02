# Personale e HR — implementazione e collaudo locale, 1 dicembre 2026

## Stato e versione

Intervento locale sul worktree `hr-integrato-20261201`, branch `codex/hr-integrato-20261201`, base `dd47babf7a98756b983b49b2c1013d6b4471d134`. Baseline immutabile: `531124521c7b4d82417f5b74690a47b4c5abca77`. Le modifiche materiali/DDT sopraggiunte su main sono state integrate a tre vie; i conflitti nel lock delle dipendenze sono stati risolti conservando il lock di main. Durante il collaudo il riferimento locale di main è avanzato ulteriormente a `ec5d8e1c0`: riallineare prima di un eventuale rilascio, senza sovrascrivere il lavoro altrui.

**Collaudo locale con riserve: non è un via libera alla produzione.** I test funzionali e la revisione indipendente sono positivi; il lint globale è passato senza regressioni; anche la build completa finale è passata; il controllo generale dei tipi è passato con zero errori (vedere registro delle verifiche). Non sono stati creati commit, push o deploy. Nessuna registrazione contabile, finanziaria, di personale o di magazzino aziendale è stata modificata. Nessun servizio a pagamento attivato e nessuna chiamata AI a pagamento eseguita.

## Architettura preservata e dipendenze

Le ore dell'ufficio e quelle del Campo continuano a confluire nei rapportini nativi. Approvazione, storno, giornale, assegnazioni di commessa/fase e tariffa storica rimangono le fonti economiche canoniche. Non vengono sommate ore HR, timbrature e rapportini come se fossero lavori distinti. I rendiconti al cliente restano il sistema esistente, separato da costi, fatture e incassi.

Flusso: Personale/HR → registro/rapportini → approvazione → snapshot del costo storico → commessa/fase → griglia mensile/controlli → chiusura e revisione → esportazione. Spese di trasferta → stesso giustificativo → costo di commessa/nota spese nativa. Rendiconto al cliente → confronto delle ore sullo stesso periodo. Rettifica → storno e riapprovazione canonica → invalidazione delle letture interessate.

## Tabella 1 — copertura funzionale

| Area richiesta | Implementazione effettiva | Prova ed eventuale limite |
|---|---|---|
| Squadre, persone, giorno/periodo | Anteprima e scrittura individuale con UUID stabile, ore modificabili per persona, esito/retry per riga | Squadra di 10 persone; ripetizione senza duplicati; esito parzialmente fallito |
| Griglia mensile | Persona × giorno, dettaglio provenienze, filtri persona/reparto/sede/squadra/commessa | Browser 375/768/1280 px; la sede è quella attuale dell'anagrafica |
| Assenze parziali | 4 ore lavoro + 4 permesso; conflitti matematici indipendenti dal flag manuale | 23+4 rifiutato, chiusura e CSV segnalano l'anomalia |
| Tipologie ore | Ordinarie e straordinarie native, metadata notturno/festivo/trasferta/formazione/interno | 8+2 = 10; nessuna maggiorazione o regola contrattuale inventata |
| Trasferte | Partenza/destinazione, minuti e km facoltativi, tipologie di spesa e flusso offline esistente | Importo della spesa unica fonte del costo; nessuna trasformazione automatica in ore lavorate |
| Lavorato vs fatturabile | Pannello mensile nella manodopera: ore approvate, costo storico e rendiconto confermato | 10h/€250 contro 8h/€360 netto = €110; a corpo €1.000 su costo €750 = €250, senza inventare ore vendute |
| Previsione vs consuntivo | Confronto delle ore in fasi/commessa, riuso del piano nativo, residui non attribuiti separati | 20/18, 40/48, 30/25 = 90 previste/91 effettive; dato mancante distinto da zero |
| Anomalie | Verifiche con collegamenti a richiesta/profilo/giornata/rapportino | Orfane, assenze incompatibili, ore non attribuite, calendario/impiego e profili ambigui |
| Rapporti anonimi | Quote senza nomi visibili, originale conservato, assegnazione successiva senza cambiare il totale | 3×8 = 24; un rapporto misto non presenta più un costo/margine completo |
| Chiusura/rettifica | Snapshot e revisione, riapertura con motivo, protezione del mese anche in modalità replica | La tariffa nuova non rivalorizza un mese chiuso; rettifica fallita dopo storno annulla l'intera transazione |
| Storico anagrafiche | Consultazione cessati; snapshot squadra sui nuovi rapporti; ambiguità bloccante in prechiusura | Nessuna ricostruzione arbitraria delle vecchie squadre; accorpamento assistito non implementato |
| Subappalti | A giornata riusa la misura con unità giornata; SAL coperti solo dalle quote effettivamente collegate | 2,5 giornate × €160 = €400; fatture di altri lavori non chiudono il SAL |
| Operazioni massive | Anteprima, permessi, versioni, esito per riga, retry idempotente | Nessun totale globale di successo se singole righe falliscono |
| Export destinatari | Consulente, responsabile cantiere, titolare, singolo dipendente; periodo e revisione | CSV reali scaricati nel browser; costi mascherati; periodo dell'Excel nativo corretto |
| Integrazione e sicurezza | SQL unico, ruoli e tenant, atomicità, concorrenza, immutabilità dei documenti confermati | Nuova migrazione applicata due volte su fixture PostgreSQL; nessun test distruttivo in produzione |

## Tabella 2 — difetti individuati e risolti

| Gravità | Difetto | Effetto precedente | Correzione/evidenza |
|---|---|---|---|
| Alta | Permessi costo individuale insufficienti | La sola visibilità HR poteva consentire accesso/modifica a tariffe | Diritto HR + costi e diritto di scrittura; controlli anche sul server e su dati in cache |
| Alta | Due creazioni concorrenti della scheda | Possibile duplicazione del dipendente | Lock del profilo e verifica PostgreSQL multiprocesso |
| Alta | Spese con riferimenti non verificati | Commessa/nota spese esterna o falsa riuscita su zero righe | Tenant, visibilità, riferimenti riservati, esito effettivo, retry con stesso UUID |
| Media | Export Excel ignorava il filtro | Periodo errato e zero ore per squadra con autore a zero | Fonte filtrata, totale delle presenze effettive 3×8 = 24 |
| Media | Prechiusura UI e server divergenti | Orfane ignorate, assunzione fuori mese conteggiata | Stesso preflight server, periodo e calendario coerenti |
| Alta | Mese chiuso rivalorizzato dal recupero | Il recupero bypassava i trigger ordinari | Guardia ALWAYS e lock condiviso; esclusione dei mesi chiusi prima della scrittura |
| Alta | Costi/SAL di lavori diversi sommati | Copertura di SAL non realmente fatturati | Relazioni della prestazione/contratto e quote della fattura |
| Alta | R1: snapshot parziale considerato completo | Ore anonime omesse e margine troppo alto | Copertura per persona/quota, totale non determinabile e CSV titolare incompleto |
| Alta | R2: rapportino rendicontato ancora modificabile | Ore spostate dopo conferma del documento | Tutti i collegamenti nativi: riga, testata e ponte; guardia comune anche editor/storno/delete |
| Alta | R3: quote duplicate della stessa persona | 3+5 diventava 16h nel personale e 10h nel registro | Somma per persona prima di join/Map; atteso 8h/€200 verificato |
| Alta | R4: recupero da prima quota esteso a tutte | Registro e snapshot economici discordanti | Delta per quota e fase, rimozione flag, sola tariffa valida alla data |
| Alta | R5: rettifica eliminava un conflitto certo | 23h+4 permesso poteva superare la prechiusura | Vincolo e preflight indipendenti dal flag, stesso controllo nell'export |
| Alta | R6: ricavo lordo confrontato con costo netto | IVA compresa gonfiava il margine del nuovo pannello | Helper IVA nativo: €439,20 lordo → €360 netto, costo €250, margine €110; stessa configurazione corrente della commessa |
| Media | Cache dopo cambio IVA | Ritorno immediato al confronto con il margine precedente | Invalidazione della vista economica al salvataggio IVA |
| Alta | Deadlock tariffa/registrazione ore | SQLSTATE 40P01, scrittura ore annullata | Ordine dei lock/compatibilità delle righe; stesso race conclude entrambe le sessioni |
| Media | Profili sovrapposti | Griglia lasciava fuori ore senza ostacolo specifico | Controllo anche storico senza snapshot; impieghi consecutivi e presenze zero non vengono bloccati |


Le riproduzioni R1–R6 riguardano il codice locale in collaudo, incluse le nuove funzioni e il recupero dei costi ereditato dal sistema esistente. Non sono una prova di errori nei dati reali delle aziende. Le nuove funzioni di questa attività non sono state pubblicate.

I cinque difetti R1–R5 sono stati trovati e ritestati da un revisore distinto dagli implementatori. Il suo report e le prove PostgreSQL sono negli artefatti del collaudo.

## Database, frontend e backend

Migrazione nuova: `supabase/migrations/20290730100000_hr_registro_mensile_economia.sql`, SHA-256 `798f220e26d8731ee7e93d8c353bde615aba0d6f282f9897f5b8a956ac4782fb`. Generata prima con Supabase CLI, poi collocata dopo le dipendenze già presenti fino al 20290729120000, senza rieseguire la storia esistente.

Aggiunge metadata/idempotenza del registro nello schema privato, estende metadata di viaggio sulle spese esistenti, aggiorna funzioni e guardie native; non bonifica dati aziendali. Le quattro proposte in `docs/sql-proposte/hr-*.sql` sono le sorgenti della migrazione e devono restare identiche alle sue quattro sezioni. È obbligatorio mantenere l'ordine permessi/costi → registro → mensile → confronto ore.

Il ricavo del confronto manodopera viene ricondotto all’imponibile riutilizzando `rendiconto_iva_commessa` (IVA aggiunta, compresa, inversione contabile, nessuna aliquota). Si applica l’impostazione corrente della commessa, come nel rendiconto nativo; non è una ricostruzione dell’IVA storica di ciascun documento e non modifica SAL o fatture. La funzione fiscale non viene invocata senza il permesso sugli importi.

Frontend: Personale/HR, rapportini e spese Campo, manodopera e fasi della commessa, rendiconti e invalidazione della cache. L'estrazione AI dei rapportini conserva quote aggregate e provenienza senza inventare nominativi. Il provider AI esistente non è stato cambiato; non sono necessarie chiamate AI per ore, costi, chiusure, controlli o export.

## Tabella 3 — performance e limiti della misura

| Misura | Prima | Dopo | Condizioni |
|---|---|---|---|
| Registro su 10.000 rapportini | 3.46 ms | 8.94 ms | Mediana 5 passaggi Bun, 1.000 persone, dati sintetici già in memoria |
| Nuova griglia mensile | Non esisteva | 7.74 ms | Stesso dataset; 10.000 righe e 1.000 profili conservati |
| Deadlock ore/tariffa | 40P01 | Due esiti 0 e costo €400 | PostgreSQL 17 locale, due sessioni concorrenti sullo stesso dipendente/mese |
| Tempo utente UI → database | Non misurato | Non misurato | Browser usa hook di test, non una Supabase remota |
| Build completa/tipi globali | Non completati come baseline | Build passata; TypeScript 0 errori | Baseline tipi scaduta dopo 45 minuti di attesa su lock altrui; build baseline interrotta dopo oltre 50 minuti |

Il registro esegue più controlli e aggregazioni rispetto a prima ed è più lento nel microbenchmark, pur restando sotto 10ms nel campione. Non è una misura della latenza del database né una dimostrazione di scalabilità in produzione. Nessuna percentuale di accuratezza, risparmio o copertura globale viene dedotta dai dati sintetici.

## Verifiche ed evidenze

- Suite funzionale finale: **70 file, 752 test superati**, Node 24, due worker, timeout 30 secondi compatibile con le scansioni del repository. Include le regressioni IVA e il cambio impostazione nell’editor. Il primo avvio accidentale del runner sotto Bun è stato scartato: un caricamento di Zod incompatibile e timeout sotto carico; la ripetizione usa lo stesso runtime Node della CI. Non sommare i conteggi delle ripetizioni.
- Revisione indipendente: 52 test in 6 suite sulla prima versione corretta; ulteriori prove sulla variante finale per overlap dei profili, rapporti storici, impieghi consecutivi e zero ore. Addendum IVA e cache: 46/46 test in cinque file sulla variante finale.
- PostgreSQL 17 nativo: nuova migrazione applicata due volte nella stessa fixture; concorrenza reale multiprocesso. Il digest finale 798f220e è stato rieseguito su PostgreSQL 17: entrambe le applicazioni e la prova concorrente sono riuscite (due esiti 0, due rapportini, costo €400). La variante finale è stata rieseguita anche in PGlite.
- Caso IVA aggiunto: 24 test SQL/UI superati in tre suite, incluso arrotondamento sul totale e assenza di accesso finanziario.
- Chromium e WebKit reali: griglia, dettaglio, rettifica, download CSV e registro squadra a 375/768/1280. Nessun errore JavaScript; richieste verso servizi esterni bloccate preventivamente. I componenti e gli stili sono quelli applicativi, i dati e gli hook remoti sono simulati.
- Firefox: il binario scaricato non avvia il proprio profilo temporaneo in questo ambiente; non considerato collaudato. Non è stato osservato un errore dell'app.
- Build completa: esito 0 su Node 24, heap 12 GB come in CI; 248/248 rotte prerenderizzate, zero errori di verifica e due avvisi. Ultima esecuzione build: 219.13s. La coda iniziale sul controllo altrui non è latenza applicativa; il prerender ha richiesto la porta loopback non disponibile nel sandbox, poi abilitata per il solo collaudo.
- Lint globale: esito 0, 733 errori pregressi e 3.490 avvisi, nessuna nuova violazione per file/regola. La baseline non è stata aumentata.
- Typecheck mirato delle modifiche, dei test e delle dipendenze importate: esito 0. Deno check delle due funzioni server modificate, con lock frozen e soli moduli già in cache: esito 0. Il controllo generale `typecheck:ci` è passato con zero errori e soglia invariata (765,88s); è una verifica distinta da quella mirata.
- Dipendenze installate in `node_modules` isolato con il lock dell'ultimo main; audit finale senza advisory. Le due dipendenze segnalate nella baseline erano già state corrette dalle altre modifiche di main e sono state preservate.
- Gli errori iniziali dei test di organizzazione erano presenti anche nella baseline: mock dei permessi aggiornato per il diritto di modifica già richiesto. I test che scandiscono l'intero repository richiedono un timeout compatibile con il carico locale; nessuna asserzione rimossa.

Cartella artefatti: `/Users/andriciuc/outputs/hr-collaudo-20261201/`. Contiene log integrali, benchmark, screenshot, CSV scaricati, harness del browser, report indipendente e baseline. I dati sono sintetici.

L’export consulente legge le giornate HR consolidate e le causali; l’export cantiere legge i rapportini. Il passaggio completo va verificato con le modalità operative aziendali sull’istanza Supabase di collaudo, mantenendo distinte le fonti.

## Funzionalità ancora da sviluppare o da validare

1. Accorpamento assistito di due anagrafiche già popolate e gestione separata dei rapporti di impiego successivi: richiede ricostruzione delle relazioni e simulazione prima di qualsiasi modifica, non semplice matching del nome.
2. Catalogo aziendale configurabile delle causali e maggiorazioni contrattuali per notturno/festivo/trasferta: la classificazione è disponibile, non vengono applicate maggiorazioni prive di regole aziendali verificate.
3. Export unico del titolare con budget, costi ditte e margine della medesima finestra temporale: il prospetto corrente esporta la manodopera del periodo e collega l'Economia nativa, senza riutilizzare totali di tutta la vita della commessa come mensili.
4. Download di una specifica revisione storica della chiusura: le fotografie sono protette nel database, i CSV di questa versione usano i dati e la revisione correnti.
5. Storico sede/squadra prima degli snapshot e maggiorazioni contrattuali storiche non presenti: non ricostruiti arbitrariamente.
6. Collaudo su un'istanza Supabase completa con tutte le migrazioni/RLS, utenti aziendali di prova e Storage. Le fixture locali non riproducono l'intero gestionale e non sostituiscono questa verifica.
7. Riallineamento con il main avanzato durante il collaudo e ripetizione dei controlli eventualmente interessati dal nuovo diff. Build, lint e TypeScript sono già stati eseguiti sulla base locale documentata.

## Rilascio e ripristino — solo dopo autorizzazione

La build locale di collaudo usa Node 24 verificato via SHA-256 dal sito ufficiale e `BUILD_HEAP_MB=12288`, come la CI. Le variabili frontend puntano a un backend loopback non operativo e contengono una chiave fittizia; il prerender usa una porta libera. L’artefatto locale non è destinato alla distribuzione. La build di produzione dovrà essere ricreata dal sorgente con la configurazione reale già prevista dalla pipeline.

Prima del rilascio: riallineare il diff con l'ultimo main, concludere i controlli globali, rieseguire il replay della migrazione su istanza completa e rivedere il diff. Applicare la migrazione prima del frontend: il codice delle spese legge colonne nuove e le nuove RPC devono esistere. Verificare poi i permessi con ruoli di prova e una sola pubblicazione su main, senza branch remoti di anteprima non richiesti.

In caso di errore dopo applicazione dello schema: sospendere il nuovo frontend e ripristinare il codice precedente, conservando dati e metadata additivi. Non eliminare le tabelle private di idempotenza né gli snapshot se sono stati usati. Non ripristinare le vecchie funzioni vulnerabili sui costi o sui permessi. Correggere in avanti le funzioni interessate con una nuova migrazione transazionale; su un mese chiuso usare la riapertura autorizzata, mai un bypass dei trigger. Le eventuali operazioni già effettuate vanno rettificate attraverso i flussi nativi, non con una bonifica SQL indiscriminata.

## Coordinamento e misure dei modelli

Tre sottoagenti Codex di implementazione con ownership distinta (`gpt-6.2-sol`) e un revisore indipendente (`gpt-6.2-astra`), poi integrazione da parte del coordinatore. I modelli Claude indicati come preferenza nel documento non erano disponibili fra i modelli delegabili. Non sono disponibili misure affidabili dei token/costi delle singole deleghe; non vengono inventate. Nessun costo AI è stato addebitato per elaborare documenti aziendali in questa attività.
