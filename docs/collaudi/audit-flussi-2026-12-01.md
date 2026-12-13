# Collaudo dei flussi aziendali — 1 dicembre 2026

Versione iniziale: `32bc99fbd3e37a18cb79ae6e3fc78f59860e3a61`. Le correzioni di questo collaudo sono nel worktree locale; non sono state pubblicate. Database e servizi di prova sono locali; le comunicazioni, il provider bancario e l'invio fiscale reali non sono stati attivati.

## Architettura e percorsi esaminati

L’interfaccia React/Vite usa pagine e componenti in `src/`, dati e permessi Supabase/PostgreSQL in `supabase/migrations/`, funzioni server in `supabase/functions/` e applicazione mobile basata su Capacitor. Le prove isolate non riproducono integralmente autenticazione e provider esterni.

- Preventivo, fatture e commessa: `src/pages/azienda/fatturazione/editor/EditorOrdineSection.tsx`, `src/pages/azienda/OrderDetail.tsx`, `src/lib/fatturazione/incassoQuotaCommessa.ts`. Il collegamento multi-commessa resta critico.
- Acquisti e magazzino: `src/pages/azienda/PurchaseOrderDetail.tsx`, `src/components/orders/OdaAccountingCard.tsx`, `src/pages/azienda/fatturazione/FattureRicevutePage.tsx`, `src/components/fatturazione/RiepilogoDdtFattura.tsx`, migrazioni ricezioni e valorizzazioni. Provato un percorso XML/DDT/ODA in demo, con backend locale.
- Banca e scadenze: `src/components/tesoreria/BankReconciliationWorkspace.tsx`, `src/lib/finance/reconciliationAnalysis.ts`, `src/pages/azienda/billing/Scadenzario.tsx`. Presenti test isolati; connessione bancaria reale non verificata.
- Rapportini e mobile: test in `src/test/logic/campoRapportiniAtomici.test.ts`, `src/test/ui/personaleOreMobile.test.tsx`, `src/test/security/campoRapportinoRicevutaOffline.test.ts`. La copertura automatica non equivale a prova su dispositivo e rete instabile.

## Matrice degli scenari

| Scenario | Stato | Evidenza e limiti |
|---|---|---|
| Cliente → preventivo → commessa | Parziale | Test automatici del ciclo attivo; non eseguito l'intero percorso nell'app con un cliente nuovo. |
| Commessa → ordine → DDT → fattura | Parziale | Nell'app locale importato XML sintetico, collegato a due DDT e contabilizzato; ODA con costo 100 € e fatturato 122 €. Non verificata in questa prova la creazione della commessa dall'inizio. |
| Ordine → fattura senza DDT | Parziale | Test di regressione acquisti e simulazioni isolate; non rieseguito interamente in interfaccia. |
| DDT → fattura senza ordine | Parziale | Copertura automatica acquisti; non dimostrato l'intero percorso nell'app. |
| Una fattura → due commesse | Fallito / correzione parziale | Rilevata attribuzione intera a più commesse quando le quote non sono definite. Le protezioni introdotte non coprono ancora tutti gli ingressi server e tutti i riepiloghi; vedere problemi aperti. |
| Magazzino → cantiere | Parziale | Test di regressione magazzino; non eseguito in questo collaudo un percorso completo in app. |
| SAL → fattura → incasso | Parziale | Test automatici del ciclo attivo; non eseguito integralmente in app. |
| Fattura → più pagamenti | Parziale | Test di scadenzario e riconciliazione su fixture isolate; provider bancario non provato. |
| Un bonifico → più fatture | Parziale | Test di riconciliazione su fixture isolate, non collegamento a banca reale. |
| Nota di credito parziale | Parziale | Test sulle quote ODA e rettifiche del magazzino; non verificato il ciclo contabile completo nell'app. |
| Riconciliazione errata → annullamento | Parziale | Test automatici di banca e scadenziario; non ripetuto l'intero flusso con provider. |
| Rapportino mobile → costo commessa | Parziale | Test automatici su ore, approvazioni, coda mobile e rapportini; non eseguito su dispositivo mobile reale fino al costo in commessa. |
| Due aziende → dati simili | Parziale | Test autorizzativi e PGlite isolati; non dimostrano l'insieme di tutte le policy e ruoli dell'applicazione. |
| Modifica di un dato collegato | Parziale | Test su rettifiche e collegamento DDT tardivo; non tutte le entità. |
| Doppio clic o richiesta ripetuta | Parziale | XML duplicato riconosciuto nell'app; prove concorrenti isolate per ricezioni e valorizzazioni. Non copre ogni operazione. |

