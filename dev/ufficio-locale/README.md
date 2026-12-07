# Gestionale ufficiale con salvataggi di prova locali

Avvio dal worktree, con le sole variabili pubbliche Supabase già configurate:

```sh
VITE_UFFICIO_LOCAL_COPY=1 PORT=8120 npm exec vite -- --host 127.0.0.1 --port 8120 --strictPort
```

Aprire `http://127.0.0.1:8120` ed effettuare il normale accesso. Scegliere Demo Azienda 2. Il banner giallo identifica la copia locale: non è un ambiente pubblicato.

Le letture usano i permessi dell'utente connesso. I salvataggi supportati sono conservati in `work/ufficio-local-copy/`, esclusa da Git, con file privati per utente. Il salvataggio progressivo dei computi conserva revisione e costi separati; le modifiche OdA ricalcolano importi di riga e totali. Le Conversazioni fornitori usano la nuova migrazione eseguita in PostgreSQL locale (PGlite) su una copia dei record accessibili. La copia non equivale a un backup completo del database.

Le scritture verso il database remoto sono bloccate. Per visualizzare i file già accessibili è consentita soltanto la firma di collegamenti Storage a scadenza, con il token dell’utente e le RLS originali; caricamento, eliminazione e trasformazione dei file restano bloccati. RPC non riconosciute, integrazioni, caricamenti e operazioni non implementate restituiscono un errore esplicito. L'invio email è solo simulato nel registro locale: non contatta il provider. Accesso e verifica dello stato 2FA restano quelli del servizio originale. La modalità è disponibile esclusivamente in sviluppo e su localhost.

## Build completa su Mac con poca memoria

Su macOS con memoria fisica fino a 12 GiB la build sceglie il bundler nativo già fissato in `tools/local-build`. La prima volta installare le sue dipendenze isolate con `npm run build:local:setup`, quindi eseguire il normale `npm run build`. Nessuna route viene esclusa. CI e override espliciti `EIC_BUILD_RUNTIME` mantengono il comportamento precedente.

## Limite emerso nel collaudo

La lettura remota `oda_fatture_ricezioni_riepilogo` risponde 403/42501 per `fattura_ricezione_autonoma_quote`. La tabella è intenzionalmente chiusa ai ruoli API nella migrazione di origine. Non concedere SELECT indiscriminatamente e non nascondere l'errore come elenco vuoto. La verifica in sola lettura del database ha confermato il percorso: la RPC pubblica è un wrapper SECURITY INVOKER; nelle aziende con restrizioni passa al clone privato commercial_rls_rpc_1468955, anch’esso invoker, che legge la tabella senza privilegi. La RPC originale era SECURITY DEFINER. Occorre un adattatore che preservi i controlli azienda, ruolo, documento e magazzino del confine commerciale: ripristinare semplicemente il definer pubblico o aggiungere un GRANT generale aggirerebbe quel confine. La correzione di quel percorso contabile resta separata e non è stata applicata. Nessun permesso online è stato modificato durante questa prova.

### Bozze, ricerca nello storico e raccolta allegati (5 dicembre)

- L’inbox segnala la presenza di bozze senza copiarne il contenuto nell’elenco. Le bozze restano in `sessionStorage`, separate per utente, azienda, tipo e ID dell’interlocutore e canale; si ripristinano nella stessa scheda del browser. Il canale e il mittente email vengono ripresi, usando solo mittenti ancora disponibili.
- Nei clienti la ricerca interna copre anche i messaggi precedenti alle ultime trenta righe visualizzate e i nomi degli allegati accessibili. Nei fornitori e subappaltatori il pulsante di ricerca nelle pagine precedenti estende progressivamente il caricamento (venti pagine per richiesta), con indicazione esplicita di ricerca parziale/completa e possibilità di continuare.
- La raccolta separa foto, documenti, audio e video, permette la ricerca per nome o mittente e il ritorno al messaggio originale. Le anteprime si caricano a gruppi di dodici. Firma dei file, permessi e gestione dei collegamenti scaduti riusano il flusso esistente.
- Prove browser: ricerca di «rapportino» in un messaggio di settembre del cliente, ricerca senza accenti su «quantità» nel fornitore, riproduzione vocale dalla raccolta, ritorno al messaggio, bozza fornitore ripristinata e isolamento dello storico del subappaltatore. Nessun invio reale.

### Composizione email dalla conversazione

- «Allega file» seleziona un file nella bozza compatta. «Apri editor» amplia la medesima bozza, mantenendo testo, oggetto, mittente, destinatari e file. Alla chiusura le modifiche tornano nel composer; un messaggio ricco presenta «Rivedi e invia» per la revisione finale.
- Il popup in questo contesto salva localmente, senza creare un secondo outbox ogni cinque secondi. File selezionati conservati in IndexedDB con chiave per utente/azienda/interlocutore/risposta; nessun upload prima dell’invio esplicito. Un outbox già creato da un tentativo fallito viene ripreso dall’editor.
- Corretta anche la lettura di `initialBody` per nuove email nel popup comune.
- Prova reale locale: aggiunto file di testo inventato al subappaltatore, verificato nel popup insieme al testo preesistente, modificati corpo e oggetto nel popup e ritrovati nella barra, conservato il file cambiando interlocutore e ricaricando. Infine rimosso l’allegato di prova e ripristinata la bozza originale. Nessun invio reale.

### Collaudo email e template per tutti gli interlocutori

- Clienti con casella collegata, fornitori e subappaltatori condividono la stessa composizione email. Le bozze dei clienti già scritte nella vecchia barra vengono recuperate prima della migrazione al nuovo editor.
- Il comando rapido «Template» apre ricerca e anteprima senza modificare il testo. «Inserisci in fondo» conserva oggetto e testo esistenti; «Sostituisci testo» è esplicito; l’annullamento ripristina la formattazione precedente e non modifica destinatari o allegati. Dopo successive modifiche manuali l’annullamento del template non è più proposto, così non può cancellare testo nuovo.
- Template caricati e gestiti nel contesto dell’azienda dell’editor. Gestione con etichette accessibili e ricerca senza distinzione di accenti. Salvataggi template della copia locale consentiti esclusivamente per Demo Azienda 2 e mantenuti nello shadow locale; il test del trasporto verifica che non partano scritture verso il servizio ospitato.
- Creato in locale il template inventato «DEMO LOCALE — conferma consegna», disponibile per la prova dell’utente. Verificati applicazione su messaggio vuoto, inserimento in fondo, sostituzione, annullamento, allegato del cliente dopo cambio interlocutore e assenza di allegati estranei in fornitore e subappaltatore. Rimossi file e contenuti di collaudo dalla bozza del cliente; il testo preesistente del subappaltatore è conservato.

### Ultima prova completa nel browser

Creato il template locale «DEMO LOCALE — collaudo finale sopralluogo» e applicato in fondo alla bozza cliente «COLLAUDO LOCALE FINALE — allegati e template», con il file inventato `eic-bozza-allegato-demo.txt`. Verificati conservazione del testo iniziale e dell’oggetto, chiusura e riapertura dell’editor, sei passaggi fra cliente, fornitore e subappaltatore (due giri), assenza del file cliente nelle altre bozze e unicità del popup/editor. Dopo ricaricamento completo della pagina sono rimasti corretti testo, oggetto, file e template salvato. Nessun problema riprodotto e nessun invio eseguito. Bozza e template dimostrativi lasciati esclusivamente nella copia locale per la revisione dell’utente; bozze preesistenti di fornitore e subappaltatore conservate.
