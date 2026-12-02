# Verifiche di rilascio fatture — 2 dicembre 2026

Codice congelato: `38fc27d6c`; integra main `337cfde8f4fff93c7dad445376484b5b4e899fb2`. Il successivo commit del verbale modifica soltanto documentazione. L’utente ha autorizzato esplicitamente applicazione delle migrazioni e pubblicazione. Al momento di questa fotografia il collaudo mirato è concluso; applicazione permanente e pubblicazione restano subordinate alla CI completa dello stesso candidato. Lo stato successivo è verificabile nella pipeline GitHub e nel verbale di consegna conservato con il recupero.

Le 6.669 versioni hosted coincidono con quelle precedenti al candidato. La simulazione CLI elenca esattamente le 14 migrazioni `20290803090000–20290803092200`, senza riparare lo storico. Il catalogo precedente è conservato privatamente con definizioni, owner, ACL, trigger e policy; nessun dato cliente è stato copiato nei cloni sintetici. Il codice recuperato precedente e le copie della chat sono conservati.

## Copertura test

| Flusso | Ambiente e ruolo | Prova ed esito | Evidenza |
| --- | --- | --- | --- |
| Sequenza completa delle 14 migrazioni | Hosted PG17, `postgres` non superuser | File interi, in ordine, tutti eseguiti. Verificati ledger vuoto, ACL, schema interno e proprietà Storage invariata. ROLLBACK finale e assenza dei tre gruppi di oggetti nuove verificati. | `eic-rilascio-storage-20261202/quattordici-hosted-esito.json` e impronte dei 14 file |
| Storico, quote, incassi e storni | PG17.12 sintetico, owner/ACL effettivi e chiamante authenticated | 30+20 e storno del primo →20; doppio acconto, rate, banca, gruppi, effetti, F24, bonifico parlante e unità. Tre corse concorrenti: un pagamento o storno effettivo e retry coerente. | `supabase/tests/fattura_incassi_ledger_rilascio.sql`, laboratorio ledger e revisione indipendente |
| Provenienza storica | PG17 con dati antecedenti al ledger | Collegamento tardivo della commessa, sua rimozione e assenza di prova non attribuiscono retroattivamente incassi. PN con commessa certa o audit di creazione/modifica protetto e antecedente costituiscono la prova positiva. Il timestamp della sola junction modificabile dal chiamante non certifica lo storico. Dinieghi atomici e saldi conservati. | Laboratori ledger/revisione, `ordine-successivo.sql` |
| Collisioni e contabilità | Sequenza finale 920→921, PG17 come postgres; runtime authenticated | 18 ingressi fra viste REST, IVA, CG, export, Generale e generatori contabili. Collisione sospesa; dopo Distinti: due fatture, imponibile200 e due scritture vere. Proposta Stesso mantiene sospensione, versione superata PT409. RLS con entrambe le fonti occultate verificata. | `supabase/tests/fattura_collisioni_rilascio_verifica.sql`, `intera-finale.log`, `runtime-finale.log` e revisione indipendente |
| XML atomico e identità | File919 intero hosted con rollback, più PG17 service_role | Due corpi e IVA I/S conservati, errore nel secondo annulla l’intero lotto. Claims e claim.sub ripristinati byte per byte dopo successo, diniego ed eccezione. 87 test XML/handler mirati passati. | `import-claims.sql`, `xml-vitest-finale.log` |
| Originale XML e Storage | File922 intero hosted con rollback; 15 controlli locali | Delega server Supautils accettata; GUC contraffatta respinta prima del DDL. Un corpo/riga nascosti, fonte diversa o altro tenant negano l’originale. Schema del comparatore inaccessibile ai client. | `storage-hosted-esito.json`, `storage-local-esito.log` |
| Accesso online prima del rilascio | Browser reale, normale profilo demo, nessuna sessione/token salvati | Login e sei percorsi: fatture, emesse importate, IVA, Tesoreria, Prima Nota, Contabilità. Nessun pageerror né HTTP≥400. È una prova di navigazione e lettura; non equivale a emissione fiscale o attivazione di una configurazione contabile. | `online-demo-prima-metriche.json` |
| Qualità complessiva precedente | Snapshot9340, Node24 | Typecheck completo0, build completa0 e249HTML verificati; 171 file di regressione1827passati. I fallimenti della prima suite generale sono documentati e confrontati con main, non dichiarati risolti indiscriminatamente. La CI completa del nuovo candidato è il controllo finale richiesto. | Verbale precedente e pipeline del candidato |

