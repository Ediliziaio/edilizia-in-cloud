# Edilizia in Cloud · Verifica dei listini del 13 dicembre 2026

**Report prima del rilascio.** Tutti i 35 casi di laboratorio sono passati. La sezione 6 indica i limiti di copertura ancora aperti. Lavoro sul ramo `codex/listini-1213`, base iniziale `57f4b4632`, aggiornato a `d4bd6395d` di origin/main. La copia principale aveva modifiche indipendenti ed è stata lasciata intatta. Nessuna scrittura sui dati dei clienti per i collaudi. Le prove usano dati sintetici.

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
|Listino servizi|Analisi prezzi presente|Componenti di costo|Simulatore per lavorazione|Costi separati e perdita|Parziale, consumi reali da riconciliare|
|Listino fornitori|Testate e voci|Input e unità|Validazione e suggerimenti|Tre fornitori su un articolo|Parziale, associazioni multiple da completare|
|Listino subappaltatori|Varianti datate|Concorrenza e atomicità|RPC e editor|PostgreSQL e Chromium|Parziale, revisioni massive aperte|
|Listino committenti|Contratti e deroghe|Validità e provenienza|Selezione e dati storici|Preventivi e SAL fatturato|Parziale, altre deroghe aperte|
|Integrazione commesse|Prezzo da più fonti|Omonimie|Gerarchia sulla RPC|PGlite|Parziale, altri chiamanti da uniformare|
|Integrazione SAL|Riepiloghi distinti|Oneri e duplicati|Totali e residui|SAL attivo e passivo via API|Parziale, interfacce da verificare|
|Integrazione contabile|Documenti collegabili|Rifiuti e rettifiche|Imponibile e TD04|NC, pagamenti e incassi|Parziale, prima nota da verificare|
|Controllo di gestione|Stime esistenti|Scostamenti|Simulazione isolata|Chromium e WebKit|Parziale, quadratura globale aperta|
|Automazioni|Matching e ricalcolo|Abbinamenti deboli|Controlli deterministici|Import e costi|Parziale, idempotenza fra canali aperta|
|UX/UI|Editor presenti|Avvisi e limiti|Avvisi, paginazione, simulatore|Componenti e viewport|Parziale, navigazione intera aperta|
|Sicurezza|RLS attiva sul campione|Scritture concorrenti e permessi|Verifica nella RPC|RLS fra due aziende|Parziale, matrice reale aperta|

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

Tutti i 35 casi sotto sono stati eseguiti nel laboratorio. È una sequenza con stato condiviso e riscontri persistenti. I casi usano GoTrue, PostgREST e PostgreSQL in Docker senza accesso di rete esterno. GoTrue ha un proprio database, le identità sintetiche sono replicate nel database applicativo durante l'inizializzazione. I test agiscono poi come utenti autenticati. Il caso 32 esegue il componente reale in Chromium, con contesti di sessione, permessi, lingua e trasporto locale adattati. Gli altri casi passano dalle API. La prova non copre 35 percorsi dalla pagina di login, né dispositivi fisici, banche, SDI o altri servizi esterni.

