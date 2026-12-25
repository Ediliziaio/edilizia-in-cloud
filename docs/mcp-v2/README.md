# Connettore MCP EIC · verifica locale del 21 dicembre 2026

| Operazione | ChatGPT Superadmin | Claude Superadmin | ChatGPT azienda | Claude azienda | Limite o prova |
|---|---|---|---|---|---|
| Scelta cliente e scadenza prova | Simulata | Simulata | Riservata | Riservata | Handler comune, 201 imprese e due omonime. Intervallo inclusivo di 168 ore |
| Cambiare ambito | SQL | SQL | SQL | SQL | Claude simulato cambia ambito, ChatGPT mantiene il consenso. Identità simulate |
| Leggere le proprie proposte | Test comune | Test comune | Test comune | Test comune | Servono nuova RPC e controllo dell'azione originale |
| Ricerca staff | Riservata allo staff | Riservata allo staff | Simulata e SQL | Simulata e SQL | T30, due su dieci poi una. Magazzino e importi |
| Commessa diretta con piano | Serve OAuth azienda | Serve OAuth azienda | Simulata e SQL | Simulata e SQL | T22, tre righe, tre rate e quattro fasi. Cliente esistente, IVA unica |
| Commessa semplice | Non provata | Non provata | OAuth simulato | OAuth simulato | 1.000 € netti e 1.220 € con IVA. Ripetizione con lo stesso request_id |
| Fatturato del registro | Serve OAuth azienda | Serve OAuth azienda | Simulato | Simulato | Snapshot simulato con 1.006 documenti. RPC reale da provare con i ruoli |
| Computo importato | Riservato all'autore aziendale | Riservato all'autore aziendale | Simulato | Simulato | 301 righe già estratte. Nessun caricamento reale |
| Nuovo preventivo / computo metrico | Serve OAuth azienda | Serve OAuth azienda | Simulato | Simulato | T03, RPC in PGlite e PDF nativo locale da 6.026,80 € |
| Revisione e PDF in chat | Riservato all’azienda | Riservato all’azienda | Simulato | Simulato | T03-R, finitura e smontaggio. PDF da 6.838,10 €, consegna simulata |
| Conversione computo firmato | Riservato all’azienda | Riservato all’azienda | Simulata | Simulata | T07-N, firma sintetica. SQL separato con due capitoli e tre sottofasi |
| Conversione di un classico esistente | Non provata | Non provata | Simulata | Simulata | T07, due sessioni PostgreSQL 17 e una sola commessa |
| Disponibilità e piano squadra | Riservato all’azienda | Riservato all’azienda | Simulato | Simulato | Sovrapposizioni, assenza oraria, fasce adiacenti, due date e conferma scaduta |
| Materiali per fornitore | Riservato all’azienda | Riservato all’azienda | Simulato | Simulato | Omonimi, prezzi mancanti, unità diverse e centesimi. Prova comune per residuo e consegna parziale |
| Economia della commessa | Riservato all’azienda | Riservato all’azienda | Simulato | Simulato | Dati sintetici, extra e perdita di un centesimo, permesso revocato |

Nessuna prova è una conversazione web. I test comuni esercitano una funzione condivisa una volta, senza moltiplicare il risultato per il numero dei client.

## Base e perimetro

Sviluppo sul ramo `codex/mcp-v2-20261220` con pubblicazione autorizzata su `main`. Prove con dati sintetici. Staging, attivazione delle migrazioni e funzionamento dei client remoti da verificare.

