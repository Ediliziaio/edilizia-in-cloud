> [Aggiornamento dopo integrazione con main](ANALISI-PRE-MAIN.md). La matrice corrente include anche il controllo parziale dello scenario 94.

> [Aggiornamento su rapportini, verbali e fabbisogno](RAPPORTINI-13.md). Include tre prove parziali aggiuntive nella matrice e una decima migrazione locale.

# Verifica integrata ERP del 13 dicembre 2026

**Rilascio sospeso.** Ramo locale `codex/erp-verifica-1312` su `57f4b4632`. Per eventuali integrazioni usare esclusivamente questa copia. I nomi delle migrazioni sperimentali del ramo del 12 dicembre entravano in conflitto con versioni già presenti. La cronologia remota consultata in lettura arriva a 20291212120000. La parità dello schema resta da dimostrare.

## Perimetro e avanzamento

[Checklist](checklist.csv) con 74 sezioni applicabili. 26 da analizzare, 7 in analisi, 40 in verifica e una bloccata. Le 34 correzioni o verifiche locali F1–F34 sono evidenze interne alle sezioni. Nessuna sezione ha concluso tutte le condizioni contrattuali, incluso il collaudo integrale. Avanzamento certificato 0/74 = 0%. Il contatore riguarda sezioni complete, non quantità di codice implementato.

[Matrice](matrice.csv) di 100 scenari. 29 superati sul clone SQL, 59 parziali, 11 da testare, uno bloccato per il ciclo completo. Le verifiche parziali comprendono simulazioni di funzioni isolate. I test automatici del repository possono coprire lo stesso scenario più volte. [Evidenze sintetiche](evidenze-integrate.txt) e [istruzioni di riproduzione](../../scripts/magazzino-integrato/README.md). Per le prove precedenti vedere [verifica del primo ramo](VERIFICA-13.md), [inventario iniziale](README.md) e [piano](PIANO.md).

## Cosa cambia

| Versione locale | Problema e intervento | Evidenza e limite |
|---|---|---|
| 20291213145000 | Listino da ricezione confermata con costo e fornitore. Verifica materiale standard, filtri per servizi e lavorazioni su misura. | Fattura accompagnatoria senza ordine, nessun carico alla lettura, 50 dopo conferma. Una scheda a 10 euro dopo due ripetizioni. Non è attiva una creazione indiscriminata da ogni fattura. |
| 20291213145100 e 145200 | Rettifica delle quantità e della bozza di rendiconto da rapportino. | Scarico 30, modifica note, rettifiche a 20 e 15 e due annullamenti. Ripristino a 100. Restano da verificare periodi chiusi e documenti definitivi. |
| 20291213145300 e 145600 | Il limite di reso poteva usare la quantità prevista. I saldi ora collegano consegne, movimenti, consumi approvati attivi e rientri per riga. | 100 centrali, trasferiti 30 con ripetizione, consumati 20, restano 70 e 10. Reso da 11 respinto, da 10 accettato. Verificare anche la distribuzione di una riga su più origini. |
| 20291213145400 | Una consegna diretta poteva creare una prenotazione centrale con disponibilità zero e generare PT409. Esplicitato zero in assenza di prenotazione. | DDT da 100 in cantiere su articolo collegato a stock zero. |
| 20291213145500 | Il riepilogo dell'ordine ometteva la valorizzazione diretta in cantiere. Aggiunto il ramo per consegne confermate con controlli di visibilità. | Una valorizzazione di 1000 per 100 pezzi. Resta da controllare la contabilità complessiva e la rettifica di costo a posteriori. |
| 20291213145700 | Il calcolo per fase usava il totale ordine e perdeva la quantità acquistata. Legge il costo sostitutivo per la sola consegna diretta interamente riconciliata con articolo, fornitore e unità coerenti. | 20 a 10 in ordine, 20 a 11 in fattura. Costo per fase 220. Esclusi lettore, dipendente esterno e ordine parziale. |
| 20291213145800 | La procedura rapida verificava il totale intero prima del vincolo sulle riserve. Ora confronta il libero e restituisce valori decimali. | Rifiutato prelievo di 6 su 100 con 95 riservati. Risposta 5,75 → 3,75. La quantità in ingresso della procedura storica è ancora intera. |

Le procedure di inventario esistenti hanno registrato un solo scarico di 3 dopo un conteggio a 97 e una doppia conferma. Una rettifica obsoleta dopo un trasferimento è stata respinta. Due pezzi danneggiati già smaltiti e due smarriti sono stati verificati tramite causale di conteggio, con saldo finale 96. Mancano quarantena e recupero. Il trasferimento di 101 su 100 è stato rifiutato senza effetti parziali. Il trasferimento di 30 seguito da 12 tra depositi collegati a due commesse ha restituito i saldi 70, 18 e 12 dopo ripetizione. Si tratta dei saldi dei depositi. Va ancora verificata la corrispondenza con l'elenco operativo per riga della commessa.

