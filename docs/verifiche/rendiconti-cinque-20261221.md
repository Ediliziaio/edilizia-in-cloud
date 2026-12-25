# Rendiconti di periodo · verifica locale del 21 dicembre 2026

Ramo `codex/rendiconti-cinque-2112` a partire da `9e2d9070bd`. Risultati raccolti prima del rilascio.

## Percorso di lavoro

1. Aprire **Commesse → Rapportini → Rendiconti → Da fatturare**. Il cruscotto copre tutte le commesse visibili. I contatori comprendono righe senza prezzo, rapportini in bozza o rifiutati, giornalieri da verificare, giornate senza committente e gruppi da rendicontare. Le categorie possono sovrapporsi.
2. Verificare che il profilo possa leggere e modificare le commesse, vedere gli importi e leggere i clienti. Un profilo in sola lettura rimane escluso dal salvataggio. Nessun permesso viene assegnato automaticamente.
3. Scegliere **Prepara** sulla commessa, oppure **Per contratto** sul cliente. La seconda opzione raggruppa le commesse con lo stesso contratto e tiene separate quelle prive di contratto. Una ricerca parziale richiede conferma prima di includere anche le altre commesse.
4. Usare **Verifica anteprima** e controllare periodo, importi e gruppi. Le restrizioni commerciali che richiedono controlli per singola risorsa impediscono la preparazione mista e indicano di procedere per commessa.
5. Con **Crea e salva bozza** oppure **Crea e salva le bozze** si apre la selezione dei documenti appena restituiti dal database. Il salvataggio di più bozze avviene in una sola transazione. Una variazione delle righe, un prezzo mancante o un errore su un gruppo interrompe il salvataggio. Il comando non invia il documento, non registra approvazioni e non crea fatture.

## Verifiche

- 122 test mirati superati in 10 file. React e TanStack Query usano risposte simulate. PGlite esegue le migrazioni su tabelle sintetiche e simula i controlli esterni. Il test copre anche il ripristino dell’intera transazione dopo un errore nel secondo gruppo e il calcolo della ritenuta per contratto.
- Suite generale Vitest su 5.570 file e 66.309 test. Al primo giro 65.850 superati, 377 falliti, 82 saltati e 12 errori non gestiti.
- Ripetuti gli 85 file con errori. Al secondo giro 353 test falliti su 77 file. Su una copia pulita del commit iniziale gli stessi 350 test risultano falliti in 76 file. I 3 casi restanti riguardavano l’editor POS, che ha superato tutti i 49 test in esecuzione isolata.
- I 12 errori non gestiti si riproducono anche sul commit iniziale in `pipelineVerita.test.tsx` e `generalePiano.test.tsx`. Undici riguardano un valore nullo in `useFeatureFlags` e uno l’assenza di QueryClient.
- Suite separata Company OpenWA. Al primo giro 252 test superati e 4 timeout su 256. Ripetuti i due file con tempi di inizializzazione più lunghi, 36 su 36 superati.
- Build locale `npm run build:fast` con Rolldown, URL Supabase di loopback e chiave fittizia. Esito positivo. La build è destinata ai test locali.
- TypeScript in modalità a memoria ridotta ha verificato 18.560 file con zero errori.
- Nessun errore ESLint sui file controllati. Restano 11 avvisi su tipi `any` nelle componenti esistenti.

## Collaudo integrato dopo il merge con 6abfb8dad1

Ripetuti i 122 test mirati con esito positivo. Su un database locale senza rete con 7.228 migrazioni applicate, GoTrue e PostgREST, il test React in jsdom ha usato una sessione company_staff sintetica. Il contesto utente e i permessi dell'interfaccia erano simulati. Il database ha applicato le policy effettive. Nessun salvataggio con account reali.

Dal riepilogo Da fatturare, ricerca della commessa di prova, verifica del mese e della singola commessa, salvataggio, apertura automatica e riapertura dallo storico dopo aver svuotato la cache. La rilettura SQL ha confermato una bozza da 1.736 € per sei righe del 14 e 15 dicembre 2026. Respinto il secondo tentativo. Su altri due lavori il salvataggio per contratto ha prodotto due bozze con netti di 95 e 100 €. Con modifica revocata nei permessi dettagliati il tentativo di salvataggio per contratto è stato respinto e il conteggio documenti è rimasto invariato. In sola lettura l'anteprima non ha restituito righe componibili.

Applicare `supabase/migrations/20291225120000_bozze_per_contratto.sql` prima del frontend. Il frontend precedente rimane compatibile. Le funzioni non riscrivono i documenti storici durante l'installazione.

## File con errori riprodotti sul commit iniziale

I conteggi sono riferiti ai test falliti sia al secondo giro sia nella copia iniziale. Un errore di caricamento può impedire il conteggio dei singoli test.

