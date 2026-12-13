# Collaudo locale Preventivi — 1 dicembre 2026

**Esito: collaudo con riserve.** Suite integrata finale: **2.501 test in 148 file, zero fallimenti**. Le riserve riguardano le funzioni non ancora modellate e le integrazioni/database non esercitati dal vivo, elencati sotto. Nessun ulteriore difetto introdotto confermato dalla revisione finale dopo i retest.

## Ambiente e perimetro

Base locale: `ec5d8e1c08263963929b55416d16a1677efd1738`. Branch di lavoro: `codex/collaudo-preventivi-locale-20261201`; modifiche non pubblicate.

La richiesta diretta prevale sui documenti allegati: verificare e correggere quanto esiste, esclusivamente in locale. Nessun push, merge, workflow remoto, preview ospitata, deploy, migrazione applicata o scrittura di prova sul database esterno. Le scritture e gli errori sono simulati nei test. Il browser ha aperto l'applicazione locale esistente con Demo Azienda 2, limitandosi a elenco, ricerca, filtri di presentazione e finestra di scelta del nuovo preventivo. Il backend configurato nell'app è quello esistente: queste osservazioni non costituiscono un collaudo di salvataggi su un database locale completo.

## Mappa del sistema esistente

| Area | Stato osservato |
| --- | --- |
| Preventivi classici | Elenco unificato, dettagli, copie, revisioni, voci, analisi costi e salvataggio già presenti. Corrette indipendenza delle copie ed errori del percorso di duplicazione. |
| Preventivo/computo generico | Editor, dati da quantificare, prezzi/costi aperti, opzioni, misure, revisioni e documento cliente già presenti. Corretta l'indicazione automatica del subtotale nel PDF con importi mancanti. |
| Otto preventivatori edili | Computo e calcoli condivisi, listini e salvataggi distinti. Preservato il prezzo di vendita quando i costi non sono ancora noti. |
| Listini e prezzari | Fonti regionali e aziendali esistenti, adozione e controlli tecnici. Corretti costi inventati dall'importazione e collisioni tra edizioni. Nessun accesso DEI simulato. |
| Assistenza AI | Raccolta, abbinamento tecnico, conferma delle proposte e protezione delle modifiche manuali già presenti; prove offline con servizi simulati. Nessuna chiamata a modelli o provider reali. |
| Nuovi requisiti di lavoro progressivo | Copertura parziale: non introdotti quattro stati persistenti separati per quantità/materiale/vendita/costo, pannello completo «Da completare» o collegamento «compreso in un'altra voce». |

## Copertura test

I conteggi delle singole suite si sovrappongono: non vanno sommati.

| Flusso | Ambiente e ruolo | Prova ed evidenza | Esito |
| --- | --- | --- | --- |
| Preventivatore, fonti, proposte, calcoli e bridge nativi | Vitest offline; rete bloccata dal setup | Prima esecuzione: 125 file, 2.173 test; `/tmp/eic-preventivi-baseline.log` | Superata |
| Duplicazione e revisioni | Componenti/helper reali con Supabase simulato | 52 test: copie da quattro stati, JSON indipendente, radice revisione, errori, compensazione, analisi costi e tentativi contemporanei | Superata |
| Costi, documenti e listini | Helper, PDF e mutationFn reali con dati locali | 223 test del gruppo economico; salvataggi degli otto moduli e documenti cliente/interni | Superata, con successivo retest della regressione descritta sotto |
| Vendita aperta e prezzo obiettivo | Dialog reale, costi e persistenza simulati | Prima del fix: costo 100 e vendita aperta non proponevano 125 con margine obiettivo 20%; dopo: proposta disponibile, margine effettivo ancora non calcolabile | Superata nel retest mirato |
| Listini fornitore | Hook e componente reali, risposte paginate simulate | Voce 1.001 trovata e selezionabile; errore 42501 alla seconda pagina di voci o listini; recupero con Riprova | Superata |
| Navigazione e layout | Browser, app locale, Demo Azienda 2 amministratore | 435 preventivi; GUIDA DEMO: 16 risultati; testo assente: zero; cancellazione ricerca: 435; selettore con 14 aree; desktop, telefono 390×844 e tablet 1024×768 | Superata per le azioni di sola lettura provate |
| Suite integrata finale | Locale, rete bloccata dal setup | 148 file, 2.501 test, zero fallimenti; `work/collaudo-preventivi-20261201/test-finali.json` | Superata |
| Controllo tipi e lint mirati | Locale | TypeScript su 42 file di ingresso e dipendenze; lint sui file modificati, quattro avvisi già presenti | Senza errori |
| Revisione finale indipendente | Codice, migrazioni locali e test offline | 64 test ripetuti separatamente; verificata anche la correzione del contatore costi e il contratto SQL locale | Nessun ulteriore difetto introdotto confermato |