- [Registro dei 75 punti](registro.csv) con 9 P0, 46 P1 e 20 P2. Ventuno righe hanno evidenze locali parziali, 54 restano da verificare. Zero chiuse end-to-end. Le priorità sono quelle del mandato e includono verifiche e limiti voluti.
- [Collaudo](collaudo.csv) con 30 scenari per due client, 60 esecuzioni web ancora da fare. Nessuna percentuale per ruolo è calcolabile finché le azioni applicabili non sono classificate. [Profili simulati](profili.csv) e [matrice](capacita.csv) descrivono visibilità potenziale. La prova locale riportata su una riga riguarda l'ID del modulo e va letta con il registro, non certifica ogni combinazione.
- [Percorsi](percorsi.csv) contiene 133 path non vuoti admin e 393 aziendali. Il conteggio esclude i commenti JSX, compresa la menzione di impostazioni, e gli indici senza percorso. [Eventi](eventi-ui.csv) e [riepilogo per file](azioni-ui.csv) usano sei tipi di evento React su pages e components. Includono superfici fuori perimetro, non seguono automaticamente i permessi o tutti i componenti figli. La classificazione semantica è incompleta.
- [Strumenti](strumenti.csv) deriva dal registro a runtime, comprese le espansioni. Da 245 a 261 nomi, 152 letture da scope, una guida, 108 azioni, 24 platform, 52 con vincolo di livello personale. Discovery anonima 237 nomi. Una API key con * è simulata a parte. Restano da verificare piani reali, piloti e importi a livello di singolo campo.
- Commerciale con sole assegnazioni, responsabile e operatore senza costi sono profili sintetici. Il catalogo simulato propone la ricerca al commerciale assegnato. Il database richiede anche un ruolo di ufficio riconosciuto da has_permission_for_company. Il solo ruolo salesperson resta da verificare sullo schema completo. Aggiunto un magazziniere con visibilità limitata. Dipendenti e subappaltatori restano esclusi dalla ricerca ampia. Il profilo revocato nel CSV è un caso atteso. Gli accessi SQL e i divieti Vitest hanno prove separate.

Il [collaudo del computo nativo](computo-nativo.md) descrive i sette nuovi strumenti e la simulazione del margine sulla bozza. Aggiunti test per 42 divieti di accesso sulla visibilità dei sette strumenti e sei divieti ulteriori sulla conversione. Le prove sono eseguite dal registro Deno su profili simulati. Il test iniziale ha rilevato che cerca_preventivi_computo non ereditava il controllo degli importi a causa della parola al plurale. Ora il permesso è esplicito.

## Conferma in chat e cliente della commessa

Per una commessa semplice chiedere il cliente e cercarlo in anagrafica. Mostrare azienda, cliente, descrizione, importo, IVA, indirizzo, date e dati da completare. Attendere la conferma esplicita prima di inviare `confirmed=true` e un `request_id`. Riutilizzare lo stesso identificativo per un tentativo identico.

- `crea_commessa` richiede un cliente identificato per ID oppure per nome esatto univoco. In caso di omonimia o corrispondenza parziale chiedere quale anagrafica utilizzare e ripetere con il solo ID.
- Per creare anche una nuova anagrafica chiedere il consenso esplicito e indicare `crea_cliente_se_manca=true`. La creazione autonoma con `crea_cliente` richiede a sua volta la conferma. La conferma è un parametro del client. Il server non vede il testo della conversazione.
- Se servono righe, rate o fasi, usare il percorso completo di anteprima e salvataggio. Richiede anche la funzione SQL `mcp_commessa_completa`.
- Nelle vecchie commesse senza collegamento, chi può modificare apre «Collega cliente», seleziona l’anagrafica e salva sulla stessa commessa. Se l’ID è presente e il profilo non è visibile, verificare gli accessi prima di cambiare i dati.
- Scheda e PDF passano l’azienda selezionata al controllo delle fatture. I permessi restano verificati dal database. La prova locale con due aziende usa identità sintetiche e le condizioni SQL delle migrazioni.

## Squadre, materiali ed economia

