# Prova di un computo enorme nel percorso POS

2 dicembre 2026 · Desktop · Dati interamente sintetici · Nessuna scrittura aziendale e nessuna pubblicazione.

## Che cosa è uscito

| Dato | Risultato |
|---|---:|
| Righe del computo di prova | 20.000 |
| Righe tecniche conservate dal lettore POS | 19.800 |
| Righe di totale escluse | 200 |
| Voci con un solo modello standard suggerito | 13.800 |
| Voci con più modelli possibili | 3.000 |
| Voci senza modello individuato | 3.000 |
| Voci rappresentative confermate esplicitamente per l’esportazione | 20 |
| Schede create in bozza, tutte ancora da verificare | 20 |
| Pagine del PDF nativo scaricato dal gestionale locale | 28 |

Le categorie sono esiti delle regole del gestionale sul dataset sintetico, non misure di accuratezza. Non sono state accorpate automaticamente tutte le 19.800 righe in 20 schede: il PDF mostra le 20 voci rappresentative scelte esplicitamente nel dialogo reale. Una voce ambigua o priva di modello resta una proposta da completare, senza approvazione automatica.

L’input contiene 20 tipologie ripetute su lotti, edifici e piani diversi: demolizioni, murature, impianti, finiture, scavi, coperture, sollevamenti, strade, semplici forniture, noleggi senza operatore e prestazioni da definire. Prezzi e quantità sono fittizi, non preventivi da usare commercialmente.

## Come è stato provato

Il dataset alimenta un simulatore HTTP locale persistente, mentre lettore, SDK, componenti, regole di proposta e generatori Word/PDF sono quelli nativi del gestionale. Il lettore esegue 21 richieste di pagina da 1.000 righe (l’ultima è vuota) oltre al lookup del computo. La ricerca trova anche l’ultima voce tecnica, `v-19999`, e il dialogo rende inizialmente 50 righe, conservando l’accesso all’intero archivio.

La prova parte da dati **già strutturati**. Non verifica OCR, scansioni, estrazione di un PDF di 20.000 righe o tempi del database/servizio Supabase live. Il laboratorio non usa record, sessioni o credenziali aziendali reali. Tutte le richieste osservate sono locali e di sola lettura; nessuna chiamataAI.

Il sito locale è disponibile a `http://127.0.0.1:49519/`. «Apri risultato del collaudo» carica lo snapshot sintetico prodotto dai componenti e mostra la sua anteprima; il fileCSV di ingresso rimane scaricabile.

## Miglioramento applicato nel gestionale

Il test ha dimostrato un collo di bottiglia effettivo: ogni riga ricostruiva le fonti e normalizzava i titoli di tutte le schede POS esistenti. Con 500 schede presenti il calcolo completo richiedeva circa 9,60 secondi diCPU. Le quantità ricreavano inoltre lo stesso formatter migliaia di volte.

Sono stati estesi i due file applicativi già presenti, senza modificare backend, schema o classificatore standard:

- Indice condiviso delle fonti e dei titoli, ricostruito soltanto al cambiamento delle lavorazioni.
- Analisi delle sole righe visualizzate e di tutte le righe selezionate necessarie all’inserimento, anche fuori filtro o nell’altra fonte.
- Formatter delle quantità riusato per lingua.

La ricerca, il controllo dei collegamenti e la lettura rimangono completi. Nessuna selezione viene eliminata per effetto della paginazione visuale. Permessi, cambio azienda, ditte e fonti rimosse mantengono le protezioni della fase precedente.

## Performance prima/dopo

Ambiente dei benchmark di calcolo: Node 24.23.0, Apple M 5 Pro, dati in memoria. Misure locali: non sono promesse di latenza della produzione.

| Operazione | Prima | Dopo | Condizioni |
|---|---:|---:|---|
| Analisi completa delle 19.800 righe con 500 schede già presenti | 9.602 ms | 643 ms | Mediana di 3 esecuzioni; esiti identici riga per riga |
| Costruzione indice per 500 schede | ripetuta per ogni voce | 0,78 ms una volta | Parte del nuovo percorso |
| Analisi delle prime 50 righe con indice | il dialogo analizzava tutte le righe | 1,74 ms | SoloCPU delle proposte: non il caricamento totale |
| Preparazione dettagli quantità | circa 322–331 ms | circa 12–15 ms | Stessi dati e formattazione |
| Apertura computo nel browser dopo la modifica | non confrontata nello stesso scenario browser | 391 ms | Ultima prova locale, API simulate; build e test concorrenti |
| Ricerca dell’ultima voce nel browser | non misurata prima | 64 ms | Dati già caricati |
| Riapertura con 20 schede e collegamenti presenti | non misurata prima | 64 ms | Cache locale del computo |