## Problemi e correzioni

| Gravità | Difetto dimostrato | Correzione | Retest |
| --- | --- | --- | --- |
| Alta | Storico univoco con PN/scadenza verificabile bloccava ulteriori incassi e storni. | Ricostruzione delle sole attribuzioni dimostrate, mantenendo ponte, fonte e importi. | 30+20, due acconti e unità storica passati. |
| Alta | Il secondo storno concorrente leggeva il movimento prima di attendere il lock. | Rilettura dopo il lock comune; evento inverso univoco. | Due richieste riuscite, un solo storno. |
| Alta | Relazione corrente poteva spostare nel ledger un incasso precedente a quella relazione. | Prova positiva antecedente dalla PN o dall’audit protetto richiesta; cambi successivi, junction retrodatate o evidenza insufficiente sospendono l’attribuzione. | Casi positivi, negativi e junction retrodatata da authenticated riprovati. |
| Alta | Lettori puntuali erano contaminati dall’incertezza di documenti estranei. | Scope per documento/commessa prima delle proiezioni; riepiloghi aziendali incompleti restano espliciti. | Letture pertinenti, altra azienda e scope ristretto verificati. |
| Alta | Viste e funzioni contabili storiche aggiravano il registro delle collisioni. | Proiezioni e ingressi effettivi protetti; generatori serializzati con inserimenti delle fatture. | 18 ingressi; corsa con writer in attesa, nessuna scrittura prima della decisione. |
| Bloccante per il deploy | CREATE FUNCTION con SET request.jwt.claims falliva42501 sul vero ruolo hosted. | Ripristino esplicito dell’identità in ogni uscita; nessun nuovo privilegio. | File919 intero hosted e test service_role passati. |
| Bloccante per il deploy | Preflight Storage ignorava la delega già configurata da Supabase. | Riconoscimento della sola GUC registrata con contesto sighup e coppia ruolo/tabella esplicita. | File922 intero hosted; tentativo di GUC falsa respinto. |

La delega alle policy senza cessione della proprietà è descritta nel [README ufficiale Supautils](https://github.com/supabase/supautils#manage-policies). Nessuna tabella Storage cambia proprietario e nessuna autorizzazione aggiuntiva viene concessa.

## Performance

| Flusso | Prima | Dopo | Condizioni e limiti |
| --- | --- | --- | --- |
| Installazione collisioni con ledger finale | Nessuna misura confrontabile della vecchia bozza incompleta | 0,382s fino al commit | PG17 locale,7.250 candidati,720 memorie UUID e7 coppie; non misura le attese dei lock hosted. |
| Lettura CG senza collisioni | Nessuna baseline equivalente | 98ms |1.691 righe aziendali sintetiche; solo SQL locale. |
| Letture online prima della pubblicazione | Importate senza incasso: mediana417ms/4; riepilogo Prima Nota:104,5ms/4 | Da ripetere sull’artefatto pubblicato | Browser nuovo, profilo demo, tempo HTTP. I circa3s per pagina includono l’attesa deliberata del test e non sono una misura di latenza applicativa. |

Sono stati verificati otto gruppi di flussi e corretti sette difetti del controllo di rilascio. I sette casi documentali reali in due aziende restano da qualificare dagli utenti: Stesso documento è una proposta versionata, non un consolidamento di rate, incassi o collegamenti. Gli importi storici senza prova di attribuzione restano da verificare. I provider fiscali esterni sono simulati; nessun invio fiscale reale fa parte del collaudo. Il via libera permanente richiede la CI completa e i controlli dell’artefatto effettivamente online.
