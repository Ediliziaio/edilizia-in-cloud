# Assistenza clienti WhatsApp

Il percorso coperto parte dal webhook Meta sui numeri con scopo `assistenza`. Le automazioni CRM, i flussi lead e marketing, OpenWA, i promemoria e il bot cantieri sono indipendenti. Verificare eventuali invii paralleli prima della prova.

## Attivazione graduale

1. Applicare la migrazione `20291213233000_whatsapp_assistenza_prudente.sql`, poi distribuire `assistenza-ai-processor` e `whatsapp-webhook` insieme alle dipendenze condivise. Pubblicare il pannello per ultimo. Il vecchio processore non riconosce le bozze e potrebbe inviarle se vede `bot_enabled` attivo.
2. In WhatsApp → Numeri scegliere una linea di assistenza di prova. I numeri spenti rimangono spenti. Quelli con `bot_enabled=true` senza modalità esplicita passano alle risposte controllate. Selezionare **Solo bozze** e salvare per provare senza invii dell’assistente.
3. Verificare con un contatto interno il percorso completo di una richiesta, la visibilità nella scheda CRM, la notifica agli amministratori abilitati e la chiusura del ticket. Il pannello mostra al massimo 50 richieste aperte ordinate per priorità e data. Una bozza si verifica nella conversazione e si invia manualmente dal CRM. Chiudere una richiesta non invia nulla.
4. Abilitare **Risposte controllate** solo sulla linea scelta. Provare una richiesta di prezzo, una conferma di appuntamento, un reclamo e un allegato. Controllare in Meta l’effettiva consegna. Lo stato di invio nel pannello indica l’accettazione da parte del servizio di invio.
5. Con un contatto di prova dedicato verificare STOP e un messaggio successivo. Lo STOP registra la rinuncia senza inviare conferme. Una nuova richiesta non riattiva il consenso tramite questo gestore.
6. Per interrompere le risposte dell’assistente scegliere **Spento** e salvare. Prima di tornare a un processore precedente spegnere tutte le linee interessate. Conservare i ticket già creati.

## Criteri e limiti

Le regole riconoscono i casi frequenti. Per messaggi ambigui il classificatore riceve una versione abbreviata con mascheramento parziale, che può ancora contenere informazioni personali. Non riceve lo storico, le fatture o la scheda CRM dal processore. Il modello può sbagliare categoria. Ogni risposta è una frase italiana prestabilita in `shared/whatsapp/customerCare.ts`. Un risultato non valido o un errore del modello comportano la categoria generica di verifica. Gli allegati non vengono interpretati.

La prima richiesta sostanziale apre un ticket. Con un ticket aperto i messaggi successivi restano all’ufficio, salvo un primo avviso di emergenza se il ticket è ancora aperto e non risultano interventi recenti. Reclami e urgenze alzano la priorità. Saluti e ringraziamenti isolati in automatico non aprono ticket. L’assistente sospende l’invio in presenza di un altro messaggio successivo registrato sulla stessa linea e sullo stesso contatto, oppure di un intervento recente nei 30 minuti precedenti. Un intervento contemporaneo all’invio può comunque incrociarlo.

Il pannello mostra la frase associata alla categoria più recente. Per il testo storico effettivo consultare il CRM. Se compare “Verificare l’invio”, controllare la conversazione prima di rispondere. Il processore non riprova automaticamente un invio incerto. Monitorare anche gli errori delle funzioni perché un’interruzione prima della registrazione del ticket può lasciare il messaggio solo nella conversazione.