Le misure dellaCPU e quelle del browser hanno perimetri diversi e non vengono sommate. La prova non garantisce il rendering contemporaneo di 20.000 schede né la generazione di un POS con tutte le righe: vengono mostrate 50 righe inizialmente e il PDF è generato sulle 20 scelte dichiarate.

## Copertura test

| Flusso | Ambiente e ruolo | Prova | Esito / evidenza |
|---|---|---|---|
| Lettura completa | Lettore nativo, DB/HTTP simulato |20.000→19.800,21 pagine, ultimo elemento e filtri aziendali | `benchmark-prima.json`, `benchmark-dopo.json`, `browser-test.json` |
| Equivalenza del motore | Regole native con 500 schede esistenti | Tutte le 19.800 analisi confrontate con le regole precedenti | Schede, stati, collegamenti e avvisi identici; revisione indipendente |
| Lista e ricerca desktop | Chrome 1440 × 1000, contesto sintetico |50 righe iniziali, ricerca in fondo,20 scelte, reinserimento impedito |5 passaggi browser superati;0 erroriJS e 0 richieste esterne |
| Selezioni e lingua | Componenti nativi con dati sintetici | Scelte fuori filtro conservate e quantità aggiornate cambiando lingua | Test `posProposteLavorazioni` |
| Regressione POS complessiva | Vitest locale | Suite completa e controlli preesistenti |767/767 test,80 file; `test-pos-finale.log` |
| Tipi, lint e build | Worktree locale | Controllo tipi mirato, lint dedicato e compilazione app | Log dedicati e `verifiche-finali.json` |
| Word/PDF | Download nativo dai pulsanti del componente |20 schede inbozza, fonti/quantità, apertura Word e controllo PDF | `verifica-esportazioni.json`, anteprime e immagini locali |
| Aziende reali / OCR live | Non esercitati | Nessuna scrittura o invio di documenti | Limite esplicito del collaudo |

I 20 test della revisione indipendente sono compresi nella suite: non vanno sommati ai 767.

## Problemi e correzioni

| Gravità | Difetto dimostrato | Correzione | Retest |
|---|---|---|---|
| P 2 | Calcolo di tutte le righe con indice ricostruito per riga:9,60 s nello scenario 500 schede | Indice condiviso e analisi mirata a righe visibili/selezionate | Equivalenza su 19.800 righe,500 schede, UI e suite completa |
| P 3 | Nuovo formatter per ogni quantità: lavoro ripetuto 20.000 volte | Un formatter memoizzato per lingua | Valori identici e cambio lingua mantenendo selezione |

Nessuna regressione bloccante residua rilevata dal revisore. Restano limiti preesistenti: descrizione della fonte conservata fino a 320 caratteri, classificazione lessicale conservativa e paginazione senza snapshot transazionale in presenza di modifiche concorrenti. Questi limiti non sono stati nascosti o dichiarati risolti.

## Consegne e rilascio

- `Computo-sintetico-20000-voci.csv`: input per Excel, con dati fittizi.
- `POS-da-computo-enorme-bozza.pdf`:28 pagine prodotte dal generatore nativo, da verificare.
- `POS-da-computo-enorme-bozza.docx`: copia di lavoro modificabile, generata dal gestionale.
- `POS-da-computo-enorme-bozza.json`: snapshot delle 20 schede selezionate e delle fonti.
- `benchmark-prima.json`, `benchmark-dopo.json`, `browser-test.json`: evidenze ripetibili.
- `Revisione-indipendente.md`: controllo di un sottoagente diverso dall’implementatore.

Il lavoro rimane nel worktree locale `/Users/andriciuc/worktrees/pos-evoluzione-20261202`, branch `codex/pos-evoluzione-20261202`, base `aec390b7149452a54de003e3985a7e9e68f4f714`, preservando le fasi precedenti. Nessun commit, push, deploy o migrazione. Un futuro rilascio richiede riallineamento con main e processo già concordato; il ripristino è soltanto applicativo, senza operazioni sui dati delle aziende.

Sono stati utilizzati due sottoagenti Codex: implementatore/benchmark e revisore indipendente; il coordinatore ha creato dataset, prove browser e file finali. Modello ereditato dall’ambiente; token e costo per agente non esposti. Nessuna chiamata generativa necessaria al percorso provato.