|N.|Scenario|Riscontro nel laboratorio|
|---|---|---|
|1|Articolo|Famiglia e articolo persistiti e riletti con prezzo di vendita 20 €|
|2|Più fornitori|Tre listini e tre ordini di fornitori diversi con lo stesso ID articolo e costi 12, 10 e 11 €|
|3|Listino manodopera|Tariffa oraria con costo 22 € e prezzo 38 €|
|4|Ore da rapportino|Assegnazione alla commessa e invio di un rapportino da 8 ore|
|5|Costo manodopera|Quadro economico del rapportino pari a 176 €. Il costo orario è configurato, senza elaborazione paghe|
|6|Lavorazione composta|Analisi persistita con quattro componenti per 35 € complessivi, tariffa 50 €|
|7|Listino ditta|Listino specifico della ditta creato a 25 € tramite RPC|
|8|Listino cliente|Contratto cliente e tariffa di vendita a 42 €|
|9|Entrambi sulla commessa|Contratto cliente e subappalto associati alla stessa commessa|
|10|Prezzi differenti|Prezzo cliente risolto dalla RPC e costo ditta acquisito per la stessa tariffa. Il test trasferisce il costo al contratto|
|11|Quantità eseguite|Misura registrata per 430 m²|
|12|Approvazioni|Verifica parziale a 420 m² e conferma separata delle quantità cliente|
|13|SAL attivo|SAL cliente di 16.800 € per 400 m²|
|14|SAL passivo|SAL ditta di 10.500 € per 420 m², richiesta ripetuta|
|15|Fattura ditta|Inserimento di una fattura ricevuta e collegamento al SAL. Nessun transito SDI|
|16|Fattura cliente|Collegamento bozza al SAL ed emissione locale senza recapito|
|17|Pagamento parziale|Pagamento parziale di 1.500 € ripetuto con la stessa chiave|
|18|Incasso parziale|Incasso parziale di 3.000 € ripetuto con la stessa chiave|
|19|Modifica prezzo|Versione dal primo marzo a 28 o 29 € in base allo scrittore vincente|
|20|Storico|Versione precedente chiusa al 28 febbraio, misura ancora a 25 € e SAL invariato|
|21|Variante contrattuale|Variante registrata da 25.000 a 26.000 €|
|22|Nota di credito|Nota collegata da 100 € emessa e sottratta dai ricavi|
|23|Import massivo|251 voci per listino fornitore tramite importazione RPC|
|24|Duplicati|ID ripetuto nel lotto rifiutato con 22023. Verificate le 251 voci preesistenti. Resta distinto il caso di alias con ID differenti|
|25|Articolo su più commesse|Identico modello articolo in ordini su tre commesse|
|26|Quantità diverse|420 contro 400 m², differenza di 20 m² pari a 500 €|
|27|Marginalità|Prima del rapportino, 16.700 € netti meno 10.500 € producono 6.200 € e 37,13%. Calcolo del test sui dati letti, senza materiali|
|28|Duplicazione costi|SAL ripetuto e fattura collegata generano una sola uscita di 10.500 €, pagata per 1.500 €, residuo 9.000 €|
|29|Duplicazione ricavi|Secondo SAL attivo respinto, unico SAL e 13.700 € residui dopo NC e incasso|
|30|Utenti e aziende|Secondo amministratore in altra azienda escluso da articolo, prezzi e SAL. In SQL anche rapportino senza assegnazione negato|
|31|Prezzo assente o scaduto|Tariffa a 38 € fino al 31 gennaio incluso, prezzo nullo e fonte mancante dal primo febbraio|
|32|Mobile|Chromium a 375 px sulla scheda ListinoDitta, creazione in giornate, modifica da 12,50 a 15,25 € e CSV da 8,50 €, riletti dal DB|
|33|Concorrenza|Due scritture simultanee sulla stessa versione, un solo successo e un conflitto PT409|
|34|Annullamenti|Nuovo rilievo annullato e rettifica documentale nel caso 22|
|35|Coerenza riepiloghi|Confronto fra i dati del quadro pagamenti, conto economico e vista ricavi. Il conto sintetico di costo è non classificato. Nessun confronto visivo di tutte le dashboard|

## 6. Vincoli per il rilascio e ripristino

Dopo l’integrazione su main del registro canonico, Supabase mostra `FUNCTIONS_DEPLOYED` e `ACTIVE_HEALTHY`. Tutti i 6.981 identificativi remoti sono presenti nel codice, con le sole due migrazioni listini aggiuntive in locale. Non ripetere le migrazioni storiche. In precedenza il gestore dei branch riportava `MIGRATIONS_FAILED` su main già prima della pubblicazione di questi interventi. Lo stato non prova da solo un disservizio. Alcune definizioni remote differiscono dalle migrazioni locali, fra cui il controllo di accesso ai costi e il ricalcolo del previsto. Gli altri ambienti individuati sono dedicati ad attività differenti. Non è stato impiegato alcun dato cliente per le prove di scrittura.

