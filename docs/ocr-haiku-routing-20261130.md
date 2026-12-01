# Routing OCR Haiku 5.5 — preparazione della release

Scelta esplicita dell'utente: `anthropic/claude-haiku-5.5` per l'OCR documentale,
compresa la classificazione e le riletture. Questo documento descrive il codice
preparato; lo stato di pubblicazione va verificato nel verbale del coordinatore.

## Politica applicata

`supabase/functions/_shared/modelloOcr.ts` avvolge il router esistente con
`aiOcrComplete`. Forza Haiku 5.5 e disabilita il cambio automatico di modello.
Credito, autorizzazioni, budget, token massimi, tempi, ledger, rimborsi e risposta
del router restano quelli del chiamante. Il soft cap non può scegliere di
nascosto Gemini/GPT/Sonnet; quando richiede un modello alternativo il router
ferma la richiesta. Nessun errore viene trasformato in una lettura valida.

Le chiavi esplicite di cache e idempotenza ricevono il suffisso
`:ocr-haiku-5.5-v1`: un retry identico mantiene l'identità, mentre una nuova
lettura Haiku non riusa una vecchia risposta Gemini/Sonnet. La cancellazione
della cache di risposte malformate nelle fatture e nelle letture generali usa
la stessa chiave versionata. L'analyzer può comunque riaprire un'analisi
precedente già conclusa senza una nuova chiamata: quel riuso resta distinto da
una nuova lettura Haiku e conserva i metadati storici.

Non viene modificato `_shared/sceltaModelloLettura.ts`, condiviso con funzionalità
estranee. Le soglie esistenti di complessità del lettore generico restano per
budget e rilettura; il modello effettivamente inviato dal suo wrapper è Haiku.
Non viene promesso che Haiku risolva qualsiasi documento lungo o danneggiato:
risposte incomplete continuano a richiedere revisione/divisione.

## Ingressi collegati

| Ingresso | File / impatto deploy |
|---|---|
| Classificazione smart | `document-ai-router/index.ts` |
| Ranking collegamenti OCR | `document-ai-linker/index.ts` |
| DDT ricco | `ddt-ai-extract/index.ts` |
| DDT carico rapido | `ai-ddt-analyzer/index.ts` |
| DDT persistenti e lettura intestazioni WhatsApp | `ddt-documenti-processa/{worker,pdfWhatsApp}.ts` |
| Fatture e ricevute | `ai-fattura-ricevuta-ocr/index.ts` |
| Ordini fornitore | `oda-leggi-documento/index.ts` |
| Computi e preventivi | `computo-ai-extract/index.ts` |
| Documenti generici / contratti | `generic-doc-ai-extract/index.ts` |
| Estratti conto | `ai-bank-statement-parser/index.ts` |
| Listini | `ai-listino-extract/index.ts` |
| Finanziamenti | `ai-tabella-finanziamento-extract/index.ts` |
| Contatti | `ai-biz-card-ocr/index.ts` |
| Rapportini da documento | `ai-rapportini-da-documento/index.ts` |
| Scontrino app campo | `campo-scontrino-leggi/index.ts` |
| PDF di Silvio | `silvio-extract-pdf/index.ts`, solo lettura file |
| Documenti commessa generale | `generale-documenti-leggi/index.ts`, solo OCR/estrazione; domande conversazionali invariate |
| Bolletta fotovoltaico | `fv-leggi-bolletta/index.ts`, tramite dipendenza del lettore |
| Citazioni OCR PSC/POS | `_shared/posOcrPsc.ts`; deve essere ridistribuito il bundle `genera-pos` |
| Allegati WhatsApp | `whatsapp-ai-processor/media.ts`, solo i due lettori di documenti |

L'analyzer universale non chiama direttamente il modello: invoca classificatore
e parser sopra. Non è stato alterato per questo cambio di routing. Planimetrie,
voce, generazione POS e altre AI conversazionali conservano i propri modelli.

`parse-matrix-image` rimane un'eccezione precedente con provider/billing diretti;
non è stato riscritto in questa release di routing dei documenti. Anche la
riscrittura delle condizioni contrattuali da `ai-importa-condizioni` resta sul
percorso precedente. Non dichiarare che ogni funzionalità AI del gestionale
utilizzi Haiku.

## Migrazione DB mirata

`20290724102000_ocr_default_haiku_5_5.sql` imposta primario Haiku e fallback vuoti
su nove task dedicati già esistenti: `ddt_ocr`, `fattura_ricevuta_ocr`,
`bank_statement_ocr`, `listino_extract`, `biz_card_ocr`,
`tabella_finanziamento_extract`, `rapportini_da_documento`, `campo_scontrino`,
`generale_documenti_ocr`.

La migrazione è idempotente e non modifica righe estranee, abilitazione,
parametri, limiti o budget. I task `pdf_vision_extract` e `computo_extract`, usati
anche da planimetrie e altre AI, restano invariati globalmente; i soli chiamanti
OCR ricevono l'override tramite wrapper. Non inserisce un modello o prezzi
inventati nel catalogo.

## Disponibilità e costo: limiti delle evidenze

Il modello esatto ha già 270 risposte valide nel benchmark DDT autorizzato del
30/11/2026 e compareva nel codice contratti. Questo non è un benchmark nuovo.
La verifica read-only del catalogo DB non ha trovato una riga 5.5: il router non
usa quel catalogo come allowlist per inviare richieste OpenRouter. Il percorso
esatto, l'assenza di fallback e i parametri supportati sono stati verificati con
il router reale e provider simulato. La prova reale online e la ricevuta
`model_used` sono responsabilità della verifica di release del coordinatore.

I costi reali continuano a provenire dalla risposta provider/ledger. Le vecchie
stime dei task non vengono sostituite con prezzi non verificati: una stima UI
non è il costo finale del documento. Nessuna chiamata AI pagata o modifica di
produzione è stata eseguita da questo sottoagente.

## Test e verifica

- `modelloOcr.test.ts`: override anche su richieste prima Sonnet, chiavi stabili
  per retry, cache/versione, nessuna mutazione input o retry extra su credito.
- `modelloOcrRouter.test.ts`: router reale e provider simulato, body Haiku,
  schema JSON, parametri sampling compatibili e soft cap senza sostituzioni.
- `ocrHaikuConfigSql.test.ts`: PostgreSQL/PGlite reale, doppia esecuzione,
  budget/parametri/abilitazione e task condivisi/voce invariati.
- Test handler esistenti di DDT/OdA/fatture/banca/router restano attivi con
  aspettative del modello aggiornate alla scelta esplicita.
- Il controllo Deno offline è passato per helper e otto entrypoint core.
  L'aggregato con ulteriori ingressi è limitato da dipendenze esterne già
  esistenti non presenti nella cache (`std@0.168.0/http/server.ts`, `xhr@0.1.0`)
  e DNS non disponibile; non è stato aggirato modificando quelle dipendenze.
- Le suite complete, conteggi definitivi, lint/ratchet e controlli online sono
  riportati dal coordinatore nel verbale finale della release.
