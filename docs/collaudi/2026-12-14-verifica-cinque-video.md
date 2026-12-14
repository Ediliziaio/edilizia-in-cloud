# Verifica dei cinque video WhatsApp del 2, 7 e 11 dicembre 2026

Base di confronto d77dc836e di main. Riesame dei fotogrammi e delle richieste audio. Nessun dato del cliente o video è incluso nella modifica.

| Video | Riscontro | Intervento e prova |
|---|---|---|
| 02/12 08.46.50 | [Correzioni precedenti](2026-12-11-unita-prezzi-tablet.md) per vendita, listino, incassi, residui, ordinamento naturale, vista e navigazione. L'ordinamento per colonna da solo non consente una sequenza libera. | Collegamenti «Cantieri preferiti» sopra il riepilogo. Aggiungere i cantieri in sequenza o spostarli con la freccia. Rimangono ordinati per azienda, utente e browser. Vengono risolti sulla mappa accessibile corrente. Nessun riordino forzato della tabella paginata. |
| 07/12 16.49.37 | Correzioni precedenti dello scorrimento. | WebKit locale, tabella reale con 26 unità simulate, 768 × 1024. Spostamento verticale programmato di 218 px, orizzontale interno di 272 px, larghezza pagina 768 px. Non riprodotti su iPad fisico il blocco del gesto o il banner offline. |
| 11/12 09.18.46 | Mancava la selezione delle fatture per cartella. Nei costi senza fattura «Nessuna» indicava l'assenza di commessa. | Selettore per protocollo nel periodo attivo, ricerca per numero esatto o nome, scelta «Spese generali» nel costo singolo. Anche i vecchi costi senza fattura privi di commessa e quote rientrano in questo criterio. Nessun dato storico riscritto. |
| 11/12 09.18.48 | Cantiere difficile da identificare dal solo codice, filtro incompleto oltre 150 ripartizioni. | Ricerca per descrizione, indirizzo e sigla, nomi anche nelle righe, filtro server per cantiere, unità collegate e spese generali. Elenco, periodo, settimana ed esportazione condividono la selezione. Grafico annuale e numero senza data restano aziendali. |
| 11/12 10.17.20 | Una fattura SG figurava da collegare. | Da Collega si apre la conferma del protocollo esistente. Una fattura SG già numerata esce da «Da collegare». Il protocollo non registra un costo o un pagamento, non crea commesse e non cambia le ripartizioni. |

## Limiti e rilascio

Il filtro trova le rate sia per cartella della fattura sia per imputazione del costo. Una rata condivisa compare intera una sola volta nel singolo risultato. Evitare di sommare filtri diversi per ricostruire un consuntivo. Restano i limiti preesistenti di periodo e del riepilogo.

Supabase di produzione consultato solo per verifiche in lettura. La nuova funzione è security invoker e usa le fonti e i permessi esistenti. PGlite ha eseguito la migrazione su schema ridotto con controllo di appartenenza simulato, 151 costi ripartiti, destinazione superata, fatture con e senza costo, accesso anonimo e azienda diversa. Da verificare in staging con RLS effettiva, ruoli diversi e PostgREST, controllando elenco, pagati, residui e CSV sullo stesso periodo. Nessun test con pagamenti reali.

Prima del frontend applicare 20291214010000_scadenzario_fonti_cartella.sql e verificare la disponibilità della funzione via API. In caso di problemi ripristinare il frontend precedente. La funzione aggiuntiva può restare inutilizzata. Il rilascio non richiede conversioni di dati.

## Esiti locali

- Prima delle modifiche, 199 test superati. Esecuzione finale ampliata con 496 test superati in 53 file Vitest, inclusi i controlli SQL. Configurazione locale estesa alla directory delle dipendenze condivise per consentire il caricamento del worker PDF.
- Controllo TypeScript mirato senza diagnostica. ESLint sui sorgenti modificati esclusi i tipi generati, zero errori e nove avvisi.
- Dieci controlli sequenziali del trigger prezzi e pagamenti superati con PGlite. PostgreSQL nativo non ha potuto allocare memoria condivisa. La prova concorrente tra due sessioni non è stata rieseguita.
- Nessuna build completa o pubblicazione. Rimangono da eseguire il collaudo con l'intera applicazione su Safari fisico e la verifica su dati di staging.
