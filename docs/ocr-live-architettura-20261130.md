# OCR: confronto tra sistema online, main e sviluppi locali

Verifica **di sola lettura** del 30 novembre 2026, completata intorno alle 18:40 UTC.
Progetto Supabase `rsbrguhkodgnqfomrevo`; repository `Ediliziaio/edilizia-in-cloud`.
HEAD main verificato dal coordinatore: `f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f`.

Sono stati letti con i plugin GitHub/Supabase sorgenti main, bundle delle Edge
Functions distribuite, configurazione AI, metadati DB e aggregati di consumo.
Non sono stati eseguiti test locali, benchmark, nuove letture AI, invocazioni
dei lettori, modifiche dati, commit, push o deploy. L'unica scrittura è questo
rapporto locale. Il codice distribuito prova la presenza del percorso, non
l'accuratezza dei campi su tutti i documenti. Il codice frontend su main non
prova da solo quale bundle Cloudflare sia caricato nel browser.

## Risultato operativo

Il motore online ha già estrattori specializzati, parser nativi, controlli,
fonti, rilettura limitata, code DDT e consumi tracciati. **Gli ultimi sviluppi
locali non sono online**: segmentazione dei PDF misti, preparazione dei PDF
separati, controllo integrità DDT ampliato, claim concorrente dell'importazione
universale, guardie tenant del linker e fingerprint integrale degli estratti
conto non risultano nei sorgenti distribuiti esaminati.

Non occorre riscrivere il motore. Il primo lavoro è portare in produzione,
secondo la procedura autorizzata, le correzioni già preparate e verificarle sul
sistema reale; seguono i requisiti del master ancora non implementati.

## Evidenze identificabili

| Rif. | Evidenza letta ora |
|---|---|
| E1 | [Router su main](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/supabase/functions/document-ai-router/index.ts), blob `7e5649977e76e27d75c56719da66e5faee3ad46b`, identico all'entrypoint live **v85**. |
| E2 | [Analyzer su main](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/supabase/functions/ai-document-analyzer/index.ts), blob `e4c57aa24da0c3f052b4b9fbd3e3c2ccd87fe9f9`, identico all'entrypoint live **v71**. |
| E3 | [Estratti conto su main](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/supabase/functions/ai-bank-statement-parser/index.ts), blob `f48df3034294d425c180f4b8287d519f512b095f`, identico all'entrypoint live **v41**. |
| E4 | Bundle live `ddt-ai-extract` **v92**, `ai-ddt-analyzer` **v52**, `ddt-documenti-processa` **v488**, `oda-leggi-documento` **v10**, con i rispettivi helper inclusi nel deploy. |
| E5 | Bundle live `ai-fattura-ricevuta-ocr` **v89**, `computo-ai-extract` **v103**, `generic-doc-ai-extract` **v118**, `ai-listino-extract` **v89**, `ai-tabella-finanziamento-extract` **v97**, `ai-biz-card-ocr` **v78**. |
| E6 | [Importazione smart main](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/src/components/documenti/SmartDocumentImportModal.tsx), blob `478e3efb0d6f9a7069ae0704ea9a29f1913c79c9`; [regole smart](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/src/lib/documenti/smartDocumentImport.ts), blob `c768a36c4e04f32c8d16c49e6df125631e0c60bd`. |
| E7 | [Qualità immagine main](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/src/lib/files/qualitaDocumento.ts), blob `28341b867c81d490f58b40fe1108c16856ad89aa`; [memoria correzioni](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/src/lib/ddt/memoriaCorrezioni.ts), blob `cd22dcaf12da5aca70e73273bc7c8b6d21913fa7`. |
| E8 | SELECT read-only su `ai_router_config`, `ai_router_usage_log`, `information_schema.tables/columns`, `document_analysis_results`. Nessuna riga documentale, identità personale o chiave segreta è riportata qui. |
| E9 | [Inbox main](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/src/components/documenti/SmartDocumentInboxDialog.tsx), blob `57b5be46cb7cd2b91baa820176e9a69663103d1e`. |

Le funzioni live sono identificate da slug/versione restituiti da
`supabase.get_edge_function`; il relativo codice comprende gli helper effettivi
di quel deploy. Leggere un helper su main non dimostra che ogni funzione online
ne usi la stessa revisione.

