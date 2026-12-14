# Gestire un’operazione immobiliare dal piano all’incasso

Verifica locale del 14 dicembre 2026. Segue il [primo audit](2026-12-14-sviluppo-immobiliare.md). Il riferimento iniziale è il commit 914e44073.

## Decisioni che ora si possono verificare

| Dove | Domanda | Come leggere il dato |
|---|---|---|
| Panoramica, dettaglio dei numeri | Quanto margine resta rispetto al piano? | Il confronto usa la stima finale del piano meno il margine previsto. La scheda distingue la bozza e richiede di completare le stime mancanti. Il collegamento riapre le voci del piano. |
| Piano e Unità | Come vengono attribuite le spese comuni? | Vale il criterio scelto, se applicabile. In automatico si usano in ordine millesimi, m² commerciali, prezzi completi e infine parti uguali. Il centesimo residuo segue un ordine stabile. Il riparto in lettura non modifica le registrazioni. |
| Unità, Simula il prezzo minimo | Fino a che prezzo posso scendere? | Inserire anche le spese residue stimate, con zero esplicito quando non ne restano. Il prezzo totale minimo, incluse varianti, è il costo finale diviso per la frazione di ricavi che copre i costi, arrotondato per eccesso al centesimo. Per 170.000 € di costi e il 15% di margine sui ricavi servono 200.000 €. |
| Cassa, 13 settimane | Quando rischio di rimanere senza liquidità? | Si parte dal saldo simulato, inizialmente zero, e si sommano le entrate meno le uscite di ogni giorno per 91 giorni inclusa la data corrente. Si evidenzia il saldo di fine giornata più negativo. Gli arretrati partono da oggi, il ritardo selezionato sposta gli incassi. |

## Casi che possono trarre in inganno

- Se una scheda unità esiste ma i suoi prezzi sono stati cancellati, il riparto immobiliare ignora l’importo storico della commessa. Per chi può vedere gli importi si leggono i tre prezzi nella richiesta già prevista, con precedenza rogito, trattato, listino. Le chiavi della cache distinguono la richiesta con prezzi da quella senza. Il criterio ripartisce una base che può includere in Unità anche permute e costi senza destinazione. Prima di confrontare le quote controllare la base.
- La soglia mantiene fisse le quote comuni e le provvigioni correnti. Se cambiano in funzione del prezzo, occorre ricalcolarle. Inserire nei residui solo costi non già imputati. La soglia è una simulazione locale e si azzera il campo dei costi al cambio di unità.
- La proiezione usa solo le scadenze operative. Non riconcilia la banca, le tranche dei soci o i finanziamenti. Deduplica per identificativo ed esclude sospetti duplicati e date inutilizzabili. Un avviso o un’esclusione rendono parziale la previsione. Non misura lo scoperto intragiornaliero.
- La disponibilità del criterio può mancare per problemi di lettura. Il comportamento preesistente può ripiegare sul criterio automatico. Controllare il criterio indicato prima di usare i risultati.

## Collaudo e limiti

Per sviluppo e compravendita i test simulano in memoria la fattibilità, la generazione delle unità, il piano, la prenotazione, il compromesso e il rogito. Il totale incassato tra caparre e saldi deve coincidere con il venduto e il residuo finale deve essere zero. Gli stati sono assegnati nel test. Resta da provare il salvataggio e la riapertura di ogni passaggio con account distinti in un ambiente di collaudo.

Su WebKit locale a 360, 768 e 1.440 px, con i due componenti montati su dati sintetici, verificati il prezzo di 200.000 €, l’azzeramento al cambio unità e lo scoperto di 100.000 € prima di un incasso successivo nello stesso mese. Immettendo 100.000 € di saldo iniziale lo scoperto si annulla. Nessun allargamento della pagina oltre la finestra nelle tre prove.

Prima del rilascio verificare in un ambiente isolato anche due operatori sulla stessa vendita, permessi tra aziende, aggiornamento del listino dopo ricarica, storni, varianti, permute, erogazioni e rimborsi. Per la chiusura confrontare il rendiconto finale con scadenzario, banca e contabilità. Nessun dato aziendale modificato. Questo intervento non aggiunge migrazioni. Per ripristinare il comportamento precedente basta ripristinare il codice del modulo alla versione di partenza.

## Esiti tecnici