1. Con `addetti_programmazione` selezionare i profili attivi. Chiedere a `disponibilita_squadra` una fascia oraria e fino a sette date distinte. Controllare l’elenco comune, eventuali date incomplete e le qualifiche in azienda. Un permesso orario privo di fascia richiede una verifica. I motivi personali restano esclusi.
2. Preparare `anteprima_piano_squadra` su giornate complete in bozza, con la stessa squadra e un eventuale capo tra gli addetti. Per ogni data si aggiunge un intervento della commessa. Per interventi già esistenti usare la modifica del singolo turno. Dopo la conferma, `salva_piano_squadra` invia tutte le versioni alla stessa transazione. La pubblicazione richiede un passaggio separato per ciascuna giornata.
3. Con `fabbisogno_acquisti_commessa` separare scorte, bozze, attese e residui delle fasi validate. Il totale in centesimi riguarda solo le righe ordinabili. Verificare anche le righe escluse. Una consegna attesa non garantisce il materiale in cantiere.
4. Con `conto_economico_commessa` leggere i valori di `economia_commesse` in euro. Per simulare 8 ore aggiuntive a 30 € e altri 100 € di materiali inserire 24000 e 10000 centesimi. Evitare di includere importi già contabilizzati. La simulazione non salva costi. Per costi indiretti, budget e movimenti analitici aprire il gestionale.

## Registro dei difetti e delle prove

