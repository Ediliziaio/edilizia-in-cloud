# Edilizia in Cloud · Verifica dei listini del 13 dicembre 2026

**Esito parziale. Rilascio sospeso.** Lavoro locale sul ramo `codex/listini-1213`, base `57f4b4632` di origin/main. La copia principale aveva modifiche indipendenti ed è stata lasciata intatta. Nessuna modifica remota di dati, codice applicativo o schema. Le prove usano dati sintetici.

## 1. Architettura e verifiche iniziali

Il frontend React/TypeScript usa TanStack Query e il client Supabase. Le operazioni coinvolgono letture dirette soggette a RLS, funzioni PostgreSQL e flussi documentali separati. La verifica del server ha riguardato metadati, definizioni SQL e conteggi aggregati. Non è stato eseguito un censimento integrale di trigger, Edge Functions, log, ruoli e percorsi mobile.

- **Articoli.** Le famiglie e i modelli identificano il prodotto. Gli alias e gli ordini storici aiutano a riconoscerlo. Le voci dei listini fornitore alimentano i suggerimenti sulle righe d'ordine. Il carico usa scorte e movimenti. Il collegamento a una famiglia tramite identificativo è più sicuro del nome. Resta da formalizzare il rapporto tra voce commerciale e articolo per più fornitori e varianti.
- **Vendita.** La commessa identifica cliente e contratto. Le tariffe aziendali, quelle di appalto e le deroghe di cantiere alimentano i rapportini tramite la funzione privata di prezzo. Nel preventivo il selettore di contratto crea una riga valorizzata. La fatturazione e gli incassi hanno percorsi propri. La selezione da sola non registra incassi o fatture.
- **Ditte.** Il subappaltatore può avere squadre esterne e costi datati per tariffa. Il salvataggio richiama il ricalcolo del previsto per fasi delle commesse aperte con origine preventivo. Il contratto raccoglie misure, SAL, ritenute, anticipi e fatture. Il riepilogo deriva i valori dai documenti. La funzione di ricalcolo completa non è stata collaudata nel database ridotto.
- **Controllo economico.** Le statistiche della commessa e il riepilogo del contratto leggevano dati diversi per gli oneri. Il simulatore affianca la previsione dei costi a finire. È locale e non genera eventi di competenza.

La RLS risultava abilitata sulle 21 tabelle campionate
`appalto_contratti`, `appalto_tariffe`, `contratti_subappalto`, `listini_fornitore`, `listino_fornitore_voci`, `quote_items`, `sal_subappaltatori`, `subappaltatori`, `tariffa_costi_varianti`, `tariffe_aziendali`, `article_families`, `article_templates`, `documenti_fiscali`, `fatture_ricevute`, `order_external_teams`, `order_work_phase_voci`, `orders`, `product_aliases`, `subappalto_misure`, `warehouse_movements`, `warehouse_stock`. Serve ancora dimostrare i diritti effettivi per ruolo, inclusi esportazione, API e accesso ai margini.

Nelle interrogazioni aggregate si sono trovati zero casi per ciascun controllo eseguito. I controlli cercavano varianti senza tariffa della stessa azienda, tariffe di appalto senza contratto della stessa azienda, intervalli di variante invertiti, prezzi attivi a zero nelle tariffe cliente e nei costi ditta e gruppi di scorte duplicati per azienda, deposito e famiglia valorizzata. L'indice sulla famiglia non garantisce unicità. Questi risultati fotografano i dati al momento della lettura e non escludono duplicazioni semantiche.

## 2. Criticità, cause e interventi

