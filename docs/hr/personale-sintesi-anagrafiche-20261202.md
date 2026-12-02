# Personale — sintesi PDF, omonimie e UX

## Esito e perimetro

Seguito locale della consegna `personale-design-export-demo2-20261201.md`. Worktree `/Users/andriciuc/worktrees/hr-integrato-20261201`, base `dd47babf7a98756b983b49b2c1013d6b4471d134`. Sono preservate le modifiche della fase precedente. Questa fase non introduce dipendenze, tabelle o migrazioni e non modifica registrazioni aziendali online. Nessun commit, push o deploy.

Il browser dedicato è autenticato come amministratore di Demo Azienda 2. Le giornate e le operazioni native usano la copia SQL locale del precedente collaudo; il controllo anagrafiche legge i campi necessari della demo in sola lettura. Le altre scritture online sono bloccate dal collaudo. Il database locale non equivale a una Supabase completa con tutti i ruoli, RLS e Storage.

## PDF riassuntivo generato dall'app

Il dialogo di esportazione propone **Sintesi del mese** come contenuto PDF iniziale e conserva **Fascicolo completo** come scelta esplicita. Excel conserva tutti i fogli di dettaglio consentiti al destinatario. La sintesi è prodotta dagli stessi dati validati e dallo stesso renderer applicativo del fascicolo, senza documenti preparati separatamente per il collaudo.

| Destinatario | Contenuto della sintesi | Pagine nel campione reale |
| --- | --- | --- |
| Consulente del lavoro | Riepilogo HR per profilo, identificativi disponibili e verifiche raggruppate | 2 |
| Commercialista | Riepilogo HR, ore di cantiere per profilo, costi approvati disponibili e quote da attribuire | 3 |
| Responsabile di cantiere | Ore approvate/in attesa e quote prive di attribuzione, senza CF, causali sanitarie o costi | 2 |
| Anagrafica | Identificativi, matricola, contratto e organizzazione essenziale | 3 |

Il fascicolo consulente dello stesso periodo conserva 75 pagine. La sintesi con tutti gli 86 profili occupa 4 pagine; quella del singolo profilo selezionato ne occupa 1. I conteggi sono risultati del campione, non limiti o promesse per ogni azienda.

Sono mantenuti stato del mese, revisione disponibile, periodo, destinatario, data di generazione e note sui dati mancanti. I controlli sono raggruppati per tipologia e rappresentano le occorrenze effettivamente disponibili; un controllo parziale resta dichiarato come tale.

Le ore HR e quelle dei cantieri restano in registri distinti. Le quote senza nominativo e le righe con una persona operativa ma senza profilo HR riconoscibile rimangono due categorie separate. Gli omonimi sono aggregati per ID, con riferimenti di profilo leggibili e coerenti tra le tabelle; non vengono sommati per nome.

I costi di sole ore in attesa restano vuoti. Uno zero approvato documentato rimane zero. Un costo approvato mancante rende incompleto il relativo totale; una riga di sole ore in attesa non impedisce di sommare gli altri costi approvati completi. Le colonne nascoste o escluse dalla proiezione autorizzata non vengono ripubblicate nella sintesi.

## Controllo delle anagrafiche

L'azione **Controlla anagrafiche** è disponibile da Presenze e Profili. Il dialogo di esportazione la offre anche quando il selettore contiene nomi uguali.

Il motore deterministico confronta nome/cognome normalizzati, codice fiscale, collegamento alla scheda dipendente, matricola e periodi di lavoro. Riusa la validazione formale nativa del codice fiscale. Non usa AI, percentuali di affidabilità o associazioni apprese non verificate.

- **Identificativi diversi:** i dati confrontabili differiscono; il nome uguale non è trattato come prova di duplicazione.
- **Rapporti storici compatibili:** identificativi concordanti, nessun conflitto e periodi documentati separati. Sono sufficienti entrambe le assunzioni e una cessazione strettamente precedente all'altra assunzione; il rapporto successivo può essere ancora aperto.
- **Collegamenti da verificare:** identificativi in conflitto, date incoerenti o sovrapposizioni documentate.
- **Dati da completare:** elementi insufficienti per distinguere i profili o ricostruire i periodi. Una data di cessazione non viene dedotta dallo stato inattivo.

Un giorno condiviso appartiene a entrambi i periodi e conta come sovrapposizione. Sono riconosciuti anche identificativi condivisi tra nominativi diversi. Nomi con accenti e varianti di apostrofo vengono ricercati con le stesse regole usate per il raggruppamento.

Il controllo presenta matricola, CF, reparto, date e stato a confronto e apre la scheda scelta per ID. Le schede non vengono unite, eliminate o corrette automaticamente. I confronti con identica composizione dei profili sono riuniti in una sola scheda; gruppi sovrapposti ma diversi restano separati, senza inferenze transitive d'identità.

Il lavoro per ogni gruppo è limitato a 50 coppie, con campione deterministico. Se le coppie possibili sono di più, la verifica è dichiarata parziale e il gruppo resta da approfondire. I contatori delle persone usano identificativi unici.

## UX implementata

- Destinatari presentati come schede selezionabili con descrizione del contenuto e indicatore della scelta.
- Un solo percorso con destinatario, persone e contenuto PDF; conteggio aggiornato dei profili e delle giornate incluse.
- Selezione esplicita dei soli profili del periodo oppure di tutti i profili dell'azienda, anche senza attività nel mese.
- Omonimi distinguibili nel selettore tramite reparto, periodo disponibile e riferimento di profilo, senza esporre CF o UUID nel menu.
- Confronto delle anagrafiche con ricerca, filtri per approfondimenti/tutti/storici, schede espandibili e apertura diretta della scheda corretta.
- Corpo dei dialoghi scorrevole e azioni mantenute visibili sul telefono; download Excel/PDF affiancati e chiusura disponibile nella testata.
- Errori, caricamento, assenza di risultati, dati incompleti e confronti parziali hanno messaggi distinti.

