# Ristrutturazione completa · seconda verifica locale

Base 6df9c34f2. Il piano precedente rimane come fotografia della prima verifica. Tutte le cifre seguenti sono sintetiche, in euro al netto dell'IVA.

| Contratto | Quantità × prezzo | Budget | Offerta | Contratto dopo variante | SAL 1 | SAL 2 | Saldo finale da pagare |
|---|---|---:|---:|---:|---:|---:|---:|
| Demolizioni | 100 m² × 42 | 4.000 | 4.100 | 4.200 | 1.260 | 2.940 | 0 |
| Elettrico | 200 h × 41 | 8.300 | 8.250 | 8.200 | 2.460 | 5.740 | 0 |
| Idraulico | 1 corpo × 9.500 | 9.000 | 9.300 | 9.500 | 2.850 | 6.650 | 0 |
| Cartongesso | 100 m² × 31 | 3.200 | 3.100 | 3.100 | 930 | 2.170 | 0 |
| Finiture | 200 m² × 35 | 6.800 | 6.900 | 7.000 | 2.100 | 4.900 | 0 |
| Posa | 1.000 m² × 18 | 16.500 | 17.200 | 18.000 | 5.400 | 12.600 | 0 |
| **Totale** | | **47.800** | **48.850** | **50.000** | **15.000** | **35.000** | **0** |

Per ciascun contratto il test parte da una variante di 100 € già approvata. Il primo rilievo dichiara il 32% e ne riconosce il 30%. Il secondo copre il restante 70%. Il valore dello scarto è 1.000 € complessivi, con 360 € sulla posa. È un indicatore da esaminare, escluso dal costo approvato. Il contratto supera il budget di 2.200 € e l'offerta di 1.150 €. La posa da sola pesa per 1.500 € sullo scostamento dal budget.

In ciascun periodo vengono verificati il rifiuto della misura ancora da approvare, la contabilizzazione una sola volta, la contestazione, la verifica, la fattura ripetuta con lo stesso ID, il pagamento al 50%, una nota di credito di 25 € e il documento integrativo di 25 €. A saldo, approvato, fatturato e pagato coincidono per ciascun lotto. Si tratta di tre letture di 50.000 € complessivi. I test modificano gli stati in memoria e chiamano le funzioni applicative. Non attraversano l'intero gestionale con login e scritture reali.

## Problemi corretti e limiti

- In riconciliazioneContratto il confronto aggregato poteva compensare il debito di fatturazione di un SAL con l'eccesso di un altro. Ora i documenti collegati vengono raggruppati per SAL, gli anticipi recuperati sono limitati a quelli fatturati e i SAL non approvati sono segnalati. I documenti senza SAL restano a livello di contratto. Rilievi e ritenute duplicati per identificativo vengono contati una volta.
- In ConfrontoSubappalto compaiono scarto verificato e relativo valore. La tabella rimane scorrevole e i dati mancanti sono distinti da zero. Le differenze di misure ancora in attesa sono escluse dallo scarto.
- In CollegaFatturaCommesseDialog la modalità per importi conserva il numero di riga per un documento con una sola voce corrispondente all'imponibile. Il test di riapertura verifica tre quote da 333,33, 333,33 e 333,34 €. Resta da estendere il caso di una singola voce condivisa dentro una fattura con più voci e rettifiche mirate.
- In ripartizioneFattura e nella migrazione 20291224202000_quote_centesimi.sql vengono rifiutati i mezzi centesimi e le eccedenze anche di un solo centesimo. 99,99 su 100 resta un riparto parziale. Provati su PGlite la doppia applicazione della migrazione, il mantenimento dei permessi, la ripetizione del salvataggio e il collegamento di una nota. La migrazione si interrompe se incontra una versione sconosciuta del corpo SQL.
- Verificati in PGlite i sei riferimenti di budget e offerta, la revisione indipendente della posa e l'isolamento tra aziende con ruoli simulati. Nessun aggiornamento dello storico esistente. Nessun file rimosso.

## Verifiche da completare prima di un rilascio

Il controllo TypeScript globale è stato interrotto per pressione sulla memoria. La diagnostica mirata include i 26 sorgenti e test modificati rispetto a 5239f1d04 più il setup Vitest. Docker locale non disponibile. Serve un ambiente Supabase isolato con migrazioni integrali, autenticazione, ruoli e permessi effettivi per la prova dal browser alla contabilità. La regressione di prima nota, tesoreria e scadenziario è separata dai sei scenari. Restano da verificare insieme abbinamento bancario, storno, nuova riconciliazione e saldi per ogni contratto.

Restano aperti il recupero automatico di budget e offerta storici per voce, il congelamento delle mappe, gli ordini misti e il controllo incrociato di fasi, PDF ed Excel. Nessuna certificazione di prestazioni reali, Lighthouse o Safari. Il repository usa bun.lock, npm audit non ha trovato un lockfile npm.

Rientro locale tramite ripristino del ramo di prova. Prima di un futuro rilascio verificare in un clone isolato il ripristino delle definizioni SQL precedenti con i relativi permessi. Non eliminare le versioni registrate. Nessuna migrazione remota, pubblicazione o modifica dei pagamenti.

## Registro di collaudo

| Verifica | Esito |
|---|---|
| Prima selezione avviata durante le modifiche | 970 su 971. Errore al controllo degli importi frazionari. |
| Selezione finale sul codice aggiornato | 1.005 su 1.005 in 111 file, 171,80 secondi. Nessun conteggio cumulativo. |
| Build locale isolata | Superata, 12.360 moduli trasformati. Avvisi su import statici e dinamici. |
| ESLint | Zero errori e avvisi sui 26 file interessati. |
| TypeScript | 27 file verificati con zero diagnostiche, incluso src/test/setup.ts per gli assert DOM. Controllo globale incompleto. |
| Browser offline | Chromium e WebKit a 375, 390 e 1.440 px. Apertura documenti, valori, salvataggio simulato e chiusura. Nessun errore di pagina o console rilevato nei sei casi. |
| Database locale | PGlite, prova.mjs, quote.mjs e commercialFattureRicevuteRouting superati. |

Comando della selezione finale nella copia locale senza configurazione di produzione

```sh
node_modules/.bin/vitest run --maxWorkers=2 --testTimeout=90000 --hookTimeout=90000 commercialFattureRicevuteRouting collegaFatturaCommesse ristrutturazioneEconomica subappalt lavoriMisure riconciliazioneContratto previsioneAFinire previsioneFineLavori vociCantiere contoEconomicoCommessa stimeAFinire orderEconomicsSummary quadroPagamenti strutturaCommessa dossierEconomico quoteCostoCommessa confrontoCommessaSub dettaglioCostiVoce costiClicRiga affidabilitaConto numeriCommessa ripartizioneFattura salNetto impegniAcquisti scadenzario primaNota tesoreria
```

Firefox non verificato. Avvio scaduto anche con profilo temporaneo alternativo e problema di profilo con la seconda versione locale.