|Gravità|Causa e rischio|Intervento locale e limiti|
|---|---|---|
|Alta|Creazione voce e costo ditta in richieste separate. Due editor potevano creare il primo prezzo o sovrascriversi.|Un'unica transazione, blocco per ditta, confronto con ID e costo letti, rifiuto di voci ripetute e controllo azienda/squadra. Il confronto richiede che il chiamante invii `atteso`. I client precedenti restano compatibili.|
|Alta|Un aggiornamento negato da RLS poteva interessare zero righe. Il ritiro alla decorrenza poteva cancellare il record.|Controllo del blocco e dell'esito. Ritiro per disattivazione. La correzione alla stessa decorrenza aggiorna ancora la versione in corso. Serve uno storico completo per autore e revisione.|
|Alta|Una descrizione simile poteva selezionare la tariffa sbagliata, anche per unità diverse.|Nella funzione privata precedenza al contratto associato, poi collegamento per ID, deroga di cantiere e decorrenza. Il ripiego sul nome richiede voce senza collegamento, nome normalizzato e unità compatibile. Più omonimi a pari priorità nello stesso contratto producono prezzo mancante. Restano da disciplinare sovrapposizioni fra più contratti e unità diverse su legami espliciti.|
|Alta|Listini cliente scaduti e valori di ripiego a zero o quantità uno.|Filtri di validità su contratto e tariffa, avvisi, controlli al passaggio al preventivo e origine conservata con prezzo iniziale, identificativi, data e modifica manuale. Nel selettore contrattuale si richiedono valori positivi e prezzo a centesimi. Omaggi e tariffe a quattro decimali richiedono gestione esplicita.|
|Alta|Oneri esclusi in alcuni riepiloghi e documenti ripetuti o rifiutati conteggiabili.|Calcolo condiviso del periodo e dell'imponibile, esclusione dei rifiuti e deduplicazione per ID nel riepilogo. Separati maturato non fatturato e residuo su approvato. Restano possibili compensazioni tra SAL diversi nel totale aggregato.|
|Alta|Identità articolo basata sul nome, righe con costi diversi accorpate, quantità OCR assente valorizzata a uno.|Uso della famiglia e dell'ID di riga, separazione dei costi, conferma bloccata senza quantità valida. Costi esclusi dalla richiesta se non visibili. Il filtro del client richiede comunque la protezione lato server.|
|Media|Suggerimenti per codice con unità incompatibile, prezzi incompleti e righe importate ambigue.|Filtro unità negli ordini, validazione colonne, prezzi e sconti, verifica esplicita dei suggerimenti incerti per la ditta, controllo dei doppioni nello stesso lotto. Nessuna fusione automatica.|
|Media|Limiti di lettura troncavano lo storico e i contratti. Il costo extra poteva essere difficile da distinguere dal margine.|Letture a pagine, separazione delle quantità nel simulatore, evidenza di perdita e costo extra, avviso di aumento nel carico. Mancano misure p95 su volumi reali.|

Il riferimento di un prezzario regionale resta separato dal costo interno. Tre prove dell'interfaccia sono state aggiornate per i selettori attuali, il caricamento delle fonti e questa distinzione. Non è stato introdotto alcun servizio AI.

## 3. Avanzamento documentato

