# Proposta di sequenza del ciclo materiali — solo laboratorio

**Stato: migrazioni candidate, ancora da verificare sullo schema completo prima del rilascio.** La sequenza e il suo ordine sono in `scripts/magazzino-integrato/prova_sequenza_materiali.py`; la versione integrata è `20290801083000_ciclo_materiali_integrato.sql`. La migrazione conserva i controlli delle singole proposte ed è stata provata sul clone locale con le definizioni produttive. Le funzioni condivise, i dati storici e tutte le autorizzazioni richiedono ancora verifica sullo schema effettivo.

## Dipendenze e ordine

1. Accertare che il database di partenza contenga le dipendenze reali DDT e valorizzazione. La migrazione già versionata `20290801080000_fattura_parziale_non_valorizza_residuo.sql` richiede il servizio pubblico o privato di valorizzazione prezzi DDT, con la definizione prevista.
2. Installare preferenze, protezione legacy per permessi e decimali, ricezione autonoma, conferma DDT con residuo atteso, collegamento ricezione-DDT e guardia di serializzazione.
3. Installare associazione fattura-ricezione, rettifica e relative letture; poi prezzo cronologico, costo certo e cronologia, costo diretto e rettifiche, e il DDT successivo alla fattura.
4. Installare le proposte di margine e infine lo snapshot delle unità, quando tutte le RPC interessate esistono. La patch snapshot salta intenzionalmente le funzioni assenti: controllare esplicitamente le firme e i marcatori finali, come fa il runner.
5. Eseguire i controlli funzionali e di sicurezza sul risultato integrato, inclusi RLS, permessi, trigger, vecchi client, errori e concorrenza. I test su schema ricostruito parziale non dimostrano compatibilità con una copia completa.

L'ordine concreto dei 21 file è l'array `SEQUENZA` del runner. L'opzione di laboratorio `--ricostruisci-prerequisiti` applica nella stessa transazione queste sei migrazioni originali, in ordine: `20290312123000`, `20290313200000`, `20290421100000`, `20290423109000`, `20290423110000`, `20290502081500`. È un aiuto per collaudare la copia parziale, non un'istruzione a rieseguire tali migrazioni su altri database.

## Prova isolata del 1 dicembre 2026

Il runner accetta soltanto due database locali prestabiliti su `127.0.0.1:55439`: su `eic_magazzino_integrato` opera con `ROLLBACK`; con `--installa-clone` opera solo su `eic_materiali_sequenza_test` dopo controllo del contrassegno e installa le proposte nel clone, annullando i soli dati sintetici della prova. Confronta prima e dopo le impronte delle righe di dieci tabelle pertinenti e due indicatori di schema; non verifica tutte le tabelle o ogni oggetto del database. Non leggere `.env` e non accetta URL remoti.

- Senza ricostruzione delle dipendenze, la migrazione versionata si interrompe: nella copia non esistono né `private.ddt_valorizza_applica(uuid,uuid,jsonb,boolean)` né `public.ddt_valorizza_da_fattura(uuid,uuid,jsonb)`. Transazione annullata; impronte delle dieci tabelle e indicatori di schema verificati invariati.
- Con `--ricostruisci-prerequisiti`, le sei migrazioni originali, la versione fattura parziale e le proposte applicate due volte hanno superato le verifiche di firme e marcatori, con 20 definizioni di funzioni identiche tra il primo e il secondo passaggio. Un caso sintetico con contesto autenticato locale ha ripetuto ricezione di 4 m, fattura e collegamento DDT: un movimento, una quota fattura e una quota DDT, quantità 4 e costo unitario 20. Transazione annullata; impronte delle dieci tabelle e indicatori di schema verificati invariati.
- La copia di partenza conta 194 tabelle ed era già parzialmente predisposta; la prova non parte da uno schema vuoto e non certifica l'intera storia migrazioni. Non prova GoTrue, Storage, worker, interfaccia reale, tutti i ruoli o la concorrenza delle funzioni applicative complete.

## Dati preesistenti

La migrazione già versionata `20290420125000_magazzino_flussi_transazionali.sql` contiene una riconciliazione automatica vincolata a una specifica azienda e a conteggi di preflight; non va rieseguita alla cieca. Su copia completa usare prima i controlli diagnostici e la preview v4 per azienda, esaminare le ambiguità e conservare l'hash del piano. Le unità storiche non documentate rimangono non verificate; il sistema non può dedurle dalle unità attuali dell'ordine. Costi storici da fatture parziali, movimenti non attribuibili e periodi chiusi richiedono una riconciliazione specifica.

Prima di una migrazione reale occorrono confronto della cronologia effettiva, backup e ripristino provato, controllo di tutte le scritture legacy e dirette, serializzazione reale, compatibilità dei client che devono inviare il residuo visto, e un piano verificato per i blocchi conservativi. Nessuna di queste prove autorizza o esegue un'operazione remota.

## Clone per prove concorrenti

È stato creato il clone locale `eic_materiali_sequenza_test`, conservato per eventuale collaudo browser, con schema `eic_test_sequenza` di riconoscimento e scenari QA identificati. `scripts/magazzino-integrato/prova_concorrenza_clone.py` usa soltanto questo nome, verifica il contrassegno e crea esclusivamente dati sintetici contrassegnati. I record volutamente ambigui e le modifiche di provenienza sono annullati o rimossi, gli altri scenari QA restano nel clone. Il cluster è stato fermato.

Con funzioni DDT e di magazzino presenti nella copia integrata sono passati retry e gare su ricezione, fatture e DDT; le due sequenze concorrenti DDT/ricezione hanno lasciato un solo carico. Un DDT da 2 m, reso di 1 m e ricezione successiva di 1 m mantiene 2 m anche dopo il ricalcolo. Una quota DDT documentale non viene ricontata. Un possibile doppione legacy e un saldo storico ambiguo bloccano il ricalcolo; resi senza origine valida o eccedenti sono respinti.

La proposta `ricezione-ddt-contatori.sql` estende il conteggio condiviso alle consegne DDT nette, senza contare le quote documentali, e blocca sovrapposizioni non dimostrate. Il fingerprint include le righe DDT, scansioni e saldi iniziali: nei test cambiano l'hash una variazione a quantità totale invariata, il cambio di origine del reso e i cambi di provenienza. Un DDT o goods receipt creato dopo la preview invalida il vecchio piano. Le scritture dirette non coordinate, tutte le combinazioni storiche, performance e concorrenza su uno schema integrale restano da verificare.

Durante il collaudo reale è stato corretto un conflitto fra l'alias SQL `po` e la variabile PL/pgSQL nella guardia DDT: prima la conferma falliva con errore 42702; il test della RPC completa passa dopo la correzione. La proposta non è una migrazione versionata e non è stata applicata a produzione.
