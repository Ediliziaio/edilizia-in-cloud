# Pianificazione e collaborazione · verifica locale

[Squadra](http://127.0.0.1:8206/azienda/attivita?vista=squadra) · [Gantt](http://127.0.0.1:8206/azienda/attivita?vista=gantt) · [Registro](http://127.0.0.1:8206/azienda/attivita?tab=registro)

Dati sintetici in memoria. Per una nuova esecuzione a porta libera usare `REGISTRO_PORT=8206 node dev/registro-giorno/start.mjs`. Il riavvio azzera i dati della simulazione.

## Prove ripetibili

1. Come Paolo aprire Squadra, scegliere il modello per quattro reparti, assegnare il secondo passaggio a Giulia e il terzo a Luca. Salvare e simulare un preventivo accettato. Verificare in Progetti le quattro attività e in Squadra la coda vuota.
2. Dai commenti del DDT avviare, sospendere, riprendere e terminare il timer. Le sessioni restano separate dal consuntivo manuale e dalle ore di presenza. Il registro mostra solo gli eventi disponibili. Nessun evento in una fascia oraria non dimostra inattività.
3. In Via Roma 18 rispondere a Luca sulla squadra di posa selezionando entrambi i destinatari. Giulia vede la risposta e Luca la menzione e l’incarico Acquisti. La conversione in attività personale offre la condivisione nella commessa su scelta esplicita.
4. Nel Gantt trascinare la barra, controllare le nuove date e confermare. Allungare la maniglia destra e annullare. La modifica è riservata agli amministratori. Le sovrapposizioni sono avvisi, il carico confronta stime residue e disponibilità settimanali simulate.
5. Le conferme esterne richiedono Elabora coda da un amministratore. Il modello è quello salvato al momento della conferma. Un ritorno in bozza prima dell’elaborazione rimuove la voce in attesa. Le attività già generate restano. Silvio riceve una bozza su richiesta esplicita.

## Copertura e limiti

315 test applicativi in 29 file, controllo TypeScript mirato e 8 prove con `node --test dev/registro-giorno/database.test.mjs`. Il test con 5.000 schede riguarda il calcolo delle sovrapposizioni. La prova mobile usa il browser integrato. La migrazione finale aggiunge controlli sulle date e sul ritorno in bozza verificati nel database di test dopo l’avvio della demo.

Prima del rilascio provare la migrazione 20291213200000 in staging con le policy effettive e due sessioni simultanee. Verificare chiamate e appuntamenti su dati rappresentativi, archiviazione privata e acquisizione vocale da dispositivi reali. Completare le traduzioni delle nuove stringhe italiane. Lo storico delle scadenze parte dalla migrazione e considera le schede ancora visibili con il titolo corrente.
