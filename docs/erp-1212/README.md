> [Consuntivi, prelievi e rettifiche del 13 dicembre 2026](CONSUNTIVI-1312.md) · [Matrice aggiornata](matrice.csv)

> [Verifica dopo integrazione con main, 13 dicembre 2026](COLLAUDO-POST-INTEGRAZIONE.md) · [Matrice aggiornata](matrice.csv)

> [Stato aggiornato prima del rilascio](ANALISI-PRE-MAIN.md) · [Esiti del lotto di dodici migrazioni](evidenze-lotto.txt)

> [Verifica integrata precedente](VERIFICA-INTEGRATA.md). Documento storico. Le versioni delle migrazioni sono state rinumerate nel ramo integrato.

> [Aggiornamento e risultati del 13 dicembre](VERIFICA-13.md). Il testo seguente documenta la situazione precedente alla nuova prova integrata.

# Edilizia in Cloud · verifica del 12 dicembre 2026

[Piano di completamento del 13 dicembre](PIANO.md)

**Esito parziale. Rilascio sospeso.** Base Git 0a0848f1f, ramo codex/erp-audit-1212. Copia separata dalla main locale divergente. Nessuna scrittura sul database remoto, invio a fornitori o modifica di storico. Due migrazioni locali in attesa di collaudo integrato.

## Perimetro e contatori

[Checklist](checklist.csv) con 74 sezioni del mandato e correzioni locali F1–F14. Le sezioni includono anche obblighi di processo. Ogni sezione è considerata indivisibile finché mancano verifiche sui suoi sottorequisiti. Le correzioni sono sottoattività e non aumentano la percentuale delle sezioni. **0/74 sezioni interamente accettate, 0%**. Le attività di audit e le prove locali sono avanzamento parziale. 51 e 72 restano bloccate. Non esiste un conteggio attendibile delle criticità totali prima della chiusura dell'audit.

[Matrice dei 100 scenari](matrice.csv). Dieci verifiche di integrazione mappate su PostgreSQL, tredici parziali, due bloccate prima del ciclo e 75 senza attestazione specifica. Nessuno dei 100 è certificato a tutti i livelli unitario, integrazione ed E2E. I casi non eseguiti restano senza risultati. Non sommare i test tecnici a questi 100.

## Architettura e comportamento osservati

- React, React Query e Supabase. Il terminale di campo usa la coda in src/lib/campo/rapportoInCoda.ts, salva allegati e campo_rapportini. Il campo materiali_usati è JSON. L'ufficio distingue i dichiarati in attesa dai materiali approvati tramite materiali_dichiarati_non_approvati e materiali_da_regolarizzare. Per le righe libere l'operatore sceglie bolla o scarico. La sola registrazione non certifica l'uscita.
- In commessa la scelta di una riga di contratto passa order_item_id. Il percorso di scarico richiama materiali_scarica_magazzino, controlla il contesto, blocca la riga di warehouse_stock e conserva il riferimento al movimento tramite rapportino_materiali_regolarizzati. rapportino_scarichi_ripristina registra il rientro di righe annullate o scomparse. Il trigger precedente cercava nome e quantità, mentre la RPC raggruppa per nome e unità. La modifica di una nota poteva restituire tutta la merce. Correzione riprodotta sotto, impatto sul rendiconto ancora da verificare. Il trigger trg_auto_deduct_stock sulle righe installate è un secondo punto di ingresso. Prima di cambiarlo occorre provare la sovrapposizione con scarichi del rapportino e prelievi.
- La registrazione di un'uscita interna tramite warehouse_register_uscita_v2 non richiede un DDT nel caso SQL provato. Dopo ricezione 4, prenotazione 4, uscita 3 e reso 1, risultano 2 fisici, 1 riservato e 1 disponibile. La prova non include un deposito distinto di destinazione. Gli aggiornamenti della valorizzazione passano anche da magazzino_valorizza_medio e warehouse_movement_snapshot_unit_cost. Nessuna scelta di criterio contabile è stata cambiata.
- Il fabbisogno usa materiali_riconciliazione_azienda, order_items e purchase_order_items. loadMaterialCoverage filtra per azienda, esclude annullati e pagina le righe. pendingMaterials sottrae ordini e bozze attive e la quota da scorta assegnata. createMaterialPurchaseOrder rilegge la selezione prima di crea_oda_materiali_atomica. I 70 pezzi del test sono già assegnati. La ricerca automatica di 30 trasferibili da un altro cantiere e la data utile dei 20 in arrivo non sono dimostrate.
- DDT e fatture hanno percorsi distinti. Sul catalogo remoto risultano ddt_impedisci_duplicato_normalizzato, trg_ddt_muove_oda, ddt_prezzi_accoda_evento, fattura_ricevuta_impronta e fattura_ricevuta_porta_costo_su_ordine. Restano da verificare la ripartizione per riga e la sostituzione del costo provvisorio con quello definitivo. L'associazione rendiconto_giornaliero_rapportini non basta a dimostrare l'unicità economica. Nessuna variazione al codice di rendicontazione, alle regole di IVA o al preventivo.
- [Catalogo](tabelle.json) con RLS, conteggi FK, policy e indici e nomi dei trigger per 47 tabelle. RLS attiva su tutte. Tre senza policy dirette, da verificare tramite i relativi percorsi autorizzati. Test di negazione sul clone limitati alle RPC esercitate. [18 ingressi Edge identificati per nome](edge.txt), [8 cron](cron.json), [3435 esecuzioni nelle 24 ore osservate](cron-24h.json) senza stato failed. Il risultato del cron non certifica eventuali richieste HTTP asincrone. Nessuna elaborazione AI lanciata.