1. Ricostruire un ambiente isolato completo allineato alla versione remota. Verificare lo storico di migrazioni, confrontare definizioni, dipendenze, privilegi e policy. Salvare le definizioni precedenti delle due funzioni con owner e grant, e predisporre un punto di ripristino.
2. Applicare prima `20291213110000_listino_ditta_atomico.sql` e poi `20291213111000_prezzo_commessa_unita_e_ambiguita.sql`. Entrambe sostituiscono funzioni. Non eseguono riscritture massive delle tabelle. La seconda dipende dalle funzioni di normalizzazione esistenti. Verificare compatibilità dei client precedenti e ruolo dei chiamanti.
3. Distribuire il frontend solo dopo il backend. Il vecchio endpoint non crea le nuove voci insieme al prezzo. Verificare il percorso completo via interfaccia, TypeScript e il carico prima del rilascio. Controllare i log per errori RLS, conflitti, richieste RPC e tempi di risposta. Verificare importi prima e dopo su scenari sintetici.
4. In caso di regressione sospendere le scritture coinvolte, tornare al frontend precedente e ripristinare in transazione le definizioni SQL prelevate dall'ambiente di destinazione con i relativi privilegi. Verificare costi, validità, origine e conteggi. Conservare le righe valide create nel frattempo. Correggere singoli eventi anomali con rettifiche tracciate. Il ripristino è stato eseguito in laboratorio sulle definizioni prelevate prima del rilascio. Il file di recupero è conservato separatamente dal repository e verifica proprietario, privilegi e impronta delle funzioni prima e dopo il ripristino. In produzione, registrare il ripristino come migrazione compensativa.

Rimangono inoltre da verificare la disponibilità e le licenze dei prezzari DEI, i flussi regionali completi, le revisioni massive con anteprima, gli export filtrati, le conversioni non a pezzi, le consegne dirette, i resi, l'IVA indetraibile, i costi per qualifica e maggiorazioni, il collegamento per evento tra ore, DDT, SAL e fatture, il confronto storico fra controparti e tutte le azioni rapide. Il simulatore utilizza etichette italiane.

## 7. Registro delle prove e decisioni

### Verifiche prima della pubblicazione