|Modulo|Stato iniziale|Problemi|Risolti localmente|Test superati o evidenza|Completamento|
|---|---|---|---|---|---|
|Listino prodotti|Famiglie e scorte|Omonimi e prezzi diversi|Identità e carico|Carico e confezioni|Parziale, varianti e allegati da verificare|
|Listino manodopera|Tariffe e rapportini|Ore interne e vendibili distinte|Simulazione con quantità autonome|8 ore e vendita parziale|Parziale, costo pieno e presenze da riconciliare|
|Listino servizi|Analisi prezzi presente|Componenti di costo|Simulatore per lavorazione|Costi separati e perdita|Parziale, composizione persistita da verificare|
|Listino fornitori|Testate e voci|Input e unità|Validazione e suggerimenti|Parser e selezione|Parziale, associazioni multiple da completare|
|Listino subappaltatori|Varianti datate|Concorrenza e atomicità|RPC e editor|PostgreSQL e Chromium|Parziale, contratti e versioni complete da provare|
|Listino committenti|Contratti e deroghe|Validità e provenienza|Selezione e dati storici|SQL e preventivi|Parziale, ciclo attivo aperto|
|Integrazione commesse|Prezzo da più fonti|Omonimie|Gerarchia sulla RPC|PGlite|Parziale, altri chiamanti da uniformare|
|Integrazione SAL|Riepiloghi distinti|Oneri e duplicati|Totali e residui|SAL passivo sintetico|Parziale, emissione e approvazioni aperte|
|Integrazione contabile|Documenti collegabili|Rifiuti e rettifiche|Imponibile e TD04|Calcolo sintetico|Parziale, prima nota e incassi da provare|
|Controllo di gestione|Stime esistenti|Scostamenti|Simulazione isolata|Chromium e WebKit|Parziale, quadratura globale aperta|
|Automazioni|Matching e ricalcolo|Abbinamenti deboli|Controlli deterministici|Import e costi|Parziale, idempotenza fra canali aperta|
|UX/UI|Editor presenti|Avvisi e limiti|Avvisi, paginazione, simulatore|Componenti e viewport|Parziale, navigazione intera aperta|
|Sicurezza|RLS attiva sul campione|Scritture concorrenti e permessi|Verifica nella RPC|Ruoli sintetici|Parziale, matrice reale aperta|

## 4. Evidenze economiche riproducibili

In `src/test/logic/listiniEconomia.test.ts` i valori sono importi di prova al netto dell'IVA. Il margine diretto sottrae i costi dai ricavi. La marginalità rapporta il margine ai ricavi, il ricarico ai costi. Per denominatore nullo il simulatore lascia il rapporto indefinito. Il calcolo arrotonda le singole righe al centesimo.

|Scenario|Risultato atteso e riscontrato|
|---|---|
|1.000 unità, vendita 42 €, ditta 25 €, materiali 5 €, altri 2 €|42.000 € ricavi, 32.000 € costi, 10.000 € margine, 23,81% marginalità e 31,25% ricarico|
|400 unità su entrambi i lati|16.800 € ricavi, 12.800 € costi, 4.000 € margine|
|400 unità cliente, 420 ditta, 400 interne|500 € di costo aggiuntivo già incluso nei costi, 3.500 € margine. Nessuna differenza quantitativa calcolata per unità dichiarate diverse|
|8 ore interne a 22 € e 8 vendute a 38 €|176 € di costo, 304 € di ricavo simulato e 128 € di margine. Se vendute solo 4 ore il margine scende a −24 €|
|Contratto 18.000 €, stesso SAL da 5.400 € ripetuto e stessa fattura da 4.000 € ripetuta|5.400 € approvati, 1.400 € da fatturare, residuo da eseguire su approvato 12.600 €, 1.500 € pagati e 3.900 € residui sul netto SAL. Il residuo sulla fattura segue un'altra base|
|100 € di oneri, SAL contestato, fattura rifiutata, TD04 da 100 €|5.500 € approvati, 3.900 € fatturati netti, 1.600 € da fatturare|
|Confezione da 100 pezzi a 1.500 €, costo medio precedente 10 €|15 € al pezzo e segnalazione +50%. Una confezione a 10 € per 3 pezzi viene bloccata per evitare perdita di valore|

La prova dimostra l'assenza di doppio conteggio nel riepilogo passivo per documenti con lo stesso ID. Non dimostra l'unicità di eventi con ID diversi, di registrazioni sul ciclo attivo o di scritture fiscali. Il simulatore non legge le approvazioni e non sostituisce la quadratura del consuntivo.

## 5. Copertura dei 35 scenari richiesti

Le prove di componente usano adattatori o dati simulati. Il percorso browser-database è limitato alla scheda ditta con adattatore locale psql. Nessuno scenario è certificato integralmente nell'applicazione autenticata su uno schema Supabase completo.

