# Stato di validazione del candidato

Il candidato viene verificato prima su un riferimento Git di collaudo; la CI esclude i deploy fuori da main. Nessun ambiente Supabase a pagamento o anteprima Cloudflare è necessario. La pubblicazione su main richiede la ricostruzione completa del database, oltre ai test di unità/UI e ai test PostgreSQL nativi.

## Prove locali già concluse

- Economia ODA: 416 confronti/controlli PostgreSQL nativo, inclusi arrotondamenti decimali, IVA miste, quote al centesimo, scritture concorrenti, versione obsoleta e blocco della redistribuzione sul materiale già ricevuto.
- Lettori costo ODA: 9 controlli nativi, inclusi costo netto, sconto 100%, prezzo pendente non confermato, precedenza della fattura, due applicazioni e rigetto del corpo SQL inatteso.
- Benchmark sintetico: ricalcolo dello sconto finale su 200 righe in 362 ms nel singolo campione locale. Non è una misura della produzione e non dimostra un miglioramento prima/dopo su carico reale.
- Parser e PDF: 40 test PASS, compresa produzione reale del PDF e richiesta senza importi; CSV multilinea, quadrature e sconto dichiarato ambiguo.
- Infrastruttura replay/diagnostica: 12 test Python PASS. Il replay integrale non è eseguibile su questo Mac privo di Docker; verrà eseguito dalla CI con PostgreSQL, Auth e Storage isolati e rete disattivata.

## Gate ancora necessari prima di dichiarare il rilascio

- Fixture full-history `received-invoice-financial-readers.sql`, `master-oda-contracts.sql` e `master-imported-payments-contracts.sql` con utenti, RLS e trigger reali. Nessun PASS anticipato: il lettore commerciale ristretto ha una incompatibilità preesistente con helper privati da risolvere se riprodotta dal contratto.
- Controlli completi TypeScript/build/lint e regressioni sull'esatto commit integrato con main.
- Verifica del rilascio, ledger delle migrazioni e browser in sola lettura dopo la pubblicazione.

## Dati e servizi esterni

Nessun test locale usa dati reali di azienda. Le interrogazioni storiche di produzione sono READ ONLY, aggregate e limitate a 3 secondi. Nessun documento viene trasmesso allo SDI, nessun pagamento viene effettuato e nessuna AI a pagamento viene invocata dai test. Gli effetti FIC restano separati: una ricevuta locale non certifica un esito esterno e non giustifica un nuovo invio alla cieca.

## Aggiornamento del candidato riallineato

- Browser reale del componente ODA e dell'originale PDF: 12 controlli PASS; hash del sorgente nel report esterno `browser-preview/report.json`. Verificati pixel del documento, paginazione, larghezza stretta, assenza di chiamate esterne, sconto e conflitto di versione. Il PDF è canvas locale, non un iframe dato per funzionante dal solo DOM.
- Ultima integrazione con main/scadenzario completo: 66 test in 5 file PASS.
- UI importatore, anteprima, scadenze e lettori autorizzati: 46 test in 4 file PASS.
- Scadenzario nativo: 13 prove, annulli: 6, lock con permesso di incasso: 13. Provati due collegamenti PostgreSQL reali. Lo schema sintetico di queste prove è dichiarato: il replay completo rimane obbligatorio per i trigger contabili nativi.
- Lettori prezzi ODA: ora 12 prove native, comprese ricostruzioni esatte della storia. Per 14/17/20 le differenze fra fonte online e storia sono commenti SQL o righe vuote: ammesse soltanto le pre/postimmagini esatte verificate, non normalizzazioni permissive.
- CI del checkpoint 7: controllo TypeScript PASS senza aumentare la baseline. L'ultimo candidato deve comunque superare il proprio controllo completo dopo gli ulteriori allineamenti.

La lista iniziale dei gate necessari resta vincolante. Il superamento di un checkpoint precedente non certifica un candidato successivo, una migrazione non raggiunta dal replay o un deploy non eseguito.

## Integrazione saldi e note di credito del 5 dicembre

