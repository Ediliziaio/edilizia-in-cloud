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
