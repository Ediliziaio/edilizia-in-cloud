# Vista commessa ufficiale in locale

Nella tabella “Previsione a fine lavori” aprire “Subappalti e ditte”. Le sei lavorazioni appaiono nelle stesse colonne. Ogni nome apre il dettaglio del contratto. “Offerte e pagamenti” apre il confronto completo in finestra. Le sottovoci mostrano SAL approvati e residuo contrattuale. Sono informative e non si sommano ai costi della riga principale. Incassi, composizione dei costi e riparto sono consultabili aprendo le rispettive righe.

Laboratorio CE22, rete Docker disabilitata. La build locale deve usare VITE_SUPABASE_URL=http://127.0.0.1:49198 e VITE_SUPABASE_PUBLISHABLE_KEY=test. Il servizio espone solo il loopback, con accesso automatico di un amministratore sintetico. Chi ha accesso al computer può interagire con questo laboratorio. Non utilizzare dati o credenziali reali. Con il contenitore di replay già pronto e le porte interne disponibili, per una nuova esecuzione usare

```sh
NODE_ENV=production EIC_BUILD_GC=0 VITE_SUPABASE_URL=http://127.0.0.1:49198 VITE_SUPABASE_PUBLISHABLE_KEY=test node --max-old-space-size=5000 tools/local-build/build.mjs --outDir work/ce23-build
node scripts/ce-subappalti/api.mjs eic-history-d6080f21c5 --demo-locale
```

Aprire http://127.0.0.1:49198/ per la nuova commessa, il cui identificativo cambia a ogni avvio. In un secondo terminale eseguire node scripts/ce-subappalti/verifica-locale.mjs. Arrestare con SIGINT o SIGTERM per chiudere GoTrue e PostgREST e rimuovere il clone casuale. Storage, servizi esterni e funzioni Edge non sono collegati. Le chiamate di tracciamento sessione e gestione TOTP restituiscono 404.

## Quadratura CE25 e CE26

La ristrutturazione ha sei incarichi completati, con budget di 47.800 €, contratti e SAL passivi di 50.000 €, 12 fatture collegate e 24 pagamenti riconciliati. Il SAL attivo di 85.000 € lascia 35.000 € di margine diretto (41,18%). Nessun incasso, quindi saldo di cassa di −50.000 €. Mancano i dati per stimare il risultato dopo la struttura.

Il primo difetto portava il costo a 100.000 € quando più SAL si riferivano allo stesso incarico. Il calcolo ora distribuisce la copertura fra le destinazioni documentate entro il costo netto della squadra. I documenti restano consultabili. La loro somma può differire dal consuntivo quando le coperture sono parziali. Le associazioni per nome esistono solo nei dati di prova.

Il secondo difetto lasciava 150 € di costo annullato nella vista e nella lettura per commessa. Le due letture e il controllo del margine ora escludono gli annullamenti. Per il riparto si usano gli importi espliciti in centesimi o, sullo storico, le percentuali con distribuzione dei resti. La quota di SAL ancora scoperta viene attribuita ai subappalti solo quando il dato autorizzato coincide con la differenza da spiegare.

Il ciclo SQL controlla il consuntivo prima e dopo ciascuna fattura e dopo ogni pagamento, oltre al residuo di scadenziario. Il file `allineamento.sql` esegue ulteriori prove sotto savepoint e le annulla prima del commit del clone. Sono inclusi copertura parziale per ciascuna squadra, costi indipendenti, annullamenti, riparti, storni e lettura da altra azienda. Per ripristinare il laboratorio eliminare la sessione sintetica con la normale chiusura del processo e rigenerare il clone dalla base isolata. Nessuna applicazione a database remoti.

## Conto economico e fatture miste · verifica CE31

Lavoro locale sul ramo codex/ce-subappalti-2012. Le prove usano la commessa sintetica “Ristrutturazione completa · CE22” in Demo Azienda 2 S.r.l. La produzione, main e le aziende reali sono rimasti fuori dalla prova.

### Come leggere il conto

In Economia → Margini e costi, la tabella di previsione espone budget, maturato, residuo da eseguire, previsione e scostamento. Le righe si espandono nello stesso prospetto. La riga Subappalti e ditte apre le sei lavorazioni nelle stesse colonne. Il dettaglio si apre in finestra. Per il confronto con lo storico usare Contratto → Margine e storico aziendale. Il riparto dei ricavi usa esclusivamente gli affidamenti espliciti. Quantità eccedenti o ambigue sospendono il calcolo. Le quote sono informative e confluiscono una sola volta nel totale.