## Mappa dell'architettura effettivamente distribuita

| Ingresso / modulo | Percorso live verificato | Limite osservato |
|---|---|---|
| Importazione universale | Analyzer v71 → classificatore v85 → estrattore permesso → validazione → archivio `document_analysis_results` → linker v76. | Un solo tipo principale per file; nessun contratto di segmentazione misti. |
| DDT desktop/app/massivo | `ddt-ai-extract` v92; carico rapido `ai-ddt-analyzer` v52; worker persistente v488. | Tre consumer con contratti diversi, da mantenere compatibili. Le nuove regole locali di integrità non sono nei bundle. |
| Ordini fornitore | `oda-leggi-documento` v10. | Estrae una proposta; non sostituisce la conferma del modulo OdA. |
| Fatture PDF/cartacee, ricevute | `ai-fattura-ricevuta-ocr` v89; riconoscimento duplicati e sospensione `auto_create` nei casi da rivedere. | Il percorso smart imposta `auto_create:false`; non equivale ad approvazione fiscale automatica. |
| Fatture XML | Parser `leggiFatturaPA` nell'[importazione XML main](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/supabase/functions/importa-fattura-attiva-xml/index.ts); funzione v68 ACTIVE. | Parser strutturato, non OCR; non confondere i due percorsi. |
| Computi / preventivi | `computo-ai-extract` v103: testo per pagina, OCR selettivo, voci salvate in `computo_voci_estratte`, match alias/tariffe/famiglie/articoli. | Formule e gerarchie non diventano corrette perché il JSON è valido. |
| Listini e finanziamenti | `ai-listino-extract` v89; `ai-tabella-finanziamento-extract` v97. | Percorsi dedicati, non prova di lettura universale di tutti i cataloghi o contratti leasing. |
| Contatti | `ai-biz-card-ocr` v78. | Smart disabilita la creazione automatica del contatto. |
| Estratti conto | `ai-bank-statement-parser` v41: azienda derivata dal conto autorizzato, proposta movimenti. | Fingerprint ancora limitato al prefisso base64; nessun pagamento eseguito dall'OCR. |
| Rapportini | `ai-rapportini-da-documento` v21. | Schema dedicato per contesto commessa; non classificazione autonoma di ogni sottotipo del master. |
| Polizze / schede / verbali / contratti | Generico v118, con dodici schemi. | Schema generico non equivale a gestione fiscale/tecnica specialistica completa. |
| Bollette | `bollette-riconosci` v24; anche funzione `fv-leggi-bolletta` censita. | Formati e contesto dei flussi restano specifici. |
| Documenti generali e Silvio | `generale-documenti-leggi` v10, `silvio-extract-pdf` v91 attivi. | La lettura/conversazione non certifica né registra automaticamente tutti i tipi. |
| POS / PSC | `genera-pos` v309 include `posOcrPsc`: letture/pagine persistenti, fonte e stato. | Supporto documentale alle citazioni, non approvazione automatica della sicurezza. |
| Planimetrie | `planimetria-genera` v76; [worker OCR browser main](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/src/lib/planimetrie/ocrTavolaBrowser.ts). | Sottosistema geometrico/OCR distinto dall'estrazione amministrativa. |

Nel router comune esistono già testo-PDF prima della visione, cache, fallback,
budget, ledger e rimborso. Nei DDT/OdA/fatture la seconda lettura è limitata e
può essere selettiva sulle pagine. Il worker DDT usa claim/lease DB, esclude gli
aggiornamenti con lease scaduta e ritenta errori transitori fino a cinque
tentativi, con backoff limitato a 300 secondi. Questo controllo esiste nella
coda DDT; non va attribuito all'analyzer universale v71.

## Modelli realmente configurati online

Configurazione letta ora da `ai_router_config`; tutte le righe elencate sono
abilitate. È configurazione di routing, non il modello garantito di ogni
richiesta: i flussi possono forzare un modello o attivare fallback.