## Problemi individuati

1. **Alta — ripartizione fattura fra più commesse senza quote.** I collegamenti documentali possono avere quote nulle; alcune viste attribuiscono l'intero importo a ciascuna commessa. Un vincolo generico bloccherebbe anche riferimenti fiscali PA legittimi: la migrazione sperimentale è stata ritirata. La correzione locale è una mitigazione e non garantisce ancora tutti gli ingressi concorrenti né tutti i riepiloghi.
2. **Alta — importi bancari ambigui.** `1.234` veniva interpretato come 1,23 €. Il parser locale rifiuta i formati ambigui e chiede un importo esplicito; test di logica e UI verificano che la conferma resti bloccata.
3. **Alta — quota ODA con IVA mista.** Il lordo veniva stimato proporzionalmente sul documento intero, con il rischio di attribuire IVA errata. La correzione locale indica «Da verificare» quando l'aliquota della quota non è determinabile e gestisce quote e rate senza presentare un totale inventato.

## Prove effettuate

- 133 test automatici relativi a rapportini, ore e correzioni; 168 test di ricerca documentale e collegamenti; 50 test aggiuntivi su documenti e percorsi mobile, 116 test su fatture emesse importate. Sono test automatici, non un collaudo completo nell'interfaccia.
- Revisione del ciclo attivo: 12 suite e 113 test iniziali. Revisione bancaria e autorizzazioni: 33 file e 706 test iniziali su fixture isolate; regressioni mirate successive 96 test, più test UI.
- Ciclo passivo: 22 test ODA mirati; 97 test acquisti/magazzino passati e 2 saltati. Due simulazioni PostgreSQL locali: XML con due DDT e retry concorrenti; DDT successivo alla fattura con controlli antiduplicato.
- App, laboratorio sintetico su `127.0.0.1`: XML 100 € imponibile + 22 € IVA importato, due DDT collegati, fattura contabilizzata; 4 m in due movimenti e una fattura nel database. Secondo caricamento dello stesso file segnalato come già presente. L'Oda è stata visualizzata a 390 e 1440 px, senza overflow orizzontale o eccezioni JavaScript rilevate nella prova.
- `npm run typecheck:ci`: 0 errori. `npm run lint:ci`: 0 regressioni rispetto alla baseline, che contiene 731 errori pregressi e 3.492 avvisi; non equivale a lint senza errori. `npm run security:warehouse`: superato.
- Build Vite completata; il comando completo si è fermato al prerender per restrizione della porta locale. Prerender ripetuto separatamente su porta libera: 248/248 rotte, verifica 249 pagine con 0 errori e 2 avvisi; generazione routes riuscita. Presenti anche avvisi Vite su chunk grandi e import dinamici.
- `bun audit --production --audit-level=high --json`: nessun avviso restituito al momento della verifica. `npm audit` non è applicabile senza package-lock; il progetto usa `bun.lock`.

## Prestazioni

Apertura ODA fino a riquadro contabile in Chromium locale, una singola misurazione per viewport: 1.985 ms a 390 px e 1.002 ms a 1440 px. La differenza include cache e avvio, non è un confronto controllato fra dispositivi. Nessun tempo precedente comparabile è disponibile; non si attribuiscono miglioramenti a queste misure.

## Revisione indipendente

La revisione indipendente ha ripetuto 54 test mirati sulle modifiche ODA, banca e editor commessa, controllato il diff e confermato il rischio multi-commessa ancora aperto. Le traduzioni nuove sono coperte da 37 test di lingua e ODA; il controllo dei segnaposto include 10 lingue e varianti.

## Limiti e prossime attività

- Non è possibile dichiarare superato l'intero gestionale sulla base delle prove eseguite. Mancano esecuzioni end-to-end complete degli scenari sopra marcati parziali, su desktop e dispositivo mobile, con i ruoli pertinenti.
- Provider bancari, SDI e comunicazioni reali non sono stati invocati. La demo usa servizi e identità sintetici; non dimostra l'integrazione esterna reale.
- Priorità immediata: definire un modello esplicito che distingua riferimenti fiscali e ripartizioni economiche, quindi proteggere scritture concorrenti e tutti i riepiloghi; riprovare fatture multi-commessa e PA esistenti.
- Dopo ogni correzione: ripetere i test mirati, i controlli integrati e la revisione indipendente sul diff finale. Nessuna migrazione o pubblicazione in produzione fa parte di questo collaudo.