Nel caso di metri quadrati registrati contro una consegna in metri lineari, il saldo per riga resta indeterminato e la procedura di reso restituisce quantità restituibile zero con richiesta di verifica e consumo sconosciuto.

Il percorso diretto usa ordine e DDT, conferma ripetuta, fattura strutturata collegata dal test e prezzo confermato due volte, rapportino inserito già approvato e generazione ripetuta della bozza. Si osservano una riga operativa, una consegna, 30 consumati, una bozza da 30, residuo 70, centrale invariato. La valorizzazione del documento e il consumo sono dimensioni separate. La prova non include il nuovo caricamento dei file, la conferma del responsabile o la riconciliazione contabile finale.

La vista materiali separa residuo previsto e saldo fisico. Il campo e l'ufficio usano letture paginate e scartano rapportini annullati. Provati 1001 record e interruzione durante la paginazione. La cache viene aggiornata per commessa e azienda. Il saldo respinge il lettore privo di diritti e il dipendente esterno nella prova SQL. Restano da verificare le autorizzazioni reali di tutti i ruoli e gli involucri delle funzioni presenti solo sul servizio remoto.

Il piano distingue depositi inattivi, scorte proprie e disponibilità di altri cantieri. Con 100 richiesti, 20 ordinati e 40 liberi, il fabbisogno scoperto è 40. Se sono trasferibili 30 da un altro cantiere scende a 10. Il calcolo indica una possibilità, richiede verifica della trasferibilità e non dispone trasferimenti o invii. Da completare costi di trasferimento, scorte di sicurezza, orizzonti e arrivi tardivi, oggi segnalati ma ancora inclusi in copertura.

Il test browser monta il componente reale del listino e i fogli di stile compilati. WebKit touch a 375 px e Chromium a 1280 px usano permessi simulati e chiamate controllate al database temporaneo. Restano esclusi login, rete PostgREST, navigazione completa e dispositivi fisici.

## Priorità prima del rilascio

1. P0. Riprodurre schema, ruoli e protezioni su ambiente di collaudo equivalente. Verificare in ordine tutte e nove le migrazioni, anche con concorrenza, e la procedura di ripristino. Provare due aziende con sessioni distinte, incluse autorizzazioni ai prezzi. Controllare duplicazione di documenti, costi e movimenti sul ciclo integrale.
2. P1. Provare registrazione senza magazzino o listino, documentazione tardiva, rettifiche di costo per consegne parziali e viste aggregate, resi misti, note di credito, inventario e chiusure. Validare il fabbisogno per data e la disponibilità effettiva dei trasferimenti. Completare gli scenari mancanti della matrice per ogni modulo.
3. P2 e P3. Completare uso mobile, prestazioni con volumi reali, navigazione dalle anomalie, configurazioni e KPI. Nessun miglioramento prestazionale dichiarato in assenza di misure comparabili.
4. Storico. Eseguire [diagnostica](diagnosi.sql) sulla copia aggiornata, quantificare gli effetti per azienda, confrontare con gli originali, simulare e ripristinare da backup. Richiedere autorizzazione prima di rettifiche economicamente rilevanti. Nessuna bonifica, pubblicazione, comunicazione ai fornitori o scrittura sui dati di produzione durante la verifica.

## Altre verifiche e rischi

Il rapporto anticipato è stato inserito prima della conferma fisica del DDT già predisposto nel laboratorio e prima della fattura. La carenza di 30 è visibile e il saldo passa a 70 sulla stessa riga dopo la conferma di 100. Con 15 metri e 8 kg su due righe la doppia approvazione mantiene una bozza e la correzione a 6 kg interessa solo il secondo materiale. I materiali di provenienza libera non producono movimenti impliciti. Il tentativo di scaricare 7 unità del cliente viene respinto. L'acquisto diretto resta da documentare e valorizzare.

La proiezione economica mantiene 200 sull'ordine, 220 sulla valorizzazione della consegna e 220 nel calcolo di fase senza sommarli. La riga della bozza commerciale conserva la tariffa di vendita, zero nella prova. Non si può usare quel campo come costo interno. La proiezione non modifica libri, pagamenti, contratti o periodi contabili. Da verificare anche la propagazione alle viste dei margini e la parità con il riepilogo aziendale. Casi misti e rettifiche documentali richiedono ulteriori prove.

Il clone ha eseguito 10 prove automatiche sulle fatture, oltre alle verifiche di concorrenza, inventario, materiali e browser. Due scarichi simultanei di 6 su 10 lasciano saldo 4 con uno solo eseguito. Le quantità nulle, zero e negative sono state rifiutate. I due test HTTP corrispondenti rimangono esclusi dalla suite locale perché richiedono un ambiente remoto di prova con utente dedicato e configurazione esplicita. Il controllo SQL non verifica quel trasporto HTTP.