- Vitest esteso con 1.464 test superati in 91 file in 149,88 secondi. JSDOM ha segnalato limiti nella navigazione tra documenti. Dopo l’aggiunta di due controlli sulla panoramica è stato rieseguito il solo file commesseGenerali.test.tsx, con 36 test superati incluso il controllo di accesso al confronto in bozza. Le due esecuzioni si sovrappongono.
- TypeScript mirato ed ESLint sui sorgenti modificati superati. Build locale con configurazione di produzione Rolldown riuscita, 12.020 moduli e service worker generato. Aumentato temporaneamente il timeout Tailwind e ripristinato dopo la prova.
- Controllo in sola lettura dei privilegi di colonna sui tre prezzi. Nessuna pubblicazione o modifica delle autorizzazioni.

## Secondo intervento del 14 dicembre · dalla vendita alla chiusura

Il secondo intervento estende la verifica iniziale. La cassa operativa resta la vista di partenza. Ora è disponibile anche lo scenario con fonti previste. Questo intervento include una migrazione locale, ancora da applicare.

| Percorso | Controllo introdotto | Limiti |
|---|---|---|
| Panoramica → Verifica operazione e chiusura | Riepilogo su apertura con unità da rogitare, saldi dopo rogito, fascicolo, uscite, fabbisogno, capitale e utile stimato. Collegamenti alle sezioni disponibili sul dispositivo. | Riservato ai profili con accesso a costi, importi e margini. Il risultato rimane una stima. Il controllo non chiude la commessa. |
| Unità e vendite → Vendite da seguire | Apre la singola scheda dalle segnalazioni. Tiene conto di tutte le pagine filtrate ed esclude le madri divise. Richiama prenotazioni dopo 30 giorni e rogiti entro 14 giorni o già trascorsi. | Soglie interne. Nessuna liberazione automatica o modifica di appuntamenti. Visite e proposte CRM non sincronizzate. |
| Controllo di chiusura → Fascicolo | Confronta preliminare e rogito con le relative caselle della checklist, quando presenti. Evidenzia anche incassi superiori al prezzo, tenendo conto delle permute. | Non certifica il contenuto o la validità dei documenti. Le voci disattivate non entrano nel confronto. |
| Cantiere → Controllo forniture | Residuo stimato per riga come ordinato meno fatturato abbinato al netto delle note di credito, limitato tra zero e valore dell’ordine per importi ordinari. Mostra le somme scadute per commessa. | Un collegamento mancante altera la stima. Non sommare residui al netto IVA con pagamenti lordi. |
| Cassa → 13 settimane | Primo giorno negativo, picco e simulazione facoltativa con versamenti meno rimborsi, spese, interessi e distribuzioni. Accolli esclusi. Le fonti non seguono il ritardo simulato dei clienti. | Non importa estratti conto. Verificare che un movimento previsto non sia già in scadenzario con un identificativo diverso. |
| Cassa registrata | Un movimento senza riferimento può coprire al massimo una fattura della stessa commessa, alla stessa data e per lo stesso importo. Esclusi gli storni. Gli abbinamenti presunti sono segnalati. | La coincidenza di data, commessa e importo non prova il pagamento. Resta necessaria la verifica in prima nota. |

### Prove riproducibili

- Vitest esteso con 1.474 test superati in 92 file. TypeScript mirato ed ESLint sui sorgenti modificati superati. Build Rolldown locale con 12.022 moduli e service worker generato. Timeout temporaneo di Tailwind ripristinato. JSDOM segnala limiti sulla navigazione tra documenti.
- WebKit locale a 360, 768 e 1.440 px sui simulatori. Una tranche ipotizzata di 100.000 € annulla lo scoperto di pari importo. Disattivando le fonti lo scoperto ricompare. Nessuna connessione bancaria.
- Eseguire `node scripts/test-operazione-immobiliare.mjs` con l’immagine Docker PostgreSQL 17.6 indicata nello script già disponibile. Il contenitore senza rete è temporaneo. Tabelle ausiliarie e autorizzazioni simulate, funzioni di vendita e trigger estratti dalle migrazioni. Sessioni distinte dopo ogni scrittura. Verificati acquirente di altra azienda respinto, blocco della riapertura con incassi, ripetizione delle richieste senza duplicati, prezzo di 280.000 € più 5.000 € approvati, esclusione di una bozza da 2.000 €, caparra di 20.000 €, acconto di 50.000 € e saldo di 215.000 €. Tre registrazioni collegate in prima nota per 313.500 € lordi con IVA di prova del 10%. Non è un test delle policy RLS reali o del flusso contabile completo.