- 146 test finanziari in 12 file PASS, comprese note di credito parziali, piano incompleto, pagamenti su rate successive e collisione fra netto e piano parziale.
- Proiezione operativa: 20 prove PostgreSQL native PASS; utente con solo Scadenzario e sola lettura, ruolo server reale, JWT falso, aziende estranee e revoche. Verificati 202 elementi in due chiamate, senza N+1, e piano limitato a 200 righe rispetto a 10.000 estranee.
- Dopo integrazione del main a73e47c90: 106 test in 6 file PASS, incluse schermate del saldo, forecast, traduzioni e apertura PDF da clic.
- I 23 test Python di diagnostica e wrapper PASS. Il replay completo resta aperto: la diagnostica controllata individua eventuali varianti reali delle policy senza stampare dati aziendali o corpi SQL. Nessun risultato locale sostituisce questo gate.

La prova aggiuntiva con testata visibile e nota di credito non presente nel fetch conferma che il previsionale usa il residuo canonico autorizzato (800 meno 300 = 500), senza duplicare la fattura né creare un incasso fittizio.

Controlli completi locali del candidato integrato: TypeScript 0 errori (soglia 0); lint 0 regressioni per file/regola, con 699 errori pregressi e 4.058 avvisi nella baseline del repository. Nessuna soglia è stata aumentata.

Dettaglio scadenze: 27 prove PostgreSQL native e 9 UI PASS. La prova della vista originaria filtrata su un solo ID fra 1.001 dimostrava il calcolo di tutte le righe; la RPC limitata richiede invece una chiamata DTO e una al core. La vista completa resta destinata alle letture che richiedono l’intera azienda. Sono verificati anche permessi, sola lettura, ruolo server reale, identità estranee, annullate canoniche e AbortSignal. Non è un benchmark di produzione.

## Raccordo Prima nota prospettico

- La riproduzione nativa in tre transazioni separate conferma il difetto precedente: incassi 1.000, Prima nota 300. Non è un effetto della cache del collaudo.
- Correzione24: 15 nuovi test in due file, 61 regressioni, 5 prove PostgreSQL native con tre connessioni PASS; ripetizione indipendente e revisione GO al replay. Verificati 1.000→800, retry, provenienza, vecchi pagamenti, conflitti, PN ambigue, owner distinti e assenza di deadlock aggiunti. Tipi mirati e lint PASS. Sono prove sintetiche; la catena completa resta subordinata al prossimo replay.
- CI completa del checkpoint11: 17 controlli ordinari PASS, incluso TypeScript e build; il solo database resta rosso per il difetto PN precedente alla24. Nessun deploy dal tag. La nuova migrazione deve superare il proprio replay e la CI integrata prima della pubblicazione.

Fonti opzionali: 6 nuove prove PostgreSQL native e 4 di migrazione PASS con i dispatcher commerciali reali, configurazione attiva/inattiva, utente SCAD-only e utente commesse con RLS. Verificata anche la priorità dei valori canonici su piano completo: 5 test del file dedicato PASS, nessuna duplicazione del fallback. Il replay integrale del candidato aggiornato rimane vincolante.

Guardia bancaria prima dei lock: 20 prove native con due connessioni PASS. La prova precedente mostrava attesa per utenti privi di accesso; ora azienda estranea, assenza del permesso d’incasso, sola lettura, privacy e identità nulla vengono respinti prima del lock. I writer autorizzati restano serializzati; i documenti nativi non ricevono un lock aggiuntivo dalla guardia riservata alle importate. Formule e callback invariati.

## Esito integrato prima del rilascio

- CI completa del checkpoint13, run47462343454: tutti i 18 controlli ordinari PASS; i due deploy sono esclusi per il tag.
- Replay finale della protezione bancaria anticipata, run47463786343: PASS della storia completa con Auth/Storage e di tutte le 10 fixture finanziarie reali. Nessun errore viene ignorato o convertito in verde parziale.
- Il precedente checkpoint comprende già il nuovo raccordo PN, le fonti autorizzate e main48703b021. L’ultimo cambiamento riguarda soltanto autorizzazione prima dei lock nella guardia16, verificata anche con20 prove native.
- Il commit di consegna deve superare nuovamente tutti i controlli richiesti da main prima del push. L’attestazione esterna di rilascio registra poi SHA, CI main, versioni e verifica online effettivi.
