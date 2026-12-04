# Duplicazione dall'elenco preventivi

L'elenco unificato proponeva «Duplica» soltanto per classico, serramenti, fotovoltaico e ristrutturazioni. Computi e altri sette moduli edili erano esclusi anche quando il server ne supportava già la copia. Sul layout compatto l'azione era limitata alle sole ristrutturazioni. I percorsi di duplicazione esistenti non vengono sostituiti.

Ora elenco, schede e menu compatti rendono disponibile l'azione a chi può modificare i preventivi. Computi, bagni, tetti, climatizzazione, elettrico, termoidraulico, pavimenti e piscine usano la RPC atomica esistente e aprono l'editor del relativo modulo. Non possono cadere nel ramo fotovoltaico. Anche il gestore dell'azione verifica il permesso client; i controlli RLS/server rimangono invariati.

Il computo conserva il committente. Per i sette moduli edili si conserva il comportamento degli editor: nuova bozza indipendente, cliente/cantiere da completare. La copia commerciale non richiede accesso ai costi riservati. Il nonce e la protezione dai retry restano quelli del servizio condiviso. Nessun aggiornamento SQL, permesso, contatore o documento reale durante il collaudo.

Un computo presente soltanto sul dispositivo deve essere prima aperto e salvato nel gestionale: il pulsante spiega questa condizione e non tenta una chiamata al server su un originale inesistente. Gli allegati generici del computo non vengono condivisi tra bozze: il servizio li lascia sull'originale e l'interfaccia avverte esplicitamente quanti non sono stati copiati. Non si dichiara una copia completa dei file.

Verifiche locali: 87 test su servizio, instradamento dei sette moduli, computo, menu desktop/compatto, dinieghi, percorsi precedenti, nonce e numerazione; 88 verifiche nel PostgreSQL temporaneo con dati sintetici, RLS reali, rollback e sessioni concorrenti. Lint delle parti modificate: zero errori e due warning preesistenti di Fast Refresh nel componente elenco. TypeScript e build completi vengono verificati prima del rilascio, insieme alla pipeline di main.

Limite diagnostico: non erano disponibili azienda, documento e messaggio del tentativo segnalato. I log consultati non mostravano richieste di duplicazione attribuibili al caso. La correzione risolve l'esclusione dimostrata nell'elenco; non certifica un eventuale errore distinto su uno specifico documento. Il controllo aggregato in sola lettura ha trovato tutti i 66 computi del database compatibili con il validatore attuale: nessuna migrazione automatica dei loro contenuti.

Ripristino: revert del solo commit frontend, conservando i dati prodotti dagli utenti. Non cancellare le copie riuscite e non modificare le funzioni o i permessi esistenti.