| ID | Riproduzione e primo punto divergente | Intervento nel ramo | Evidenza e residuo |
|---|---|---|---|
| A51 P0 | A Operativo, salva in B. aziendaRichiesta ignorava company e restituiva A | lib.ts confronta ID o nome completo. index.ts controlla prima della prenotazione, in coda e nel risolutore | T28 falliva prima. Nessuna prenotazione, creazione o upload nei sei rifiuti simulati su tre livelli e due client. Se il modello omette la destinazione non si può dedurla dal testo. Omonimia perfetta richiede ID |
| S01 P0 | Superadmin, cerca la 201ª impresa. Suggerimento incompatibile e taglio a 200 | aziende_piattaforma paginato, suggerimento per scope e blocco sui risultati ambigui | T17 su risposta home_aziende simulata. Nessuna azione finché restano due omonime |
| S02 e S21 P0 | Cambia contesto con lo stesso client | Le RPC 20291216063001 sostituiscono già il grant sotto lock. Aggiunto avviso in OAuthConsent e istruzione sul collegamento personale | PGlite piattaforma → A → B → piattaforma → A. Doppio consenso rifiutato con 401. Verificare rinnovo, delega e cronologia dopo riattivazione |
| A01 P0 | Approva la mia proposta. La decisione SQL originaria ammetteva anche il proponente admin | Trigger su decisione e lista personale basata su mcp_stato_proposta. Nessuna approvazione da chat | Prima la prova di rifiuto falliva. Ora rifiuto, attesa invariata, approvatore diverso ammesso e secondo clic senza cambiamenti. Testare notifica, revoca prima del consumo e coda completa |
| A02 P0 | Staff assegnato chiede tutte le commesse | Ricerca con token personale, can_see_order e filtro aggiuntivo se only_assigned. Nessuna lettura privilegiata di riserva | T30 su schema ridotto, 2 su 10 poi 1, un magazzino su tre, importi assenti e revoca. Verificare anche incarichi diretti fuori magazzino e articoli in più sedi |
| A03 P0 | Cerca Mario Rossi con limite uno, unico risultato in posizione 201. Fatturato da invoices diverso dal cruscotto | Filtro prima del limite di risposta, scansione massima 2.500 per chiamata. statistiche_azienda usa la RPC personale fattura_registro_vendite_snapshot, normalizzaRegistroVendite e fatturatoPeriodo come useDashboardBillingKPI | T20 prima falliva, ora passa. KPI sintetico 10.001,75 €. Liste native e registro aggregato restano distinti. Le chiavi e la piattaforma ricevono null con motivo per il fatturato. Verificare separatamente kpi_azienda, importazioni e collisioni sul DB completo |
| A04 P0 | Leggi la voce 301. Dopo l'estrazione non si poteva continuare | Rilettura per autore, azienda e upload. Conteggio esatto e ordinamento ordine/id | 301 ID distinti e 3.010 € simulati. Verificare XPWE, PDF, detrazioni, costo di estrazione e salvataggio reale |
| A50 P0 | Cerca la 51ª commessa o la 101ª voce | Cursore per contatti, opportunità, attività, commesse e listino. Guida oltre 20 | Pagine con dati fermi. Un aggiornamento contemporaneo può spostare gli offset. Analisi di portafoglio e margine T21 aperti |
| A13 P1 | Crea con importo negativo, IVA 101 o 29 febbraio 2026. La validazione correggeva o accettava dati errati | Controlli prima di cliente e numerazione. Verifica lettura per azienda, cliente, autore e importi dopo create_order_atomic | Test prima e dopo, due retry senza doppioni, risposta incompleta senza falsa conferma. Cliente e commessa restano due transazioni. Duplicati tra richieste indipendenti aperti per la creazione semplice |
| A13 e A14 P1 | Mancavano le righe, le rate e il piano nella creazione diretta | anteprima_commessa_diretta e salva_commessa_completa. Revisione su dati, azienda, autore, collegamento, codice e stato. Conferma e livello Operativo obbligatori al salvataggio | T22 locale. Mancano controllo UI, test di concorrenza reale, modifica completa, dipendenze, turni e cronoprogramma |
| A13 P1 | 1.000 € netti e IVA 22%. Saldo della commessa semplice inizialmente a 1.000 € | Calcolo condiviso con CreateOrder e controllo del saldo riletto. La conversione classica usa installmentsToLegacyColumns per i campi del piano rate e rifiuta acconti oltre il totale | Due simulazioni fallivano e ora rileggono 1.220 €. Verificata anche la conversione di 4.940 € con acconto di 1.808,04 € e saldo di 4.218,76 € |
| A02 e A13 | La prova con permessi reali per colonna falliva leggendo orders.total_amount | Uso di orders_visibili, order_installments_visibili e order_work_phases_visibili nella sessione personale | Schema ridotto con revoca del campo protetto e filtro RLS. Le viste sono riprodotte in forma semplificata |
| A11 e A12 | Mancava il confronto delle misure di una voce | simula_superficie_computo usa calcolaVoce dell’editor. La simulazione non salva documenti | T06, 27 meno 1,89 m². Da 627,75 € a 677,97 €. A parte, la prova SQL con computo_crea_variante e mcp_voce_computo conserva originale, misure e riferimenti alla pianta. Restano da verificare salvataggio completo ed editor cloud |
| A05 e A13 | Una risposta persa poteva nascondere la conversione del preventivo classico | Controllo versione prima della conversione, rilettura di stato, collegamento, impresa, imponibile e aliquota con token personale. Si conservano gli avvisi | T07, due client simulati. Rifiuti per contratto non accettato, versione cambiata, azienda errata, importo errato e ordine assente. Prova SQL sequenziale con una fase e due rate. T07 superato con due conversioni simultanee su PostgreSQL 17, una commessa, una fase e due rate per 6.026,80 € |
| S10 P1 | Elenca prove entro 7 giorni. Mancava il limite inferiore | aziende_a_rischio esclude scadute e restituisce giorni residui arrotondati per eccesso | Deno su ieri, ora, +7 e +8 giorni. Verifica ora legale e insiemi grandi aperta |

T22 usa un cliente esistente, tre righe libere per 12.000 € netti e quattro fasi. Con aliquota zero le rate sono 3.600 €, 4.800 € e 3.600 €. Con IVA 22% sono 4.392 €, 5.856 € e 4.392 €. Il ramo permette fino a cento righe, tre rate e sessanta fasi. Costi e movimenti di magazzino restano fuori da questo flusso. Il responsabile facoltativo è lo stesso utente collegato. Per le date mancanti viene restituito un elenco.