| Task | Primario | Fallback in ordine |
|---|---|---|
| `pdf_vision_extract` | `google/gemini-2.5-flash` | Haiku 4.5 → GPT-4o mini |
| `ddt_ocr` | `google/gemini-2.5-flash` | GPT-4o mini → Haiku 4.5 |
| `fattura_ricevuta_ocr` | `openai/gpt-4o-mini` | Haiku 4.5 → Gemini 2.5 Flash |
| `computo_extract` | `openai/gpt-4o-mini` | Haiku 4.5 → Gemini 2.5 Flash |
| `biz_card_ocr` | `openai/gpt-4o-mini` | Haiku 4.5 → Gemini 2.5 Flash |
| `listino_extract` | `google/gemini-2.5-flash` | GPT-4o mini → Haiku 4.5 |
| `bank_statement_ocr` | `google/gemini-2.5-flash` | GPT-4o mini → Haiku 4.5 |
| `tabella_finanziamento_extract` | `google/gemini-2.5-flash` | Haiku 4.5 → GPT-4o mini |
| `rapportini_da_documento` | `google/gemini-2.5-flash` | Haiku 4.5 |

I bundle DDT, carico rapido, fattura e OdA forzano
`anthropic/claude-sonnet-5.5` per la rilettura accurata. Il generico usa
`anthropic/claude-haiku-5.5` per contratti brevi testuali e Sonnet 5.5 per
scansioni/lunghi o rilettura. Il linker usa `computo_extract` per il ranking
testuale, quindi il nome del task non identifica sempre il modulo che consuma.

Non è stato cambiato il primario online in base ai benchmark. In particolare,
**Gemini 3.8 e Haiku 5.5 non sono i nuovi primari universali dei DDT** in questa
configurazione. I vecchi endpoint di prova, `ocr-benchmark-interno-20261130`
v6 e `ocr-formati-interno-20261130` v3, sono ancora censiti ACTIVE ma il sorgente
restituisce soltanto 410/closed: non espongono più un lettore.

## Requisiti master §§2–21: stato reale

**Implementato live** indica un componente osservato nel codice distribuito o
DB; **parziale** indica requisiti presenti soltanto in parte; **assente** si
riferisce al percorso censito, non all'intero ERP; **non verificato** non viene
trasformato in promessa o percentuale di accuratezza.

