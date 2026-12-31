# Email outreach del superadmin

## Valutazione iniziale · 7,5/10

Revisione del codice alla versione `a703b89a7`. Il voto è la media di quattro giudizi tecnici con uguale peso. Per valutare il rendimento commerciale servono dati di campagne reali.

| Area | Voto | Elementi osservati |
| --- | ---: | --- |
| Automazione | 9 | Sequenze condizionali, finestre orarie, assegnazione per brand, continuità del mittente e presa in carico atomica. |
| Gestione delle risposte | 8 | Posta centralizzata, classificazione, esclusione delle risposte automatiche dalle metriche e arresto delle iscrizioni con risposta. Resta un intervallo tra lettura dello stato e invio. |
| Controlli prima della spedizione | 6 | Limiti progressivi, liste di esclusione e freno sui rimbalzi già presenti. Un errore nelle letture poteva lasciar proseguire il giro. Il compositore manuale non controllava il dominio escluso. |
| Diagnosi | 7 | Dati per casella e server di destinazione. Gli errori di caricamento potevano sembrare assenza di attività. La percentuale di risposte da sola non misura il posizionamento in posta indesiderata. |

## Cosa cambia per lo staff

- In Recapito, «Da verificare» mostra le caselle con bounce oltre il 3% oppure meno dell’1% di risposte su almeno 100 invii. Sono le soglie già usate per i colori. Su pochi invii anche un solo rimbalzo può superare la soglia. Controllare i conteggi prima di intervenire.
- Se la lettura delle esclusioni fallisce, il giro email si interrompe prima dell’assegnazione. Le email ancora in coda saranno rivalutate. Se manca un singolo riferimento, la riga viene rinviata e il suo ID compare nei log. Un riferimento eliminato definitivamente richiede verifica.
- Una nuova email manuale rispetta anche il dominio escluso e l’opt-out in rubrica. Se la scheda selezionata ha un indirizzo diverso, ricontrollarla prima di inviare. Le risposte alle conversazioni esistenti seguono il percorso separato di prima.

## Estensione del sistema

In Sequenze, aprire l’anteprima di attivazione o ripresa e scegliere “Simula la sequenza senza inviare”. La simulazione parte dal primo passo salvato, usa un contatto fittizio e mostra una variante del testo. Si possono provare silenzio, apertura, risposta, autorisposta, disiscrizione e rimbalzo. Per i casi di arresto si sceglie dopo quale email avviene l’evento. Verificare anche i rami alternativi. Gli orari reali dipendono da quote, finestre, disponibilità dei canali e ritardi casuali.

In Statistiche, scegliere una campagna o la panoramica. “Esiti e anomalie” prende l’ultima iscrizione con email inviata per ciascun contatto nei 90 giorni, poi filtra per sequenza. Quindi un contatto raggiunto da due campagne compare soltanto nella più recente. Questo criterio differisce dalla scheda CRM multicanale basata sul primo contatto dei lead appena creati.

- Il denominatore è il numero di contatti con un invio registrato. Non è possibile dedurne quanti messaggi siano arrivati nella posta principale.
- Le risposte escludono autorisposte, rimbalzi e disiscrizioni classificate. Le opportunità vinte richiedono origine outreach_email e data di vittoria nel periodo successivo al primo invio considerato. Una vittoria è un indicatore commerciale, senza verifica di pagamento o attivazione del cliente.
- Gli appuntamenti sono associati al contatto e possono avere origine diversa. Non includono annullamenti, assenze o blocchi del calendario. Reclami e rimbalzi derivano dalle esclusioni registrate sull’indirizzo. Le metriche possono sovrapporsi e risentono di schede duplicate o dati storici mancanti.
- La diagnosi si aggiorna ogni cinque minuti con la scheda aperta. Per gli invii incerti controllare prima il registro del provider. Non riaccodare automaticamente. La soglia di recupero del dispatcher è 15 minuti. Una spedizione potenzialmente già affidata al provider viene segnalata come incerta.
- “Suggerisci un test con AI” usa solo otto conteggi. La proposta non modifica testi o volumi. Valutare una sola variazione per volta su gruppi comparabili e controllare reclami e conversioni per 100 contatti.

Per le campagne marketing, la selezione iniziale e il controllo del lotto escludono anche l’opposizione generale. Per le campagne CRM è stata aggiunta la deduplicazione per indirizzo. I messaggi marketing differiti con contatto collegato ricontrollano la scheda. Se le esclusioni non sono leggibili l’invio marketing non prosegue. L’adattatore delle automazioni verifica gli indirizzi nel contesto dell’azienda della coda.

## Verifica e rilascio

1. Provare la migrazione in staging prima di pubblicare le funzioni. Il file `scripts/test-outreach-esiti.sql` esegue una prova autonoma in transazione su un database locale vuoto con schema ridotto. Non usarlo su un database aziendale. La migrazione di rilascio è `20300207120500_outreach_controlli_conversioni.sql`. Pianificare gli indici in un momento di basso carico.
2. Distribuire insieme ai moduli condivisi `outreach-dispatch`, `outreach-send-single`, `outreach-ai-summary`, `send-email-campaign`, `send-crm-campaign`, `process-email-outbox`, `process-automation` e `preview-email-audience`. Prima del cambio di dispatcher attendere il completamento dei processi precedenti. Senza la nuova funzione SQL il controllo finale rinvia gli invii. La verifica riduce l’intervallo di rischio ma non costituisce una transazione unica con il provider esterno.
3. Pubblicare il frontend. Verificare con caselle di prova la risposta durante l’invio, una disiscrizione, un messaggio incerto e il comportamento del provider AI. Confrontare tempi della coda e richieste al database con il carico abituale.
4. In caso di ritorno alla versione precedente, sospendere prima il dispatcher e riconciliare le righe in stato sending con last_error uguale a HANDOFF_PENDING. Il vecchio recupero potrebbe rimetterle in coda. Non eliminare le esclusioni.

## Riferimenti GitHub

La separazione dei reclami è discussa in [listmonk](https://github.com/knadh/listmonk/issues/497). [Postal](https://github.com/postalserver/postal/blob/main/doc/config/yaml.yml) distingue la durata dei messaggi in attesa dalla permanenza nelle liste di esclusione. [Dittofeed](https://github.com/dittofeed/dittofeed) descrive i test delle campagne e il monitoraggio dei percorsi.
