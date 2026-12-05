# Conti delle fatture e controllo della contabilità

Il riepilogo distingue costi e ricavi di competenza dai flussi registrati su cassa e banche. Le letture incomplete, gli errori di configurazione e gli errori del generatore rimangono visibili e ricaricabili, senza totali parziali o falsi aggiornamenti riusciti.

Le colonne di fatture ricevute, emesse e scadenzario leggono il conto dal medesimo contesto autorevole del documento. Le ripartizioni per riga sono segnalate; una categoria precedente non viene presentata come un nuovo conto del piano. Le letture sono raggruppate e limitate, con annullamento al trasporto.

Una scelta del conto propone tre ambiti: singola fattura; singola e prossime del fornitore; storico verificato e prossime. Lo storico richiede elenco e seconda conferma. La conferma è legata alla versione dell'anteprima, non sopravvive al cambiamento dei documenti e non autorizza aggiornamenti impliciti dei pagamenti. I comandi conservano controlli nativi, periodo chiuso, costi condivisi, autorizzazioni per documento, storni e ricostruzioni atomiche.

Nessun backfill generale. Il parser precedente resta invariato per le scritture esistenti: soltanto le prime classificazioni usano le correzioni canoniche per professionisti/manutenzioni/pedaggi. Le rettifiche dello storico richiedono un manifest revisionato separato e fingerprint ancora validi. L'esecutore tecnico verifica conti/azienda, esclusività del costo, versioni e quadratura, conserva gli originali, aggiunge storno e nuova scrittura e produce audit. Retry idempotente; pagamenti e banca immutati. Le evidenze aziendali non sono incluse nel repository.

Verifica prima del rilascio: test UI/logic, controllo tipi e lint; browser locale con dati sintetici e rete esterna bloccata; prove native PostgreSQL e ricostruzione completa offline con fixture sintetiche e rollback. Il tag di verifica usa il workflow master-db-verifica senza deploy, chiavi o database ospitato. Solo dopo gli esiti completi si applicano le due nuove migrazioni finite e le rettifiche autorizzate, e si integra su main con CI completa.