## Modifiche e cause

| Priorità | File in src | Comportamento e intervento |
|---|---|---|
| P1 | lib/acquisti/ordinaDalFabbisogno.ts, lib/orders/createMaterialPurchaseOrder.ts, lib/orders/materialProcurement.ts | Il primo passaggio non leggeva warehouse_supply_quantity. La stessa proiezione alimenta ora selezione e controllo finale. La distinta parzialmente coperta da scorta richiede la verifica delle posizioni. Il generatore rifiuta totali incoerenti. Confronto delle eccedenze alla precisione del piano. |
| P1 | components/orders/materiali/MaterialiDaRegolarizzare.tsx | Eliminati arrotondamento per eccesso e valore predefinito 1. La quantità del rapporto resta visibile. Il comando usa pezzi interi, mostra deposito e unità, somma richieste per articolo e controlla quantity_available. Omonimi senza preselezione, ricerca paginata, errore recuperabile e avviso se la RPC elabora meno righe. |
| P2 | pages/azienda/fatturazione/DocumentiFiscaliList.tsx | Su mobile e desktop una bozza collegata mostra anche Da fatturare. |
| P2 | lib/orders/materialProcurement.ts | Indice in memoria per order_item_id prima del calcolo dei residui. |
| QA | test/logic/{materialProcurement,ordinaDalFabbisogno,rapportinoFirmaFineLavori,statoMobileDdt,erpBenchmark}.test.ts, test/ui/materialiScaricoMagazzino.test.tsx | Test sui nuovi casi, aggiornamento della simulazione saldo e controllo delle etichette accessibili delle firme effettive. |

## Riscontri e limiti

[PostgreSQL 17](postgres.txt) 48 test superati in 9,472 secondi su copia temporanea del laboratorio locale storico, poi arrestata. Suite test_integrated, test_reservations, test_carico_costi e test_concurrency in scripts/magazzino-integrato. Il runner prova_sequenza_materiali.py richiede il ruolo eic_test. Riprovato col proprietario del clone, la lettura iniziale si interrompe su public.ddt_consegne assente. Tabella presente nel catalogo remoto. La copia non equivale allo schema attuale. Non ricostruire dipendenze inventate e non eseguire il collaudo scrivendo sui clienti.

[Prestazioni](benchmark.txt) di pendingMaterials. 5.000 articoli e 20.000 righe sintetiche, quattro esecuzioni per versione sullo stesso host, mediana 891,11 → 27,35 ms. In ogni prova 5.000 residui da un pezzo. Il dato misura solo questo calcolo in memoria. Mancano misure di rete, DB, rendering e concorrenza ad alto volume.

Baseline Vitest 1858 passati, 3 falliti, 2 saltati. Quattro ulteriori regressioni riprodotte prima dei fix. Prima estensione a 243 file con 2580 test superati e 2 saltati, una suite bloccata dal percorso PDF.js esterno. Per il nuovo giro è stata consentita a Vite la sola directory aggiuntiva delle dipendenze locali del worktree superadmin-locale-20261210. [TypeScript mirato](types.txt) tramite API del compilatore e setup Vitest. npm audit restituisce ENOLOCK perché il repository usa bun.lock. Mancano audit dipendenze completo, Lighthouse, browser reali, mobile fisico e prova offline. Nessun file applicativo rimosso.

## Storico e bonifica

