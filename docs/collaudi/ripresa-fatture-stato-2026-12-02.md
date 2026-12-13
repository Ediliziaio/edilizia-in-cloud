# Ripresa del lavoro su fatture e commesse

Stato del 2 dicembre 2026: lavoro recuperato e proseguito localmente. Nessuna pubblicazione o modifica del database di produzione. Le bozze incassi e collisioni conservano il blocco iniziale intenzionale (ora `20290801172000` e `20290801172100`). Questo documento aggiorna i resoconti precedenti senza considerarne automaticamente risolti i limiti.

## Copie conservate

- Chat originale, sorgenti completi, modifiche e prove originarie: `/Users/andriciuc/recuperi/edilizia-in-cloud-2026-12-02-131852`.
- Backup incrementale verificato con SHA256 dei 153 file presenti prima del riallineamento: sottocartella `avanzamento-20261202-144317`.
- Cartella originale preservata: `/Users/andriciuc/worktrees/ciclo-materiali-main-415-20261201`.
- Integrazione separata: `/Users/andriciuc/worktrees/ripresa-fatture-multi-20261202`, ramo `codex/ripresa-fatture-multi-20261202`, base `origin/main` aggiornata e verificata `c555bbd947d9fe186b3e1b90f15310aa07eb663c`.
- Il commit recuperato `4654d9a6d` è stato riportato come `c913a2a0e`; i conflitti nelle traduzioni mantengono le chiavi di entrambi i lavori.

## Copertura verificata

| Percorso | Risultato e limite |
| --- | --- |
| Registro vendite | Snapshot scalare STABLE: 1.573 righe tramite PostgREST con limite REST di due righe, nessuna combinazione di pagine di istanti diversi. Permessi e collisioni controllati prima dei dati. |
| Collisioni | Versione globale non riutilizzata, UUID condivisi rinumerati, blocco ordinato dei bucket vecchi e nuovi, modifica e cancellazione concorrenti. La conferma Distinti riguarda le versioni osservate. |
| Incassi e storni | Quote esplicite, registro degli eventi, richieste persistenti e recupero dopo 504/ricarica; gruppo prima nota, banca, effetti e F24 provati su dati sintetici. Le scritture prive di adattatore commerciale rimangono rifiutate. |
| Notifiche SDI | Controllo concorrente della trasmissione effettiva: uno scarto tardivo non azzera l'incasso né sovrascrive una nuova trasmissione. Provider simulato; persistenza verificata con PostgreSQL e REST locali. |
| Stato NS sulle fatture native | Escluso dagli importi emessi e dai residui, compresa la variante con spazi/minuscole. Il denaro già incassato resta registrato. |
| Quote bancarie | Una percentuale della fattura non dimostra l'attribuzione di ritenute, commissioni e accredito del singolo bonifico. Gli importi non verificabili restano sospesi; gli incassi espliciti 20/10 restano visibili. |
| Download XML multicorpo | Nuova policy 172200 provata in 15 scenari PostgreSQL, comprese testata/riga nascosta, cestino ancora leggibile e altri percorsi invariati. Trasporto HTTP e 170 policy complessive non riprodotti. |
| Compatibilità con main | Il catalogo online contiene dispatcher commerciali assenti nei cloni iniziali. La 170000 risolve e convalida i delegati reali senza dipendere dagli OID. I corpi sono aggiornati preservando dispatcher, guardie e ACL. |
| Permessi delle commesse | Controllati sia il predicato diretto sia gli antenati, per visualizzazione e valori. Provate pipeline/opportunità discordanti, note di credito collegate riservate, cliente e altra azienda. |

## Difetti corretti e revisione residua

| Difetto | Stato |
| --- | --- |
| Importi mancanti interpretati come zero nel registro | Validazione esplicita, mantenuti zero e bozze legittimi. |
| Documento distinto soppresso dalle euristiche legacy | Le letture protette usano le fonti separate; rimangono lettori legacy da censire. |
| Doppia registrazione dopo risposta persa | Chiavi persistenti e ripristino del risultato nei percorsi provati. |
| Stesse identità in archivi differenti | Origine inclusa nelle chiavi e nella selezione del documento. |
| Nuovi permessi aggirati da una copia SECURITY DEFINER | Aggiornamento dei delegati e controlli dello scope effettivo; portale e importazione XML verificati indipendentemente sul clone corrente. |
| Totale IVA su una fonte nascosta dalla RLS | Confronto delle fonti effettivamente visibili e complete nello stesso snapshot: dati mancanti rifiutati con 42501. Verificati vendite, righe, acquisti e protocolli. |
| Riconciliazione di copie dello stesso documento | Non completata. La proposta non trasferisce dati, non nasconde righe e non sblocca i totali. |

## Prestazioni e controlli

