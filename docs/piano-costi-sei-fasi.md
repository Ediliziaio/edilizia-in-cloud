# Costi · Piano di lavoro e collaudo

Ambito: Costi → Spese e ricevute. Le prove usano dati sintetici e rete simulata, senza contatti esterni o movimenti in produzione.

1. Archivio. Una riga per documento, miniature private, persona, fornitore, origine verificabile, filtri, selezione ed esportazione. Provare ricerca, ordinamento sull’intero risultato, tastiera, cambio di larghezza e dati mancanti.
2. Rimborsi. Distinguere il debito verso il dipendente dallo stato del costo. Sommare gli anticipi per utente, separare richieste pendenti, note respinte e rimborsi conclusi. Verificare che due persone omonime restino distinte. Pagamenti solo in Tesoreria.
3. Controlli. Confrontare data, descrizione e importo, proporre fatture con la procedura esistente, correggere importo e riparti con controllo di concorrenza. Verificare centesimi, permessi, rate, riparti al 100%, conflitti e richieste personali protette.
4. Acquisizione. Selezione multipla, una conferma per documento, controllo leggibilità, OCR e suggerimenti dai dati aziendali. Verificare importo, categoria, fornitore, destinazione, correzioni manuali e annullamento.
5. Analisi. Confronto col mese precedente, contatori interattivi, spese prive di documento e totali filtrati. Provare mese vuoto, cambio anno e duplicati.
6. Telefono. Bozze sul dispositivo separate per azienda e utente, ripresa manuale dopo interruzione, storico personale. Verificare offline, ripristino senza reinvio automatico, rimozione e schermate strette.

Prima del rilascio eseguire test di logica, UI, controlli statici e simulazioni locali Chromium/WebKit. Tenere separati i risultati locali dalla verifica del database e degli accessi reali.

## Risultati locali

- 161 test superati in 18 suite mirate. Inclusi il collegamento e lo scollegamento fattura su database isolato, i pagamenti, i permessi, le quote e gli anticipi. TypeScript mirato ed ESLint senza errori.
- Chromium e WebKit con dati dimostrativi. Verifiche a 320, 360, 390, 430, 768 e 1160 px oltre alla panoramica da 1380 px. Provati ricerca, filtri, visibilità e larghezza colonne, navigazione nel popup, conflitto di aggiornamento, esportazioni, OCR locale, foto ripetuta, coda da 12,50 e 17 euro, salvataggio offline e recupero.
- L’importazione in gruppo accetta fino a 15 immagini e confronta i file identici nello stesso gruppo. Il controllo sulle righe del mese è un avviso. Nessuna eliminazione o conferma automatica.
- Il confronto mensile è sui documenti accessibili. Il criterio di provenienza distingue personale, presenza di allegati e archivio. Il canale non viene ricostruito se mancano dati certi.
- Le bozze contengono le immagini nel browser del dispositivo. Restano disponibili fino al salvataggio o alla rimozione manuale, salvo cancellazione dei dati del browser. Offline è necessaria la pagina già caricata. Dopo il ritorno online la conferma rimane manuale.
- Gli abbinamenti seguono le regole del collegamento singolo esistente. Per le spese originate dal personale, si passa dal flusso di approvazione. Le simulazioni non eseguono pagamenti reali né attestano la resa della fotocamera fisica o del servizio OCR in produzione.
