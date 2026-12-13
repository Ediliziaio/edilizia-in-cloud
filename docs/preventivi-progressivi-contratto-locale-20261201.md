# Preventivi progressivi e copie atomiche — contratto locale

Nessuna migrazione applicata a Supabase, nessun push/preview/deploy. La migrazione è stata generata con CLI locale come `20261201222822_preventivi_progressivi_copie_atomiche.sql`, quindi ordinata dopo le dipendenze del repository come `20290801090003_preventivi_progressivi_copie_atomiche.sql`.

## Persistenza

`quote_items` e le otto tabelle `rst/bgn/tet/clm/ele/idr/pav/pis_computo_voci` conservano `progressione_dati` e `provenienza_prezzo` JSONB. Validatori SQL con allowlist impediscono che il DTO pubblico contenga lo stato privato dei costi o chiavi extra. Le otto tabelle hanno anche `analisi_riga_id` stabile. Quantità, prezzo e costi sconosciuti possono restare NULL; gli zeri storici non vengono reinterpretati. I default dei campi economici dei listini verticali sono rimossi, senza cambiare le righe già salvate.

Lo stato dei costi vive in `preventivo_analisi_costi.dati.progressioneCosti`, per identità stabile della voce. Il modello di accesso conserva azienda, visibilità del documento, permessi costi/margini e feature dell'analisi. I salvataggi esistenti `save_quote_items_atomic` e `computo_salva_atomico` consumano `progressione_costo` come parametro transitorio: non diventa una colonna pubblica. Chi omette la chiave conserva i metadati privati preesistenti; un tentativo non autorizzato annulla tutta la transazione.

Per il computo generico, `computo_preventivo_salva_progressivo(company,id,revision,payload,total,costi)` salva pubblicazione e costi privati insieme. `p_costi=NULL` conserva la fotografia privata. Revisioni obsolete danno `PT409`; errori sui costi annullano anche la modifica pubblica. `costo:""` è accettato come forma legacy vuota del serializer, mentre valori di costo e `progressione_dati.costo` sono respinti nel payload pubblico. Un CHECK di tabella NOT VALID applica la stessa separazione alle nuove scritture dirette: non certifica né riscrive payload storici.

`provenienza_prezzo` è una fotografia documentale versione 1: origine, riferimento/edizione/prezzo, data, modifica manuale, motivazione ed eventuale intervallo di stima. Non concede accesso al catalogo citato. I prezzi di riferimento non diventano costi aziendali. Gli intervalli non diventano automaticamente prezzi trasferibili.

Il server verifica collegamenti «compreso in» nello stesso documento, assenza di cicli, inclusione del contenitore e al massimo un'alternativa selezionata per gruppo.

## Duplicazione

RPC `duplica_preventivo_atomic(p_company_id,p_tipo,p_source_id,p_request_id,p_opzioni)`.

Tipi: `classico`, `computo`, gli otto nomi di modulo estesi, `fv`, `sr`. Opzioni booleane canoniche: `comeRevisione`, `conAnalisiCosti`, `mantieniCliente`, `conAllegati`. Le revisioni della RPC appartengono al classico: altri tipi le rifiutano con errore esplicito, conservando i propri sistemi di revisione esistenti.

La chiave è azienda/attore/nonce. Un lock transazionale mette in fila due dispositivi con lo stesso nonce; fonte/opzioni diverse sulla medesima chiave sono respinte. La risposta completa viene registrata nella stessa transazione della copia. Un retry dopo risposta persa recupera l'identico risultato. Permessi e accessibilità di origine/destinazione vengono verificati di nuovo prima del recupero.

La RPC e i helper di lettura/scrittura sono SECURITY INVOKER: rimangono valide le RLS di origine, destinazione, righe e analisi. Il registro contiene solo metadati dell'intenzione/risultato, con SELECT/INSERT limitati ad attore e azienda; nessun UPDATE/DELETE al client. Un solo helper SECURITY DEFINER assegna il numero di revisione, leggendo esclusivamente i progressivi dei fratelli anche quando alcuni non sono visibili, come gli allocatori di numerazione già esistenti. Non copia documenti né modifica l'originale.

Un helper STABLE/INVOKER acquisisce testata, righe, allegati autorizzati e costi selezionati nello stesso snapshot PostgreSQL. La copia usa soltanto questa fotografia: non mescola la vecchia testata con righe modificate contemporaneamente. Nuovi ID, numeri/date/bozza e origine tracciata; firma, rifiuto, invii, documenti generati e collegamenti operativi vengono azzerati. I riferimenti fra figli FV/SR e la gerarchia classica vengono ricostruiti con i nuovi ID. L'identità analitica resta stabile; nelle vecchie righe con identità NULL si usa il vecchio ID della voce, conservando le mappe di costo legacy.

Il client `copiaPreventivoAtomica` conserva solo il nonce e gli identificativi dell'intenzione, separati per attore/azienda/documento/opzioni. Nessun contenuto cliente o token di autenticazione viene salvato dal helper. Un errore incerto mantiene il nonce; il successo chiude l'intenzione e un nuovo clic genera una nuova copia. Il riuso tra dispositivi richiede lo stesso `requestId` esplicito: due UUID diversi indicano due operazioni diverse. Non c'è fallback non atomico quando il backend non ha la nuova migrazione.

## File allegati

