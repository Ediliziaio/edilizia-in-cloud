# Centralino operativo · rilascio pilota

## Cosa cambia per l’ufficio

- Aprire **Centralino → Da gestire**. I richiami sono ordinati per scadenza. “Prendi in carico” aggiorna solo una richiesta ancora libera e invariata. Un esito senza contatto mantiene aperto il richiamo.
- Il riquadro delle chiamate senza risposta comprende anche occupato e tentativi in uscita. È un elenco di eventi della giornata, non un conteggio di persone che aspettano. Mostra cinque eventi e rimanda allo storico filtrato. Il pulsante di richiamo immediato nel riquadro è limitato agli ingressi con numero noto.
- La giornata telefonica è calcolata in Europe/Rome per tutte le aziende. I totali dello storico seguono tipo e agente. La ricerca di testo e l’esito restringono l’elenco. Lo storico generale interroga il database a pagine di 100. Le schede contatto mantengono il proprio storico compatto. Le schede richiami e assistenza riepilogano al massimo 100 attività ciascuna.
- **Linee e AI** offre cinque percorsi guidati esistenti, fra cui accoglienza, qualificazione, trasferimento, assistenza e richiami commerciali. Prima della pubblicazione verificare voce, strumenti, destinazioni, calendario, tariffe, credito e recapiti di riserva. La prova vocale web non collauda la rete.
- **Chiama con AI** nella coda richiede un contatto CRM, recapito concordato e un assistente Fish attivo per i richiami commerciali. Usarlo solo per le richieste commerciali concordate. Confermare telefono, assistente e linea. I controlli sul server rileggono attività e contatto e bloccano variazioni, destinatari diversi e contatti esclusi. La chiave del tentativo è legata alla versione dell’attività. Se l’esito è incerto consultare lo storico prima di aggiornare l’attività. Una chiamata avviata non chiude il richiamo.

## Distribuzione coordinata

1. Provare in staging con dati fittizi e una linea di test. Controllare che le migrazioni Fish, CRM, permessi, Telnyx e storico della versione di partenza siano presenti. Applicare solo la migrazione 20291213210000_centralino_operativo.sql nel normale flusso di rilascio. Il test PGlite usa tabelle minime e identità simulate. Verificare le policy reali con due aziende, un amministratore, un addetto, un profilo in sola lettura e un utente senza permessi.
2. Distribuire insieme il frontend, telnyx-webrtc-token e initiate-outbound-call con i relativi moduli condivisi. Aggiornare le schede aperte. Le versioni precedenti del browser non inviano ID linea e numero al servizio token. Il nuovo servizio respinge tali richieste. Durante il passaggio mantenere i telefoni dell’ufficio raggiungibili.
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

Sospendere l’inoltro sul centralino del gestore, ripristinare il gruppo di risposta originario e provarlo da un telefono esterno. Disattivare la ricezione web. Ripristinare insieme bundle e funzioni della release precedente se necessario. La migrazione è additiva e il registro può rimanere conservato. Riconciliare chiamate, ticket e richiami pendenti prima di riattivare l’AI.

## Test locali ripetibili

```sh
npm run test:fish
node --test scripts/fish-centralino/centralino-operativo.test.mjs
node_modules/.bin/vitest run src/test/ui/centralinoBrowser.test.tsx src/test/logic/centralinoRichiamoAI.test.ts src/test/logic/ufficioLingua.test.ts src/test/ui/telefoniaVerita.test.tsx src/test/logic/telefoniaSoloAdminRestoSeguePermesso.test.ts src/test/logic/telnyxNumeriReali.test.ts
deno check --no-lock supabase/functions/telnyx-webrtc-token/index.ts supabase/functions/initiate-outbound-call/index.ts
BUILD_MAX_RSS_MB=10240 npm run build:bundle
```
