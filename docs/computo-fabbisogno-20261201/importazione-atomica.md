# Computo della commessa: importazione atomica e collaudo del master

Data: 1 dicembre 2026. **Solo sviluppo locale**, worktree `computo-fabbisogno-20261201`. Nessun commit, migrazione, query aziendale, deploy o chiamata AI a pagamento eseguiti da questa attività. Le modifiche al motore dei fabbisogni appartengono al coordinatore; questo rapporto distingue i test congelati dai fix del salvataggio.

## Prima e dopo

Prima `salvaComputoImportato` cercava un FNV nel client, caricava file con `Date.now()`, inseriva la testata già `completed`, scriveva voci e misure in più chiamate e tentava una cancellazione compensativa senza verificarne l’esito. Anche l’archiviazione del documento precedente era separata e il suo errore non veniva propagato. Due client potevano superare insieme la lettura del fingerprint.

Adesso l’hook usa una sola RPC di scrittura PostgreSQL. Testata, voci, misure, completamento e archiviazione con controllo versione formano la stessa transazione. Un errore a metà annulla tutto. Nessuna tabella aggiunta; nessun movimento di magazzino, costo, pagamento, articolo o ordine creato da questa RPC.

Il server verifica utente autenticato, azienda, commessa e `can_edit_orders`/`puo_modificare_commessa`; conserva le policy RLS e i trigger contrattuali nativi. Le due nuove funzioni sono `SECURITY INVOKER`, con `search_path` vuoto e `EXECUTE` soltanto al proprietario e ad `authenticated`. La vecchia RPC di estrazione, accessibile solo al servizio, conserva la propria ACL.

## Contratto e provenienza

```sql
public.computo_importa_commessa_atomico(
 p_order uuid, p_company uuid, p_request uuid,
 p_testata jsonb, p_righe jsonb,
 p_sostituisce uuid DEFAULT NULL,
 p_versione_sostituita timestamptz DEFAULT NULL
) RETURNS jsonb
-- {id,riusato,righe,misure,impronta}
```

`p_righe` contiene `{voce,misure[]}` nel modello esistente. Campi tenant, ID dei figli e dati commerciali estranei sono ignorati; i legami della planimetria devono appartenere alla stessa azienda e commessa. Le quantità negative delle misure restano ammesse; valori non finiti, righe fuori ordine e payload oltre i limiti sono rifiutati. Limiti: 10.000 voci, 50.000 misure, 16 MiB righe, 1 MiB testata.

La firma server deriva dai campi tipizzati, dai locator documentali e da nome/dimensione/SHA256 dell’originale. Il browser calcola SHA256 sui **byte reali** del File. Percorso di storage e timestamp non determinano l’identità. Questa è una prova di consistenza dell’importazione, non una certificazione del documento fiscale né un controllo dei byte dello storage effettuato da PostgreSQL.

`raw_extracted_json._importazione_commessa_v1` conserva firma, firma dei fatti, originali, provenienze per `ordine`, contatori, eventuale revisione e ricevute UUID/attore/intento. La proiezione header `provenienze_importazione` permette alla UI di leggere file/pagina/foglio/cella/posizione/versione già disponibili senza query per ogni voce. I locator mancanti restano mancanti.

Un advisory lock su azienda+commessa serializza i nuovi importatori. Stessa UUID, stesso attore e intento riprendono la ricevuta senza ripetere scritture; un riuso incompatibile produce `PT409`. Nuova UUID con fonte esattamente uguale riusa il documento solo dopo il confronto integrale dei figli realmente persistiti. Un documento modificato/incompleto o più candidati richiedono revisione. L’archiviazione usa `updated_at` atteso; nessun GUC di sblocco contrattuale è impiegato. Le bozze precedenti restano conservate, come nel flusso esistente.

La sessione conserva UUID, versione originale e percorsi prima delle scritture. Una risposta persa riprende la stessa richiesta e non appende altri upload. Se sessionStorage è bloccato, una Map scoped a utente/azienda/commessa/digest protegge il retry nella pagina. Al reload in modalità privata la nuova UUID incontra comunque la deduplica server.

## Compatibilità prudente e limiti