| Affidamento | Ricavo attribuito | Budget | Costo | Δ costo | Margine prima degli altri costi |
|---|---:|---:|---:|---:|---:|
| Demolizioni | 7.000 | 4.000 | 4.200 | +200 | 2.800 |
| Elettrico | 13.500 | 8.300 | 8.200 | −100 | 5.300 |
| Idraulico | 16.000 | 9.000 | 9.500 | +500 | 6.500 |
| Cartongesso | 5.500 | 3.200 | 3.100 | −100 | 2.400 |
| Finiture | 12.000 | 6.800 | 7.000 | +200 | 5.000 |
| Posa | 31.000 | 16.500 | 18.000 | +1.500 | 13.000 |
| **Totale in euro** | **85.000** | **47.800** | **50.000** | **+2.200** | **35.000** |

Le offerte iniziali sommano 48.850 €. Lavori completati, SAL cliente confermato, 104,6% di budget assorbito, margine diretto del 41,18%. Nella prova non ci sono altri costi diretti. Le 12 fatture passive riepilogano lo stesso valore delle sei squadre. I 24 pagamenti abbassano il saldo di cassa a −50.000 € con zero incassi. Margine e liquidità seguono eventi diversi.

Le voci Ricavi e Costi diretti danno accesso a flussi e fasi. I documenti sono raggruppabili per fornitore, fase o mese. Le somme dei documenti possono differire dai costi maturati in presenza di SAL non fatturati. Il fatturato percentuale richiede dati collegati. Gli indicatori e la finestra degli scenari rispettano i permessi di lettura. I controlli positivi restano compatti.

La posa ha tre confronti sintetici della stessa azienda a 15, 16 e 17 €/m². La mediana di 16 €/m² è un riferimento per valutare il contratto da 18 €/m². Nessun aggiornamento automatico di tariffe o contratti. La stima temporanea di 100 unità a 5 € porta il margine centrale a 34.500 €. Con una variazione del 5% sul residuo libero si ottengono 34.525 € e 34.475 €. Il prospetto di partenza rimane invariato.

### Conti e quadratura

La vecchia ripartizione riportava le descrizioni del piano perdendo la distinzione tra omonimi. Nel dettaglio di una singola voce si applicavano di nuovo le proporzioni dell'intera fattura. La lettura ora mantiene codici e identificativi della stessa azienda. La classificazione usa la mappa aziendale e le categorie di serie. Un conto misto sconosciuto resta da classificare. I trasporti hanno un loro conto, incluso per impostazione iniziale negli oneri di cantiere. La scelta aziendale può cambiare questa voce. I noli rientrano in Noleggi e mezzi. Il dettaglio filtra le parti una volta sola e conserva i centesimi. La selezione delle righe riconosce anche prezzo_totale.

La prova scripts/ce-subappalti/fattura-mista.sql usa tre conti sintetici omonimi e verifica le funzioni di contabilizzazione e di destinazione con il ruolo autenticato. Su 1.220 € totali, 700 € di materiali, 200 € di noleggio e 100 € di trasporto formano 1.000 € di costo. L'IVA di prova è 220 €. Il primo passaggio porta il consuntivo a 51.000 €. Nel secondo, 900 € restano alla ristrutturazione e 100 € vanno alla seconda commessa. Dopo due salvataggi il costo mantiene lo stesso identificativo e i due consuntivi sono 50.900 € e 100 €. Il margine della ristrutturazione è 34.100 €. Una seconda fattura di prova include uno sconto di testata di 50 €. Il conto principale viene impostato con il comando fattura_conto_generale_salva e il controllo della versione. La funzione di lettura assegna la rettifica del documento intero allo stesso conto della scrittura contabile. Le tre quote sono 650 €, 200 € e 100 €, per 950 € complessivi. Si è verificato anche lo storno con importi negativi in PGlite. La transazione termina con rollback. La demo ritorna a 50.000 €. La verifica successiva ha trovato zero fatture CE31, zero conti CE31 e l'impostazione di contabilità generale ripristinata.

### Verifiche e limiti