### Correzione del prezzo con varianti

Il vincolo di produzione su ordini_variazione ammette lo stato `approvato`. Il controllo al cambio prezzo usava `accettata`, etichetta dell’app. Riprodotto il rifiuto errato dell’aggiornamento a 280.001 € dopo il saldo. Con la migrazione `20291214020000_unita_prezzo_varianti_approvate.sql` applicata due volte in ambiente isolato passano 280.001 € e 280.000 €, mentre 279.999,99 € resta bloccato. La migrazione sostituisce la funzione privata esistente senza riscrivere dati o variare permessi. Verificare prima del rilascio che sia presente la migrazione 20290901640000 e conservare la definizione precedente della funzione per il rollback. Il ripristino reintrodurrebbe il difetto. Nessuna modifica o pubblicazione in produzione.

Verifica aggiuntiva in PostgreSQL isolato con due sessioni e i casi di `test-unita-prezzo-pagamenti.mjs`, eseguiti tramite adattatore Docker. Il primo tentativo non aveva ancora osservato l’attesa del blocco. Ripetendo con attesa esplicita, la seconda sessione è rimasta in attesa del versamento di 50.000 €, poi ha ricevuto l’errore 22023 sul tentativo di portare il prezzo a 40.000 €. Prezzo conservato a 280.000 €.

## Verifica delle pagine su localhost · Demo Azienda 2

Residenza Via dei Platani, quattro appartamenti. Navigazione con sessione autenticata e senza salvataggi il 14 dicembre 2026.

| Scheda | Risultato osservato |
|---|---|
| Panoramica | 402.000 € di vendite confermate, 208.200 € incassati e 193.800 € da incassare. Il saldo di 21.000 € dopo il rogito è un sottoinsieme del residuo complessivo. Il confronto mostrava il 100% di margine senza costi registrati. I prezzi di 812.000 € venivano mostrati al 100% rispetto a 620.000 € di stima. |
| Dati | Il campo superficie riprende i 372 m² delle unità. Da compilare indirizzo, inizio lavori e titolo edilizio. |
| Unità e vendite | Una libera, una prenotata, una al compromesso e una rogitata. Quattro opzioni nel simulatore e due unità da seguire. |
| Piano economico | Nessuna versione. Disponibili importazione e avvio del piano. In precedenza anche il percorso diretto verso la cassa si fermava a questa schermata. |
| Cantiere | Aperte Da seguire, Rapportini, Lavorazioni, Cronoprogramma, Materiali, Offerte, Ordini, DDT, Costi e Squadre. Nessuna fase, ordine, bolla, costo o timbratura da verificare su questa commessa. |
| Investitori | Nessuna fonte registrata. Provato il rinvio a Cassa e fabbisogno. |
| Documenti | La checklist riporta gli stessi 14 mancanti della panoramica. Aperte le viste Per unità e File originali, senza allegati disponibili. |

Le correzioni mantengono separati il limite grafico delle barre e la percentuale numerica. Il margine reale viene sospeso quando i costi registrati sono zero. La cassa operativa è consultabile senza creare il budget con i permessi su importi, costi e margini. Su telefono sono mantenuti gli indicatori del piano esistente. Nessuna modifica ai dati demo, alle policy o allo schema in questa fase. I controlli delle viste vuote non coprono le scritture, il caricamento di documenti né la riconciliazione di ordini reali.

Verifica dopo la compilazione locale. In Panoramica sono visibili il 131%, l’origine della stima e la dicitura «costi da verificare». Da Investitori → Cassa e fabbisogno si apre la cassa effettiva senza piano. Provati anche il ritorno al piano e la riapertura delle scadenze. Incassi di 229.020 € IVA inclusa contro 208.200 € netti in panoramica. La differenza è il 10% del netto. Due movimenti senza data restano fuori dal grafico. La previsione è parziale. Nessuna data è stata inventata.

Build locale riuscita con 12.023 moduli. Test estesi 1.480 superati in 92 file, test mirati 73 superati con sovrapposizione alla suite estesa. TypeScript mirato ed ESLint superati. JSDOM ha segnalato limiti di navigazione tra documenti. Le prove su telefono di questa fase riguardano il componente in modalità mobile nei test.

## Simulazione locale del ciclo economico

Il comando `node scripts/immobiliare/anteprima.mjs > /tmp/platani.html` rigenera il confronto offline. Le funzioni applicative di vendite, riconciliazione, piano, investitori e cassa lavorano in memoria. Nessuna scrittura nella demo. La prova non copre il salvataggio integrato di tutti i documenti o le operazioni bancarie.