| File | Test falliti in comune |
|---|---:|
| `src/test/logic/accessiMultiAziendaAttivi.test.ts` | 1 |
| `src/test/logic/analyticsPublicCoverage.test.ts` | 1 |
| `src/test/logic/campiSistemaRisoluzione.test.ts` | 1 |
| `src/test/logic/campoLingua.test.ts` | 1 |
| `src/test/logic/colonneCompaniesEsistono.test.ts` | 1 |
| `src/test/logic/commercialIndependentDeletionConcurrencyReview.test.ts` | 1 |
| `src/test/logic/computoImportatoNessunDoppione.test.tsx` | 5 |
| `src/test/logic/comunicazioniSchedaChiamate.test.ts` | 3 |
| `src/test/logic/crmAggiornamentoCache.test.tsx` | 1 |
| `src/test/logic/documentiDaConfermareCollegamenti.test.ts` | 1 |
| `src/test/logic/documentiRobustezza.test.ts` | 1 |
| `src/test/logic/documentoCongelato.test.ts` | 2 |
| `src/test/logic/faseVendutoSoloConImporti.test.ts` | 1 |
| `src/test/logic/firmaCongiuntaBackupRetry.test.ts` | 1 |
| `src/test/logic/flussiUfficioAudit.test.ts` | 1 |
| `src/test/logic/fotoDelPreventivoLeggere.test.ts` | 2 |
| `src/test/logic/impostazioniAffidabili.test.ts` | 1 |
| `src/test/logic/impronteModelli.test.ts` | 2 |
| `src/test/logic/ivaPredefinitaUnica.test.ts` | 1 |
| `src/test/logic/logoAziendaDiRiserva.test.ts` | 1 |
| `src/test/logic/margineCostiIncompleti.test.tsx` | 2 |
| `src/test/logic/migrazioniNomiFunzioniInterne.test.ts` | 1 |
| `src/test/logic/pavLocalPdf.test.ts` | 1 |
| `src/test/logic/payrollBenefitsDatabase.test.ts` | 6 |
| `src/test/logic/payrollSafetyDatabase.test.ts` | 4 |
| `src/test/logic/pdfEdileCaratteri.test.tsx` | 1 |
| `src/test/logic/pdfRifinitureTuttiITipi.test.tsx` | 3 |
| `src/test/logic/postgrestEmbeds.test.ts` | 1 |
| `src/test/logic/preventiviModuliFirmaEPiano.test.ts` | 8 |
| `src/test/logic/queryLenteDatabase.test.ts` | 1 |
| `src/test/logic/quotePickerAssets.test.ts` | 37 |
| `src/test/logic/rateEventi.test.ts` | 1 |
| `src/test/logic/regoleCalcolateUnaVoltaPerQuery.test.ts` | 4 |
| `src/test/logic/renderBundleShimGlobal.test.ts` | 1 |
| `src/test/logic/rimandiImpostazioniNomiDiOggi.test.ts` | 5 |
| `src/test/logic/salDocument.test.ts` | 4 |
| `src/test/logic/salSoloConPermesso.test.ts` | 1 |
| `src/test/logic/tavolePreventivi.test.ts` | 1 |
| `src/test/logic/technicalBridge.test.ts` | 2 |
| `src/test/logic/temaColoriDocumenti.test.ts` | 2 |
| `src/test/logic/testatePagine.test.ts` | 4 |
| `src/test/logic/titoliImpostazioni.test.ts` | 2 |
| `src/test/logic/uniformSelectInventory.test.ts` | 1 |
| `src/test/logic/visteOfferta.test.ts` | 1 |
| `src/test/logic/whatsappQuoteModels.test.ts` | 36 |
| `src/test/security/permessiNovitaProtette.test.ts` | 1 |
| `src/test/security/queryFiltrateAzienda.test.ts` | 1 |
| `src/test/ui/adminLocalAudit.test.tsx` | 1 |
| `src/test/ui/bathroomConfigForm.test.tsx` | 1 |
| `src/test/ui/bgnLocalEditor.test.tsx` | 5 |
| `src/test/ui/calendarioPreferenzeOneste.test.tsx` | 3 |
| `src/test/ui/clmLocalEditor.test.tsx` | 3 |
| `src/test/ui/dettagliVerificaPagamento.test.tsx` | 1 |
| `src/test/ui/dipendentiPagina.test.tsx` | 2 |
| `src/test/ui/documentiDaConfermareLista.test.tsx` | 2 |
| `src/test/ui/economiaEdili.test.tsx` | 90 |
| `src/test/ui/edili/chipIncentiviScrivonoIlTetto.test.tsx` | 39 |
| `src/test/ui/eltLocalEditor.test.tsx` | 1 |
| `src/test/ui/esportaClientiPermesso.test.tsx` | 2 |
| `src/test/ui/generalePiano.test.tsx` | 2 |
| `src/test/ui/miniatureFacciataTetto.test.tsx` | 1 |
| `src/test/ui/modelliContrattiPanel.test.tsx` | 1 |
| `src/test/ui/offerta2MesiGratis.test.tsx` | 2 |
| `src/test/ui/opzioniProdotto.test.tsx` | 1 |
| `src/test/ui/orderDemoUsability.test.tsx` | Errore di caricamento |
| `src/test/ui/orderSalSeparation.test.tsx` | 2 |
| `src/test/ui/ordineCapitoli.test.tsx` | 1 |
| `src/test/ui/pagineFvBlocchi.test.tsx` | 1 |
| `src/test/ui/pagineSerramentiBlocchi.test.tsx` | 1 |
| `src/test/ui/pipelineVerita.test.tsx` | 12 |
| `src/test/ui/prodottiSds.test.tsx` | 2 |
| `src/test/ui/profiloAziendaleSezioni.test.tsx` | 5 |
| `src/test/ui/rstLocalEditor.test.tsx` | 4 |
| `src/test/ui/serramentiInvioImporti.test.tsx` | 1 |
| `src/test/ui/settingsFornitoriPulita.test.tsx` | 1 |
| `src/test/ui/sezioniPagine.test.tsx` | 2 |