|N.|Scenario|Evidenza disponibile e verifica ancora necessaria|
|---|---|---|
|1|Articolo|Carico simulato. Creazione completa da verificare|
|2|Più fornitori|Suggerimenti e listini separati. Collegamento persistente da provare|
|3|Listino manodopera|RPC con tariffa sintetica. Creazione da modulo personale aperta|
|4|Ore da rapportino|Test di regressione su rapportini. Registrazione autenticata aperta|
|5|Costo manodopera|Calcolo 176 € verificato. Costo pieno da busta paga aperto|
|6|Lavorazione composta|Simulazione e prove di analisi. Creazione e salvataggio aperti|
|7|Listino ditta|Chromium a 375 px e PostgreSQL, creazione, modifica e CSV. Auth e PostgREST sostituiti|
|8|Listino cliente|Contratti sintetici e selettore. Creazione reale aperta|
|9|Entrambi sulla commessa|Da provare con i due contratti persistiti insieme|
|10|Prezzi differenti|Calcolo indipendente e funzione di vendita. Abbinamento completo aperto|
|11|Quantità eseguite|Dati simulati. Registrazione sul libretto aperta|
|12|Approvazioni|Stati simulati. Transizioni indipendenti aperte|
|13|SAL attivo|Generazione aperta|
|14|SAL passivo|Riepilogo provato su dati preparati. Generazione aperta|
|15|Fattura ditta|Riconciliazione verificata. Ricezione aperta|
|16|Fattura cliente|Emissione in ambiente di prova aperta|
|17|Pagamento parziale|Importo sintetico verificato. Registrazione da scadenziario aperta|
|18|Incasso parziale|Percorso completo aperto|
|19|Modifica prezzo|Editor ditta e PostgreSQL con persistenza verificata|
|20|Storico|25 € a gennaio fino al 28 febbraio, 28 € da marzo. Documenti consolidati da verificare|
|21|Variante contrattuale|Da collaudare con autorizzazione e revisione|
|22|Nota di credito|Imponibile TD04 verificato. Registrazione aperta|
|23|Import massivo|CSV su ditta e parser. Grandi volumi prodotti, PDF, Excel e OCR da provare insieme|
|24|Duplicati|Controlli sul lotto e rollback SQL. Nuovo invio fra canali aperto|
|25|Articolo su più commesse|Ripartizione effettiva da provare|
|26|Quantità diverse|420 contro 400 simulati. Approvazioni persistite aperte|
|27|Marginalità|Formule verificate. Consuntivo da quadrare|
|28|Duplicazione costi|ID ripetuti nel riepilogo passivo verificati. Intero giornale aperto|
|29|Duplicazione ricavi|Da verificare su SAL, rettifiche e fatture attive|
|30|Utenti e aziende|Permessi sintetici, RLS locale e tariffa di altra azienda. Matrice reale aperta|
|31|Prezzo assente o scaduto|Funzione SQL e test dei selettori. Tutti i flussi aperti|
|32|Mobile|Viewport di componenti. App completa e dispositivi fisici aperti|
|33|Concorrenza|Due sessioni PostgreSQL sul primo prezzo ditta. Altri editor da verificare|
|34|Annullamenti|Rollback SQL, ritiro versione, contestazione e rifiuto. Storni completi aperti|
|35|Coerenza riepiloghi|Statistiche e dettaglio passivo confrontati. Quadratura contabile generale aperta|

## 6. Vincoli per il rilascio e ripristino

Il gestore dei branch Supabase riportava `MIGRATIONS_FAILED` su main già prima della pubblicazione di questi interventi. Lo stato non prova da solo un disservizio. Alcune definizioni remote differiscono dalle migrazioni locali, fra cui il controllo di accesso ai costi e il ricalcolo del previsto. Gli altri ambienti individuati sono dedicati ad attività differenti. Non è stato impiegato alcun dato cliente per le prove di scrittura.