| Prova | Esito |
| --- | --- |
| Registro IVA, 1.000 fatture e 5.000 righe, governance assente | Mediana 0,858 s. |
| Stesso carico, governance attiva nell'azienda | Mediana 2,429 s; massimo 2,496 s. |
| Stesso carico, governance attiva soltanto altrove | Mediana 1,899 s. |
| Controllo annuale dei dati mancanti | Mediane 0,211 / 0,911 / 0,828 s nei tre casi. |
| Confronto delle autorizzazioni del registro | 81 confronti di risposte/righe e 40 verifiche di membership, revoca e cambio attore superati. |
| Liquidazione IVA ristretta completa, 1.000 fatture e 5.000 righe | Mediana 3,21 s (prima del controllo 1,80 s); massimo 3,71 s. |
| Resolver delle RPC | Otto gruppi reali, fallback storico, rifiuto di metadati incoerenti e suffissi alternativi superati. |
| Frontend integrato | Ultimo controllo dopo il nuovo main: 748 test superati, un test non eseguito, in 67 file. È una suite mirata, non il collaudo di tutto il gestionale. |
| TypeScript mirato | 146 file modificati senza errori. Non equivale al controllo dell'intero progetto. |
| Lint CI sulla copia aggiornata | Zero regressioni per file/regola; 725 errori pregressi e 3.985 avvisi. I nuovi file richiedono anche verifica esplicita o inserimento nell'indice. |

Il prototipo di ottimizzazione basato sulla vecchia membership SQL è stato scartato: il catalogo reale usa già helper differenti. I tempi riguardano il clone locale con dati sintetici e non costituiscono una misura di produzione.

## Condizioni ancora necessarie per il rilascio

Il portale è stato verificato anche quando una rata dipende da una fattura riservata: la commessa visibile resta con piano da verificare e senza importi. Il retry XML conserva tutti gli identificativi delle 1.005 righe anche con un tetto REST simulato di 137 righe. SQL e Deno sono stati verificati separatamente.

La revisione indipendente della policy XML 172200 ha superato i 15 scenari e ha verificato il rifiuto prima di qualsiasi DDL con il ruolo equivalente al postgres corrente. Per il rilascio, provare tutte le migrazioni sullo schema completo corrente senza grant aggiunti per comodità; censire le letture e scritture contabili legacy ancora coinvolte, compresi i vecchi aggregati delle note di credito e l’uniformità degli stati SDI storici. Restano da dimostrare backfill concorrente, riconciliazione atomica dei documenti identici e versioni immutabili degli originali. I blocchi iniziali non vanno rimossi soltanto perché passano le suite mirate.

Il catalogo corrente conferma un ulteriore vincolo di applicazione della policy Storage: postgres non è superuser e non appartiene a supabase_storage_admin, proprietario di storage.objects. Non sono stati aggiunti ruoli, privilegi o cambi di proprietà nel database online. La nuova policy deve avere un preflight esplicito ed essere applicata da un soggetto già autorizzato; il test locale non dimostra tale capacità in produzione.

Il codice e i collaudi sono conservati nel commit locale `471ab31fd`; il checkpoint successivo aggiorna soltanto questo resoconto. La copia di sicurezza finale comprende 579 sorgenti verificati, un bundle Git incrementale e gli script, i log e i metadati dei laboratori. Nessun push effettuato.

## Check aggiuntivi richiesti dall’utente

Il main è avanzato a `c555bbd94` dopo il primo checkpoint. È stato integrato senza conflitti e senza riscrivere i commit recuperati. Due versioni delle bozze avrebbero coinciso con le nuove migrazioni commerciali: tutte le quattordici bozze sono state rinumerate dopo l’ultimo aggiornamento di main, conservando il loro ordine e il contenuto SQL identico. Aggiornati i riferimenti dei test; nessuna versione duplicata rimasta nel repository. Le vecchie numerazioni nei resoconti storici indicano il checkpoint precedente.

Sono stati ripetuti i test dell’interfaccia, il controllo dei tipi e le prove PostgreSQL di quote, incassi, storni, pipeline riservate e portale clienti con le nuove funzioni di lettura e la policy corrente sugli importi delle commesse. Tutte le prove SQL terminano con rollback e riguardano cloni sintetici. Il codice locale contiene il main verificato; le nuove correzioni delle fatture non sono state pubblicate nel gestionale online.

Gli esiti di questa sessione sono conservati nel laboratorio `/private/tmp/eic-check-importanti-20261202` e nel successivo backup verificato. Il vecchio checkpoint e il relativo bundle restano conservati.

## Aggiornamento serale verificato

Il [collaudo approfondito](collaudo-approfondito-2026-12-02.md) documenta il successivo allineamento a main39f588aaf, i difetti corretti, i test di integrazione e le prove PostgreSQL/browser. La fotografia9340ac6cf ha superato il controllo completo dei tipi con zero errori e la build di produzione. Le nuove bozze conservano i blocchi di rilascio indicati nel rapporto.
