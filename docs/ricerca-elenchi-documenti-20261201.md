# Ricerca negli elenchi documentali — collaudo locale

La richiesta del 1 dicembre estende il comportamento della barra di Fatture ricevute alle sezioni DDT, Ordini e Acquisti, Richieste d'offerta e Rapportini. L'interfaccia conserva gli elenchi e i filtri esistenti: nessuna nuova scheda di risultati o pannello di ricerca.

Il motore testuale condiviso riusa la normalizzazione delle fatture: accenti, maiuscole, alias e unità tecniche; più parole richiedono tutte le corrispondenze nella stessa unità originale, una frase tra virgolette deve comparire contigua nello stesso campo. Descrizione e codice di una singola riga possono essere cercati insieme; due prodotti diversi non vengono uniti per inventare una corrispondenza. Le date e gli stati degli altri documenti restano nei controlli già presenti della rispettiva sezione. Non si applicano automaticamente agli ordini o ai rapportini i filtri finanziari delle fatture.

Solo campi documentali espliciti sono ricercabili. Nessuna serializzazione completa di record/JSON, nessun prezzo o costo aggiunto ai testi, nessun OCR nuovo, nessuna ricerca su file binari o download da Storage. Le nuove letture passano dal client ordinario con identità dell'utente, azienda e RLS; il codice modificato resta locale. Nessuna migrazione remota, pubblicazione o push.

## Simulazioni osservate nella pagina autenticata

| Sezione | Ricerca | Risultato |
| --- | --- | --- |
| Fatture ricevute | `prova` | 2 fatture nella tabella originale |
| Fatture ricevute | `"materiale prova manuale"` | 1 fattura |
| Fatture ricevute | `zznessunrisultatocollaudo` | 0 fatture |
| Fatture ricevute | campo svuotato | 357 fatture, 358 righe DOM con intestazione |
| Rapportini, dicembre 2026 | `SCAVO` | 1 rapportino su 13 |
| Rapportini, dicembre 2026 | `"squadra B"` | 2 rapportini su 13 |
| Rapportini, dicembre 2026 | campo svuotato | 13 rapportini |
| DDT | `"materiale prova manuale"` | 3 bolle, ricerca sulle righe |
| DDT | parola assente / campo svuotato | 0 / 263 bolle |
| Richieste d'offerta | `"materiale prova manuale"` | 1 richiesta, ricerca sulle righe |
| Richieste d'offerta | parola assente / campo svuotato | 0 / 129 richieste |
| Richieste d'offerta | virgolette aperte | messaggio per completare la frase, cancellando torna l'elenco |
| Ordini e Acquisti, elenco | `"materiale prova manuale"` | 4 ordini, ricerca sulle righe |
| Ordini e Acquisti, elenco | `MATERIALE PROVA MANUALE` | gli stessi 4 ordini |
| Ordini e Acquisti, elenco | parola assente / campo svuotato | 0 / 267 ordini |
| Ordini e Acquisti, pipeline esistente | `"materiale prova manuale"` | 1 ordine in bozza + 1 richiesta d'offerta; gli ordini annullati restano esclusi dalle colonne operative come prima |
| Ordini e Acquisti | ritorno a Elenco e campo svuotato | 267 ordini |

La ricerca fatture continua a utilizzare lo snapshot locale limitato già documentato nel rapporto precedente; le altre pagine leggono i documenti accessibili mediante la normale sessione dell'app. Queste prove non equivalgono a un collaudo dell'intero archivio o di tutti i ruoli della produzione. Nessuna azione di modifica su fatture, DDT, ordini, offerte, rapportini o pagamenti è stata eseguita durante le simulazioni.

## Verifiche e riproduzione

`npm run test:search-documents` esegue le prove logiche e UI delle quattro sezioni. `npm run test:search-core` conserva la regressione del motore fatture. `npm run typecheck:search-documents` controlla tipi e dipendenze delle quattro pagine effettivamente modificate.

Le prove comprendono la riga numero 1001, pagine figlie indipendenti dall'embed delle testate, nessun risultato parziale dopo un errore, cambio azienda e annullamento delle letture. I nuovi testi degli acquisti hanno un limite esplicito di 20.000 righe per lettura: superarlo richiede di restringere il perimetro, senza troncamento silenzioso. La lettura testuale DDT è annullabile e ha un timeout totale di 12 secondi.

La cache autorizzativa preesistente dei rapportini non è stata ridisegnata: la nuova ricerca filtra i dati già caricati dalla pagina. Le nuove letture testuali DDT e acquisti distinguono azienda, identità e permessi correnti. Non si certificano tutte le combinazioni di ruolo o una revoca distribuita in produzione.

Verifica integrata del coordinatore: **292 test superati in 11 file** (le sette suite documentali e le quattro suite del motore fatture). Lint mirato dei nuovi moduli di ricerca e delle nuove prove superato; `git diff --check` superato. Nessun push.

Dopo l’ultima correzione della verifica permessi DDT: intera suite UI DDT/RDO rieseguita **26/26 superati**, inclusi tre casi nuovi (attesa, accesso negato, errore e recupero cancellando la ricerca). Totale dei casi distinti verificati: **295**, ottenuto dai 292 della regressione integrata più i tre nuovi; typecheck finale sulle quattro pagine superato. Browser lasciato visibile su Fatture ricevute con campo vuoto e tabella originale.
