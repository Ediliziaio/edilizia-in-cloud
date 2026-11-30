# Segmentazione prudente dei PDF misti — verifica locale 30/11/2026

## Comportamento implementato

Il classificatore `supabase/functions/document-ai-router/index.ts` propone i confini dei documenti nella **stessa singola chiamata AI** già usata per riconoscerne il tipo. Il server conta le pagine fisiche con `contaPaginePdfCompleto` sul PDF scaricato dallo storage autorizzato; non usa numero pagine, percorsi o azioni indicati dal modello o dal chiamante.

`shared/documenti/segmentazione.ts` verifica tipi, pagine intere positive, limiti del PDF, ordine, copertura completa, assenza di sovrapposizioni, confidenza e coerenza con il tipo principale. Due segmenti rimangono due documenti anche se sono entrambi DDT dello stesso fornitore. Non vengono aggregati righe, numeri o totali.

Il file originale non viene modificato. Il contratto conserva percorso autorizzato, SHA-256 dei byte originali e conteggio fisico. Non contiene file derivati, URL forniti dall'AI o un'autorizzazione a modificare documenti aziendali.

## Contratto tra router, analyzer e interfaccia

Il modello può aggiungere alla risposta:

```json
{
  "document_segments": {
    "multiple_documents": true,
    "uncertain": false,
    "segments": [
      {"start_page":1,"end_page":2,"doc_type":"ddt","confidence":0.95,"label":"DDT 10"},
      {"start_page":3,"end_page":4,"doc_type":"fattura","confidence":0.95,"label":"Fattura 20"}
    ]
  }
}
```

Gli indici sono **fisici, inclusivi, da 1**; non corrispondono necessariamente ai numeri stampati. Il server ricostruisce un contratto `SegmentazioneDocumento` versione 1. Esso è restituito come `document_segments` e conservato in `key_fields._document_segments`, quindi in `structured_fields` dall'analyzer, senza una migrazione DB. I campi riservati `_document_segments` provenienti da `key_fields` del modello vengono scartati.

Quando i confini richiedono una decisione umana:

- `status: "human_review_required"`, `requires_human_decision: true`;
- `original_preserved: true`, `automatic_merge_allowed: false`;
- il router restituisce `doc_type: "altro"` e `next_action.kind: "manual"`;
- `key_fields` contiene soltanto il contratto verificato: non propone dati aggregati da registrare;
- `segments` contiene solo proposte valide per struttura e limiti fisici; `issues` spiega i motivi della revisione;
- l'analyzer deve saltare parser e linker e conservare stato `review_required`, anche alla riapertura dalla cache;
- l'interfaccia mostra i gruppi proposti e blocca l'override del tipo che potrebbe rilanciare il parser sul file intero.

Gli helper `leggiSegmentazioneDocumento(fields)` e `richiedeRevisioneSegmenti(fields)` permettono a server e client di rispettare il blocco persistito. Il primo ricostruisce valori sicuri da mostrare e ricalcola confini, copertura e tipo principale (`classified_doc_type`); il secondo blocca anche contratti incompleti o di versione sconosciuta, persino con flag di revisione falso. Solo l'assenza della chiave mantiene la compatibilità precedente. Campi persistiti malformati non diventano elementi React arbitrari. La guardia centralizzata in `buildSmartImportActionPlan` impedisce redirect o apertura revisione computo sul fascicolo intero anche dopo override del tipo o riapertura da inbox/cache.

Un singolo segmento che copre tutte le pagine, coincide col tipo principale e ha confidenza almeno 0,85 mantiene il flusso precedente. Un PDF multipagina di conteggio noto senza contratto viene fermato per revisione. Per un singolo PDF o un'immagine con risposta classificatore precedente senza segmentazione rimane il comportamento precedente. Se il modello propone segmenti ma il conteggio fisico non è determinabile, occorre revisione umana; non si considera il conteggio dell'AI una verifica fisica.

Il massimo è 32 gruppi proposti. Il limite di output della singola chiamata sale a 4.000 token solo per PDF multipagina di conteggio noto (1.200 altrimenti), per evitare di troncare una proposta valida. È un limite massimo, non un costo fisso né una misura del costo reale. La chiave di idempotenza include `segments-v1` per distinguere il nuovo contratto dalle vecchie risposte memorizzate dal provider.

## Confini di questa implementazione

Il router riconosce e valida una **proposta** di separazione. La funzione browser `src/lib/documenti/separaPagineDocumento.ts`, `preparaDocumentiSeparati({file, segmentazione, confermaUtente, originalAnalysisId?})`, prepara realmente copie PDF dopo conferma esplicita dell'utente. Rilegge il PDF originale, controlla SHA-256, numero pagine e confini indipendentemente dai flag persistiti. Gap, sovrapposizioni, pagine fuori limite e documenti cifrati/protetti vengono rifiutati: la funzione non corregge o unisce automaticamente gruppi invalidi.

L'output è un array di `File` PDF e metadati `provenienza` con pagine fisiche, hash/nome originale e id analisi se fornito; provenienza e pagine sono riportate anche nel subject del PDF generato. Il file originale rimane identico byte per byte. Nessuna chiamata storage, nuova analisi OCR, registrazione fatture/DDT/contatti o contabilità viene avviata da questa preparazione: l'utente scarica e importa i documenti separatamente nel flusso appropriato. Proposta dei confini, estrazione fisica delle pagine e registrazione aziendale sono tre operazioni distinte.

L'aggiunta dei segmenti non estende gli schemi dei parser verticali: un tipo riconosciuto non significa che tutti i suoi dati siano estratti o registrabili. La correttezza dei confini proposti dal modello non è dimostrata da test sintetici; servirà un benchmark annotato di PDF realmente misti prima di promuovere automazioni ulteriori.

## Prove eseguite

- Prima della modifica: i quattro nuovi casi del vero handler del router fallivano perché il PDF intero andava ancora in `autoflow`; log locale `.tmp/router-segments-before.log`.
- Dopo l'estensione di preparazione locale: 107 test passati tra `documentSegments.test.ts`, `documentAiRouterSegments.test.ts`, `separaPagineDocumento.test.ts`, `smartDocumentImport.test.ts` e i test di sicurezza file esistenti `documentAiRouterFile.test.ts`.
- Il handler usa PDF reali generati localmente con quattro pagine e albero pagine compresso: conteggio strutturale reale, provider simulato, nessuna chiamata AI pagata.
- Coperti due DDT distinti, DDT+fattura, singolo documento multipagina, risposta precedente su una pagina, range fuori limite/sovrapposti/incompleti/disordinati, tipi sconosciuti, confidenza non numerica/bassa, contratto assente/contraddittorio, troppi segmenti, payload estranei, campi persistiti corrotti, originali intatti, una sola chiamata classificatore.
- 21 prove di preparazione PDF coprono conferma obbligatoria, zero/uno/più gruppi, pagine copiate nell'ordine corretto, contenuto originale invariato, provenienza, hash/pagine di una revisione diversa, gap/overlap, file corrotti e protezione PDF. Prima della guardia smartplan i cinque casi aggiunti di file misti aprivano ancora azioni sul file intero (`.tmp/smart-segments-before.log`); in seguito sono state aggiunte altre tre regressioni per cache corrotta.
- ESLint dei nuovi helper/test e `git diff --check` riusciti. Controllo Deno del router riuscito con `--no-config --cached-only --node-modules-dir=none --lock=deno.lock`; nessuna modifica a package o lockfile.

Tutto è locale. Non sono stati eseguiti commit, push, deploy, accessi ai dati di produzione o chiamate AI pagate per questa fase.