Si parte da quattro unità per 372 m², con 402.000 € confermati e 208.200 € già incassati al netto IVA. La simulazione ricostruisce un calendario ipotetico da gennaio 2025 a gennaio 2026. Si assumono 200.000 € per l'area, 40.000 € per i tecnici, un ordine lavori da 260.000 € riconciliato con due DDT e due fatture, 100.000 € ciascuno da impresa e socio e 300.000 € dalla banca al 4% annuo. Gli interessi di 12.000 € entrano una volta nei costi. Tutti gli importi sono al netto IVA e prima delle imposte.

| Ipotesi | Vendite | Margine del piano | Crediti | Cassa finale |
|---|---:|---:|---:|---:|
| Base | 812.000 | 300.000 | 0 | 0 |
| Lavori +10% | 812.000 | 274.000 | 0 | 0 |
| Saldo A3 in ritardo | 812.000 | 300.000 | 225.000 | 275.000 |
| Vendita A3 rinviata | 587.000 | 75.000 | 0 | 275.000 |

Nel caso base il riparto ipotizzato dopo i rimborsi è 225.000 € all'impresa e 75.000 € al socio. Il rincaro richiede 26.000 € aggiuntivi a fine luglio, prima degli incassi di agosto. Il calcolo non include il costo di un eventuale finanziamento ponte. Nei due casi con A3 ancora in sospeso la simulazione rinvia rimborso dei 200.000 € e riparto. La liquidità residua include il capitale. Non è una regola automatica di blocco del gestionale.

Verificati nel browser i quattro scenari e l'apertura dei movimenti. Corretto nel gestionale l'avviso di scadenza per un prestito già estinto. Il test di regressione mantiene l'avviso con un euro ancora da rimborsare.

Verifica finale locale superata con 1.484 test in 93 file, TypeScript mirato, ESLint sui file modificati e build Rolldown con timeout CSS temporaneamente esteso. Restano avvisi sulle dimensioni dei bundle e sulla navigazione tra documenti in jsdom.

## Persistenza dello scenario base e protezione dai doppi invii

Eseguire `node scripts/test-operazione-immobiliare.mjs` con l'immagine PostgreSQL indicata nello script già disponibile. Il contenitore senza rete usa dati sintetici e viene eliminato a fine prova. Ogni comando SQL usa una connessione nuova. Lo schema è limitato alle dipendenze del collaudo, con identità e permessi di base simulati.

- Piano economico di cinque voci. Due richieste restituiscono la stessa bozza. Dopo l'approvazione il database respinge il cambio dell'importo. La differenza fra ricavi e costi è 300.000 €.
- Le policy su fonti e movimenti filtrano l'altra azienda per il ruolo di prova. Il trigger respinge gli interessi a favore di un socio a capitale. La ripetizione del versamento con lo stesso identificativo incontra il vincolo di unicità.
- Un ordine da 260.000 €, due consegne e due fatture da 130.000 €. Residuo dopo ogni fattura rispettivamente 130.000 € e zero. Ordini, DDT, fatture e uscite sono inseriti via SQL. Il test non esegue importazione SDI, contabilizzazione automatica o invii.
- Le funzioni di vendita registrano quattro appartamenti e sei incassi anche ripetendo il rogito. La prima nota delle vendite ammonta a 893.200 € con IVA ipotetica del 10%. Per confrontare con il piano si usano gli 812.000 € netti, meno 500.000 € di spese e 312.000 € netti in uscita dai nove movimenti di finanziamento e riparto. Risultato zero prima delle imposte. Questa quadratura non certifica il saldo bancario o la liquidazione IVA.

Il modulo Nuovo movimento mantiene lo stesso UUID finché resta aperto. In caso di conflitto il client rilegge la riga nell'azienda e nell'operazione correnti. Accetta la ripetizione solo a parità di tutti i campi e segnala eventuali differenze senza sovrascrivere. Riaprire il modulo crea una nuova operazione, anche se data e importo coincidono. In caso di dubbio dopo un ricaricamento controllare il registro. Nessuna nuova migrazione.

Verifiche superate in questa fase con PostgreSQL 17 isolato, 176 test mirati in 9 file (inclusi modulo e salvataggio con client simulato), TypeScript mirato, ESLint e build locale Rolldown con timeout CSS temporaneamente esteso.