La prova PostgreSQL in memoria carica i corpi di create_order_atomic, aggiungi_fasi_commessa, prossimo_numero_commessa, can_see_order, has_permission_for_company e utente_sola_lettura. La revoca del ruolo di ufficio blocca la ricerca anche con permessi residui. Se il ruolo sparisce dopo il controllo del collegamento, caricaAttore ferma la richiesta prima della prenotazione. Provato sui due client simulati. La scrittura viene negata anche per sola lettura, sole assegnazioni e magazzino limitato. Tabelle ridotte, identità e altre funzioni di permesso simulate. Verifica la rilettura, lo scarto del codice superato anche con un nuovo ID e il rollback su errore nell’ultima fase. Oltre a PGlite è stato usato un cluster temporaneo PostgreSQL 17 senza rete, con due connessioni e attesa del blocco osservata in pg_stat_activity. Su una stessa anteprima T22, un solo ordine sia con lo stesso ID sia con ID diversi. Dopo rollback della prima sessione la seconda completa il salvataggio. Una revoca di scrittura intervenuta durante l’attesa blocca la seconda senza lasciare ordini o ricevute. Restano da verificare RLS complete, guardie commerciali successive e trigger reali. Una nuova anteprima con codice diverso può creare una nuova commessa.

T03 · Il nuovo strumento crea_preventivo usa Preventivo / computo metrico. Richiede OAuth aziendale in modalità Operativo, permessi di lettura e modifica dei preventivi e visibilità degli importi. Con un ID cliente o CRM verifica accesso e azienda. Senza ID conserva il nominativo e non crea una nuova anagrafica. Per le voci di listino controlla il permesso prezzi. I modelli specializzati restano separati. I vecchi parametri modello_id, cliente_indirizzo e note_interne sono rifiutati. Le proposte classiche pendenti richiedono riesame prima di un eventuale rilascio.

I due client simulati verificano sconto, IVA mista e replay. Dopo il salvataggio il connettore rilegge la bozza con la sessione personale. Controlla identificativo, revisione, contenuto e totale anche dopo risposta persa. Il test locale mcpComputoNativo usa il motore condiviso e la RPC computo_preventivo_salva_progressivo su PGlite, verifica i rifiuti per impresa diversa, revoca e conflitto, riapre il contenuto e genera il PDF cliente. Controllate le due pagine da 6.026,80 €. La numerazione e la firma richiedono ancora l’editor. La copia PDF in chat usa il renderer nativo, con verifica della revisione e un link privato temporaneo. T07 riguarda lo storico e T07-N la conversione del computo.

La prova storica T03 usa generate_quote_number e il renderer classico renderGenericoConClausole. Letto il PDF con pdftotext e controllate le cinque pagine della prova. Numerazione standard OFF, senza copertina personalizzata o allegati. Verifiche sulla consegna remota e sui vecchi riferimenti BOZZA lunghi ancora aperte. La prova usa sei finestre, una portafinestra e sette pose. La fixture applica lo sconto al 5% in SQL dopo la creazione, separatamente dalla chat. La funzione reale do_recalculate_quote_totals e il calcolatore dell'interfaccia concordano su 5.200 € iniziali, 260 € di sconto, 4.940 € netti e 6.026,80 € totali. T04 verifica 1.482 € e 1.242 € di margine, pari al 30% e al 25,14%. T05 verifica 10.000 € di vendita e 42,86% di ricarico. Nessuna conferma reale.

## Come ripetere le verifiche

Per la concorrenza occorre PostgreSQL locale (MCP_PGBIN è la directory dei programmi). Si crea un cluster temporaneo senza listener TCP. Senza il flag si esegue soltanto PGlite. Per il PDF serve pdftotext. La variabile MCP_PDF_T03 permette di conservare il documento di prova.

Dalla radice del worktree, con le dipendenze del progetto, PGlite, Deno e Node disponibili. I generatori hanno riallineato modelliVendita.mjs alle formule decimali e all'IVA di riga. FV e acquisti risultavano già sincronizzati.

