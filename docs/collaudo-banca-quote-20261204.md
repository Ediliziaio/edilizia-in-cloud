# Prove bancarie multiple e pagamenti parziali — 4 dicembre 2026

## Problema e modifica

Una fattura già incassata consentiva un solo collegamento come prova bancaria. Due bonifici reali dello stesso cliente non potevano quindi documentarne il saldo. La conferma ora somma tutte le quote attive, accetta più movimenti e rifiuta doppioni, importi oltre il denaro già incassato e fatture annullate. Il saldo viene stabilizzato con lock e la conferma resta serializzata per azienda. Le note di credito non diventano incassi in denaro. Scadenzario, importo incassato e stato della fattura non vengono incrementati dalla prova.

Il selettore mostra anche le fatture già pagate, con l'importo ancora documentabile in banca e un'etichetta che le distingue dai nuovi incassi. Le proposte automatiche rispettano lo stesso residuo. Traduzioni aggiornate nelle dieci lingue esistenti.

La contabilità generale trascurava i pagamenti parziali rappresentati da riconciliazioni fornitori: la copia di prima nota bancaria era esclusa per evitare duplicazioni e il pagamento cumulativo nasceva soltanto a saldo. Ora ogni quota verificata genera una scrittura autonoma `pagamento_banca`, alla data utile, in Dare al fornitore e in Avere alla banca; le eventuali ritenute sono ripartite con arrotondamento cumulativo. Il vecchio saldo cumulativo viene stornato prima di registrare le quote. Se lo storno non riesce, la quota non viene aggiunta.

L'annullamento di una quota ne storna il fatto contabile, conservando lo storico. Le generazioni ripetute o concorrenti non lo ricreano due volte. Un pagamento acquisito fuori ordine temporale conserva la data di saldo più recente e il relativo annullamento riconosce le date registrate dall'automazione, senza sovrascrivere conferme manuali successive.

## Ambito e compatibilità

La migrazione `20290810100000_banca_prove_multiple_e_quote_contabili.sql` modifica solo funzioni e le relative definizioni canoniche nel registro del dispatcher. Non aggiorna righe aziendali. Conserva owner, privilegi, configurazioni, modalità invoker/definer e dispatcher pubblici; applica il medesimo corpo ai due rami già previsti. Fonti inattese bloccano la migrazione; ripeterla è innocuo.

Le quote nuove ricevono `payment_source.contabilita_quote_versione=1`. Il recupero dei collegamenti precedenti avviene solo sul documento oggetto della nuova conferma. Nessuna conversione massiva degli altri tenant. Per CREA è previsto un aggiornamento operativo separato, limitato alle nove quote già verificate con gli originali, e il collegamento dei due movimenti da 60.000 e 62.000 alla fattura già incassata FPR 14/26. Gli importi o gli stati di pagamento preesistenti non vengono inventati o duplicati.

Gli indici esistenti su azienda, documento e movimento vengono riutilizzati. Nessun nuovo servizio, tabella, permesso, ruolo o invio alla banca/SDI.

Il controllo sul browser reale ha riprodotto anche un titolo mancante per le prove delle fatture importate: il riferimento comune `documento_id` faceva scegliere il ramo fiscale nativo anche quando la fattura esisteva soltanto nell'archivio importato. La successiva migrazione `20290810110000_banca_etichette_fatture_importate.sql` risolve il titolo dall'entità effettivamente trovata, conservando integralmente i controlli di visibilità e i privilegi. Tre test PostgreSQL riproducono il difetto, verificano il ripristino del titolo e negano informazioni senza permessi o su fatture di altre aziende.

## Verifiche

- Test PostgreSQL/PGlite sulle definizioni native effettivamente in esercizio: riproduzione del diniego prima del fix; prove multiple, limite aggregato, retry, compensazione, annullamento, isolamento, assenza utente/sola lettura, selettore del residuo; acconti, saldo, date, ritenute al centesimo, storni e periodi stampati; rifiuto di fonti inattese e idempotenza sui rami del dispatcher.
- Test UI del selettore, comprese prove bancarie e limite al centesimo.
- Regressioni su registro bancario, lotti, esiti e contabilità provvisoria.
- PostgreSQL 17 separato, senza connessione alla produzione: due sessioni simultanee su prove bancarie, rifiuto dell'eccedenza, doppia generazione e doppio storno.
- Controllo TypeScript completo locale: zero errori. Build frontend locale riuscita. Lint delle parti modificate: nessuna nuova violazione rispetto alla baseline; restano sei avvisi di tipo error preesistenti sui ref del selettore.
- La CI esegue inoltre il replay integrale della cronologia SQL, i controlli di sicurezza e tutte le verifiche di rilascio, prima della pubblicazione frontend.

La fixture contiene soltanto metadata e codice SQL, senza righe o documenti aziendali. Gli esiti reali del rilascio e del recupero CREA vengono conservati nel rapporto operativo esterno al repository.

## Rilascio e ripristino

Pubblicare soltanto la revisione allineata a main dopo i controlli. Verificare che il ledger Supabase contenga la migrazione; non rieseguirla se già applicata. Il recupero dei dati CREA va fatto dopo la disponibilità dei nuovi corpi, con backup, guardie su identità/importi/stati e confronto dei saldi prima e dopo.

Annullare un'associazione dalla funzione nativa del dettaglio, mantenendo gli storni. Non cancellare scritture, prime note o migrazioni applicate. Una volta registrati eventi `pagamento_banca`, non ripristinare isolatamente il vecchio generatore: perderebbe il loro riconoscimento e potrebbe ricreare il saldo cumulativo. Usare una correzione successiva compatibile con le quote già contabilizzate; l'eventuale disattivazione del selettore non deve disattivare lettura e storno dei fatti esistenti. Il ripristino dei corpi precedenti è ammissibile soltanto prima dell'attivazione di qualsiasi quota/versione o scrittura nuova, dopo verifica esplicita di tale precondizione.
