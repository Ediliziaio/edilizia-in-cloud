# OCR — implementazione e verifica della seconda fase

30 novembre 2026. Worktree locale `ocr-audit-20261130`, base `b07f72abd`.
Prosegue il [verbale iniziale](ocr-evoluzione-verbale-20261130.md). Nessun commit,
push, deploy, modifica di produzione o migrazione applicata. Nessuna nuova
chiamata AI reale in questa fase: manca una chiave provider configurata in locale.

## Avanzamento rispetto alle otto priorità

| Priorità | Implementazione locale | Verifica e limite |
|---|---|---|
| Nuovo benchmark | Banco che riusa gli helper del gestionale, riferimenti annotati, ricevute, costi e resume | Preparazione reale di due fixture/tre pagine e sei originali autorizzati/otto pagine; nessun nuovo risultato provider senza chiave |
| Elaborazioni simultanee | Claim CAS, conflitto INSERT, aggiornamenti vincolati alla versione, 202, cache-only finale | Handler reale con servizi simulati e SQL PGlite; recovery automatico di chiamate dall'esito incerto resta deliberatamente escluso |
| PDF misti | Classificazione con proposta di segmenti, validazione copertura e blocco parser/linker; preparazione/scarico delle copie | PDF reali, conferma obbligatoria, hash e originali invariati; nessuna importazione automatica dei figli |
| Estrattori specialistici | Conservati gli ingressi già esistenti; niente nuovi estrattori dichiarati completi | Noleggio/pesatura/FIR e ulteriori famiglie richiedono ancora corpus, schemi e prove dedicate |
| Fotografie | Controllo qualità atteso prima di upload/invio smart e accodamento campo | Warning non bloccanti, cache per identità File e decoder con tempo limitato; nessun crop/prospettiva automatico introdotto |
| Riconciliazione ERP | Verificati i motori esistenti e mantenute le regressioni | Nessuna nuova automazione ordine/DDT/fattura/pagamento in questa fase |
| Memoria e KPI | Metriche ripetibili per campo e criticità nel banco | Storico/revoca delle regole e integrazione SuperAdmin ancora da implementare; non è una nuova dashboard online |
| Verifiche finali | Suite ampliate, tipi mirati, handler e build locale | Esito di chiusura sotto; browser Safari reale e carico elevato non certificati |

La roadmap non viene presentata come interamente conclusa. Le estensioni più
ampie vanno validate dopo il confronto del nuovo contratto: non è prudente
abilitare più automazioni basandosi soltanto su risposte simulate.

## Concorrenza e addebiti incerti

La versione precedente riciclava una riga `processing` come se fosse un tentativo
fallito. Due richieste dello stesso SHA potevano quindi entrambe classificare e
avviare il parser. Ora l'INSERT unico e l'UPDATE condizionato a
`id + company_id + status + updated_at` assegnano il lavoro a una sola richiesta.
Un UUID di generazione nel JSON protegge inoltre ogni scrittura anche se due
versioni ricevono lo stesso timestamp; non serve una migrazione. Il token non è
un'autorizzazione e viene omesso dalle risposte pubbliche.

Una seconda richiesta riceve HTTP 202 e l'ID in corso. I salvataggi intermedi,
finali e dei collegamenti verificano la stessa versione. Il checkpoint dopo la
classificazione impedisce al worker che ha perso la versione di avviare il passo
successivo. Sono verificati anche race dell'INSERT, retry di errori noti,
isolamento aziendale e rifiuto delle scritture fallite. La prova SQL mantiene
intenzionalmente identico `now()` tra due generazioni: il vecchio token non può
scrivere, il nuovo sì. Le simulazioni di cento richieste concorrenti verificano
il numero di classificazioni avviate, non il throughput reale della produzione.

Timeout, errori di trasporto o esiti provider non certi non autorizzano una seconda
spesa. Il risultato resta da riconciliare con risposta 409; un lavoro vecchio non
viene sottratto automaticamente al suo worker. Non è un sistema completo di
recovery con checkpoint durevole del provider: quello resta un intervento distinto.

### Attesa nell'interfaccia

Il client non tratta più 202 come documento pronto. Legge soltanto lo stato della
riga, con ID e azienda, mantenendo il caricamento e senza reinviare il PDF ogni tre
secondi. Chiusura, annullamento, deadline, errore rete/RLS e stato incerto fermano
l'attesa. Il retry nella stessa sessione riusa originale/copia già caricati quando
disponibili, verificando identità del File, azienda e bucket.

