# Centralino operativo · rilascio pilota

## Cosa cambia per l’ufficio

- Aprire **Centralino → Da gestire**. I richiami sono ordinati per scadenza. “Prendi in carico” aggiorna solo una richiesta ancora libera e invariata. Un esito senza contatto mantiene aperto il richiamo.
- Il riquadro delle chiamate senza risposta comprende anche occupato e tentativi in uscita. È un elenco di eventi della giornata, non un conteggio di persone che aspettano. Mostra cinque eventi e rimanda allo storico filtrato. Il pulsante di richiamo immediato nel riquadro è limitato agli ingressi con numero noto.
- La giornata telefonica è calcolata in Europe/Rome per tutte le aziende. I totali dello storico seguono tipo e agente. La ricerca di testo e l’esito restringono l’elenco. Lo storico generale interroga il database a pagine di 100. Le schede contatto mantengono il proprio storico compatto. Le schede richiami e assistenza riepilogano al massimo 100 attività ciascuna.
- **Linee e AI** offre undici percorsi guidati, fra cui accoglienza, qualificazione, trasferimento, assistenza e richiami commerciali. Prima della pubblicazione verificare voce, strumenti, destinazioni, calendario, tariffe, credito e recapiti di riserva. La prova vocale web non collauda la rete.
- **Chiama con AI** nella coda richiede un contatto CRM, recapito concordato e un assistente Fish attivo per i richiami commerciali. Usarlo solo per le richieste commerciali concordate. Confermare telefono, assistente e linea. I controlli sul server rileggono attività e contatto e bloccano variazioni, destinatari diversi e contatti esclusi. La chiave del tentativo è legata alla versione dell’attività. Se l’esito è incerto consultare lo storico prima di aggiornare l’attività. Una chiamata avviata non chiude il richiamo.

## Come provare le nuove schede

1. **Regole**. Selezionare una linea e una sede, controllare giorni, festività e orari di Roma. L’apertura è inclusa, la chiusura esclusa. Un turno che termina il giorno dopo usa il giorno di partenza e rispetta le festività di entrambi i giorni. La regola iniziale conserva il comportamento precedente. La sospensione riguarda la risposta Fish in ingresso. Se cambia la linea, riesaminare e salvare la regola. Solo un amministratore dell’azienda può confermarla.
2. **Chiamata persa**. Attivare l’opzione e provare un ingresso senza risposta con numero internazionale visibile. Controllare in Attività che il richiamo sia assegnato a chi ha salvato la regola e scada oggi. Controllare anche l’avviso secondo le preferenze dell’utente. Il dispositivo deve essere già abilitato per ricevere notifiche push. Ripetere l’evento con la stessa sessione e verificare una sola attività. Sessioni distinte del gestore e di Fish possono produrre attività separate. Le chiamate che non raggiungono il registro richiedono un flusso eventi del gestore.
3. **In diretta**. Confrontare chiamate registrate e presenza operatori con le postazioni effettive. L’elenco si aggiorna ogni cinque secondi. Una chiamata rimasta aperta nel registro può risultare ancora attiva. Provare tastierino, attesa, ripresa e chiusura su due dispositivi. Il monitor non misura la coda del gestore.
4. **Silvio**. Con una chiamata web registrata nello storico, provare gli appunti manuali. Dopo informativa e consenso, verificare l’audio delle due parti con un testo fittizio di oltre 15 secondi. Fermare o mettere in attesa. L’ultimo frammento già acquisito può terminare l’elaborazione. Controllare trascrizione, consumo di credito e proposta. Salvare manualmente solo la parte utile prima di cambiare scheda. Il collegamento CRM richiede un contatto associato e i permessi corretti. Le bozze locali non sono un archivio. Verificare anche la conservazione dei dati presso i fornitori.
5. **Statistiche**. Confrontare giorni, esiti, minuti e costi AI con i registri. Le chiamate prive di importo sono evidenziate. Le spese del gestore sono escluse. I richiami Fish e gli appuntamenti di assistenza sono conteggi di record nel periodo, non tassi di conversione.
6. **Automazioni**. Configurare separatamente il canale SMS o WhatsApp per gli appuntamenti con consenso, verificare il destinatario e provare annullamento, revoca e duplicati prima di abilitare l’invio. Il collegamento dalla scheda Regole apre il modulo esistente. Nessun messaggio parte con l’installazione.

## Dipendenze telefoniche

Il gestore deve configurare deviazione, squillo simultaneo, attesa prima del passaggio e destinazione alternativa in caso di rifiuto. Il valore di squillo nella pagina è un promemoria. La segreteria AI raccoglie un messaggio per il richiamo. Il trasferimento assistito usa gli strumenti Fish già disponibili. Il passaggio manuale tra due postazioni web, la stima di attesa in coda e lo squillo a browser chiuso restano da integrare.

## Distribuzione coordinata