[Query aggregate di sola lettura](diagnosi.sql). Dieci conteggi pari a zero al momento del controllo. Giacenze negative, riserve fuori intervallo, movimenti senza stock coerente per azienda, gruppi DDT sospetti per azienda/fornitore/numero/anno ricezione, invii ripetuti con la stessa chiave, rapportini in più rendiconti, sovraconsegne, chiavi ambigue fra materiali liberi, scarichi di rapportini annullati o discordanti per commessa/azienda e nomi disponibili in più depositi. I valori nulli e le differenze semantiche possono sfuggire ai confronti. Nessun giudizio complessivo sullo storico delle singole aziende.

Per ogni futuro riscontro delimitare azienda, documento e riga, ricostruire origine e cronologia, isolare i casi dubbi e quelli in periodi chiusi. Preparare backup con ripristino provato e una simulazione transazionale sul clone aggiornato. Confrontare quantità, riserve, costi e margini per evento prima e dopo e annullare la simulazione. Richiedere autorizzazione per correzioni economiche o irreversibili, registrare l'approvazione e applicare solo rettifiche documentate e idempotenti. Rieseguire la diagnosi e verificare la quadratura. Nessuna bonifica applicata.

## Condizioni ancora aperte

P0 da escludere prima del rilascio. Doppio costo tra consumo e fattura, doppio carico con acquisizione tardiva, accessi incrociati fuori dalle RPC testate. P1 da verificare o risolvere. La RPC di scarico osservata confronta la giacenza fisica, la verifica netta in UI non garantisce il vincolo sotto concorrenza. Le frazioni richiedono un criterio di conversione per articolo. Il ciclo con ripetizione di DDT, fattura e automazione del rapportino non è certificato. Mancano verifiche complete di movimentazione tra cantieri, attrezzature, note di credito, inventario, allocazioni, MRP e dashboard. Nessun push, deploy o controllo post-rilascio.

## Prima tornata locale

- [Vitest](vitest.txt) su 243 file, 2.595 passati, 2 saltati, nessun fallimento. Dopo l'aggiunta del test cumulativo, 16 test su 2 file ripetuti con successo, senza sommarli al totale. Rimangono avvisi JSDOM sulla navigazione e sulla mappa sorgente di PDF.js.
- ESLint sui soli 11 file TypeScript modificati con esito 0. TypeScript mirato con zero diagnostiche sugli stessi file. Interrotte due esecuzioni globali senza risultato dopo 15m36s e 11m43s. Esito del controllo alternativo nella seconda tornata.
- 41 sezioni da analizzare, 25 in analisi, 6 in verifica, 2 bloccate. Nove correzioni locali verificate, inclusi i test di regressione. Nel caso UI cumulativo 30 + 30 su 55 blocca la conferma, 30 + 25 la abilita. La ricerca è stata provata fino all'articolo 1.001. Il clone temporaneo di PostgreSQL è stato arrestato e rimosso.
- Per ripetere la selezione con dipendenze installate nella cartella del progetto eseguire il comando seguente.

```sh
node_modules/.bin/vitest run magazzino fabbisogno rapportino ddt ricezioneAutonoma materialiMagazzino rendiconto materialProcurement createMaterialPurchaseOrder erpBenchmark warehouse approvvigionamenti riconciliazione acquisti prelievo ordineAcquisto purchaseOrder --maxWorkers=5
```

## Eccezioni storiche da verificare

Il controllo esteso ha trovato **17 righe in 14 rapportini approvati e non annullati** senza order_item_id, stock_item_id e provenienza dichiarata. Tutte hanno un nome e nessuna dichiara da_furgone. La prima verifica usava la chiave obsoleta nome e quantità. Con nome e unità, una risulta trattata e 16 restano da verificare. Sono casi da istruire, senza prova di errore economico. Non è stato stimato un costo. Il campione comprende 15.283 righe materiali approvate, 15.265 collegate a una riga di commessa e 15.151 con riferimento stock. Le ultime due categorie si sovrappongono.

La base letta ha 201 articoli, 18.486 movimenti, 642 DDT ricevuti, 20.835 fatture ricevute, 4.476 rapportini, 105 collegamenti ai rendiconti e 4.330 costi. Zero regolarizzazioni con movimento e una sola richiesta in warehouse_operation_requests. Su questi due percorsi lo storico ha potere diagnostico molto limitato. [Altri otto controlli](diagnosi-aggiuntiva.json) non hanno segnalato candidati in base alle chiavi considerate. Le query sono in ordine di esecuzione in diagnosi.sql e rappresentano letture successive, non uno snapshot transazionale unico.

Per trattare le 16 righe, verificare in ciascuna commessa il pannello dei materiali da regolarizzare e confrontare il rapportino con prelievi, documenti ed eventuali forniture del cliente. Confermare uno scarico solo dopo aver verificato origine, deposito, unità e assenza di uscite precedenti. In caso di origine ignota mantenere la riga in attesa. Il solo testo descrittivo non autorizza la creazione di un acquisto.