## Difetti trovati e corretti nelle verifiche

1. Una riga PDF molto alta poteva sparire con l'impostazione che manteneva tutte le righe intere. Ora le tabelle con testi lunghi o molti a capo possono proseguire su più pagine; le righe brevi restano unite. Verificati testi di 1.977 caratteri e 100 righe, insieme alla regressione sulle normali righe di quattro linee.
2. Nella prima sintesi, una persona con sole ore in attesa poteva apparire con costo zero. Ora il valore resta assente e il totale approvato segue la disponibilità effettiva dei dati.
3. La prima aggregazione distingueva internamente gli omonimi ma li mostrava con nomi identici. I riferimenti di profilo sono ora leggibili anche nel PDF.
4. La prima sintesi anagrafica ometteva mansione, reparto e sede: sono ora incluse nell'organizzazione essenziale.
5. La prima ricerca non riconosceva tutte le varianti di apostrofo impiegate dal raggruppamento; normalizzazione allineata.

## Permessi e provenienza

La nuova query seleziona solo i campi necessari al confronto, con filtro azienda, paginazione, ordinamento stabile e cancellazione al cambio contesto. Non seleziona PIN, IBAN o credenziali. Il risultato è associato a azienda e utente; risultati precedenti o presenti in cache non vengono esposti dopo un cambio azienda/utente o una revoca dei permessi.

Le proposte di confronto sono esclusivamente informative. Il link alla scheda usa l'ID del profilo scelto, non una ricerca per nome. La preparazione dei documenti rimane cancellabile al cambio di contesto o permessi. I profili vengono letti nuovamente al download e verificati rispetto alla selezione.

## Prova su Demo Azienda 2

- Controllati 86 profili: l'interfaccia rileva 40 profili coinvolti in confronti e 20 gruppi da approfondire nel campione. Questi numeri non significano 20 duplicati accertati.
- Confrontati i due Marco Verdi, con reparti Commerciale e Squadra B; selezionato ed esportato il profilo Commerciale tramite la sua opzione distinta.
- Verificata l'apertura della scheda selezionata e l'accesso al controllo anche dalla sezione Profili.
- Scaricati dall'app i quattro PDF di sintesi, i quattro Excel completi, il fascicolo consulente, i file con tutti gli 86 profili e la sintesi di una sola persona.
- Le 1.061 giornate della copia rimangono 1.061, anche includendo gli inattivi. Il totale registrato è 7.868,93 h, come dopo la rettifica esclusivamente locale documentata nella fase precedente.
- Dialoghi controllati a 1440 e 375 px, senza fuoriuscita orizzontale globale e con le azioni di esportazione visibili dopo l'apertura. La prova attende il termine dell'animazione del dialogo prima di misurarne la geometria.

I PDF sono stati riletti e controllati su tutte le pagine per contenuti fuori foglio e pagine vuote, con ispezione visiva su pagine campione. Gli Excel sono stati riletti come file binari e ricalcolati con LibreOffice headless. Non è stato eseguito un collaudo in Microsoft Excel desktop.

## Verifiche automatiche

- Suite finale: 82 file e 870 test superati, Node 24, due worker.
- Revisione indipendente di interfaccia e query con QueryClient reale e client dati simulato; prove di revoca dei permessi, risultati precedenti, annullamento, paginazione e isolamento azienda/utente.
- Revisione indipendente della sintesi e del renderer con file PDF/XLSX reali e casi su costi null/zero, omonimi, campi nascosti e testi lunghi.
- ESLint sulle modifiche: zero errori e una segnalazione `any` preesistente in TabProfili; nessuna soglia aumentata.
- Build completa superata (223.78 s), prerender 248/248; typecheck generale superato con zero errori e soglia invariata (436.74 s). Evidenze in `verifiche-finali.json` e relativi log della consegna. L'artefatto dist usa un backend fittizio di collaudo e non va distribuito.

## Cosa resta utile o necessario

1. **Completare i dati aziendali verificati:** CF, matricole, assunzioni/cessazioni e collegamenti. Nel prospetto del periodo mancano 44 CF su 46 profili. Il sistema li segnala e li lascia vuoti.
2. **Collegare l'esportazione alle revisioni storiche del mese:** attualmente l'anagrafica e il contratto riportano i valori presenti nel profilo al momento del download. Le note del file lo dichiarano; uno storico immutabile richiede un successivo intervento dedicato.
3. **Tracciati concordati con il consulente:** scelta delle colonne, causali e formato secondo il programma paghe effettivamente utilizzato; questi documenti non costituiscono un calcolo di cedolino.
4. **Distinguere approvazione e valorizzazione come stati separati del registro:** oggi il flag operativo di attesa può comprendere entrambe; interfaccia e file ora lo spiegano. Non è stata modificata la logica di contabilizzazione nella presente fase.
5. **Collaudo completo prima della produzione:** istanza Supabase separata con Auth/RLS/Storage e ruoli diversi. La prova reale qui eseguita riguarda l'amministratore della demo; le altre identità sono coperte dai test isolati.

## Rilascio e ripristino

Tutto resta locale. Prima di un futuro rilascio riallineare main e le altre sessioni e ripetere i controlli sulla versione risultante. Non applicare la patch completa senza confrontare la base: comprende anche le fasi HR precedenti. Nessuna migrazione o rettifica di dati aziendali è richiesta per ripristinare questa sola fase; preservare il lavoro successivo e riportare i file interessati alla versione precedente. Manifest e patch identificano esattamente i file consegnati.