La risposta finale usa `cached_only_analysis_id`: il server esegue soltanto una
SELECT con JWT dell'utente e RLS, prima di download, pagamento, claim o provider.
Se la riga nel frattempo è fallita, cancellata o non visibile, non parte una nuova
analisi. Questo evita una seconda corsa introdotta da un semplice invoke finale.

## Segmentazione e copie PDF

Il classificatore propone confini fisici delle pagine nella stessa chiamata
esistente; il programma verifica tipi, intervalli, copertura, sovrapposizioni,
confidence e incoerenze. Due gruppi entrambi DDT rimangono documenti distinti.
L'originale e il suo SHA provengono dallo storage autorizzato, non dall'AI.

Un PDF misto o con confini incerti resta da rivedere. Non avvia parser verticale,
linker o azioni sull'intero fascicolo, anche se l'utente cambia il tipo proposto.
Il contratto persistito è ricontrollato: flag false, metadati corrotti o versioni
sconosciute non sbloccano l'importazione. L'assenza del contratto nelle analisi
legacy conserva il percorso esistente.

Dopo conferma esplicita l'utente può preparare e scaricare PDF separati nel
browser. L'helper rilegge hash e numero di pagine prima di copiare; rifiuta
password, file cambiati, pagine perse, fuori intervallo o sovrapposte. Le copie
contengono provenienza nei metadati: originale, SHA, pagine e ID analisi.
`pdf-lib` viene caricato su richiesta, dopo le verifiche iniziali.

Questa azione non carica file, non crea record e non lancia nuove letture AI.
Non è ancora una pipeline server che registra automaticamente tutti i documenti
figli con relazioni parent/child. Il dettaglio è nel
[rapporto segmentazione](ocr-segmentazione-pdf-20261130.md).

## Qualità delle fotografie

Lo smart import poteva partire prima del completamento del controllo asincrono.
Ora attende gli indizi locali prima dell'upload; il campo li valuta prima di
accodare l'invio, conservando il percorso offline. L'utente può tornare alle foto
o inviare comunque: il punteggio euristico non certifica l'illeggibilità.

Un decoder bloccato non produce attesa infinita: il preflight ha un budget totale
di quattro secondi e propone controllo manuale se non riesce. Le analisi delle
stesse istanze File vengono riusate, con comando esplicito per ricontrollare.
Nessun pixel dell'originale viene alterato da questo controllo e nessuna
correzione aggressiva di contrasto o prospettiva viene applicata automaticamente.

## Banco e misure riproducibili

Nuovi file `scripts/ocr-benchmark/{esegui,metriche}.ts`, test Deno e
[istruzioni](../scripts/ocr-benchmark/README.md). Il banco impiega prompt,
preparazione, testo nativo, normalizzatore e revisione del gestionale; non è una
trascrizione preparata al di fuori del prodotto e attribuita all'OCR.

- Verifica tutti gli originali selezionati prima del primo invio: SHA, firma,
  dimensioni, conversioni e pagine reali.
- Non sostituisce un modello non disponibile; verifica il catalogo prima della spesa.
- Include nel conteggio eventuali seconde letture; annota ID generazione, modello
  effettivo, usage, costo, durata, risposte e versione.
- Persistenza `started` prima del fetch: un'interruzione non viene scambiata per
  una richiesta mai eseguita. Costo ignoto non significa costo zero.
- Il limite chiamate e il budget noto fermano nuovi invii; la riserva per chiamata
  è prudenziale. Un limite rigido va configurato anche sul provider.
- I documenti non provati per budget sono separati dagli errori OCR. Il resume può
  provarli senza ripetere tentativi già avviati.
- Cache vincolata a originale, modello, versione, prompt e hash della pipeline;
  le annotazioni aggiornate vengono rivalutate senza nuova spesa.
- Ricevute private dentro `.tmp`, nessuna chiave in console o report versionati.

La metrica distingue m, m² e m³, preserva i codici e verifica due coppie stampate
come pallet/pezzi senza imporre quale debba essere quella principale. Senza
annotazioni restituisce accuratezza `null`. Non confonde la concordanza di due
modelli con la correttezza e non considera un campo omesso equivalente a null.

