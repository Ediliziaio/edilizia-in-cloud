# Programmazione — candidato di rilascio del 2 dicembre 2026

## Ambito e continuità

Questo documento aggiorna i resoconti locali delle due fasi precedenti, che restano fotografie storiche e non certificano il candidato finale. Dopo il divieto iniziale di pubblicazione, l’utente ha autorizzato esplicitamente push su main e pubblicazione. Non sono previste anteprime di ramo né modifiche delle registrazioni delle aziende.

La preparazione iniziale parte da main `337cfde8f4fff93c7dad445376484b5b4e899fb2`; il candidato finale integra anche i35 commit successivi fino a `c3e0909f8efb6c5b86809c8509dce29ec4b324cd`. Le modifiche di altre sessioni sono conservate, senza collisioni con i sorgenti della Programmazione. La Programmazione usa le giornate, le persone, le squadre, i cantieri, le notifiche e il giro periodico già presenti. Gli incarichi continuativi sono distinti da ore lavorate, costi e privilegi amministrativi.

## Comportamento consegnato

- Elenco di tutti i cantieri con filtri, paginazione e assegnazione multipla a persone o squadre; anteprima prima delle operazioni, controllo della versione e ripetizione senza duplicati.
- Ruoli operativi personalizzati, durata degli incarichi, sostituzione/revoca selettiva e mantenimento dello storico.
- Giornata nativa, settimana per persona o cantiere, periodo personalizzato, ricorrenze e copia della settimana precedente; salvataggi atomici e annullamento controllato.
- Riepilogo con indicatori, anomalie documentate e dettaglio persona/giorno. HR e rapportini sono confrontati evitando di sommare due volte le stesse ore; i dati assenti restano sconosciuti.
- Area Campo con oggi, domani, prossimi, assegnati e attenzione. Il collegamento di una notifica apre la data esatta o la vista Assegnati senza concedere accessi attraverso l’URL.
- Preferenze personali, promemoria e matrice avanzata per pubblicazione, modifica, rimozione e incarichi, con canali push/email/WhatsApp disponibili secondo i collegamenti effettivi. Stato iniziale: simulazione e nessuna nuova regola attiva.

Le notifiche interne e i task nativi sono conservati. I nuovi eventi estendono la notifica originaria, senza creare un secondo avviso della stessa pubblicazione. Le email di invio richiedono il consenso e la casella del proprietario autorizzato; ricevere un’email non richiede una propria casella OAuth di invio. Ogni acquisizione rivaluta fonte, destinatario, configurazione e permessi; una consegna dall’esito incerto non viene ritentata automaticamente.

## Sicurezza e compatibilità

Il controllo finale confronta anche le definizioni delle funzioni effettivamente presenti nel catalogo remoto, senza leggere documenti o registrazioni aziendali. Ha rilevato una differenza non rappresentata dalle fixture iniziali: i tre endpoint Campo sono wrapper con restrizioni commerciali e la squadra del giorno comprende anche il telefono. La compatibilità richiede di conservare sia quel contratto sia i controlli sulle singole risorse; il solo `can_see_order` non sostituisce le policy commerciali restrittive.

Ulteriori correzioni riguardano caselle email personali, protezione delle notifiche già all’origine, separazione tra modalità automatica degli eventi e simulazione dei promemoria, esclusione delle fonti obsolete prima del limite di lettura e fallback limitato all’endpoint realmente assente.

## Schema, rilascio e ripristino

Cinque migrazioni additive: `20290803100000`, `20290804110000`, `20290805100000`, `20290805130000` e `20290806100000`. Non importano dati di prova, non ricostruiscono lo storico e non attivano regole o invii per le aziende. Il confronto iniziale comprende6669 versioni remote allineate con main, con queste sole cinque in attesa. La simulazione della CLI esclude seed, ruoli e aggiornamenti dei segreti Vault.

La pipeline conserva i controlli esistenti e aggiunge una suite Programmazione obbligatoria per entrambi i deploy, senza condizioni che ignorino i fallimenti. Il replay completo della cronologia SQL viene eseguito isolatamente dalla pipeline; non si usa la produzione per provare le scritture.

