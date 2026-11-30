# OCR — verifica client dopo riallineamento main, 30 novembre 2026

Verifica sul worktree riallineato a `f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f`, preservando le modifiche già presenti. Riferimenti: master allegato e `docs/ocr-master-stato-live-20261130.md`.

Questo passaggio riguarda soltanto client, revisione, dizionari e test. Nessuna modifica al routing o alla sicurezza server, nessun commit/push/deploy da questo agente, nessuna registrazione operativa e nessuna nuova chiamata AI. Non è stato avviato un browser né un typecheck globale in parallelo al coordinatore.

## Correzioni aggiunte

| Caso riprodotto | Risultato |
|---|---|
| Dopo preparazione delle copie PDF, una nuova istanza `File` con lo stesso nome conservava i vecchi pulsanti di download. | Le copie e il lavoro sono ora legati a identità del file, contenuto della segmentazione e ID analisi. Cambiare contesto rimuove subito i risultati precedenti. |
| Una conferma tardiva dopo cambio di analisi poteva avviare la preparazione del vecchio documento. | La sessione precedente viene invalidata; una conferma tardiva non prepara né presenta copie della fonte sostituita. Ricreare un oggetto con gli stessi gruppi non annulla inutilmente i risultati validi. |
| `revisione.completa:false`, senza problemi/proposte, non produceva alcun riquadro di revisione. | La lettura esplicitamente incompleta è mostrata con indicazione di confrontare pagine e dati. I documenti legacy senza metadati non ricevono un nuovo falso avviso. |
| Una proposta dopo riordino applicava il valore alla riga corretta, ma il titolo riportava il numero della riga originale come se fosse la riga attuale. | Il titolo identifica la riga corrente attraverso l’identità OCR. Se la riga è stata rimossa o non è univoca, è indicata come originale e l’applicazione resta disabilitata. La fonte conserva l’indice originale. |
| Una riga `null` nel JSON estratto faceva cadere l’intera revisione smart con `Object.entries(null)`. | La revisione tollera le righe nulle e continua a mostrare i dati validi. |
| Metadati tecnici annidati potevano comparire come dati estratti. | Il medesimo filtro dei campi interni è usato nel riepilogo e nei valori annidati; `_analysis_claim`, `_analysis_metrics` e indici interni non diventano campi del documento nella UI. |
| Con molte foto la conferma qualità poteva diventare troppo lunga. | Mostra cinque avvisi e il numero degli altri, disponibili nel pannello foto; restano le scelte di ritorno alle foto o invio consapevole. Nessun upload/AI prima della scelta. |
| Il footer normalizzava costo assente a zero, presentava il costo classificazione come fatturato e usava il nome parser come modello. | Eliminata la presentazione del costo nei footer smart. Nessun importo zero sostitutivo. Il riepilogo mostra il modello classificatore soltanto se attestato in `_analysis_metrics.classifier_model`; il parser non viene chiamato “modello”. Il dettaglio non presenta questo costo come costo dell’intero documento. |

Non sono stati introdotti importazioni automatiche o salvataggi operativi. La separazione PDF continua a creare soltanto copie locali dopo conferma; le proposte DDT cambiano soltanto i valori non ancora registrati nell’editor.

## Prove

- Prima delle correzioni PDF: due regressioni nuove fallivano; dopo il cambio del contesto non rimangono copie precedenti e la conferma tardiva viene ignorata.
- Prima delle correzioni revisione: tre regressioni fallivano, incluso il crash reale sul valore nullo.
- Suite mirata principale: **216 test passati su 12 file**.
- Regressioni su finestra bolla, telefono e fonti: **32 test passati su 4 file**, distinti dalla suite principale.
- Totale mirato: **248 test passati su 16 file**, ESLint sui file modificati senza errori.
- Tre nuove frasi tradotte nelle otto lingue base; le varianti spagnole ereditano il dizionario base. Il test lingua verifica anche i placeholder.

Artefatti locali:

- `.tmp/ocr-postmerge-pdf-before.json`.
- `.tmp/ocr-postmerge-review-before.json` e `.tmp/ocr-postmerge-review-after.json`.
- `.tmp/ocr-postmerge-client-finale.json`.
- `.tmp/ocr-postmerge-client-regressione.json`.

I test includono valori sintetici con il contratto di metriche del classificatore e il nome Haiku, costo assente e costo limitato alla classificazione. Questo verifica la presentazione del contratto, **non** costituisce una nuova prova del modello Haiku o del provider.

## Delta di questa verifica

Client: `PdfSeparatiDocumento.tsx`, `RevisioneLetturaBolla.tsx`, `SmartDocumentImportModal.tsx`, `useConfermaQualitaFoto.ts`, esportazione del filtro esistente in `smartDocumentImport.ts`; otto dizionari e test pertinenti. Le modifiche delle fasi precedenti rimangono conservate e sono distinte da questo delta.

## Limiti da conservare nel verbale di pubblicazione

Mancano in questo sotto-passaggio la prova autenticata del frontend distribuito, la verifica desktop/mobile/Safari e una nuova lettura AI reale. La pubblicazione, il typecheck globale e le prove LIVE autorizzate sono coordinati separatamente. I risultati qui riportati sono locali e non vengono presentati come verifiche già eseguite in produzione.