| § | Stato | Cosa c'è online / cosa resta da completare |
|---|---|---|
| 2 Architettura | **Parziale** | Percorsi specializzati e mattoni condivisi effettivi E1–E5; manca una versione/contratto unico distribuito per tutti gli ingressi. L'inventario di questa verifica non misura dipendenze obsolete o ogni query lenta. |
| 3 Intelligent Document Processing | **Parziale** | Classifica, estrae, valida, propone collegamenti e registra solo in flussi dedicati autorizzati. Non esiste una pipeline uniforme completa per qualunque famiglia, con apprendimento/calibrazione e decisioni interamente tracciate. |
| 4 Tipologie | **Parziale** | DDT, fatture, ordini, computi, rapportini, polizze, contatti e finanziamenti hanno percorsi reali. F24/FIR/bolle pesatura/noleggi richiedono schemi distinti; vedi tabella successiva. |
| 5 Qualità immagini | **Parziale** | E7 contiene avvisi risoluzione/contrasto/dettaglio e copie leggibili. Il nuovo preflight con decisione prima di spendere non è su main; bordi/prospettiva/ombre/pieghe non sono validati automaticamente da quei punteggi. |
| 6 Pipeline ibrida | **Parziale** | Testo-PDF, parser XML e computi nativi, visione e rilettura specialistica sono implementati. Non ogni modulo accetta tutti i formati o usa lo stesso contratto di revisione. |
| 7 Classificazione | **Parziale**; segmentazione mista **assente live** | Router v85 riconosce 18 tipi principali e destinazioni. Nessun elenco di documenti/page range per PDF misti; il file intero può passare al parser del tipo principale. |
| 8 Tabelle | **Parziale** | Schemi righe, numeri italiani, descrizioni, UM, evidenze/pagine e OCR selettivo presenti. Nuovi controlli su unità sospette, quantità alternative e duplicazioni pagine non distribuiti; accuratezza sui casi complessi non verificata in questo turno. |
| 9 Validazione | **Parziale** | `_shared/controlliDocumento` distribuito verifica campi fiscali, righe e totali; fonti e proposte conservate nei flussi ricchi. Non c'è copertura deterministica completa di ogni elenco del master, né l'ultimo contratto integrità DDT. |
| 10 Associazioni ERP | **Parziale** | Linker v76: fornitori, OdA, score/regole e ranking; computi: articoli/tariffe/famiglie. Non tutti i diciotto bersagli ERP sono risolti con la stessa procedura; gap tenant verificato sotto. |
| 11 Riconciliazione | **Parziale** | Moduli separati supportano OdA/DDT/fatture/pagamenti e conferme. Non verificata end-to-end la catena completa con resi, note credito e cumulativi senza duplicazioni; non attribuire questa garanzia al solo OCR. |
| 12 Duplicazione | **Parziale** | Hash aziendale nell'analyzer e unique, cache, fingerprint e lease DDT implementati. Fingerprint bancario parziale e chiave router senza contenuto ancora online; nessun claim esclusivo universale v71, né deduplica percettiva trasversale dimostrata. |
| 13 Apprendimento | **Parziale** | `ocr_correzioni_fornitore` esiste nel DB; E7 limita a codice/descrizione/UM con proposta esplicita. Non apprende autonomamente quantità/prezzi e non prova template/versionamento/revoca/storico completo di tutte le famiglie. |
| 14 Affidabilità | **Parziale** | Confidenza classificazione/campi, warnings, score e revisione presenti. Non verificata calibrazione empirica né soglie per rischio configurabili per tutte le famiglie; nuovi esiti integrità locali assenti online. |
| 15 Agenti specializzati | **Parziale** | Classificatore, estrattori, algoritmi di validazione, linker e rilettura compongono già una catena ragionevole. Non ci sono otto agenti obbligatori; Learning/Financial/Quality universali del master non risultano coordinati con un contratto comune. |
| 16 Verticalità edilizia | **Parziale** | DDT/CMR, materiali, ordini, UM, computi e match catalogo reali. FIR, pesature, noleggio e distinzione consegna/servizio richiedono classificazione specialistica; non uniformare millimetri, pezzi, colli e quantità consegnate. |
| 17 Computi / preventivi | **Parziale** | Computo v103 estrae e salva voci modificabili, blocca troncamenti, abbina alias/tariffe/famiglie/articoli. Non provati ora tutti i collegamenti fino a SAL/marginalità, formule e gerarchie di qualsiasi documento. |
| 18 UX | **Parziale**; bundle browser **non verificato** | Main ha uploader/inbox, anteprima/fonti e percorsi dedicati. Nuove conferme qualità, gestione 202/poll e PDF separati sono solo locali. Nessun test live browser eseguito da questo sottoaudit. |
| 19 Centro documentale | **Parziale** | E9 e tabella/vista KPI esistenti offrono pronti/da verificare/analisi/errori. Non individuata in questo ingresso una ricerca naturale esaustiva con riconciliazione e scadenze di tutte le famiglie. |
| 20 Prestazioni | **Parziale** | Cache, fallback, testo-first, pagine selettive, checkpoint e lease/backoff DDT reali. Il claim universale preparato localmente non è live; la scalabilità di migliaia/milioni documenti non è stata misurata da questo audit read-only. |
| 21 Costi | **Parziale** | Ledger/log per task/modello/azienda/tokens/durata/costo esistono. Mancano una correlazione uniforme costo totale documento/pagina/tentativi e una misura commerciale completa dei volumi richiesti; non basta dividere una chiamata per pagine. |

## Tipologie: cosa il riconoscimento non copre ancora

Il router v85 ha 18 chiavi, inclusi tipi generici. Il generico v118 ha dodici
schemi: verbale collaudo, polizza, polizza veicolo, libretto, documento azienda,
documento PA, scheda tecnica, documento generico, foto generica, business plan,
contratto commessa e variante. Non contiene schemi F24, FIR o noleggio.