- 328 test Vitest passati in 36 file mirati. TypeScript sui sorgenti modificati e sui file di supporto, ESLint mirato e build locale completati. Nessuna certificazione dell'intera suite ERP.
- PostgreSQL del clone CE22 e prova isolata node scripts/ce-subappalti/quote.mjs per destinazione, fonte ambigua e altra azienda. La migrazione 20291224205000_ce_conti_righe_miste.sql sostituisce una funzione di lettura con i permessi dell'invocante. Nessun aggiornamento massivo.
- Chromium e Firefox, 1440 e 390 pixel, sei dettagli, 12 documenti, raggruppamenti, fasi, storico, scenari, contenuto Excel e anteprima di stampa. Firefox nativo su macOS ha superato il tempo di avvio. Il collaudo riuscito usa node scripts/ce-subappalti/firefox-locale.mjs in Docker senza rete. Nessun errore JavaScript, REST o autenticazione nel percorso verificato. Restano i due 404 delle Edge Functions escluse dal laboratorio.
- PDF generato da Chromium sull'HTML dell'anteprima, controllati i totali e il riparto delle fasi. File locali nella cartella work/local-build-dist/ce24. La fattura mista è provata su database e funzioni di interfaccia. Non è stato eseguito un ciclo completo di ricezione SDI.
- La demo principale ha solo subappalti. Ore e consumi di magazzino non hanno movimenti reali in questo esempio. I pesi misti e manuali nel riparto della struttura sono simulazioni temporanee. Manca una quota storica di struttura, quindi il margine dopo struttura resta indisponibile. Il confronto storico è un suggerimento. Non è stata addestrata alcuna IA.
- I documenti coperti da ordine di acquisto o squadra restano nel rispettivo flusso. Il collaudo della fattura mista riguarda un acquisto diretto. Restano da verificare separatamente fatture miste con copertura parziale da ordine, sconti di testata su righe ripartite fra più cantieri e IVA parzialmente indetraibile. Sulle quote selettive resta il criterio proporzionale alla quota assegnata. La correzione di lettura riguarda il prospetto di commessa. Le categorie storiche archiviate restano intatte.

Per ripristinare il solo comportamento precedente della lettura nel laboratorio si può ricreare il clone omettendo la migrazione CE31 e la relativa prova, mantenendo la funzione di 20291224201000_quote_commessa_righe.sql. Per tornare alla UI precedente usare il commit locale precedente e rigenerare la build nello stesso ambiente isolato. Nessuna pubblicazione.

## CE33 · Casa delle Magnolie

La modalità `--demo-locale` aggiunge una seconda commessa sintetica dopo la CE22, esclusivamente nel clone CE22 con rete disattivata. Il suo ID è `d2330000-0000-4000-a000-000000000033`. Le date coprono tre mesi di calendario, otto mesi prima del mese di preparazione della demo. Le voci nascono nel database locale. Il computo è collegato a lavorazioni e fasi tramite identificativi, senza caricare un originale su Storage.

In Economia → Margini e costi, selezionare la barra Costi diretti e poi Costi per fase. Selezionare Quota struttura e aprire Ripartizione mensile per leggere le categorie. Simulare un mese di ritardo aggiunge 3.000 € alla proiezione sulla base storica della commessa conclusa. L'ipotesi non modifica il contratto. Il preventivo di prova CE33-P01, convertito in commessa, conserva 8.400 € di struttura.

| Verifica | Importo netto |
|---|---:|
| 12 voci di vendita su 6 fasi | 80.000 € |
| 420 ore di 3 operai interni | 10.720 € |
| Idraulico, elettrico e posa | 22.600 € |
| Materiali | 14.200 € |
| Noleggi fuori budget | 1.200 € |
| Trasporto fuori budget | 600 € |
| Totale costi diretti | 49.320 € |
| Scostamento sul budget diretto di 48.472 € | +848 € |
| Margine diretto | 30.680 € |
| Struttura | 9.000 € |
| Margine dopo struttura | 21.680 € |

La quota mensile somma ufficio 1.200 €, magazzino 850 €, utenze 300 €, commercialista 350 € e software e assicurazioni 300 €. La demo usa un unico cantiere con date valide in quei mesi. Gli ordini storici privi di date sono esclusi. La ripartizione è una stima gestionale.

Il SAL cliente è cumulativo. La rettifica porta il maturato a 80.000 € senza generare una terza rata. Le due rate da 40.000 € sono una incassata e una aperta. Per semplicità, IVA simulata a zero sul contratto cliente e sui tre subappalti. Le tre fatture miste includono il 22% di IVA in cassa. I costi degli operai risultano maturati senza esborso registrato. Le 6 uscite lorde di 42.120 € hanno pagamenti di 18.200 € e un residuo di 23.920 €. Il saldo è 21.800 €. La stampa ripartisce le uscite dei contratti sulle date di prima nota solo a parità di importo. Se il cumulato non quadra, la serie mensile viene sospesa.

