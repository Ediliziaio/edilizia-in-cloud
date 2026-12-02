# Personale: download mensile e interfaccia semplificata

Data: 2 dicembre 2026. Ambiente: locale, Demo Azienda 2, settembre 2026.

## Comportamento finale

- Un solo comando **Scarica** nella testata. Nel prospetto mensile e nei cantieri apre la scelta Excel/PDF delle ore del mese, usando tutti i risultati dei filtri, anche nelle pagine successive.
- Nella vista Giornate HR, Scarica conserva il dialogo dei prospetti completi. La matrice con download diretto è nel Prospetto mensile e nei Cantieri.
- Il menu **Altro** raccoglie controllo anagrafiche, prospetti completi per consulente/ufficio e accesso alle timbrature.
- Eliminati riquadro di download, banner introduttivi e controllo mensile duplicati. Indicatori in una fascia compatta. Ricerca visibile; filtri aggiuntivi chiusi su desktop e telefono.
- Nei cantieri l’inserimento rapido è nel menu accanto a Registra ore; rettifica e annullamento sono nel menu della riga. I collegamenti ai rapportini rimangono visibili.
- CSV aggiuntivi ancora disponibili nel prospetto mensile, in una sezione richiudibile. Il controllo completo e la chiusura del mese rimangono nel prospetto.

## File generati dal gestionale

Excel: una persona per riga, ogni giorno del mese in una colonna, totale delle ore registrate e quota di straordinario già inclusa. Nominativi e intestazioni bloccati, numeri utilizzabili in Excel e formule di totale. Il trattino distingue un dato assente o incompleto da uno zero documentato.

PDF: giorni 1–15 e 16–fine mese, subtotale di ciascuna metà, un riepilogo unico del mese. Nomi omonimi distinti per identificativo interno, senza esporre UUID. Ore HR e ore dei cantieri provengono da fonti distinte e non sono sommate. Causali HR in sezione dedicata. Le ore senza attribuzione personale restano separate.

Il PDF mostra al massimo due decimali, mantenendo i valori originali nei calcoli e nell’Excel. Un valore positivo inferiore alla soglia visualizzabile non diventa uno zero: è indicato come <0,01.

I cinque Excel e cinque PDF allegati sono stati scaricati dalla vera interfaccia locale. Non sono documenti sostitutivi ricostruiti esternamente al programma.

## Prova reale e limiti

Browser dedicato con accesso Demo Azienda 2; letture HR/rapportini dal clone SQL locale già predisposto. Le scritture aziendali verso produzione sono bloccate. Dati di anagrafica letti solo nel perimetro autorizzato dell’azienda. Nessuna nuova migrazione, tabella o funzione backend.

Il clone contiene la precedente rettifica locale del 1 settembre per Francesco Barbieri, 7,5 ore. Perciò il totale HR della prova è **7.868,93 ore**, diverso dal valore originario online: non è una rettifica applicata in produzione.

Verificati nei file: 46 profili del prospetto HR; filtro per Francesco con un solo profilo; due Marco Verdi mantenuti distinti; 3.280 ore di cantiere attribuite a persone, più 16 ore approvate senza attribuzione e 15 in attesa, conservate in una sezione separata. Il totale di 3.296 approvate nella pagina comprende le 16 anonime.

PDF riletti integralmente: HR completo 12 pagine, operaio singolo 2, omonimi 2, cantieri completo 3, operaio singolo cantieri 2. Nessuna pagina vuota, testo fuori foglio o UUID esposto. Excel riletti con il motore nativo; controllati fogli, filtri, righe e totali. Le differenze di rappresentazione binaria dei numeri sono confrontate con tolleranza 0,000001 ore.

## Sicurezza e non regressione

Download annullato se cambiano azienda, utente, ruolo aziendale, fonte, mese, filtri o snapshot dei dati durante la preparazione. Nessuna ulteriore lettura dell’anagrafica completa per la matrice. Nessun costo economico, codice fiscale o dettaglio bancario nel download diretto.

Se il filtro delle verifiche richiede una fonte non completamente disponibile, il file non viene generato come se il risultato fosse completo. Il filtro Da valorizzare viene rimosso coerentemente anche dai metadati se il permesso costi viene revocato. Doppio click e ritorno allo stesso filtro dopo un’operazione annullata coperti dai test. Corretto lo stesso caso di blocco del pulsante nel dialogo dei prospetti completi.

Riferimenti di verifica: `suite-finali.log`, `verifiche-finali.json`, `lint-mirato.log`, `typecheck-mirato.log`, `qa-download-reali.json`, `verifica-file-reali.json`. I risultati definitivi sono registrati in questi file, senza dichiarare come concluso un controllo ancora in corso.

## Risultati definitivi

- 84 suite e 898 test superati (HR e dipendenze incluse nella selezione), nessun test fallito.
- Compilazione completa superata in 210,74 secondi. Controllo generale TypeScript superato in 405,45 secondi, zero errori e soglia invariata. Controllo mirato dei file modificati e lint: zero errori o avvisi.
- Nove verifiche browser dei flussi principali e dieci download nativi; prova aggiuntiva a 375 px dopo il completamento del download, senza espansione della pagina. Il profilo di test aveva zoom browser all’80%: l’emulazione è stata compensata per verificare effettivamente una larghezza CSS di 375 px.
- Cinque PDF e cinque Excel riletti; ricalcolo esterno su una copia dell’Excel HR: 34 formule, zero celle di errore, totale 7.868,93 ore conservato. Il file originale scaricato dal gestionale resta intatto.
- Impronte dei sorgenti invariate durante i controlli definitivi e HEAD invariato.

## Rilascio

Modifiche locali sul branch di lavoro esistente. Nessun commit, push o deploy eseguito. Nessun dato aziendale corretto o inserito online. Prima di un futuro rilascio riallineare il lavoro concorrente e rieseguire i controlli richiesti. Per annullare la sola interfaccia non servono rettifiche del database: ripristinare i file applicativi della modifica, preservando il lavoro precedente.