| Famiglia master | Copertura attuale osservata |
|---|---|
| Fatture cartacee/PDF, ricevute/scontrini | Estrattore specifico live; revisione e creazione opzionale con controlli. |
| XML fatture/bollette | Parser nativi separati; nessuna necessità di OCR visivo per XML valido. |
| Note credito / resi | Gestione fiscale/causali nei moduli; non tipo autonomo del router. Da verificare segni, storni e collegamenti, non usare consegne positive per default. |
| Bonifici / estratti | Parser estratto specifico; quietanza/bonifico singolo non ha uno schema autonomo in questo router. |
| F24, bollettini, quietanze | Nessuno schema specialistico nei due classificatore/generico censiti; non confondere un eventuale modulo ERP con importazione OCR fiscale completa. |
| Finanziamenti / leasing | Piano ammortamento specifico; leasing è al massimo contratto/generico nel percorso universale. |
| DDT / CMR / bolle accompagnamento | Specifico live; fonti e pagine disponibili. Integrità ampliata locale da distribuire. |
| Pesatura / FIR / rifiuti | Parziale tramite DDT/generico: mancano schemi autonomi per tara/lordo/netto, codici rifiuto e ruoli FIR nel router esaminato. |
| Noleggio mezzi | Contratto/generico parziale; assente distinzione specialistica affidabile da consegna merce nel vecchio prompt DDT. |
| Rapportini / presenze | Estrattore rapportini live; non dimostrata copertura di tutti i sottotipi trasporto/intervento. |
| SAL / libretti misure / rendiconti | Moduli e computi esistono; importazione OCR strutturata universale con progressivi/cumulativi non verificata. |
| Ordini / offerte / preventivi / listini | Estrattori specifici live; conferme/richieste offerta/cataloghi non sono tutti tipi principali autonomi. |
| Collaudi / polizze / schede / documenti PA | Schemi live; risultato da confermare, senza certificazione tecnica automatica. |
| Capitolati / relazioni / certificazioni | Lettura generica/commessa parziale; non parsing esaustivo delle prescrizioni. |
| Planimetrie / simboli / misure | Percorso specialistico presente; accuratezza universale su simboli e manoscritti non verificata. |
| POS / PSC / DURC / attestati | Letture e schemi dedicati/generici esistono; contenuto non equivale ad approvazione automatica di sicurezza o validità legale. |
| Identità / patenti | Riconoscimento con autoflow fermato nel router; nessuna generalizzazione ai permessi dei documenti amministrativi. |
| Cedolini / documenti sensibili personale | Generazione cedolino è censita, ma non è prova di parser OCR cedolino. Nessuno schema dedicato nei due ingressi universali esaminati. |

## Sviluppi locali certamente non pubblicati

| Priorità | Differenza concreta rispetto al live | Evidenza |
|---|---|---|
| P1 | Tenant del linker: lookup analisi non vincolato al tenant prima della lettura con privilegi. | Live v76 righe 174–201: select per solo `id`, poi `company_id ?? analysis.company_id`, poi controllo accesso sul company risultante. Correzione locale assente; nessun tentativo di accesso a dati altrui eseguito. |
| P1 | Router diretto si fida ancora di dimensione e MIME dichiarati e non ha hash dei byte nella chiave AI. | E1 righe 254–301: limite su `file_size`, base64 prima della verifica contenuto, `mime_type` dal body. Correzioni locali size/sniff/convert/hash mancanti. L'analyzer ha già guardie proprie: ciò non protegge l'invocazione diretta del router. |
| P1 | Concorrenza universale: due richieste possono riciclare lo stesso `processing` o gareggiare sull'inserimento. | E2 righe 468–525: update per solo id, nessun claim/token CAS/cache-only. La nuova gestione 202/poll locale non è nel bundle. Nessuna simulazione concorrente sulla produzione eseguita. |
| P1 | Cache estratto conto usa solo primi 4.000 caratteri base64. | E3 righe 101–102: `file_base64.slice(0,4000)`. Due file con prefisso uguale possono condividere fingerprint; correzione hash integrale locale non online. Non è prova di riuso scorretto già avvenuto. |
| P1 | DDT: nuove regole completezza/tipologia/UM/quantità alternative e conservazione metadata pericolosi non distribuite. | Nessun file `integritaDdt` nei bundle E4; vecchio prompt/normalizzatore/lettura condivisa osservati. `shared/documenti/integritaDdt.ts` su main risponde 404. |
| P2 | Segmentazione PDF misti e separazione fisica confermata non disponibili online. | E1 non restituisce `document_segments`. Su main: 404 per `shared/documenti/segmentazione.ts`, `src/lib/documenti/separaPagineDocumento.ts`, `PdfSeparatiDocumento.tsx`. |
| P2 | Nuovo blocco prima della spesa su foto rischiosa e nuova gestione analisi pendente non online. | E6 non importa il nuovo hook di conferma; `attendiAnalisiDocumento.ts` e componente PDF separati assenti. E7 prova che avvisi qualitativi di base esistevano già. |
| P2 | Revisione universale ancora limita i campi prima dei controlli completi e non centralizza la guardia dei misti. | E6 e smart rules main; migliorie locali da distribuire insieme a router/analyzer/UI. |