Con la demo locale attiva, eseguire `CE_MISTO=1 node scripts/ce-subappalti/verifica-locale.mjs` per Chromium e `CE_MISTO=1 node scripts/ce-subappalti/firefox-locale.mjs` per Firefox. Senza la variabile si ripete la prova CE22. Gli script di preparazione non sono migrazioni da pubblicare. Per tornare alla sola CE22 usare una nuova demo del commit precedente, senza eseguire cancellazioni su aziende o documenti.

### Verifica della manodopera e dei margini CE33

La vecchia riga della manodopera usava l'identificativo della fase per aprire un elenco di documenti. In Allestimento e demolizioni il popup mostrava 7.560 €, somma di lavoro interno e acquisti. La voce corretta per le sole persone è 3.360 €. Il totale di 7.560 € rimane consultabile in Costi diretti → Costi per fase.

La nuova tabella legge le assegnazioni interne già caricate, una riga per operaio e fase. Il costo è quello registrato sulla commessa. Il costo medio orario è il rapporto fra costo e ore. In assenza di ore o piano non si stima lo scarto. I costi imputati esplicitamente al personale sono mostrati separatamente. Una differenza rispetto al totale produce un avviso e non viene assegnata arbitrariamente a un lavoratore.

| Fase | Operaio demo | Piano | Ore | Costo orario | Budget | Costo | Δ costo | Cedolino simulato |
|---|---|---:|---:|---:|---:|---:|---:|---|
| Allestimento e demolizioni | Luca | 116 | 120 | 28 € | 3.248 € | 3.360 € | +112 € | Pagato |
| Murature e intonaci | Marco | 156 | 160 | 25 € | 3.900 € | 4.000 € | +100 € | Emesso |
| Finiture e consegna | Elia | 136 | 140 | 24 € | 3.264 € | 3.360 € | +96 € | Non disponibile |
| Totale | | 408 | 420 | | 10.412 € | 10.720 € | +308 € | |

Il dettaglio richiede la lettura dei costi e del personale. Solo l'amministratore può consultare lo stato paga dalla finestra. La query richiede esclusivamente anno, mese, stato e data del pagamento per azienda, dipendente e periodo della fase. Il periodo identifica i mesi da consultare, senza ripartire il netto in busta sulle commesse. Il dato assente resta sconosciuto. La prova usa metadati sintetici privati senza PDF paga o pubblicazione ai dipendenti. Il clone verifica che l'amministratore di un'altra azienda non acceda agli stati.

| Voce | Calcolo di controllo | Risultato |
|---|---|---:|
| Acquisti diretti | 14.200 materiali + 1.200 noleggi + 600 trasporto | 16.000 € |
| Subappalti | 4.800 idraulico + 9.000 elettrico + 8.800 pavimenti | 22.600 € |
| Costi diretti totali | 16.000 + 22.600 + 10.720 | 49.320 € |
| Scostamento costi | −1.360 materiali + 1.200 noleggi + 600 trasporto + 308 personale + 100 ditte | +848 € |
| Margine diretto | 80.000 − 49.320 | 30.680 € · 38,35% |
| Quota di struttura | 3.600 ufficio + 2.550 magazzino + 1.050 commercialista + 900 software e assicurazioni + 900 utenze e telefonia | 9.000 € |
| Margine dopo struttura | 30.680 − 9.000 | 21.680 € · 27,10% |

La colonna tecnica costo_diretto della vista v_ordine_marginalita contiene nel caso CE33 i 16.000 € di acquisti diretti. La riga di totale nel prospetto usa tutte le macro-voci, che in questo esempio chiuso quadrano con consuntivo. Duplicare acquisti, SAL, fatture o pagamenti farebbe fallire il controllo. Le sei fasi danno la stessa somma con 7.560 + 4.800 + 9.000 + 10.500 + 8.800 + 8.660 €. Il pagamento mensile di Luca non genera una seconda uscita imputata alla commessa. Un eventuale costo manuale del personale che copra le stesse ore richiede verifica della fonte.

### Verifica del budget e dei dati mancanti

| Voce | Budget | A lavori completati | Scostamento |
|---|---:|---:|---:|
| Ricavi | 80.000 € | 80.000 € | 0 € |
| Costi diretti | 48.472 € | 49.320 € | +848 € |
| Margine diretto | 31.528 € | 30.680 € | −848 € |
| Struttura | 8.400 € | 9.000 € | +600 € |
| Margine dopo struttura | 23.128 € | 21.680 € | −1.448 € |

