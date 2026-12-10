# Audit locale fatture e pagamenti — 4 dicembre 2026

Nessuna interrogazione o modifica di dati aziendali. Percorsi relativi alla radice del worktree. I rilievi sul database sono ipotesi verificabili con SELECT, non conteggi osservati online.

## Mappa delle fonti

| Flusso | Fonte e comando | Lettori e collegamenti |
|---|---|---|
| Fattura emessa nativa | `documenti_fiscali`; `registra_incasso_singolo_idempotente`, `registra_incasso_atomico`, `storna_incasso_atomico`; quote/eventi in `20290803092000_fattura_incassi_quote_ledger.sql` | `useDocumentiFiscali.ts`, `DocumentoDetail.tsx`, `DocumentiFiscaliList.tsx`; `incassi.ts` centralizza residuo e credito cliente; scadenze/PN generate dai comandi/trigger esistenti |
| Emessa importata | `invoices`, `invoice_payments`, note su `credited_invoice_id`; trigger aggiornano paid_amount | `documenti_fiscali_elenco_con_importate` e viste operative emesse; `DettaglioFatturaImportata.tsx` usa la stessa vista; `EmessaImportataDettaglio.tsx` conserva anche un lettore raw storico |
| Ricevuta | `fatture_ricevute`, costi/rate e prove di pagamento; `private.fatture_ricevute_calcola_saldi`, RPC pubblica `fatture_ricevute_saldi` | `useSaldiRicevute.ts`, elenco ricevute, dettaglio e `useExpensePaymentDetail`; `20290628120000_ricevute_segnata_non_registrata.sql` corregge la sola proiezione pubblica per rate segnate pagate senza registrazione |
| Scadenzario / PN / banca / commesse | Proiezioni e registrazioni già esistenti; nessuna tabella contabile aggiunta dal candidato | `financialRefresh.ts` centralizza invalidazioni e segnale tra schede; `invalidaStatisticheFatturazione.ts` aggiunge i tre report della fatturazione |

## Correzione realizzata in questo candidato

Il percorso importate `GestionaleEsterno.registraIncassoImportata` effettuava INSERT diretto: un retry dopo risposta persa poteva essere un nuovo incasso. Ora usa una richiesta persistita per attore/azienda/fattura e una ricevuta privata. INSERT resta INVOKER sotto le policy esistenti. Recupero e sigillo serializzano un invio precedente prima di accettare importi diversi; un pagamento annullato non libera la vecchia chiave. Fattura, pagamento, trigger PN e ricevuta sono un'unica transazione.

Le invalidazioni importate ora richiamano anche `refreshFinancialQueries`, quindi prima nota/scadenzario/banca/commesse ricevono lo stesso segnale del resto del sistema. Il flag `ACCONTI_SU_FATTURE_IN_CLOUD` resta falso; un replay locale non ripete l'effetto esterno con esito incerto.

## Lacune concrete ancora da valutare

1. **Stato importata e residuo:** la definizione della vista in `20281030290000_fatture_hub_importate.sql` assegna `pagata` prioritariamente a `invoices.status='paid'`, anche quando paid_amount è inferiore al dovuto. `importataPagabile` esclude `pagata` prima di valutare il residuo. `fatture_importate_senza_incasso` già censisce gli storici privi di prova: preservare questo significato, mostrare una verifica e non trasformare automaticamente uno storico corretto in un nuovo debito. Prima di cambiare stato serve confrontare proiezione e provenienza delle prove.
2. **Ricevute senza prova:** la migrazione `20290628120000` dichiara esplicitamente che corregge la RPC pubblica lasciando invariato il calcolatore privato usato da banca/distinte. Il dettaglio, senza accesso ai costi, può ricadere su pagata_il/conteggi rate raw. Verificare che elenco, dettaglio e candidati banca descrivano ugualmente l'anomalia, senza creare registrazioni fittizie.
3. **Report non uniformi:** `financialRefresh.ts` non contiene `dashboard-billing-kpi`, `top-clienti-fatturato`, `documenti-report-all`; i flussi che richiamano soltanto il refresh finanziario non invalidano questi tre report. Importate e incassi nativi già richiamano anche `invalidaStatisticheFatturazione`; gli altri salvataggi vanno censiti prima di estendere il refresh globale.
4. **Tempo/progresso:** il nativo calcola progresso sul dovuto al netto degli storni; l'importata riceve già dalla vista il dovuto al netto delle note. Non sottrarre nuovamente lo storno nel componente importato. La data ultima registrazione va derivata dalle prove; payment_date e pagato_at legacy possono avere significati diversi e non costituiscono da soli prova di pagamento.
5. **Servizio esterno:** la ricevuta locale rende idempotente il pagamento locale, non dimostra l'esito FIC. Il replay segnala mancato allineamento e non rilancia al buio un pagamento esterno. Un futuro job di riconciliazione deve leggere l'esito provider prima di nuovi effetti.

## Test effettivi

