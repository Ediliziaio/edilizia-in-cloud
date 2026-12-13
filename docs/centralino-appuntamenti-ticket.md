# Silvio · Appuntamenti e ticket

## Configurazione per il pilota

Usare **Centralino → Linee e AI → Assistenza completa · ticket e appuntamento**. Selezionare un calendario aziendale attivo e verificare durata, preavviso, disponibilità e responsabile. Tenere un contatto d’ufficio per richieste che richiedono una persona.

Distribuire insieme il frontend, fish-agent-tools e fish-agent-proxy con i moduli condivisi. Questa modifica non richiede nuove migrazioni oltre ai prerequisiti del Centralino. La versione delle istruzioni vocali passa a v7. Riesaminare il testo personalizzato degli assistenti già creati, sincronizzare la bozza, simulare i percorsi e pubblicare sul fornitore solo dopo il collaudo. Il salvataggio del codice locale non aggiorna le linee.

## Prove di accettazione

| Frase o situazione | Esito da verificare |
|---|---|
| «La finestra della camera si blocca da ieri» | Verifica del cliente, raccolta dei dettagli mancanti e riepilogo. La descrizione del problema non autorizza il salvataggio. |
| «Vi avevo già chiamato per questa finestra» | Dopo verifica di nome e indirizzo, chiedere quale segnalazione riprendere. Aggiungere una nota solo dopo consenso. |
| «È un’altra finestra» | Raccogliere il dettaglio distintivo e confermare la nuova segnalazione. |
| «Solo pomeriggio, dalle 15» | Proporre fino a due orari di inizio fra le 15 comprese e le 18 escluse. |
| «Va bene anche nei prossimi giorni» | Cercare dal giorno concordato fino al quarto giorno successivo compreso. Leggere la data effettivamente trovata. |
| Orario occupato durante la conferma | Conservare il ticket e proporre orari ancora disponibili. Non prenotare la seconda scelta senza una nuova conferma. |
| «Sì, anzi no» | Non scrivere e chiedere un nuovo riepilogo. |
| Agenda irraggiungibile | Spiegare che la disponibilità non è verificabile e offrire un richiamo. |
| «Voglio spostare l’appuntamento» | Concordare la gestione con l’ufficio. Non creare un secondo appuntamento. |

## Limiti e ripristino

Il controllo automatico dei possibili duplicati nel flusso completo confronta la descrizione normalizzata con quelle delle segnalazioni aperte nella memoria delle cinque pratiche recenti. Le descrizioni diverse richiedono chiarimento. Il confronto non copre tutte le parafrasi o due chiamate simultanee. La verifica del parlato usa la trascrizione disponibile e riconosce alcuni formati di data e ora. Verificare anche rumore, accenti e interruzioni su una linea di prova.

Eseguire npm run test:fish e il controllo Deno dei due servizi. Per il ripristino sospendere il pilota, ripristinare insieme versione precedente delle funzioni e frontend, poi riallineare la configurazione sul fornitore. Verificare le prenotazioni già salvate prima di ripetere una richiesta.