1. Ricostruire un ambiente isolato completo allineato alla versione remota. Verificare lo storico di migrazioni, confrontare definizioni, dipendenze, privilegi e policy. Salvare le definizioni precedenti delle due funzioni con owner e grant, e predisporre un punto di ripristino.
2. Applicare prima `20290902110000_listino_ditta_atomico.sql` e poi `20290902111000_prezzo_commessa_unita_e_ambiguita.sql`. Entrambe sostituiscono funzioni. Non eseguono riscritture massive delle tabelle. La seconda dipende dalle funzioni di normalizzazione esistenti. Verificare compatibilità dei client precedenti e ruolo dei chiamanti.
3. Distribuire il frontend solo dopo il backend. Il vecchio endpoint non crea le nuove voci insieme al prezzo. Completare i test autenticati, la verifica TypeScript e le prove di carico prima del rilascio. Controllare i log per errori RLS, conflitti, richieste RPC e tempi di risposta. Verificare importi prima e dopo su scenari sintetici.
4. In caso di regressione sospendere le scritture coinvolte, tornare al frontend precedente e ripristinare in transazione le definizioni SQL prelevate dall'ambiente di destinazione con i relativi privilegi. Verificare costi, validità, origine e conteggi. Conservare le righe valide create nel frattempo. Correggere singoli eventi anomali con rettifiche tracciate. Il rollback di rilascio non è stato eseguito.

Rimangono inoltre da verificare la disponibilità e le licenze dei prezzari DEI, i flussi regionali completi, le revisioni massive con anteprima, gli export filtrati, le conversioni non a pezzi, le consegne dirette, i resi, l'IVA indetraibile, i costi per qualifica e maggiorazioni, il collegamento per evento tra ore, DDT, SAL e fatture, il confronto storico fra controparti e tutte le azioni rapide. Il simulatore utilizza etichette italiane.

## 7. Registro delle prove e decisioni

- Il commit `dd83289ad` contiene le due migrazioni locali, le correzioni applicative, il simulatore e le prove iniziali. Per i prodotti è stata aggiunta una seconda lettura della famiglia nel deposito prima di creare una scorta. In caso di articolo già presente il selettore chiede conferma sulla scorta trovata. Non c'è ancora una garanzia transazionale contro due creazioni simultanee da canali diversi.
- Il commit `761ad3d19` estende la creazione manuale a giornata, mese, kg e km con la stessa conversione dell'importazione. Il test di browser controlla la persistenza di `gg`.
- Il commit `7f817a2cb` copre anche paginazione del committente, portabilità del simulatore e collisioni sul ciclo attivo.
- Vitest ha superato 1.894 verifiche su 149 file nel gruppo principale. I successivi gruppi mirati comprendono 88 verifiche su 9 file di magazzino e lingue, 47 su 6 file per ditte e abbinamenti, 3 sul nuovo hook del committente. I gruppi si sovrappongono e non vanno sommati. jsdom ha segnalato navigazioni tra documenti non implementate.
- Il nuovo test del committente prova la tariffa in posizione 251, gli estremi inclusivi della decorrenza, il filtro per azienda, l'assenza di contratti in vigore e un errore nella seconda pagina. Il resolver dei rapportini è provato con PGlite e dati sintetici. Il motore copre i percorsi descritti nella sezione 2. La priorità universale su tutti i moduli rimane aperta.
- La prova isolata di PostgreSQL usa due sessioni, un socket privato e permessi sintetici. La creazione concorrente rifiuta il secondo prezzo obsoleto. Un divieto RLS in aggiornamento non crea una nuova versione. Un errore a metà import annulla anche la nuova voce. La scheda React in Chromium a 375 px con CSS compilato crea a 12,50 €, aggiorna a 15,25 € e importa da CSV a 8,50 €. L'adattatore locale simula il trasporto dati e non riproduce i filtri di PostgREST.
- **Scenario 29.** Su PostgreSQL sono stati eseguiti i trigger, il registro e la guardia di lettura estratti dalla migrazione `20290803092100`. Una fattura nativa A-123 e una importata con spazi e minuscole generano una sola collisione da verificare. La lettura solleva P0001, impedendo il totale ambiguo. Bozza, altra azienda e nota di credito omonima non generano il conflitto. L'annullamento sblocca la lettura. Scarto e rimozione aggiornano il registro. Si tratta di una prova della barriera contro duplicazioni, non dell'emissione fiscale, né dell'intera vista di produzione.
- Il simulatore ha superato in Chromium e WebKit i controlli a 375, 768 e 1.280 px con CSS compilato, assenza di scorrimento orizzontale, quantità indipendenti, disattivazione del confronto e azzeramento. Firefox ha superato il tempo di avvio e registrato un errore grafico del compositor. Nessuna certificazione su Firefox.
- TypeScript mediante API del compilatore con le opzioni del progetto ha prodotto zero errori sintattici e semantici nei 35 file TypeScript modificati inclusi dal progetto. I dizionari esclusi dal progetto sono coperti dalle prove linguistiche. Il controllo completo con tsc e il tentativo con compilatore nativo sono stati interrotti per pressione di memoria. ESLint mirato ha segnalato zero errori e nove avvisi fra dipendenze di hook, esportazioni, parametri non usati e tipi espliciti any. I file aggiornati successivamente sono stati ricontrollati. Il lint globale non è certificato. Controllo degli spazi con Git superato.
- Dipendenze installate da bun.lock in modalità congelata. npm audit non ha trovato il lockfile npm. Non è stato generato un secondo lockfile. Nessuna certificazione delle dipendenze.