- FNV storico è solo un indice per candidati: mai prova di identità. Il riuso legacy richiede figli completi, metadati concordi e un candidato unico.
- Gli originali legacy senza SHA non consentono di provare l’uguaglianza dei byte: `PT409` invita a confrontare e caricare una revisione esplicita con versione attesa. Legacy senza file può essere aggiornato dopo confronto completo. Nessun servizio nuovo per riscaricare/verificare archivi storici.
- Stessi fatti con byte originali diversi richiedono una sostituzione/revisione esplicita con CAS. Il nuovo marker conserva `revisione_di` e `versione_precedente`.
- L’Object Storage non fa parte della transazione PostgreSQL: un file caricato prima di un errore DB può restare orfano. Una risposta incerta non provoca cancellazioni automatiche di file che potrebbero essere già referenziati. Un altro browser può caricare un oggetto prima che la deduplica restituisca il documento esistente.
- Le ricevute sono incorporate nella testata, senza nuova tabella: una cancellazione fisica autorizzata del documento elimina anche queste ricevute. Non è stato aggiunto un tombstone o un blocco generale alle API storiche.
- Lock e idempotenza proteggono questo nuovo importatore; non equivalgono a serializzare ogni writer storico diretto sulle stesse tabelle.
- Il nuovo hook richiede la proposta SQL installata nell’ambiente utilizzato. Se manca la RPC, mostra un errore esplicito senza ripiegare sul vecchio salvataggio non atomico. **Questa funzione non è dichiarata online.**

## Evidenze e comandi ripetibili

```sh
./node_modules/.bin/vitest run src/test/security/computoImportazioneAtomicaSql.test.ts src/test/logic/computoImportatoNessunDoppione.test.tsx --maxWorkers=1
node scripts/test-computo-importazione-atomica-native.mjs
./node_modules/.bin/vitest run src/test/logic/computoFabbisognoMaster.test.ts --maxWorkers=1
```

Risultati finali: **21/21 test SQL PGlite**, **9/9 test hook**, **5/5 controlli PostgreSQL17 con due connessioni reali**. ESLint dei quattro file TypeScript in ownership e `git diff --check`: nessun errore. Nel test concorrente una seconda sessione attende realmente un lock advisory non concesso osservato in `pg_locks`; dopo il commit risultano una testata e una misura. Un payload divergente con stessa UUID non modifica i figli.

La fixture riusa le definizioni delle tabelle, le funzioni/trigger contrattuali e i legami planimetria dal repository. Auth/RBAC sono boundary sintetici. Le RLS di testata/voci riproducono il perimetro azienda/profilo in una fixture ridotta; le policy misure provengono dalla migrazione. Non sono un collaudo dell’intera configurazione RLS live, del provider OCR o dello storage remoto. Il cluster PostgreSQL è effimero, con socket privato e sole fixture sintetiche; viene arrestato dal runner. Nessuna URL remota accettata dal driver.

I test SQL provano replay, attore/payload incompatibili, documento modificato, fault sull’inserimento misure, rollback integrale, CAS concorrente, contrattuale protetto, tenant/permessi, finitezza, metadata cap, campi arbitrari, legacy sicuro/ambiguo/incompleto, byte diversi con revisione esplicita, ACL, reapply no-op, override sconosciuto e rollback conservativo.

## Master: dataset congelato, prima e dopo

Il test indipendente `computoFabbisognoMaster.test.ts` non è stato adattato ai fix del motore. SHA256 congelato `e7b05be0637255afa0a91097130ca1a868b264bdc6b0922d93d86dc92c547969`. Baseline **15 PASS / 9 FAIL**; controllo finale dopo le modifiche core del coordinatore **24/24 PASS**.

Questi sono test delle API effettive del motore, non 24 E2E live. In particolare 15 verifica identità sorgente nel motore puro, 23 CAS del piano risorse, 24 il lettore con ambito aziendale; non provano da soli DB, RLS o persistenza. Le prove SQL/native sopra coprono separatamente quel salvataggio.