```sh
python3 scripts/mcp-matrice.py
deno test --no-lock --node-modules-dir=none --allow-env=APP_URL,SUPABASE_URL --import-map=supabase/functions/platform-mcp/import_map.json scripts/mcp-v2.test.ts
deno check --no-lock --node-modules-dir=none --import-map=supabase/functions/platform-mcp/import_map.json scripts/mcp-inventario.ts supabase/functions/platform-mcp/index.ts
node scripts/build-mcp-commessa.mjs
node scripts/build-mcp-modelli.mjs
node scripts/build-mcp-registro.mjs
node scripts/test-mcp-commesse.mjs --concorrenza
node scripts/test-mcp-variante.mjs
node scripts/test-mcp-computo-pdf.mjs
node scripts/test-mcp-personale.mjs --pdf-classico
node scripts/test-mcp-safety.mjs "$(node -p "require.resolve('@electric-sql/pglite')")"
node_modules/.bin/vitest run --maxWorkers=4 --testTimeout=30000 src/test/logic/newQuoteDialog src/test/logic/computoCloud src/test/logic/economiaComputo src/test/logic/ivaComputo src/test/logic/quoteConversionAtomic src/test/logic/creaCommessaFamigliaPreventivo src/test/logic/convertiPreventivoInCantiere src/test/logic/righeCommessaDaPreventivo src/test/logic/preventivoSenzaFasi src/test/logic/mcp src/test/ui/mcpPersonale.test.tsx src/test/ui/adminIntegrazioniAssistentiAi.test.tsx src/test/logic/prezzoFinaleAMano.test.ts src/test/logic/registroVendite src/test/ui/statisticheFatturazioneImportate.test.tsx src/test/logic/modelliPagamento src/test/logic/saldoFinale src/test/logic/pianificazioneAvvio src/test/logic/protectedPhaseRequests src/test/logic/quoteFatturaVistaProtetta src/test/security/permessiNovitaProtette src/test/logic/computoEditorNativo src/test/logic/computoPdfNativo src/test/logic/contrattoIvaMista src/test/logic/programmazioneGiorniAtomici src/test/logic/programmazioneGiornata src/test/logic/disponibilitaCantiere src/test/logic/contoEconomico src/test/logic/programmazioneCalendarioDb src/test/logic/scostamentiCommesse src/test/logic/economiaCommesse src/test/logic/acquistiMateriali src/test/logic/materialProcurement.test.ts src/test/logic/costoCommessa.test.ts src/test/ui/taskWorkspace.test.tsx
TUTTI=1 node scripts/test-mcp-pdf.mjs /tmp/eic-mcp-pdf-20-final
deno run --no-lock --node-modules-dir=none --allow-env=APP_URL,SUPABASE_URL --import-map=supabase/functions/platform-mcp/import_map.json scripts/mcp-benchmark.ts
```

774 test Vitest su 44 file, 10 Deno e 27 asserzioni di sicurezza PostgreSQL superati. Fixture PGlite su schema ridotto, identità simulate. Rigenerati 595 PDF e verificata la firma di formato. Nel ciclo precedente verificati con pdftotext per cliente, voce e 244,00 €. Nessuna prova del download dal client. Nessun invio o costo AI reale. Build locale con Rolldown e configurazione fittizia riuscita. Il controllo Deno segnala incompatibilità peer React Leaflet già presente. Docker non raggiungibile, ESZIP aperto. Workflow CI preparato e non eseguito su GitHub.

Serializzazione locale del catalogo, cinque riscaldamenti e 100 misure. Discovery anonima di 237 strumenti e 234.955 byte, mediana 1,99 ms e p95 19,49 ms. Catalogo completo di 261 strumenti e 254.767 byte, mediana 1,55 ms e p95 7,13 ms. Il carico locale varia fra le prove. Tempi di rete e scelta del modello non misurati.

La suite di sicurezza include ora le verifiche di revoca su free_signup_audit e i controlli espliciti delle policy di lettura su ai_memory_revisions e drive_order_vectors. Le relative migrazioni restano invariate. Il limite di 30 secondi al singolo test e quattro processi Vitest evitano il timeout osservato nella scansione dei file delle fasi.

Vedi [collaudo dei client e piano di rilascio](rilascio.md).
