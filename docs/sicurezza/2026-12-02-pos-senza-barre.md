# POS: rimozione delle barre blu duplicate

2 dicembre 2026. Modifica locale successiva al collaudo `pos-semplice-20261202`.

## Modifica

Rimossi entrambi gli indicatori grafici di completezza: quello nella testata dell’editor e quello che ricompariva con l’anteprima PDF affiancata. Non sono stati nascosti con lo stesso colore dello sfondo: i componenti di avanzamento non vengono più montati in questi due punti. Il componente Progress generale e gli indicatori dei processi OCR non sono stati modificati.

Il prossimo passo e il contatore dei controlli restano leggibili e cliccabili nella testata. Con il PDF affiancato rimane un accesso compatto a Sezioni; sul desktop non ripete il contatore già presente sopra. Conservati navigazione, guida, pulsanti di approvazione, salvataggi, gestione del PSC e verifiche tecniche.

## Controlli

| Verifica | Esito |
|---|---|
| Editor POS | 46/46 test superati |
| Autosave e permessi dell’anteprima | 9/9 + 3/3 test superati |
| Menu, apertura sezioni e controlli raggruppati | 21/21 test superati |
| Totale ripetuto in questa fase | **79/79**, 4 file, 85,76 secondi; nessun test fallito |
| TypeScript e lint dei quattro file modificati | Superati |
| Coerenza della patch | Diff check superato |
| Demo reale, schermata normale | Nessun indicatore nella testata, contatore e sidebar funzionanti |
| Demo reale, PDF affiancato | Nessun indicatore, accesso Sezioni funzionante, contatore non duplicato sul desktop |
| Guida e dialoghi | Primo campo raggiunto con un clic; annullamento restituisce il focus al menu |
| Esportazioni native | PDF di 9 pagine e DOCX scaricati dal gestionale |
| Dati del POS demo | Contenuto e updated_at identici all’originale online |

I test dell’editor ora controllano l’assenza degli indicatori anche aprendo l’anteprima. Il test del menu continua a verificare contatore, apertura e navigazione senza aspettarsi una barra grafica. Non sono state rimosse asserzioni di sicurezza o di salvataggio. Gli altri 753 test POS, superati nella fase precedente, non sono stati ripetuti in questa fase e non vengono sommati al nuovo risultato.

## Problemi e stato

| Problema | Stato |
|---|---|
| Due strisce blu che ripetono lo stesso avanzamento | Risolto in entrambe le viste |
| Contatore duplicato nella vista PDF desktop | Risolto; resta quello della testata |
| Avviso di descrizione mancante del pannello Sezioni | Risolto dichiarando esplicitamente il dialogo privo di descrizione aggiuntiva; titolo conservato |
| Compatibilità del servizio PDF online, schema modelli e client precedenti | Lavori residui della fase precedente, non modificati qui |

## Misure e limiti

| Misura | Risultato |
|---|---|
| Indicatori blu nella testata | 0 |
| Indicatori blu nel menu del PDF affiancato | 0 |
| Nuove scritture aziendali | 0; browser di collaudo con scritture bloccate |
| Pubblicazioni o migrazioni | Nessuna |
| Ambiente provato | App completa locale, account reale Demo Azienda 2 e backend reale |

Gli screenshot sono `POS-demo2-senza-barre.png` e `POS-demo2-PDF-senza-barre.png`; il secondo è stato catturato all’apertura dell’anteprima, prima del completamento del disegno. I successivi download PDF e Word sono stati completati e verificati. Le evidenze sono in `verifica-browser.json`, `test-ui.json`, `test-ui.log`, `types.log` e `lint.log` nella stessa cartella di questo rapporto.

Nessun commit, push, deploy o intervento sui dati delle aziende. Il manifesto e l’archivio conservano tutte le modifiche locali precedenti. Per ripristinare solo questa fase confrontare phaseChangedFiles con il manifesto e l’archivio `pos-semplice-20261202`; evitare un reset generale, che cancellerebbe il lavoro POS precedente ancora non pubblicato.