Gli 848 € di maggior costo derivano da −1.360 € sui materiali, +308 € sulle ore interne, +100 € sui subappalti, +1.200 € sui noleggi e +600 € sul trasporto. Le varianti incidono sui ricavi aggiornati, mentre il confronto usa il ricavo iniziale. La stampa espone lo scarto dei margini sull'intero budget a lavori completati.

Il preventivo collegato deve essere accettato o convertito, visibile e valorizzato. Se la quota manca, il confronto dopo struttura rimane indisponibile. Senza preventivo collegato, la proiezione della quota corrente è indicata come stima. Il calcolo usa i giorni effettivi di ogni mese e la previsione residua parte da domani. Le ditte esterne sono escluse dal personale di struttura. Le paghe correnti non ricostruiscono automaticamente tutte le variazioni di costo storico.

Se una spesa manuale per il personale potrebbe coprire ore già valorizzate, il dettaglio mostra il riferimento da verificare. In assenza di una relazione certa con le ore, la spesa resta nel totale. Una prova unitaria separata verifica un impegno di acquisto di 1.000 € con rettifica maturata di −200 € e totale finale di 800 €.

Il riparto storico è parziale perché tre commesse non hanno date utilizzabili. Con le date disponibili il calcolo attribuisce a CE33 tutte le spese dei tre mesi. Il risultato dopo struttura è quindi una stima condizionata alla qualità delle date.

Le prove automatiche verificano apertura dal nome e dalla fase, due stati paga e un mese senza documento, importi di dettaglio, totale a centesimi, apertura a 390 px, nessuna fattura nel popup, struttura, scostamenti, fase e stampa. I test su CE22 mantengono il controllo separato dei sei subappalti. Il laboratorio non implementa le funzioni track-user-session e manage-totp. Non è stato effettuato un collaudo degli originali paga, del recapito o della riconciliazione bancaria degli stipendi.

## Verifica dopo l’integrazione con main 0ba71c66c

Le sei migrazioni locali hanno identificativi tra 20291224200000 e 20291224205000. La prima versione proposta coincideva con quella di Attività su main. La prova su PostgreSQL isolato è partita dalla base CE22, che conteneva già le prime tre definizioni del laboratorio con i nomi precedenti. Sono state caricate le 18 modifiche SQL in arrivo da main, escludendo solo la chiamata di pianificazione di generale-piano-fotografie perché il clone non avvia pg_cron. Sono stati eseguiti due passaggi delle sei migrazioni aggiornate. Le prove su database vuoto in PGlite riguardano il perimetro di confronto, le versioni e il riparto delle fatture.

### Ordini di acquisto

Il lettore SQL aggregato, quello per commessa e la previsione escludono i costi con annullato_il valorizzato. La copertura dei documenti ripartiti segue la stessa regola. Restano gli impegni degli ordini ancora confermati.

| Operazione nella prova con ripristino automatico | Totale comprensivo di impegni |
|---|---:|
| Sei subappalti della CE22 | 50.000 € |
| Ordine confermato da 1.000 € | 51.000 € |
| Registrazione di 1.450 € sullo stesso ordine | 51.450 € |
| Annullamento del costo con ordine ancora aperto | 51.000 € |
| Secondo ordine da 500 € e fattura divisa in 1.200 € e 700 € | 51.900 € |
| Annullamento del costo della fattura divisa | 51.500 € |
| Annullamento di entrambi gli ordini | 50.000 € |

Il test si trova in `scripts/ce-subappalti/allineamento.sql`. Per ripetere la verifica concorrente su un laboratorio isolato già predisposto, con le porte interne di GoTrue e PostgREST libere, eseguire `node scripts/ce-subappalti/api.mjs NOME_CONTENITORE --demo-locale --concorrenza`. Il programma crea un altro clone e lo chiude dopo la prova. Per ciascuno dei sei subappalti due richieste parallele per la stessa versione devono produrre una risposta 201 e una 409 e preservare la prima versione. Nella verifica con la demo già in uso sono state utilizzate porte interne separate.

### Rilascio e ripristino

Prima del rilascio confrontare versioni e definizioni delle funzioni sul database destinatario. Conservare le definizioni precedenti delle funzioni di riparto, marginalità, copertura SAL e della vista privata con i relativi privilegi. La migrazione si interrompe se non riconosce le implementazioni attese. In caso di regressione ripristinare il frontend precedente e le definizioni salvate in ordine inverso, verificare permessi e quadrature e preservare la tabella delle versioni dei confronti. Nessuno script della demo va eseguito sui dati aziendali.
