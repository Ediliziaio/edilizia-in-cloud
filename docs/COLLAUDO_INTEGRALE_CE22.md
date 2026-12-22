# Ristrutturazione · collaudo locale CE22

20 dicembre 2026 · codice applicativo 9c37e2967 · ramo codex/ce-subappalti-2012

## Esito e perimetro

Superati i sei cicli passivi su PostgreSQL e i sei confronti con persistenza nel componente React. Le operazioni di cantiere, fatturazione e banca passano da SQL e funzioni applicative. Chromium esercita la scheda di confronto. La navigazione completa del gestionale e il ciclo attivo cliente restano fuori dalla prova integrata. Nessuna autorizzazione al rilascio deriva da questo esito.

Solo dati sintetici, IVA e ritenute a zero. Ogni contratto ha una variante di +100 € e due SAL. Il primo rilievo dichiara il 32% e ne vengono riconosciuti 30 punti. Il secondo dichiara e ottiene il 70%. La colonna scarto indica il valore dichiarato in eccesso ed escluso dal saldo. Importi in euro.

| Lotto | Budget | Offerta | Iniziale | Finale | SAL 1 | SAL 2 | Scarto | Pagato | Residuo |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Demolizioni | 4.000 | 4.100 | 4.100 | 4.200 | 1.260 | 2.940 | 84 | 4.200 | 0 |
| Elettrico | 8.300 | 8.250 | 8.100 | 8.200 | 2.460 | 5.740 | 164 | 8.200 | 0 |
| Idraulico | 9.000 | 9.300 | 9.400 | 9.500 | 2.850 | 6.650 | 190 | 9.500 | 0 |
| Cartongesso | 3.200 | 3.100 | 3.000 | 3.100 | 930 | 2.170 | 62 | 3.100 | 0 |
| Finiture | 6.800 | 6.900 | 6.900 | 7.000 | 2.100 | 4.900 | 140 | 7.000 | 0 |
| Posa | 16.500 | 17.200 | 17.900 | 18.000 | 5.400 | 12.600 | 360 | 18.000 | 0 |
| **Totale** | **47.800** | **48.850** | **49.400** | **50.000** | **15.000** | **35.000** | **1.000** | **50.000** | **0** |

Il costo supera il budget di 2.200 € e le offerte di 1.150 €. La posa pesa per 1.500 € sullo sforamento del budget. Sul valore contrattuale di 85.000 €, il dossier restituisce un margine diretto di 35.000 € (41,18%) limitatamente ai costi simulati. Incassi zero, cassa −50.000 €. Il valore del contratto non dimostra l'avvenuta maturazione o fatturazione al cliente.

## Controlli ripetibili

- Docker 29.5.2 su Colima ce22 isolato senza mount, 2 CPU e 3 GiB. Superato il problema del socket e dei gruppi della VM con riavvio del solo profilo. Replay di 7.196 migrazioni applicative, 74 prerequisiti storage, zero patch rinviate, 81 cron controllati senza esecuzione. Per clonare postgres sono stati esclusi dal preload pg_cron e pg_net soltanto nel contenitore di prova dopo il replay.
- ciclo.sql esegue le operazioni con ruolo authenticated, due aziende e amministratori distinti. Verifica le varianti, la ripetizione della richiesta SAL, le contestazioni con riemissione e i collegamenti e storni di note TD04 da 25 € in sotto-transazioni annullate. Verifica 12 fatture, 24 pagamenti in due tranche per SAL, richieste ripetute con lo stesso identificativo, saldo fattura, scadenziario, prima nota, scollegamento bancario ripetuto e riabbinamento. Un solo abbinamento attivo per coppia e 24 uscite totali per 50.000 €. Negate letture su sei tabelle e inserimento di una versione dall'altra azienda.
- api.mjs usa GoTrue e PostgREST su un clone temporaneo. Il primo test con client semplificato dava 403 sulle fasi. Il client dell'applicazione indirizza le letture alle viste protette. Nessuna modifica ai privilegi. Chromium verifica contratto, valore scarto, riconosciuto, documenti e salvataggio versione 2 per ogni lotto. Un secondo inserimento della stessa versione riceve HTTP 409. È una ripetizione sequenziale. Il dossier economico finale conferma 50.000 € sotto subappalti, materiali e manodopera a zero. Verificati zero aziende CE22 e zero cloni residui nel database di partenza.
- Firefox Linux tramite Playwright 1.60 offline, WebKit e Chromium locali. Nove prove a 375, 390 e 1.440 px su scheda con dati simulati, importi, larghezza, documenti, salvataggio e chiusura. Resta il problema di avvio di Firefox nativo sul Mac.
- TypeScript su tsconfig.app.json con la stessa firma dei sorgenti e 7.177 + 3.770 + 7.540 = 18.487 file, zero diagnostiche. Usati i primi due quarti e la seconda metà. Il primo tentativo sulla metà iniziale esauriva la memoria. Lo script ora permette da 1 a 32 parti e verifica firma e copertura. Test Node del partizionamento superato. Nessuna modifica alla baseline.
- Vitest 1.010 test superati su 1.010 in 112 file in 86,17 secondi. Selezione del documento COLLAUDO_RISTRUTTURAZIONE_2012.md con protectedPhaseRequests in aggiunta. ESLint sugli script JavaScript e git diff --check superati. Build locale del codice applicativo già superata nella verifica precedente con avvisi su import misti.

## Criticità da mantenere visibili

1. Priorità alta. Se mancano fornitore riconosciuto e categoria, contabilizzare prima del collegamento al SAL può attribuire il costo ai materiali. Riprodotto con 50.000 € classificati come materiali. Ripetuto positivamente con categoria esplicita e poi con sei fornitori distinti di tipo subappalto identificati per partita IVA sintetica. La prova finale controlla la categoria di ogni costo. Il comportamento predefinito resta da correggere per i documenti senza classificazione. Occorre distinguere il valore automatico da una scelta esplicita prima di riclassificare. Nessuna rettifica storica.
2. Restano da verificare nel gestionale completo le fatture miste con singola riga divisa fra diverse commesse, le rettifiche selettive, le scritture veramente simultanee, le ritenute e gli anticipi non nulli nello stesso ciclo nativo. Il collaudo non certifica tutti i flussi del master prompt.
3. Nessun aggiornamento di main, produzione o dati reali. I test terminano con rollback o eliminazione del solo clone casuale. Il profilo ce22 resta separato dal profilo Docker ordinario.

## Ripetizione nel laboratorio predisposto

Dalla radice del worktree, con build locale e immagini già disponibili, usare il contenitore senza rete del replay CE22. Gli script non richiedono credenziali reali.

```sh
bash scripts/ce-subappalti/ciclo.sh eic-history-d6080f21c5
node scripts/ce-subappalti/api.mjs eic-history-d6080f21c5
bash scripts/ce-subappalti/firefox-docker.sh
CE_BROWSER=chromium node scripts/ce-subappalti/interfaccia.mjs
CE_BROWSER=webkit node scripts/ce-subappalti/interfaccia.mjs
node --test scripts/typecheck-partition.test.mjs
EIC_TS_PARTS=4 npm run typecheck:ci
```