Le schede classiche autorizzate restano riferimenti a materiali aziendali; materiali di altra azienda o con percorso storage incoerente sono esclusi con rapporto esplicito.

Per il generico la sola clonazione SQL non può copiare byte dello storage nel percorso della nuova bozza. `conAllegati:true` con file presenti dà `0A000`; `false` crea una copia senza metadati pendenti e riporta i file omessi. Non si dichiara indipendenza dei byte o download verificato di allegati generici. Non vengono contattati provider storage o caricati file reali in questo lavoro locale.

## Collaudo riproducibile

```sh
EIC_QA_PG_BIN=/tmp/eic-search-native-pg/package/native/bin node scripts/test-preventivi-progressivi-native.mjs
npx vitest run src/test/logic/duplicaPreventivo.test.ts src/test/logic/duplicaPreventivoNumeroEFirma.test.ts src/test/logic/allegatiPreventivoSenzaDoppioni.test.ts --maxWorkers=2
```

Il runner usa un cluster PostgreSQL 17 separato per esecuzione, socket privato e porte loopback; lo arresta nel finally. Non si collega a database applicativi. Bootstrap esportabile: `src/test/fixtures/preventivi-progressivi-fixture.mjs`, funzioni `setup`, `identity`, `seed`, `copy`. Il root può creare un cluster distinto per l'adapter UI locale.

Le funzioni SQL reali vengono eseguite su PostgreSQL con RLS, lock e due connessioni reali. Lo schema del generico e il suo trigger di revisione derivano dalle migrazioni originali; per gli altri tipi la fixture contiene le colonne dei tipi generati. I fornitori Auth/RBAC/feature e le regole di visibilità delle fixture sono sintetici: non è un replay completo delle migrazioni del gestionale né un collaudo di autenticazione Supabase. Non è stato interrogato o modificato alcun database esterno.

Il report `work/collaudo-preventivi-20261201/native-progressivi.json` lega conteggio dei controlli e hash alla migrazione eseguita. Copre nonce concorrenti e risposta persa/postcommit, rollback dopo testata, revoche e isolamento, copie di tutti i tipi, costi privati, salvataggi degli otto editor e del generico, legami/cicli/alternative, numerazione revisioni con fratelli nascosti, allegati e snapshot coerente durante una modifica concorrente. Le prove del client verificano protocollo/nonce/assenza di fallback; non sostituiscono le prove SQL reali.

## Collegamento privato di un'offerta ricevuta

Lo stato del costo può contenere `offertaId` (RFQ) e `offertaRigaId` (prezzo offerto), entrambi UUID e presenti insieme. Sono vietati nel DTO pubblico. Il server verifica, con SELECT sotto RLS, che prezzo, invito, voce richiesta e RFQ appartengano all'azienda e alla stessa richiesta; l'invito deve essere in stato `risposta`, il prezzo disponibile e valorizzato. `fornitoreId`, se presente, deve coincidere con il fornitore invitato. Il collegamento è evidenza della fonte, non certificazione che quel prezzo copra l'intero costo aziendale.

La verifica opera anche su INSERT/UPDATE diretti delle due tabelle private, tramite trigger INVOKER. RFQ diverse, fornitore incoerente, UUID malformati, offerte non ricevute, revoca RLS e altra azienda sono respinti senza modificare la mappa precedente. La nuova mappa privata del generico usa `{valore,stato}` e continua a leggere le vecchie stringhe.

Ultimo collaudo nativo: **81 gruppi di controllo superati**, migrazione SHA256 `c190ae0b30a5391c74f6a532f5ee7af2f222ab8853144d295009c964138fa74c`. Le 3 suite client della duplicazione contano **39 test superati**. La fixture VM di `quoteSaveHandlers.test.ts` è stata aggiornata a fornire gli helper reali di progressione introdotti nell'editor: **21 test superati**, nessuna guardia del codice applicativo allentata. I conteggi non sono sommabili alla suite integrata del coordinatore.

## Completamento da listino negli otto editor

Il pulsante condiviso «Scegli voce di listino» apre il selettore già esistente con l'identità stabile della voce da completare. Una sola scelta sostituisce prezzo e riferimenti della riga, senza aggiungere una seconda lavorazione. Restano quantità anche mancante, descrizione, unità, capitolo/ambiente, misure, sconto e costi/stato privato. La nuova fotografia conserva il prezzo della fonte e segnala eventuali differenze manuali; una fonte senza prezzo non diventa zero. La scelta non certifica automaticamente equivalenza tecnica o completezza del materiale.

Unità originali incompatibili o mancanti, selezioni multiple, target eliminato e prezzi non finiti/negativi vengono respinti. La chiusura del selettore azzera il target; l'aggiunta ordinaria di nuove voci conserva il percorso precedente. Le prove UI montano gli otto contenitori e il pannello progressivo reali con il solo selettore/fonti sostituiti da fixture, verificando l'array passato a onChange.

Il coordinatore ha aggiunto due regressioni con il payload effettivo dell’editor: `progressione_dati:null` e `provenienza_prezzo:null` JSON equivalgono a metadati assenti, senza accettare oggetti malformati o chiavi private. Il nuovo hash e gli 81 controlli nativi sopra riportati includono questa correzione. Ultimo retest dei picker, helper e fixture salvataggi: **52 test in 3 file superati**, lint dei file modificati senza errori o avvisi.