La [CI del candidato b293460be](https://github.com/Ediliziaio/edilizia-in-cloud/actions/runs/49085699557) ha superato i 22 controlli dopo l'aggiornamento dei dizionari. Nel frattempo il registro Supabase ha acquisito le due migrazioni sulle paghe `20291213100000` e `20291213101000`. Il collaudo con 6.983 migrazioni e 35 scenari ha superato anche questa configurazione. Il ramo ha poi integrato i due file da main, dopo la fusione della PR 360. L'unica differenza tra le definizioni SQL confrontate riguardava i timeout della sessione di applicazione. Le uniche migrazioni aggiunte dai listini rispetto a main restano `20291213110000` e `20291213111000`.

La [CI del candidato 52716b082](https://github.com/Ediliziaio/edilizia-in-cloud/actions/runs/49083857620) ha superato tutti i 22 controlli, inclusi il preventivatore e la ricostruzione delle migrazioni. I due deploy non sono previsti sui tag di verifica. L’integrazione successiva di main ha aggiornato una riga per ciascuno degli otto dizionari senza modificare la logica applicativa.

Test di ripristino in PostgreSQL isolato, con proprietà e autorizzazioni delle due funzioni e dei relativi helper allineate alla destinazione. Gli hash precedenti e quelli successivi alla riapplicazione corrispondono agli attesi. Il collaudo SQL della commessa è passato anche dopo il ripristino e la riapplicazione.

Il simulatore ha superato tutte e tre le larghezze in Chromium e WebKit su macOS e in Firefox su Linux senza rete, con lo stesso bundle e foglio di stile. Firefox locale su macOS non si è avviato anche con una nuova installazione.

### Controllo dei percorsi con permessi delegati

Il primo tag di verifica GitHub `0f7add266` è superato. Prima del rilascio, il confronto fra le autorizzazioni della funzione privata e quelle delle sei funzioni che la chiamano come utente ha evidenziato una regressione. Una revoca esplicita ad authenticated avrebbe interrotto quel ramo del calcolo prezzi. Con `cb65427d6` si conserva il permesso esistente e si verifica l’azienda effettiva nella funzione. La migrazione non conferisce nuovi privilegi. Sul database ricostruito la funzione delegata ha restituito 42 € e il tentativo di ottenere il prezzo dall’altra azienda ha restituito un valore nullo. Verificati anche il diniego anonimo, i 46 casi dei rapportini e l'intero comando dei 35 scenari.

La prima CI ha rilevato una mancata conferma su Esc nel test del preventivatore, non riprodotta nella suite locale. Il test adesso attende il focus nella sessione attiva e verifica anche che non avvengano chiusura o applicazione della bozza. Le tre ripetizioni da 33 prove sono tutte riuscite.

### Candidato con aggiornamento presenze

- `npm run typecheck:ci` ha concluso la verifica dell’intero progetto con **zero errori su soglia zero** dopo la correzione. Anche `npm run lint:ci` è riuscito con zero regressioni, 674 errori già censiti e 4.105 avvisi. Sono i risultati sulla base delle presenze prima del successivo aggiornamento editoriale e di tesoreria.
- L’ultima integrazione `4d3464acf` preserva le nuove traduzioni di tesoreria e listini in tutti gli otto dizionari. Le 86 prove mirate su quattro file sono passate. Le nuove modifiche da main non toccano lo schema né il motore dei listini.

- Il primo controllo completo di TypeScript ha segnalato un errore TS2739 nel dato di prova del contratto. Con `b99fec2e1` il maturato non fatturato è zero e il residuo sull’approvato coincide col valore del contratto quando non sono presenti avanzamenti. Superati i 24 test mirati successivi alla correzione.
- La fusione `342cec7bc` include l’aggiornamento delle presenze da main. Su questa revisione sono passati **2.109 test Vitest in 165 file**, incluse le verifiche di riconciliazione ore e paghe. Questo conteggio sostituisce quelli parziali delle precedenti esecuzioni.
- Superata anche l’esecuzione completa di `bash scripts/prove-db/listini-e2e.sh`, con ricostruzione delle 6.981 migrazioni, verifica dei prerequisiti e dei processi pianificati, test SQL transazionale, tutti i 35 scenari, conflitto sulla data fornitore e pulizia del laboratorio.
- Build standard con Bun e Vite terminata con codice 0, 12.431 moduli trasformati. Anche la build locale Rolldown è riuscita con 11.825 moduli. Entrambe hanno restituito 248 pagine valide e due avvisi SEO su 250 pagine, senza errori.

### Seconda verifica sulla base aggiornata

- In `ada35d6cc` il conflitto di versione della ditta restituisce PT409. Con 40001 le due richieste concorrenti superavano il limite del client. Lo stesso test ora osserva una sola nuova versione. Le due migrazioni locali sono ordinate dopo quelle remote.
- `bdca54a2f` mantiene le sei migrazioni canoniche del ramo principale al posto delle ricostruzioni locali sovrapposte. Le funzioni delegate conservano i privilegi verificati in laboratorio. La matrice dei permessi esegue un blocco per utente per rispettare il timeout, mantenendo tutti i confronti.
- `45e6f5f2a` usa le due date viste dall'operatore come condizione di aggiornamento della testata attiva per azienda e ID. Una risposta senza righe è un mancato salvataggio. Il nuovo test riproduce una modifica concorrente di una scadenza inizialmente vuota. Estratta la query condivisa dei contratti e utilizzati i tipi Supabase di listini e commesse.
- 54 test mirati superati su quattro file. Il compilatore TypeScript non ha trovato errori sintattici o semantici nei 37 file modificati compresi nel progetto. ESLint ha restituito zero errori e 24 avvisi preesistenti in `SubappaltatoreDetail.tsx`, modificato solo negli import. Questi risultati hanno un perimetro diverso dai controlli globali.
- Nessun invio al cliente, nessuna fattura reale, nessun accesso bancario. I test usano due amministratori di aziende diverse. Non certificano i permessi di ogni ruolo.

- `04c89dde4` contiene le prove dei 35 scenari. Sulla base aggiornata il processo di ricostruzione finanziario è terminato con 6.981 migrazioni applicative, 74 prerequisiti storage, zero passaggi rinviati, 81 processi pianificati verificati e nessun cron attivo. Conclusi anche il test transazionale SQL e tutti i 35 casi con autenticazione. Il test aggiuntivo di concorrenza sulla testata del fornitore ha verificato che una sola delle due richieste ottenga una riga di risposta e che il valore persistito corrisponda al vincitore. Entrambi i laboratori con credenziali sintetiche sono stati rimossi. I passaggi sono stati lanciati in sequenza, il nuovo comando unico è stato controllato con `bash -n`.
- Vitest ha verificato 1.910 casi su 151 file nella suite estesa, incluso il controllo della ripartizione delle fatture. Durante l'esecuzione sono stati modificati i file del successivo commit fornitore, coperti anche dal gruppo mirato di 54 prove. I due conteggi si sovrappongono. JSDOM ha emesso avvisi di navigazione non implementata.
- `npm run lint:ci` ha restituito codice 0 senza nuove violazioni per file e regola. Restano 674 errori ammessi dalla soglia del progetto e 4.108 avvisi nell'intero repository. Nessuna soglia è stata modificata.

- La build standard su Bun del candidato è stata interrotta dopo oltre 35 minuti di trasformazione con forte pressione di memoria. La build completa del medesimo codice con il runtime locale Rolldown è terminata con codice 0. Tutti gli 11.823 moduli sono stati trasformati. Il prerender ha verificato 250 pagine con 248 esiti positivi, due avvisi SEO già osservati nella prima prova e zero errori. I due moduli generati per la resa dei PDF non sono inclusi nella modifica. La build locale non sostituisce la verifica del bundler usato in produzione.

### Prima verifica, prima del riallineamento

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

Richiedono le dipendenze installate, i browser Playwright, PostgreSQL 17 nel PATH e, per la resa grafica, gli stili in dist. Per i 35 casi servono anche Docker con contesto Colima, immagini locali della suite finanziaria, GoTrue v2.197.0 e PostgREST v14.5. Il comando listini-e2e crea un laboratorio isolato, verifica la cronologia, esegue le prove SQL e API e rimuove i container alla fine. Non eseguire il file SQL su altri database.

```sh
bash scripts/prove-db/listino-ditta-isolato.sh --browser
bash scripts/prove-db/listini-e2e.sh
node scripts/prova-simulatore-listini.mjs chromium
node scripts/prova-simulatore-listini.mjs webkit
node_modules/.bin/vitest run --maxWorkers=3 listino appalto subappalt committente lavoroAppaltatore salSub financialPaymentPropagation contrattoSub ditteLavori costoDitta prezzario laborEconomics analisiPrezzo rendicontiGiornalieri listiniEconomia PurchaseOrderItemRow ddtCostoMedio ddtConsegnaCantiere ddtIntegritaMagazzino ddtQuantitaPerUnita campoPresenzeDaRapportini collegaDdtFattura listinoCaricoConfezioni caricoConfermaP1 caricoRapidoNuovaSessione caricoSerialiConferma prelievoConfermaP1 uscitaCommessaPreselezionata articoliScansionatiIdentita materialiPrenotatiPrelievo ufficioLingua rapportiniPrezzoListino commercialFattureRicevuteRouting elencoContrattiSub $(git diff --name-only 5c7da6442 79eab8af4 -- src/test)
node_modules/.bin/vitest run --maxWorkers=2 abbinamentoListino listinoDitta listinoCommittenteValidita
node_modules/.bin/vitest run --maxWorkers=2 verificaCollisioniFatture fattureRicevuteSaldi margineCommessa costiNascostiCommessa ripartizioneQuantitaFattura ripartizioneFattura ricaviSoloDalleFatture ricaviCostiPerMese fattureNativeNeiRicavi fatturaDalSalImportoEsatto
npm run lint:ci
npm run typecheck:ci
PRERENDER_PORT=46591 npm run build
# Percorso a memoria ridotta
npm run build:local:setup
RAYON_NUM_THREADS=2 GOMAXPROCS=2 EIC_BUILD_RUNTIME=rolldown PRERENDER_PORT=46591 npm run build
```

### Risultati della prima build e controlli contabili

Il gruppo contabile aggiuntivo ha superato **124 test su 13 file**. Include controlli di regressione sulle migrazioni, interfacce di ripartizione fattura, collisioni e calcoli. Alcuni test controllano il testo SQL. La prova separata su PostgreSQL descritta sopra esegue i trigger.

La prima esecuzione della build ha trovato occupata la porta 4173. Una prova sulla porta alternativa senza configurazione Supabase ha generato 249 pagine senza H1. Con le due variabili pubbliche Vite per Supabase e porta 46591, `npm run build` è terminato con codice 0. La verifica su 250 pagine ha segnalato 248 esiti positivi, zero errori e due avvisi. La pagina dell'app ha titolo Open Graph diverso e canonical assente, un articolo del blog ha titolo di 77 caratteri. Gli artefatti PDF rigenerati sono stati esclusi dalle modifiche. La build è partita prima degli ultimi ritocchi al selettore di magazzino e alle unità della ditta. Questi sono stati verificati separatamente. Ripetere la build sull'esatto commit candidato prima della pubblicazione.

**Stato al momento della stesura** — Candidato in verifica, nessun invio al sistema di interscambio. Per il rilascio verificare sul commit finale la [CI del repository](https://github.com/Ediliziaio/edilizia-in-cloud/actions/workflows/ci.yml), l’esito di entrambi i job di deploy e il registro Supabase. Il superamento dei 35 casi riguarda il perimetro descritto nella sezione 5.

## 8. File modificati

Elenco dei 58 file di codice, database e prova rispetto a `d4bd6395d`, oltre a questo report.

- `scripts/fixtures/commesse-storage-piani-statici.sql`
- `scripts/prova-simulatore-listini.mjs`
- `scripts/prove-db/listini-api.mjs`
- `scripts/prove-db/listini-commessa.sql`
- `scripts/prove-db/listini-e2e.sh`
- `scripts/prove-db/listini-mobile.mjs`
- `scripts/prove-db/listini-runtime.mjs`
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
- `src/hooks/useContrattiSubappaltatore.ts`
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
- `src/pages/azienda/SubappaltatoreDetail.tsx`
- `src/pages/azienda/marketing/QuoteBuilder.tsx`
- `src/test/logic/importaListinoDitta.test.ts`
- `src/test/logic/listiniEconomia.test.ts`
- `src/test/logic/listinoFornitore.test.ts`
- `src/test/logic/rapportiniPrezzoListino.test.ts`
- `src/test/preventivatore/wizardAiDialog.test.tsx`
- `src/test/ui/edili/listinoPerCapitoloNelSelettore.test.tsx`
- `src/test/ui/edili/scegliListinoRigaEsistente.test.tsx`
- `src/test/ui/elencoContrattiSub.test.tsx`
- `src/test/ui/importaListinoDittaDialog.test.tsx`
- `src/test/ui/listinoCaricoConfezioni.test.tsx`
- `src/test/ui/listinoCommittenteValidita.test.tsx`
- `src/test/ui/listinoDitta.test.tsx`
- `src/test/ui/listinoFornitoreValidita.test.tsx`
- `src/test/ui/preventiviCommittente.test.tsx`
- `src/test/ui/prezzarioRegionaleImport.test.tsx`
- `supabase/migrations/20291213110000_listino_ditta_atomico.sql`
- `supabase/migrations/20291213111000_prezzo_commessa_unita_e_ambiguita.sql`