| Scenario | Baseline | Finale |
|---|---|---|
| 01 pratiche edilizie: servizio consultabile e nessun materiale | PASS | PASS |
| 02 sola manodopera: nessun prodotto acquistabile anche se cita il materiale | PASS | PASS |
| 03 demolizione pavimenti: la ricetta aziendale non prevale sull'esclusione esplicita | FAIL | PASS |
| 04 cemento esplicito: quantità e unità documentali restano tracciate | FAIL | PASS |
| 05 posa e materiale committente: non acquistare il pavimento per keyword della distinta | FAIL | PASS |
| 06 fornitura e posa: due materiali verificati, prezzo di lavorazione mai prezzo di articolo | PASS | PASS |
| 07 cartongesso con distinta verificata: quantità e provenienza complete | PASS | PASS |
| 08 cartongesso senza stratigrafia: la libreria propone ma non abilita acquisti certi | PASS | PASS |
| 09 noleggio ponteggio: nolo senza acquisto implicito del ponteggio | PASS | PASS |
| 10 trasporto e smaltimento macerie: nessun acquisto dai materiali di risulta | FAIL | PASS |
| 11 serramento completo: accessori inclusi non diventano maniglie aggiuntive | PASS | PASS |
| 12 righe compatibili: aggregazione al totale e riferimenti di entrambe le fonti | PASS | PASS |
| 13 lastre simili con spessori diversi: nessuna aggregazione né abbinamento tecnico scorretto | FAIL | PASS |
| 14 quantità OCR dubbia: verifica propagata e nessun acquisto automatico | PASS | PASS |
| 15 ricaricamento della stessa identità sorgente: nessuna quantità duplicata nel motore puro | FAIL | PASS |
| 16 revisione già ordinata: differenza esplicita e nessuna mutazione di ordini o scelta confermata | PASS | PASS |
| 17 voci alternative: nessun ordine automatico per entrambe senza scelta | FAIL | PASS |
| 18 quantità a corpo senza distinta: nessuna quantità fisica inventata | PASS | PASS |
| 19 riepilogo e dettaglio: una ricetta non trasforma il riepilogo in una seconda fornitura | FAIL | PASS |
| 20 riserva altra commessa: soltanto la quantità libera copre questo fabbisogno | PASS | PASS |
| 21 esempio verificato: 110mq→77confezioni1,44 e 400kg→16sacchi25, sfridi separati | FAIL | PASS |
| 22 catalogo senza corrispondenze: fabbisogno tecnico conservato, nessun articolo inventato | PASS | PASS |
| 23 interruzione e retry: CAS piano risorse preserva archivio e non duplica proposte | PASS | PASS |
| 24 file/piano di altra azienda: il lettore rifiuta l'ambito incompatibile | PASS | PASS |

API esercitate: `generaDistinta/classificaVoce`, `interpretaVoce`, `classificaServizio`, `collegaMateriali`, `convertiInConfezioni`, `rigaDaSalvare`, `prezzoRiga`, `pianoAcquisti`, `confrontaRevisione`, `salvaPianoRisorse/leggiPianoRisorse`.

## Rilascio e ripristino da preparare successivamente

1. Rivedere schema/ACL/trigger dell’ambiente destinazione e applicare la proposta SQL **prima** di abilitare il nuovo hook in quell’ambiente; nessuna operazione di rilascio è stata eseguita qui.
2. Il forward è idempotente solo con entrambi i corpi, attributi, proprietario corrente e ACL esatti. Stato parziale o override sconosciuto fermano il rilascio senza sovrascritture. La DDL non importa dati né riscrive computi.
3. Il rollback SQL rimuove soltanto le due funzioni nuove **prima dell’uso** e verifica gli stessi fingerprint. Se esiste già una ricevuta, rifiuta: conservare funzioni e documenti e disabilitare la nuova UI senza riattivare il salvataggio non atomico; pianificare una correzione in avanti.
4. Per ripristinare dati importati serve il flusso applicativo autorizzato del computo; nessun DELETE massivo, nessuna migrazione di bonifica automatica, nessun bypass dei contrattuali.

File principali: `src/hooks/useComputoCommessa.ts`, `src/lib/computo/computoDaVoci.ts`, `docs/sql-proposte/computo-importazione-atomica.sql` e `.rollback.sql`, `src/test/security/computoImportazioneAtomicaSql.test.ts`, `src/test/fixtures/computo-importazione-fixture.mjs`, `scripts/test-computo-importazione-atomica-native.mjs`.