1. Provare in staging con dati fittizi e una linea di test. Controllare che le migrazioni Fish, CRM, permessi, Telnyx e storico della versione di partenza siano presenti. Applicare nell’ordine 20291213210000_centralino_operativo.sql e 20291213220000_centralino_regole.sql nel normale flusso di rilascio. Il test PGlite usa tabelle minime e identità simulate. Verificare le policy reali con due aziende, un amministratore, un addetto, un profilo in sola lettura e un utente senza permessi.
2. Distribuire insieme il frontend, centralino-assistente, fish-inbound, telnyx-webrtc-token e initiate-outbound-call con i relativi moduli condivisi. Verificare silvio-transcribe-audio e il router AI. Una funzione fish-inbound aggiornata prima del database rifiuta le sessioni. Aggiornare le schede aperte. Le versioni precedenti del browser non inviano ID linea e numero al servizio token. Il nuovo servizio respinge tali richieste. Durante il passaggio mantenere i telefoni dell’ufficio raggiungibili.
3. Controllare che i numeri voce Telnyx abbiano capacità e identificativi corretti. Un numero solo SMS non abilita la voce. Le linee Fish richiedono l’associazione verificata dalla piattaforma. Selezionare la linea in Telefono oppure alla prima chiamata. La scelta vale per la sessione dell’operatore. I permessi AI esistenti e la sola lettura governano il rilascio dei token. Il gestore deve limitare le identità chiamanti consentite, le destinazioni e la spesa sulla connessione WebRTC. La selezione nell’app da sola non vincola la rete.
4. Registrare una postazione per operatore. Il token è associato alla credenziale dell’utente. Il centralino deve inoltrare alla credenziale corretta. Una linea selezionata nel browser non cambia la destinazione SIP. Testare con una sola linea per postazione. La ricezione è esplicita, richiede una pagina aperta e una sessione valida. Disattivarla prima di effettuare chiamate uscenti. Una chiamata in ingresso appare a schermo. Non sono previste notifiche a browser chiuso.

## Collegare il numero già usato dai clienti

Da **Linee e AI** selezionare l’assistente, indicare il numero completo, tipo di linea, gestore se noto e preferenza di risposta. Non allegare password. La richiesta non attiva inoltri o portabilità. Se il gestore consente SIP, instradare prima le chiamate senza risposta. In alternativa verificare deviazione condizionata, costi e presentazione del numero originale. Per un cellulare controllare anche la segreteria. Evitare trasferimenti al numero che ha già attivato l’assistente.

Nel registro segnare separatamente ingresso, passaggio al collega, uscita umana e AI. Annotare rete e risultato senza dati personali. Una modifica dell’associazione rilevata cambia la firma della linea. Le modifiche esterne sul centralino richiedono un nuovo collaudo manuale. Un esito negativo è informativo, non blocca automaticamente il traffico. I risultati si riferiscono alla configurazione scelta e alle ultime 100 prove.

## Verifiche prima di aprire il traffico

- Chiamare da fisso, mobile e numero nascosto. Verificare numero, audio bidirezionale, orari, inoltro e risposta dell’ufficio prima del timeout.
- Provare trasferimento accettato, rifiuto, assenza, chiamate simultanee e indisponibilità AI. Concordare e confermare il recapito per il richiamo. Controllare ticket, appuntamento e note sul cliente corretto.
- Provare le uscite verso due reti italiane distinte, inclusa la richiamata verso il numero mostrato. Verificare che un cambio linea non modifichi tentativi già registrati.
- Provare microfono negato, token scaduto, rete assente, disconnessione e cambio azienda. Evitare di attivare registrazioni prima della verifica delle informative, dei tempi di conservazione e dei permessi.
- Misurare richiami entro scadenza, tentativi senza seguito, trasferimenti accettati, appuntamenti confermati e costo per pratica. Confrontare con il periodo precedente sullo stesso volume e fascia oraria.

## Ritorno alla configurazione precedente

Sospendere l’inoltro sul centralino del gestore, ripristinare il gruppo di risposta originario e provarlo da un telefono esterno. Disattivare la ricezione web. Ripristinare insieme bundle e funzioni della release precedente se necessario. Disattivare la creazione delle attività prima di tornare alla versione precedente. I due trigger sulle chiamate restano installati anche dopo il ripristino del frontend. Il registro può rimanere conservato. Riconciliare chiamate, ticket e richiami pendenti prima di riattivare l’AI.

## Test locali ripetibili

```sh
npm run test:fish
node --test scripts/fish-centralino/centralino-operativo.test.mjs
node_modules/.bin/vitest run src/test/ui/centralinoBrowser.test.tsx src/test/ui/centralinoCompanion.test.tsx src/test/logic/centralinoAssistente.test.ts src/test/logic/centralinoRichiamoAI.test.ts src/test/logic/ufficioLingua.test.ts src/test/ui/telefoniaVerita.test.tsx src/test/logic/telefoniaSoloAdminRestoSeguePermesso.test.ts src/test/logic/telnyxNumeriReali.test.ts
deno check --no-lock supabase/functions/centralino-assistente/index.ts supabase/functions/fish-inbound/index.ts supabase/functions/telnyx-webrtc-token/index.ts supabase/functions/initiate-outbound-call/index.ts
BUILD_MAX_RSS_MB=10240 npm run build:bundle
```