### Comandi principali di riproduzione

Richiedono le dipendenze installate, i browser Playwright, PostgreSQL 17 nel PATH e, per la resa grafica, gli stili in dist. Il database temporaneo viene distrutto alla fine della prova.

```sh
bash scripts/prove-db/listino-ditta-isolato.sh --browser
node scripts/prova-simulatore-listini.mjs chromium
node scripts/prova-simulatore-listini.mjs webkit
node_modules/.bin/vitest run --maxWorkers=3 listino appalto subappalt committente lavoroAppaltatore salSub financialPaymentPropagation contrattoSub ditteLavori costoDitta prezzario laborEconomics analisiPrezzo rendicontiGiornalieri listiniEconomia PurchaseOrderItemRow ddtCostoMedio ddtConsegnaCantiere ddtIntegritaMagazzino ddtQuantitaPerUnita campoPresenzeDaRapportini collegaDdtFattura listinoCaricoConfezioni caricoConfermaP1 caricoRapidoNuovaSessione caricoSerialiConferma prelievoConfermaP1 uscitaCommessaPreselezionata articoliScansionatiIdentita materialiPrenotatiPrelievo ufficioLingua rapportiniPrezzoListino
node_modules/.bin/vitest run --maxWorkers=2 abbinamentoListino listinoDitta listinoCommittenteValidita
node_modules/.bin/vitest run --maxWorkers=2 verificaCollisioniFatture fattureRicevuteSaldi margineCommessa costiNascostiCommessa ripartizioneQuantitaFattura ripartizioneFattura ricaviSoloDalleFatture ricaviCostiPerMese fattureNativeNeiRicavi fatturaDalSalImportoEsatto
PRERENDER_PORT=46591 npm run build
```

### Esito delle verifiche finali

Il gruppo contabile aggiuntivo ha superato **124 test su 13 file**. Include controlli di regressione sulle migrazioni, interfacce di ripartizione fattura, collisioni e calcoli. Alcuni test controllano il testo SQL. La prova separata su PostgreSQL descritta sopra esegue i trigger.

La prima esecuzione della build ha trovato occupata la porta 4173. Una prova sulla porta alternativa senza configurazione Supabase ha generato 249 pagine senza H1. Con le due variabili pubbliche Vite per Supabase e porta 46591, `npm run build` è terminato con codice 0. La verifica su 250 pagine ha segnalato 248 esiti positivi, zero errori e due avvisi. La pagina dell'app ha titolo Open Graph diverso e canonical assente, un articolo del blog ha titolo di 77 caratteri. Gli artefatti PDF rigenerati sono stati esclusi dalle modifiche. La build è partita prima degli ultimi ritocchi al selettore di magazzino e alle unità della ditta. Questi sono stati verificati separatamente. Ripetere la build sull'esatto commit candidato prima della pubblicazione.

