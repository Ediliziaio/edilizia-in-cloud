# Presenze: semplificazione della pagina — 2 dicembre 2026

Lavoro nel gestionale locale, nel worktree `hr-integrato-20261201`. Nessun commit, push, deploy o migrazione in produzione. Le modifiche precedenti, anche quelle già preparate da altre attività, sono state preservate.

## Modifiche effettive

- Confronto ore inizialmente chiuso. All’apertura mostra tre misure principali: ore HR, ore di cantiere e differenza, esclusivamente sulle stesse persone e giornate. Le ore previste, le esclusioni e le spiegazioni estese restano in «Come leggere il confronto». I valori HR e cantiere non vengono sommati.
- Rimossa la lista permanente di controlli dal fondo del prospetto. Lo stato del mese apre «Controllo mensile», con filtro delle verifiche, aggiornamento, apertura delle giornate, chiusura, storico e collegamenti preesistenti. La chiusura resta vincolata ai controlli e ai permessi originali. Alla chiusura del pannello il focus torna al comando che lo ha aperto.
- Rimossa la sezione CSV separata. Il solo menu «Scarica» del prospetto raccoglie Excel, PDF, CSV consulente, CSV cantiere e CSV titolare, secondo i permessi. I CSV autorizzati del cantiere restano utilizzabili anche quando il prospetto HR è temporaneamente indisponibile. Il cambio di azienda o dei permessi impedisce di utilizzare il contesto precedente.
- Ridotti i testi di aiuto ripetuti. Le indicazioni complete rimangono accessibili nei dettagli e nel menu di download.
- Le ore prive di nominativo hanno un solo riepilogo nel registro cantieri. Espandendolo si vedono approvate, in attesa, gruppi e collegamenti ai rapportini. Rimossi i richiami ripetuti dalle metriche e dal conteggio dei risultati. Le quantità continuano a rientrare nei totali economici e nei documenti nei casi previsti.
- Lo storico delle chiusure già presente nella cache viene nascosto immediatamente se si perde il permesso di amministratore. L’amministratore in sola lettura conserva lo storico senza poter chiudere o riaprire il mese.

Nessuna nuova tabella, servizio, chiamata AI, regola economica o infrastruttura. L’analisi e le modifiche sono state ripartite fra l’agente principale e i tre sottoagenti HR già attivi, con proprietà distinta dei file.

## Collaudo nel gestionale

Browser reale sulla versione locale con account Demo Azienda 2. Le scritture aziendali verso il servizio online e i servizi esterni non necessari sono bloccati. Le funzioni SQL HR utilizzano il clone locale; le altre letture sono circoscritte alla demo. La lettura mensile delle timbrature utilizza la copia originale della demo: nella fase precedente la corrispondente richiesta online aveva restituito un timeout. Questo collaudo non certifica la risoluzione di quel limite in produzione.

Dieci verifiche browser completate, nessun errore JavaScript della pagina. Un solo «Scarica», verifiche assenti dal corpo pagina e aperte dallo stato, mantenimento del focus, confronto a tre valori, aiuto secondario, filtri, cinque download nativi e adattamento a 375 CSS px senza allargamenti della pagina. Il pannello delle verifiche scorre e consente di raggiungere i collegamenti in fondo.

Nel settembre 2026 della copia locale:

- 46 persone, 1.061 giornate HR, 7.868,93 ore HR.
- 409 giornate abbinate: 3.556,49 ore HR e 3.272 ore cantiere; differenza −284,49 ore. Sono differenze da interpretare, non errori automaticamente accertati.
- 171 controlli globali rimangono da verificare anche applicando un filtro personale. Il mese non viene presentato come pronto.
- Ore da attribuire: 31, di cui 16 approvate e 15 in attesa. I dati della demo riportano collegamenti ai rapportini; il comando di attribuzione diretta continua a comparire soltanto per gruppi compatibili e utenti autorizzati.

Il totale HR locale comprende la rettifica di sola prova già eseguita nella fase precedente: Francesco Barbieri, 1 settembre, 7,5 ore. Non è una modifica effettuata ai dati aziendali online durante questa attività.

## Esportazioni effettive

I cinque file sono stati scaricati dai comandi reali del gestionale, con filtro Francesco Barbieri. Nessun file sostitutivo costruito dal collaudo:

| Documento | Risultato verificato |
| --- | --- |
| Excel mensile | Una persona, 213,9 ore HR, 7,5 ore il primo giorno; quattro fogli |
| PDF mensile | Due pagine, entrambe con contenuto, nessun testo fuori pagina; giorni 1–30 e riepilogo presenti |
| CSV consulente | 30 righe giornaliere, 213,9 ore HR |
| CSV cantiere | 22 registrazioni, 176 ore |
| CSV titolare | Quattro commesse, 176 ore e 4.576 euro di costo registrato |

Le ore HR e quelle del cantiere sono fonti distinte: non devono coincidere obbligatoriamente. I CSV mantengono le colonne e i riferimenti tecnici preesistenti utili alla tracciabilità.

## Documenti di verifica

Nella stessa cartella: `qa-essenziale.json`, `guardia-browser.json`, `verifica-excel-pdf.json`, `verifica-csv.json`, schermate desktop e mobile, file scaricati, log dei test e di compilazione.

La baseline dei sorgenti proviene dall’ultima consegna verificata, perché i sottoagenti avevano già iniziato la loro parte prima dello snapshot corrente. `baseline.json` documenta questa circostanza. Il confronto non è presentato come uno snapshot pulito acquisito prima di ogni modifica.

## Rilascio e ripristino

Questa fase resta locale. Il rilascio dovrà comprendere il lavoro HR precedente compatibile, con le sue verifiche di database, e un riallineamento consapevole con main. Non pubblicare la cartella `dist` del collaudo: è stata compilata con un backend locale fittizio e senza credenziali reali. Per annullare queste sole semplificazioni, ripristinare i file interessati dalla versione precedente preservando le altre modifiche del worktree; nessun rollback dati è necessario per questa fase.

## Esiti finali

- 89 suite, 954 test passati.
- TypeScript sui file HR interessati e sulle loro dipendenze: zero errori. Il typecheck dell’intero repository non è stato ripetuto in questa fase.
- Lint degli 11 file interessati: zero errori e zero avvisi.
- Build completa del gestionale e controlli delle pagine: passati; 281.5 secondi. 248 pagine prerenderizzate. Restano gli avvisi del bundler sulle dipendenze e sugli import già presenti.
- Dieci verifiche browser, cinque esportazioni native; nessun errore JavaScript della pagina.
- HEAD e sorgenti dell’app invariati durante le verifiche finali.
- Nessun commit, push, deploy o migrazione in produzione; nessuna modifica dei dati aziendali online.