## Problemi e correzioni

| Gravità | Difetto e causa | Correzione | Retest |
| --- | --- | --- | --- |
| Alta | Copie con oggetti JSON condivisi; una modifica poteva interessare anche l'oggetto originale in memoria | Copia profonda di documento e selezioni delle righe | Originale e copia indipendenti |
| Media | La revisione mutava opzioni/originale e poteva collegarsi alla revisione intermedia | Parametri immutabili e radice coerente anche con numero esplicito | Revisioni verificate |
| Alta | Errori nella lettura delle revisioni ignorati | Errore esplicito prima delle scritture e filtro azienda | Nessuna copia creata su lettura negata |
| Alta | Errore dopo la creazione della testata lasciava una bozza parziale senza recupero chiaro | Compensazione nel cestino, limitata a nuova bozza e azienda; se non riesce, messaggio con ID e numero recuperabili | Provati errore restituito, errore di rete, RLS e zero righe aggiornate |
| Media | Opzione di copia dell'analisi costi ignorata nella copia libera | Stessa opzione rispettata anche senza revisione | Copia analisi verificata con servizi simulati |
| Alta | Tentativi contemporanei potevano creare doppie copie | Una sola operazione in corso per azienda, documento, attore e opzioni; liberazione dopo successo/errore | Provati doppio clic, nuovo tentativo e separazione utenti/aziende |
| Alta | Vendita mancante trattata come analisi economica completa | Completezza economica distinta dalla completezza dei costi; margine complessivo non calcolabile quando manca la vendita | Costo noto/vendita aperta e caso inverso |
| Media | Formule del prezzo accettavano NaN o infinito | Validazione dei valori e dei denominatori | Casi non finiti respinti |
| Alta | Un computo con importi aperti poteva produrre un PDF con apparente totale definitivo | Dicitura automatica di subtotale delle sole voci valorizzate e lavorazioni da definire | PDF parziale verificato |
| Alta | Il modello poteva abilitare margini nel PDF cliente | PDF cliente senza margini/costi, anche con opzione del modello attiva; analisi interna separata | Otto moduli e documento interno verificati |
| Alta | Prezzo ufficiale di prezzario trasformato in costo aziendale non documentato | Prezzo di riferimento distinto dal costo sconosciuto; fonte conservata, nessuna composizione di costo inventata | Adozione e margini con costi mancanti |
| Alta | Due edizioni con nome e codice uguali venivano considerate la stessa voce | Identità della voce/fonte originale, fotografia delle informazioni disponibili | Edizioni distinte e tentativo ripetuto sulla stessa voce |
| Alta | Regressione intercettata durante il fix: salvataggio di un listino con costi aperti avrebbe azzerato la vendita | Fallback del prezzo nel helper condiviso, negli otto editor e nei rispettivi salvataggi | Modifica descrizione conserva prezzo; costo completato riattiva il calcolo |
| Media | Listini fornitore troncati alla prima pagina | Paginazione completa con ordinamento stabile, batch e annullamento | Ricerca oltre la voce 1.000 |
| Media | Errore di lettura mostrato come listino vuoto | Errore esplicito, Riprova e assenza di risultati parziali utilizzabili | Errore nella pagina successiva e recupero |
| Alta | Regressione intercettata dalla revisione finale: vendita aperta disabilitava il generatore del prezzo da costi completi | Stato specifico di completezza dei costi per simulatore, budget e avvisi sui costi | Costo 100, margine 20%, proposta 125; margine effettivo resta aperto |

## Performance