Preparati localmente 22 campi di riferimento sulle fixture sintetiche e 27
annotazioni post hoc su alcuni casi reali autorizzati. Le seconde derivano dalla
revisione Codex degli originali, non da un campione casuale con annotazione umana
indipendente. Non autorizzano percentuali di accuratezza generale del prodotto.

### Prove senza provider

Quattro integrazioni Deno esercitano davvero il runner e gli helper, con provider
fittizio e nessun permesso di rete: resume dopo limite, timeout persistito,
versione cache incoerente e rifiuto di registro tramite symlink. Sono test del
banco, non quattro letture AI reali. Le metriche sintetiche stampate nel loro log
non costituiscono risultati sull'archivio aziendale.

La preparazione a secco è passata su due fixture/tre pagine e su sei file reali
già autorizzati/otto pagine. Nessuna nuova accuratezza o riduzione dei costi AI
è dichiarata: la nuova esecuzione provider resta in attesa della chiave locale.

## Principali file della seconda fase

- `supabase/functions/ai-document-analyzer/index.ts`: CAS, fencing, esito incerto,
  cache-only con RLS, guardia segmentazione.
- `supabase/functions/document-ai-router/index.ts` e `shared/documenti/segmentazione.ts`.
- `src/lib/documenti/{attendiAnalisiDocumento,separaPagineDocumento,smartDocumentImport}.ts`.
- `src/components/documenti/{SmartDocumentImportModal,QualitaDocumento,PdfSeparatiDocumento}.tsx`
  e `useConfermaQualitaFoto.ts`.
- `src/lib/files/qualitaDocumento.ts`, `src/pages/campo/CampoDDT.tsx` e dizionari.
- Nuovi test su concorrenza, SQL CAS, segmentazione, separazione PDF, attesa e metriche;
  estesi i test delle interfacce e dei controlli di sicurezza esistenti.
- `scripts/ocr-benchmark/` e questo rapporto; nessuna nuova dipendenza o migrazione.

## Esito di chiusura

- **873 test passati su 56 file**, zero falliti, ultimo giro su sorgenti stabili
  con due worker. Il precedente giro aveva letto la fixture 409 prima che fosse
  stata completata: il file isolato e l'intera suite definitiva sono passati
  senza allungare timeout o rimuovere controlli.
- **Quattro test di integrazione Deno passati**, senza permesso di rete. Coprono
  anche il costo per documento/pagina, resume e costi ignoti.
- **Build Vite locale passata**, uscita 0 in 2 minuti e 20 secondi; ottimizzazione
  CSS/HTML completata e service worker generato. Non è stata eseguita la catena
  completa con prerender di tutte le pagine pubbliche. Restano avvisi di chunk
  grandi e import statici/dinamici del progetto, senza nuovi errori di build.
- **Deno check passato** sui due handler evoluti e sul runner; gli altri handler
  modificati nel primo blocco erano già stati controllati. TypeScript mirato
  client e test passato, senza diagnostiche.
- **ESLint sui file modificati, inclusi gli Edge con `--no-ignore`: zero errori**.
  Quattro warning preesistenti: due `any` nel worker e due costanti inutilizzate
  nel router. Nessuna soglia alterata per ottenere un verde.
- **TypeScript globale non completato**: attesa del mutex comune per oltre otto
  minuti, occupato da una compilazione di un'altra sessione. Interrotta soltanto
  la nostra attesa (exit130), senza interrompere altri processi o rimuovere lock.
- `git diff --check` passato. Nessun nuovo provider/dipendenza/migrazione,
  nessuna chiamata AI pagata, nessun commit, push, deploy o modifica in produzione.

Evidenze locali in `.tmp/ocr-evoluzione/fase2/`: manifesto delle 56 suite,
`test-risultati-definitivi.json`, `globale-definitivo.log`, `benchmark-integrazione.log`,
`deno-finale.log`, `root-types.json`, `lint-finale.log`, `build-locale.log` e
`typecheck-globale.log`. Le prove specifiche e i log degli agenti sono riferiti nei
rapporti di sicurezza, qualità e segmentazione.

Non è un rilascio online né una certificazione di accuratezza, scalabilità o
sicurezza totale. Per la prova provider locale occorre `OPENROUTER_API_KEY`
nell'ambiente o in `.env.ocr.local` (escluso da Git); non va inviata in chat.
Il nuovo benchmark deve ancora essere eseguito con tale configurazione prima
di attribuire alle modifiche un miglioramento misurato dell'accuratezza AI.
