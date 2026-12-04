# Contratto posta operativa — analisi ancora incompleta

Nessuna registrazione ready, migrazione applicata o modifica di email-send/commercial_email_send_context da questa analisi.

## Superfici comprovate

- `EmailLayout`: vista `v_email_oauth_connections_meta`, sincronizzazione manuale `email-poll-inbox`, stato letto `email_mark_thread_read`.
- `EmailList`: RPC `email_list_threads` e fallback `v_my_email_inbox`. I conteggi della sidebar hanno RPC e fallback propri; devono mantenere gli stessi confini.
- `EmailComposeDialog`: bozze in `email_outbox`, allegati nel bucket `email-attachments`, invio tramite `email-send`.
- `EmailViewer`: `email_inbox_toggle_flag`, proposte AI e azioni dell’assistente.
- La vista metadata delle connessioni filtra `user_id=auth.uid()` e non espone token/password; una nuova concessione aziendale non deve cambiare questo confine.
- Le etichette sono personali (`email_labels_owner`), le cartelle `email_folders` hanno invece le vecchie regole aziendali/marketing. Il nuovo controllo personale non può aprire cartelle aziendali solo per somiglianza del nome.

## Decisioni da rispettare nell’implementazione

1. Bozze, invio, risposta, sincronizzazione e regole personali non ereditano automaticamente il limite di sola lettura dei dati aziendali. Il catalogo è stato allineato; conferma documenti aziendali e configurazione mittente/dominio restano operazioni aziendali.
2. Il permesso sulla posta non concede lettura di un’altra casella. Proprietà, destinatari e privacy della fonte commerciale restano condizioni indipendenti.
3. L’invio è protetto da `commercial_email_send_context` e `commercial_email_claim`. email-send li invoca anche nei percorsi automatici, con attribuzione dell’outbox/coda. La nuova verifica d’azione deve usare quell’attore verificato e riesaminarlo prima dell’effetto esterno; non basta il permesso di chi aprì una pagina o del proprietario generico della casella.
4. Ricezione/polling interno e rinnovo dei token sono manutenzione delle connessioni; non vanno bloccati come fossero un nuovo invio umano. Le azioni manuali restano distinte.
5. La ricerca locale su messaggi già leggibili è una funzione dell’interfaccia: nasconderla non è una barriera sulla lettura del dato. Per ogni attività classificare esplicitamente se protegge dati, modifica stato, produce un effetto esterno o è una preferenza di presentazione.
6. Non abilitare queste attività finché non sono coperti RPC, viste/fallback, accessi diretti, storage, edge e lavori automatici. Servono test con fonte revocata, privata o fuori azienda, messaggi già in coda, allegati e sola lettura.

Metadata live lette soltanto in transazioni READ ONLY con timeout 3 secondi: 23 gruppi policy delle prime tabelle esaminate, 42 firme RPC email e definizione della vista connessioni. Elenco tabelle ancora da completare con `email_inbox` e dipendenze delle viste: non assumere che `email_messages` sia la tabella usata dall’app.

L’owner dell’altra chat commerciale è stato avvisato prima di modificare i suoi entry point; nessuna modifica a quei controlli è stata eseguita.

## Differenza comprovata fra obiettivo e comportamento precedente

La definizione live di `private.commercial_email_row_context(jsonb,uuid,boolean)` applica `staff_permissions.sola_lettura` anche al mittente umano di una mail personale senza fonte commerciale. Per questo la sola modifica del catalogo non basta ad abilitare l’invio in quel caso. L’ereditarietà deve continuare a rispettare il precedente esito; il futuro override personale richiede un controllo distinto e verificato.

Non convertire un `allowed=false` in `true` solo perché lo scope restituito è vuoto: lo stesso esito può derivare da destinatario commerciale privato, fonte mancante, allegati o risposta a un messaggio diventato invisibile. Non rimuovere l’attore, impersonare il proprietario o cambiare temporaneamente la sola lettura per aggirarlo. Le azioni email rimangono `binding_ready=false`.

Il percorso `email-send` ripete il controllo della fonte e del render prima dell’effetto esterno e usa claim/idempotenza. L’eventuale adattatore d’azione deve mantenere questo protocollo e il numero di roundtrip per gli utenti che ereditano. Il canale campagne Resend ha un percorso separato: non è automaticamente una mail personale OAuth.