- 16 casi PGlite sul SQL esatto: retry, sigillo, annullo, importi, NC, autorizzazioni, isolamento tenant, rollback finale con PN sintetica, ACL registro.
- 6 casi client: risposta persa/reload, dati diversi, recupero ambiguo, scope attore/tenant, conferma vecchia, risposta invalida.
- 5 prove PostgreSQL nativo, due connessioni reali: stessa richiesta concorrente, due importi concorrenti eccedenti, recupero prima di invio tardivo, tombstone annullato, rollback finale. Fixture contabile sintetica dichiarata, non replay integrale del database.
- 2 prove UI (risposta persa/retry effettivo e blocco chiusura durante invio) e 32 regressioni hub: PASS. Totale 56 test/4 file PASS; log `/tmp/test-incassi-importati.log`.
- Nessun benchmark online e nessuna attestazione di rilascio da questo sottoagente.

## Integrazione successiva: saldo ricevute unificato

Il candidato ora usa `useSaldiRicevute` anche in `RiepilogoFatturaRicevuta`: stessa query cache per anno e stessa RPC minimale autorizzata alla lista, senza movimenti, IBAN o dati costi aggiuntivi. `saldoDocumento.ts` centralizza lo stato finanziario usato da elenco e dettaglio: una data legacy non prevale più su residuo reale e `segnata_non_registrata` non diventa conferma di pagamento. Se la RPC non risponde il saldo rimane da verificare. La data del saldo si mostra solo quando la proiezione canonica conferma pagata; non viene presentata come ultima data di un acconto una data che non lo dimostra.

La progressione native/importate usa ora il medesimo helper puro, con nota sottratta prima solo per il nativo e con eccedenza distinta nel dettaglio importato. Stato SDI e stato temporale non sono ingressi di questo calcolo. Nuovi test unitari confrontano le basi nette e i casi eccesso/zero/dato mancante. Test UI ricevute senza costi verificano che il DTO pubblico del saldo sia utilizzato senza chiamare il dettaglio costi.

37 test/4 file ricevute, dettaglio importata e proiezioni PASS. Lint di questi file: zero errori, 12 warning preesistenti. Resta separata la verifica dei consumatori server del calcolatore privato: nessuna routine bancaria viene modificata senza prova.

## Fonte server ricevute: correzione candidata 20290811130000

Metadata di sei funzioni letti dal coordinatore e salvati senza righe aziendali. Il candidato protegge MD5, owner, ACL, SECURITY DEFINER e search_path delle sei dipendenze; cambia soltanto il calcolatore privato e i due wrapper commerciali raw/invoker. Dispatcher e primitive commerciali restano identici.

La fixture con i corpi reali ha dimostrato ulteriori casi: (1) una rata/spunta senza prova era denaro nel privato ma non nel pubblico; (2) con PN 200 e nota credito 200 su fattura 1000, una seconda sottrazione dello scoperto cancellava il pagamento reale; (3) il filtro p_fattura finiva anche nel conteggio delle intestazioni del costo, attribuendo per-documento un PN condiviso che la lettura massiva manteneva indeterminato; (4) una scadenza soltanto marcata pagata innalzava versato ad amount pur con paid_amount zero.

Il candidato usa quote banca e registro quantitativo scadenze/PN/anticipi, conserva le eccedenze, rimuove l'innalzamento da stati/spunte, conta le intestazioni del costo su tutta la stessa azienda e non sottrae nuovamente nel wrapper pubblico. `paid_amount` delle scadenze è conservato come fonte quantitativa preesistente: la sola etichetta pagata non lo incrementa più. Nessun pagamento o dato aziendale viene scritto dalla migrazione.

Hash finali: privato `82e88aca7ae1ba43d890ebb13f4850a0`; raw/rls `a06b047705b42e071a045f5d8e501805`. 11 test sulla patch PASS: incluso ogni hash alterato, ACL, doppia applicazione, NC/parziale/PN/banca/annullo/condivisi/eccedenza/scadenza priva di importo versato.

**Blocco da chiudere prima di attestare copertura completa:** il dispatcher commerciale invoker già chiamava un calcolatore owner-only. Nella fixture con attributi reali il lettore normale authenticated funziona; il ramo ristretto conserva il diniego preesistente. Non sono stati aggiunti grant o bypass. `scripts/fixtures/received-invoice-financial-readers.sql` è pronta per il replay integrale: usa vere identità/permessi e attivazione pipeline, normale e commerciale senza Costi, pretende successo reale e termina con rollback. Non è stata eseguita localmente contro la storia integrale; il coordinatore la eseguirà in CI. Il difetto non viene dichiarato risolto da un test con helper finto.

## Invalidazioni e storici importati

I tre report `dashboard-billing-kpi`, `top-clienti-fatturato`, `documenti-report-all` sono ora inclusi nel refresh condiviso. Test del vero writer `useUpdateDocumento` con SQL e QueryClient: commit riuscito invalida tutti i tre e mantiene le query estranee.

Una importata con stato fonte pagata e residuo netto positivo mostra `Da verificare` in elenco e dettaglio. La fonte resta pagata, gli importi non cambiano e il documento non viene trasformato in una nuova insoluta o reso incassabile automaticamente. Il DTO comune non contiene da solo tutte le prove dello storico: `useEmesseSenzaIncasso` offre un controllo esistente per le XML con paid_amount positivo, ma non copre il caso paid_amount zero. Il badge segnala quindi una discordanza, non certifica un nuovo debito.