Per un eventuale arresto: non attivare i canali, sospendere le nuove automazioni e ripubblicare la precedente versione applicativa. Non eliminare le nuove tabelle/colonne o gli incarichi creati dagli utenti. Le definizioni precedenti delle funzioni e delle policy sono conservate separatamente come metadati riservati; un ripristino SQL richiede una migrazione compensativa riesaminata, senza cancellazioni dei dati aziendali.

## Verifiche e limiti

Controlli già completati sul candidato applicativo: controllo completo dei tipi con zero errori e soglia invariata a zero; bundle terminato con exit0 in129,18 secondi, picco8.022.163.456 byte sotto il limite di8 GiB; lint senza errori, con cinque avvisi preesistenti. Le correzioni successive dei permessi SQL richiedono un nuovo giro dedicato e il replay finale della pipeline.

La suite commerciale esistente è stata eseguita nel corretto ambiente PostgreSQL17 locale con `COMMERCIAL_NATIVE_PG=1`:667 test superati su73 file, nessun fallimento, un benchmark opzionale su150.000 contatti escluso. Il precedente tentativo senza tale modalità aveva fallito il caso che richiede due connessioni native perché il suo ambiente non era stato predisposto; quel tentativo non è presentato come verifica riuscita. Non sono state modificate o disabilitate le sue verifiche.

Il fascicolo delle evidenze è `outputs/programmazione-preparazione-rilascio-20261202` sul computer di collaudo. Include risultati applicativi macchina, verifiche SQL native, controllo completo dei tipi, compilazione, lint, confronto con main, prova preventiva delle migrazioni, revisione indipendente e collaudo browser.

I test locali utilizzano dati sintetici e le funzioni applicative effettive; autenticazione e dipendenze amministrative di contorno sono dichiarate come fixture. Il browser locale esercita componenti, hook e SQL, ma non costituisce accesso autenticato all’azienda Demo2. Non sono effettuati invii reali email, push o WhatsApp e non si dichiara verificata la consegna presso i provider.

## Esito integrato prima del push

Sul candidato riallineato a c3e0909:596/596 test applicativi in46 file, nessun caso escluso;18/18 verifiche PostgreSQL native;8 flussi browser finali con19 sorgenti immutati prima/dopo, zero richieste esterne e nessun dato aziendale. I29 nuovi casi canonici sono compresi nei596 e non vanno sommati. Il controllo mirato dei tipi, comprendente i file server modificati e i nuovi test, termina con zero errori; lint senza errori e cinque avvisi preesistenti. Il controllo completo dell’applicazione precedente al fast-forward finale era terminato con zero errori e soglia0 invariata. Il controllo completo sul commit pubblicato è obbligatorio nella pipeline.

La compilazione locale Bun iniziale della base337 era terminata correttamente. Le successive compilazioni del candidato aggiornato hanno invece incontrato i limiti di memoria del processo: Bun è stato fermato dal controllo RSS a8 GiB; Node con heap6 e7 GiB ha esaurito il proprio heap. Questi tentativi non sono riportati come compilazioni riuscite, non sono state alzate le soglie né escluse parti del gestionale. La pipeline di produzione deve compilare l’intera applicazione e completare il replay SQL prima dei deploy obbligatori.

Il controllo contro il catalogo reale ha aggiunto protezioni per le fonti figlie, oltre alla sola visibilità del cantiere: programma giornaliero, fonti degli incarichi legacy, rapportini e materiali. Il rifiuto della lettura della fonte impedisce che titoli, persone, ore e date riemergano da preflight, riepiloghi o notifiche. Le operazioni native invoker sono mantenute; i lotti e la pubblicazione usano adattatori limitati all’operazione, con identità corrente, azienda, ruolo, versione e sorgenti verificate sul server. Nessun input consente di scegliere un altro attore o un payload finanziario arbitrario. Sono testati positivamente i nuovi incarichi continuativi nel ramo commerciale e negativamente le squadre altrui, gli utenti esclusi e i destinatari senza accesso alla fonte.

L’esito effettivo di push, aggiornamento dello schema, pipeline e artefatto online sarà conservato nel fascicolo esterno del rilascio con il commit esatto. Questo documento registra la verifica del candidato e non anticipa il completamento della pubblicazione.
