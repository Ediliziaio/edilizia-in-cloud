# Silvio · Appuntamenti e ticket

## Configurazione per il pilota

Usare **Centralino → Linee e AI → Assistenza completa · ticket e appuntamento**. Selezionare un calendario aziendale attivo e verificare durata, preavviso, disponibilità e responsabile. Tenere un contatto d’ufficio per richieste che richiedono una persona.

Dopo le prime due migrazioni del Centralino applicare 20291213230000_centralino_assistenza.sql. Distribuire insieme il frontend, fish-agent-tools, fish-agent-proxy e appuntamenti-promemoria con i moduli condivisi. Verificare anche whatsapp-send e il cron dei promemoria. La versione delle istruzioni vocali passa a v8. Riesaminare il testo personalizzato degli assistenti già creati, sincronizzare la bozza, simulare i percorsi e pubblicare sul fornitore solo dopo il collaudo. Il salvataggio del codice locale non aggiorna le linee.

## Autonomia di Silvio

In **Linee e AI**, il riquadro di ogni assistente Fish con flusso Assistenza completa permette all’amministratore di abilitare separatamente le opzioni. Sono inizialmente disattivate. Se un assistente serve più numeri, le stesse scelte valgono per tutti i suoi numeri.

- **Assegnazione**. Il calendario aziendale stabilisce chi è disponibile. Il ticket senza incaricato o squadra riceve il dipendente prenotato se attivo e fuori dall’area commerciale. Configurare il calendario con il personale adatto. Il sistema non calcola percorrenze, materiali o abilitazioni professionali.
- **Priorità**. Alcune descrizioni come «non si chiude» o «accesso bloccato» elevano da normale ad alta la priorità di un nuovo ticket. La regola è testuale e può sbagliare. L’ufficio deve rivedere i casi. Le segnalazioni di pericolo seguono il percorso verso una persona.
- **Modifiche vocali**. Il chiamante verificato deve indicare l’appuntamento originale. Il sistema cerca una sola prenotazione futura confermata per cliente, azienda, calendario e assistente con ticket aperto. Esclude calendari con impostazioni di prenotazione commerciale avanzata e interventi con squadra assegnata. Serve almeno un’ora di preavviso. Lo spostamento è limitato ai successivi 60 giorni e conserva il responsabile. La verifica dura dieci minuti. Una modifica concorrente richiede una nuova verifica. In caso di disdetta la pratica torna all’ufficio e il ticket resta aperto.
- **WhatsApp Business**. Selezionare un modello Meta Utility approvato con corpo semplice, in cui {{1}} rappresenta la data e {{2}} l’ora. Esempio «Le ricordiamo il suo appuntamento del {{1}} alle {{2}}». Usare lo stesso testo sia per la conferma sia per il promemoria. Verificare l’anteprima e i costi della linea. Evitare sovrapposizioni con flussi SMS, WhatsApp o altre automazioni già attive. Il numero deve coincidere con il profilo verificato e il contatto CRM collegato alla prenotazione. Silvio deve ottenere un sì separato per i messaggi. Il sistema controlla le esclusioni del contatto anche prima dell’invio.
- **Consegna**. La conferma è messa in coda per il prossimo giro del cron. Per appuntamenti fissati con oltre 25 ore di anticipo viene accodato un promemoria circa 24 ore prima. Ogni giro prende in carico fino a 15 avvisi. Gli avvisi scadono dopo due ore. Il salvataggio delle impostazioni invalida i messaggi pendenti della versione precedente. Dopo uno spostamento serve un nuovo consenso. La revoca vocale ferma i messaggi di assistenza in coda del cliente, inclusi quelli di altre sue prenotazioni nella stessa azienda. Non può ritirare un invio già in elaborazione.
- **Controlli dell’ufficio**. In Assistenza filtrare le pratiche prioritarie e quelle senza incaricato. «Inviato» indica che il canale ha accettato il messaggio. Per invii incerti, controllare le conversazioni prima di qualsiasi reinvio. Nessun nuovo tentativo automatico.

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
| «Voglio spostare l’appuntamento» | Con la funzione attiva, dichiarare giorno e ora iniziali e chiedere un nuovo giorno. Controllare le disponibilità, confermare i due orari e verificare lo stesso identificativo in agenda. Con funzione spenta affidare il seguito all’ufficio. |

## Limiti e ripristino

Il controllo automatico dei possibili duplicati nel flusso completo confronta la descrizione normalizzata con quelle delle segnalazioni aperte nella memoria delle cinque pratiche recenti. Le descrizioni diverse richiedono chiarimento. Il confronto non copre tutte le parafrasi o due chiamate simultanee. La verifica del parlato usa la trascrizione disponibile e riconosce alcuni formati di data e ora. Verificare anche rumore, accenti e interruzioni su una linea di prova.

Eseguire npm run test:fish, il test centralinoAftercare.test.ts e il controllo Deno dei tre servizi. Provare in staging con due aziende, dispositivi di test, un modello di prova e il calendario esterno. Verificare revoca, disdetta e invio incerto. Per il ripristino disattivare tutte le opzioni e verificare la coda, sospendere il pilota, ripristinare insieme versione precedente delle funzioni e frontend, poi riallineare la configurazione sul fornitore. Verificare le prenotazioni già salvate prima di ripetere una richiesta.