**Deploy non eseguito.** Nessun push, nessuna migrazione remota, nessun invio al sistema di interscambio. Non sono disponibili verifiche successive al rilascio. Restano bloccanti la verifica dell'ambiente remoto, i controlli globali e gli scenari integrali descritti nelle sezioni 5 e 6.

## 8. File modificati

Elenco dei 48 file di codice, database e prova rispetto alla base, oltre a questo report.

- `scripts/prova-simulatore-listini.mjs`
- `scripts/prove-db/listino-ditta-browser.mjs`
- `scripts/prove-db/listino-ditta-isolato.sh`
- `src/components/controllo-gestione/SimulaLavorazione.tsx`
- `src/components/controllo-gestione/tabs/TabCommesse.tsx`
- `src/components/marketing/preventivi/VociContrattoDialog.tsx`
- `src/components/orders/PurchaseOrderItemRow.tsx`
- `src/components/subappaltatori/ContrattiSubappalto.tsx`
- `src/components/subappaltatori/ImportaListinoDittaDialog.tsx`
- `src/components/subappaltatori/ListinoDitta.tsx`
- `src/components/suppliers/ListinoFornitoreTab.tsx`
- `src/components/warehouse/CaricoRapidoSheet.tsx`
- `src/components/warehouse/ManualArticleAdder.tsx`
- `src/hooks/useListinoCommittente.ts`
- `src/hooks/useOrderSubcontractStatistics.ts`
- `src/lib/campo/lingua/dizionari/arEG.ts`
- `src/lib/campo/lingua/dizionari/arMA.ts`
- `src/lib/campo/lingua/dizionari/de.ts`
- `src/lib/campo/lingua/dizionari/en.ts`
- `src/lib/campo/lingua/dizionari/es.ts`
- `src/lib/campo/lingua/dizionari/fr.ts`
- `src/lib/campo/lingua/dizionari/ro.ts`
- `src/lib/campo/lingua/dizionari/sq.ts`
- `src/lib/controlloGestione/simulaLavorazione.ts`
- `src/lib/listino/listinoFornitore.ts`
- `src/lib/magazzino/quantitaMovimento.ts`
- `src/lib/orders/subcontractStatistics.ts`
- `src/lib/preventivi/preventiviCommittente.ts`
- `src/lib/subappaltatori/importaListinoDitta.ts`
- `src/lib/subappaltatori/listinoDitta.ts`
- `src/lib/subappaltatori/riconciliazioneContratto.ts`
- `src/pages/azienda/CreateLavoroAppaltatore.tsx`
- `src/pages/azienda/marketing/QuoteBuilder.tsx`
- `src/test/logic/importaListinoDitta.test.ts`
- `src/test/logic/listiniEconomia.test.ts`
- `src/test/logic/listinoFornitore.test.ts`
- `src/test/logic/rapportiniPrezzoListino.test.ts`
- `src/test/ui/edili/listinoPerCapitoloNelSelettore.test.tsx`
- `src/test/ui/edili/scegliListinoRigaEsistente.test.tsx`
- `src/test/ui/importaListinoDittaDialog.test.tsx`
- `src/test/ui/listinoCaricoConfezioni.test.tsx`
- `src/test/ui/listinoCommittenteValidita.test.tsx`
- `src/test/ui/listinoDitta.test.tsx`
- `src/test/ui/listinoFornitoreValidita.test.tsx`
- `src/test/ui/preventiviCommittente.test.tsx`
- `src/test/ui/prezzarioRegionaleImport.test.tsx`
- `supabase/migrations/20290902110000_listino_ditta_atomico.sql`
- `supabase/migrations/20290902111000_prezzo_commessa_unita_e_ambiguita.sql`