Il difetto del vecchio script di confronto che eliminava l'apice di `m³` non
era un errore OCR dei cinque documenti Holcim. Non è lecito usare quei falsi
disaccordi come prova di correzioni OCR applicate online. Questo turno non ha
rieseguito né il benchmark né il relativo script locale.

## Costi e tempi: riscontro live, non stima di accuratezza

SELECT aggregata sugli ultimi sette giorni di `ai_router_usage_log`:

| Task / modello / esito | Chiamate | Media | P95 | Costo USD registrato totale |
|---|---:|---:|---:|---:|
| pdf vision / Gemini 2.5 Flash / success | 98 | 6,823 s | 11,335 s | 0,319113 |
| pdf vision / Sonnet 5.5 / success | 5 | 14,266 s | 30,268 s | 0,195641 |
| pdf vision / Haiku 4.5 / success | 4 | 14,839 s | 22,173 s | 0,095980 |
| fattura / GPT-4o mini / success | 17 | 11,603 s | 27,195 s | 0,010856 |
| fattura / Sonnet 5.5 / success | 2 | 2,607 s | 3,671 s | 0,029324 |
| computo / GPT-4o mini / success | 7 | 8,204 s | 25,426 s | 0,006615 |
| computo / Haiku 4.5 / success | 3 | 25,014 s | 29,832 s | 0,138170 |
| computo / Gemini 2.5 Flash / success | 3 | 29,158 s | 29,286 s | 0,068304 |

Nel computo compaiono anche due righe errore Gemini con costo/tokens/durata
registrati zero: ciò **non dimostra** costo provider nullo. In generale questi
sono consumi dichiarati del log di chiamata: non costo completo per documento,
non totale fatturato dal provider, non crediti scalati all'azienda e non costo
per pagina. Una pipeline può chiamare classificatore, estrattore, rilettura e
linker con più righe; un task può servire moduli diversi. I casi possono
includere attività di test precedenti, non separabili da questi soli aggregati.

La query dell'inbox smart sugli stessi sette giorni contiene un solo risultato,
`review_required`; non rappresenta il volume di tutti i DDT o OCR del gestionale.
La differenza dai log evidenzia perché servono correlation id e un ledger
aggregato per documento/pagine/stage, senza inventare un prezzo unitario dai
soli token. Per scenari 100–1.000.000 documenti manca una distribuzione live
annotata di pagine, famiglie, tentativi e costi completi; non è stata simulata
localmente in questo turno, come richiesto.

## Prossime implementazioni concrete

1. Distribuire insieme i quattro interventi di integrità/sicurezza già pronti:
   tenant linker, byte/hash router, claim concorrente analyzer, hash estratti.
   Verificare poi con casi autorizzati sul sistema online, conservando le
   registrazioni aziendali e usando conferme per le operazioni effettive.
2. Allineare DDT, carico rapido, worker, revisione e importazione con il contratto
   integrità ampliato: completezza, pagine duplicate, campi ambigui e documenti
   di noleggio o sola prestazione devono impedire carichi impropri senza nuovi retry inutili.
3. Pubblicare come funzionalità separata la gestione PDF misti: proposta →
   revisione umana → copie di pagine → importazioni singole. Non creare otto
   chiamate AI né registrazioni automatiche dal fascicolo originale.
4. Completare ingressi specialistici oggi parziali: FIR/pesatura, noleggio,
   F24/quietanze/bollettini, SAL/libretti e documenti personale, con schemi,
   autorizzazioni e riconciliazioni proprie. Non far passare tutto come DDT.
5. Uniformare osservabilità documento/stage/pagina, costo provider effettivo e
   score calibrati su un campione annotato. Separare successo tecnico,
   completezza, precisione campi, proposte confermate e costo totale.

Le prove locali precedenti restano evidenza dello sviluppo, non del rilascio.
Questo rapporto non autorizza o dichiara alcuna pubblicazione aggiuntiva.
