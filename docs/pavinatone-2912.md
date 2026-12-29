# Prompt di miglioramento • Pavinatone

Migliora tre operazioni in Edilizia in Cloud usando i flussi esistenti e senza modificare dati reali.

1. Nel caricamento multiplo delle paghe consenti la ricerca per nome, cognome e matricola. Distingui gli omonimi, segnala i cessati e mantieni i controlli sul codice fiscale. Nessuna assegnazione automatica per semplice somiglianza del nome.
2. Dal cedolino emesso apri il modulo di pagamento della sua esatta scadenza, anche in caso di acconto. Mostra il residuo e richiedi conferma. Se il collegamento manca o è incoerente, blocca la registrazione. Riutilizza la contabilizzazione dello Scadenzario.
3. Nella scheda di un articolo collega codici di fornitori diversi e rendili ricercabili nelle giacenze. Impedisci associazioni ambigue dello stesso codice per lo stesso fornitore in azienda. Per i doppioni suggeriti fai scegliere esplicitamente quali spostare e riepiloga la giacenza risultante prima di confermare. Conserva i vincoli di magazzino e lo storico.
4. Riconosci in ricezione il codice associato al fornitore della fattura o del DDT, anche durante il carico al salvataggio e le conferme in blocco. Con un conflitto fra articoli o con deposito o unità diversi richiedi una verifica manuale.
5. Verifica omonimi, pagamenti parziali, permessi, isolamento aziendale, codici duplicati e fusioni selettive. Documenta i limiti e separa la migrazione dal rilascio.

## Uso e rilascio

- In Personale, apri Cedolini e carica le buste. Nel campo della persona cerca anche per cognome e matricola insieme. Il codice fiscale è mostrato solo negli ultimi quattro caratteri.
- Per un cedolino emesso con documento collegato e scadenza individuale, scegli **Registra pagamento**. Verifica dipendente, periodo, residuo, conto e data. Il saldo aggiorna lo stato attraverso la procedura dello Scadenzario. Il pulsante rispetta i permessi di pagamento.
- In Giacenze, apri il dettaglio dell’articolo da mantenere. In **Codici dei fornitori** collega un fornitore e il suo codice. Ripeti per ogni fornitore. Il collegamento consente la ricerca e lascia invariata la quantità.
- Per unire doppioni suggeriti con codice interno differente, conserva prima quel codice esatto associandolo al fornitore del doppione. Se manca il fornitore, correggi prima l’anagrafica. Seleziona solo le righe che identificano il medesimo materiale. Verifica il totale proposto prima della conferma irreversibile.
- Il codice è univoco per azienda e fornitore anche tra depositi diversi. Il riconoscimento usa il codice articolo riportato nella riga di ricezione, il fornitore e l’azienda. Ignora maiuscole e spazi esterni. Conserva zeri iniziali e punteggiatura.
- Da una fattura ricevuta, prepara la ricezione. Nella bolla risultante o nel DDT importato, scegli **Seleziona tutte e proponi**. Se il collegamento è univoco e il deposito e l’unità coincidono, la proposta indica l’articolo esistente. Resta la conferma della consegna. L’opzione di carico al salvataggio usa la stessa regola.
- Senza associazione si applicano le regole ordinarie del gestionale. Il sistema non impara nuovi codici dal solo nome. Per XML con più codici si usa il codice principale estratto in codice_articolo. Le righe di commessa restano separate dal catalogo di magazzino.
- In staging le migrazioni 20300201191000 e 20300201192000 sono già applicate. Negli altri ambienti vanno applicate in questo ordine prima del frontend. Provare con un utente abilitato e uno in sola lettura. Il test SQL isolato usa dati fittizi e simula i permessi. Non eseguirlo sul database applicativo.
