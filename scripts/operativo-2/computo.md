# Rapportini a computo, verifica locale del 13 dicembre 2026

## Ambito
La vista delle impostazioni usa esempi locali e, per chi vede le commesse, la lettura delle lavorazioni della commessa selezionata. Non scrive quantità e non legge prezzi. Il PDF è il facsimile del modello e non contiene le misure simulate. Le varianti settoriali sono esempi descrittivi. Non registrano trasporti, interventi o movimenti di magazzino.

L’app e l’ufficio condividono la lettura delle quantità. Un errore non equivale a zero voci. Nel rendiconto il riferimento economico è importo diviso quantità della voce collegata. Richiede visibilità degli importi, stessa unità e riproducibilità al centesimo. Applicarlo è una scelta manuale. Non modifica il listino del committente.

## Prove
- 331 test Vitest superati in 18 file. Lint e controllo TypeScript mirato sui sorgenti interessati. Alcuni test React emettono avvisi act.
- Chromium isolato con risposte simulate, viewport desktop 1250 e mobile 390. Posa 30 + 32 su 100, residuo 38. Selettore commessa di prova con 20 + 5 su 75, residuo 50. Non è stato usato un account cliente.
- Eseguire `node scripts/operativo-2/computo.mjs` per riprodurre la doppia dichiarazione con la RPC precedente e verificare la nuova. Database effimero con schema minimo, permessi e funzione privata di registrazione simulati. Migrazione ripetuta due volte. Prove di correzione, storno, documento chiuso e altra commessa.
- PostgreSQL 17 in contenitore temporaneo senza rete, stesso schema minimo. Due sessioni inviano quantità 5 e 7 sullo stesso documento con valori letti 0 e 12 altrove. La prima resta in transazione per 3 secondi. Una sessione risulta in attesa di lock. Al commit il secondo salvataggio viene respinto. Due righe, totale 17. Il controllo riguarda questa RPC, non tutte le origini di avanzamento.

## Prima del rilascio
Provare su copia aggiornata con autenticazione, RLS, funzioni private e trigger effettivi. Verificare utenti senza importi e con importi, listini, lettura commessa, aggiornamento presenze, SAL e magazzino. Rieseguire build e regressioni dopo integrazione con main. Nessun rilascio o intervento sullo storico.
Distribuire interfaccia e migrazione in modo coordinato. I client precedenti devono aggiornarsi per confermare quantità aggiuntive in presenza di altri documenti. Per il rollback ripristinare la sola funzione avanzamento_del_giorno_salva della migrazione 20290704200000 e le relative autorizzazioni, poi la versione precedente dell’interfaccia. Non cancellare i movimenti registrati.