## Build

La build rapida iniziale con Bun era riuscita prima delle ultime modifiche al pannello. Sul codice finale Bun si è fermato due volte al limite di memoria del progetto (8.208 e 8.264 MiB contro 8.192). La build finale locale con EIC_BUILD_RUNTIME=rolldown npm run build:fast è riuscita con uscita 0, usando la configurazione pubblica del progetto e rolldown-vite 7.3.1 con lockfile identico. Ripristinati i due renderer generati estranei alle modifiche e rimossa la copia temporanea dei parametri pubblici. Non è stato eseguito il prerender completo di rilascio.

## Seconda tornata locale · materiali, listino e rettifiche

- CampoRapportino e RapportiniUfficio condividono la ricerca su article_families per azienda, senza richiedere prezzi. Dove è consentito l’inserimento libero si può dichiarare anche un prodotto sconosciuto. La provenienza può restare da chiarire. Il riferimento al catalogo è descrittivo e non autorizza movimenti. Le voci lette da documento richiedono verifica dell’unità. CorreggiRapportino evita l’acquisto predefinito.
- ConsegneDDTCard e CollegaRicezioneAutonomaFattura aprono MaterialeRicevutoListino. La migrazione 20291213145000 aggiunge acquisto_origine e la RPC listino_da_ricezione. Si parte da una consegna con residuo positivo o da una quota di fattura collegata alla ricezione autonoma. L’acquisizione del documento da sola lascia fermo il magazzino. La finestra CollegaFatturaCommesseDialog porta alla conferma della consegna quando viene preparata una singola bolla.
- L’ufficio conferma il materiale standard e vede fornitore, unità e costo proposto. Il server rilegge i dati, confronta l’impronta e serializza le conferme per azienda. Per prudenza il salvataggio richiede conferma esplicita. Infissi, varianti, servizi riconosciuti, più corrispondenze e fatturazione DDT parziale richiedono verifica separata. Il riconoscimento testuale non copre ogni descrizione. Nessuna modifica del prezzo di vendita. Si conserva un riferimento sintetico all’ultima fonte, manca una prova dello storico completo e del confronto con l’editor manuale concorrente.
- La migrazione 20291213145100 aggiunge quantita_netta a rapportino_materiali_regolarizzati, controlla il deposito e le riserve nella transazione e rifiuta acquisti o scarichi di materiale del cliente. Per riduzioni intere nella stessa unità restituisce la differenza al costo originario. Aumenti e sostituzioni riaprono la verifica dopo il rientro. Per legami storici non identificabili la modifica richiede controllo. Verificare su clone anche lock concorrenti, riapertura, periodi chiusi, resi e interazioni con gli altri trigger.
- PGlite esegue le due migrazioni su tabelle ridotte. Le funzioni di permesso e il lettore delle quote fattura sono simulati. I test React usano servizi simulati. Resta necessario un ambiente isolato allineato alla produzione con utenti di due aziende. Prima del rilascio provare backup, migrazioni, ripristino, ciclo 96 con replay ed E2E 100. In caso di problemi dopo l’attivazione preservare le quantità nette e i movimenti, evitando di ripristinare il vecchio trigger su dati nuovi.

### Esito aggiornato

[Comandi ed evidenze](verifiche-2.txt). Su 337 file Vitest, 4.132 test superati e 2 saltati. I dieci test SQL con PGlite sono inclusi nel totale. I 34 fallimenti del primo giro esteso riguardavano tre test suite UI. Aggiornati il nome del pulsante, il componente dei capitoli simulato, il provider React Query e il riconoscimento della lettura rendiconto_lavorazioni_del_giorno. Restano avvisi di navigazione JSDOM, accessibilità del dialogo e mappe PDF.js. Dopo il caricamento iniziale delle quote della fattura il form si inizializza una volta. Ripetuti i relativi 18 test senza errori.

ESLint sui 33 file e diagnosi TypeScript mirate superati. Controllo dell’app con tsgo preview riuscito prima dell’ultima modifica del dialogo, verificata poi con il compilatore TypeScript mirato. Build rapida Rolldown riuscita dopo la modifica. Il prerender completo e il rilascio restano aperti.

37 sezioni da analizzare, 24 in analisi, 11 in verifica e 2 bloccate. 14 sottoattività locali verificate. Nessuna delle 74 sezioni è interamente accettata. I casi P0 e P1 elencati sopra restano aperti a livello integrato. Il conteggio delle criticità non è definitivo.