La suite estesa è stata ripetuta dopo un timeout di inizializzazione, un'esecuzione durante le modifiche e un'attesa dell'interfaccia fallita nella prova del PDF del rendiconto. Quest'ultima è passata nella ripetizione mirata e in quella estesa. L'ultima suite estesa è partita prima della modifica al calcolo di fase. Il gruppo economico e il gruppo importazione sono stati ripetuti separatamente sulle rispettive modifiche. Non sommare i conteggi perché parte dei casi coincide. I test usano la configurazione Vitest del progetto adattata per risolvere la cartella dipendenze condivisa. La build locale con Rolldown è stata ripetuta dopo un timeout della compilazione degli stili. Avvisi su importazioni dinamiche e mappa sorgente PDF restano da valutare.

## Importazione e regressioni

Il primo test con 1.000 XML ricevuti diversi e 100 copie rinominate selezionava tutte le 1.100 voci. L'anteprima ora esclude le copie identiche anche con la selezione massiva. Confronta il testo XML e i byte dell'originale e della firma quando presenti. Prezzi o firme differenti non vengono accorpati da questa regola. Con i 1.000 documenti simulati come già presenti con file, zero voci selezionate alla ripetizione. Non è stato eseguito il caricamento massivo remoto.

| Prova | Risultato |
|---|---|
| Vitest esteso su 358 file | 4.367 superati, 2 esclusi per ambiente remoto |
| Gruppo economico aggiornato | 70 superati |
| Gruppo importazioni aggiornato | 113 superati |
| Tutti i 22 file di test toccati, esecuzione conclusiva | 276 superati |
| Build locale finale | 11.822 moduli, 2 minuti e 19 secondi |
| Controllo statico mirato | ESLint e diagnostica TypeScript superati su 54 file |
| Controllo dipendenze magazzino | Verificate le quattro copie installate di picomatch. Non è una verifica generale di sicurezza. |

Il riferimento locale di origin/main è avanzato di sei commit fino a 5c7da6442 dopo la preparazione del ramo. Non risultano file modificati in comune al controllo locale. Verificare insieme le nuove presenze da rapportino, le migrazioni recuperate dal registro, la fatturazione da più DDT e il calendario prima del rilascio. Il collaudo documentato riguarda la base indicata in apertura.

## Ambiente e ripetibilità

Metadati Supabase consultati senza scritture. Il ramo principale ha 182 versioni registrate dopo 20290821100000, ultima versione del ramo temporaneo piano-registro-distinte. L'altro ramo temporaneo risulta FUNCTIONS_FAILED. Nessuno dei due è stato usato come copia equivalente o modificato. La procedura pubblica per i saldi di cantiere risulta assente sul principale al momento della verifica. Le modifiche locali non sono disponibili ai clienti.

Per ripetere le verifiche di regressione da una copia con dipendenze installate localmente, utilizzare le selezioni seguenti. La prova finale di tutti i test toccati è riportata a parte nel registro. La configurazione temporanea utilizzata durante lo sviluppo differiva da vitest.config.ts solo per il percorso delle dipendenze condivise.

```sh
node_modules/.bin/vitest run --config vitest.config.ts --hookTimeout=60000 --testTimeout=25000 --maxWorkers=3 campoRapportinoMaterials rapportinoFirmaFineLavori materialiScaricoMagazzino ordinaDalFabbisogno magazzino fabbisogno rapportino rapportini ddt ricezioneAutonoma materialiMagazzino rendiconto materialProcurement createMaterialPurchaseOrder erpBenchmark warehouse approvvigionamenti riconciliazione acquisti prelievo ordineAcquisto purchaseOrder listino rientriRapportinoSql collegaFatturaCommesse consumiMateriali saldiCantiere materialiPerFase inventario attrezzature materialiGiaUsati resiCantiere movimento trasferimento statoMateriale economiaFasi cronoprogrammaCommessa cronoprogrammaOperational materialiUnitaMisura
node_modules/.bin/vitest run --config vitest.config.ts --maxWorkers=1 --hookTimeout=60000 --testTimeout=25000 costiFaseDdt consumiMateriali economiaFasi financialRefresh saldiCantiere
node_modules/.bin/vitest run --config vitest.config.ts --maxWorkers=1 --hookTimeout=60000 --testTimeout=25000 importaFatture bulkXmlImport importMassivo fatturaDdtCommesse
python3 -B scripts/magazzino-integrato/laboratorio_ciclo.py --concorrenza --browser
```

Per l'ultima prova servono i prerequisiti indicati nel manuale del laboratorio. I moduli di inventario, movimento rapido e trasferimento usano dati sintetici con annullamento della transazione. La sessione simulata non dimostra l'autorizzazione di ogni utente in produzione.

## Chiusura della verifica locale

Il controllo applicativo completo con tsgo su tsconfig.app.json è passato anche dopo le correzioni di importazione XML, 17.515 file, codice di uscita 0. La verifica incrementale era stata interrotta dopo oltre 30 minuti senza esito. Il risultato finale deriva dalla nuova esecuzione con cache vuota. Nessuna pubblicazione effettuata. Codice e prove sono nel commit locale d69003aae.