| Flusso | Prima | Dopo / misura osservata | Condizioni e limiti |
| --- | --- | --- | --- |
| Ricerca nell'elenco locale | Nessun confronto iniziale valido | Circa 511 ms tra comando automatizzato e lettura dello stato filtrato | Un solo campione, cache calda, include il controllo browser; non è un P95 né una latenza API |
| Calcoli e validazione di 100 righe | Motore esistente: P95 circa 0,059 ms | Validazione e riepilogo: mediana circa 0,026 ms, P95 circa 0,077 ms | 200 iterazioni CPU locale, JIT riscaldato; operazioni diverse, nessuna percentuale di miglioramento dichiarata |
| Listino oltre 1.000 voci | Risposta troncata, quindi risultato incompleto | Tutte le pagine necessarie, caricamento annullabile | Misurata correttezza con latenza simulata; nessun confronto prestazionale del database reale |
| Prima apertura locale | Server inizialmente spento; ricostruzione delle dipendenze Vite | Pagina disponibile dopo avvio e compilazione locale | Nessuna misura confrontabile del primo caricamento; non attribuita al backend o alla produzione |

## Limiti residui

- I nuovi stati separati per ciascun dato, il pannello progressivo completo, omaggi e collegamenti «compreso in» non sono stati implementati come nuove funzioni in questo collaudo dell'esistente.
- Gli otto listini verticali legacy hanno costi numerici con default zero: per le nuove adozioni il costo resta da completare e il margine non viene presentato come completo. La distinzione persistente tra costo zero intenzionale e costo mancante richiede un contratto dati dedicato.
- Il bridge AI degli otto computi verticali non conserva una fotografia strutturata completa della fonte alla riapertura. Non è stato inserito JSON nascosto nei testi cliente o nelle note utente.
- La protezione dalla doppia duplicazione vale per tentativi contemporanei nello stesso client. Non è idempotenza server tra dispositivi o recupero di una risposta persa dopo un salvataggio confermato dal server.
- Il contratto locale delle migrazioni include la patch di persistenza di `analisi_riga_id`: non si dichiara che tale campo sia assente dalla RPC. Il database reale non è stato interrogato o modificato durante questo incarico.
- Nessuna verifica runtime di RLS su un database locale ricostruito completo, né di provider AI/OCR, firma o invii reali. Autorizzazioni e percorsi sono stati esaminati nel codice e nei test isolati disponibili.
- Build e typecheck globali del gestionale non sono sostituiti dai controlli mirati: l'ambiente ha memoria limitata e le verifiche globali richiedono risorse maggiori. Non è stato avviato CI remoto per aggirare il vincolo locale.

## Coordinamento

Due esecutori con aree separate, un audit iniziale in sola lettura e un nuovo revisore finale indipendente dall'implementazione. Modello ereditato della piattaforma; le preferenze Haiku/Sonnet/Opus degli allegati non corrispondono ai modelli disponibili. Token e costo per agente non misurati. Le prove sono state concentrate sulle cause e ripetute dopo le correzioni.

## Sintesi e riproduzione

16 casi corretti e verificati nella tabella: 14 difetti preesistenti e due regressioni intercettate durante l'intervento e chiuse prima della consegna. Rimangono quattro gruppi di requisiti funzionali non completati: stati progressivi/pannello/collegamenti, distinzione persistente dello zero nei listini legacy, fotografia strutturata AI negli otto computi e idempotenza server tra dispositivi. Le ulteriori riserve sono di copertura dell'ambiente, non prove di difetti in produzione.

File principali: `src/lib/quotes/duplicaPreventivo.ts`, `src/lib/preventivi/analisiCosti.ts`, `src/lib/preventivi/calcoliComputo.ts`, `src/lib/prezzario/adozioneLavorazioni.ts`, `src/components/preventivi/pdf/adattatoreEdile.ts`, `src/lib/computo/preventivoComputoPdf.ts`, `src/hooks/useListinoFornitore.ts` e relativi componenti/test.

Dalla cartella del repository:

```sh
node node_modules/vitest/vitest.mjs run --config work/collaudo-preventivi-20261201/vitest.config.ts --maxWorkers=1
NODE_OPTIONS=--max-old-space-size=3072 node node_modules/typescript/bin/tsc -p work/collaudo-preventivi-20261201/tsconfig.json
```

Configurazioni, risultati, log e impronta delle modifiche ai sorgenti sono conservati in `work/collaudo-preventivi-20261201/`. Nessun commit o push effettuato per questo incarico.
