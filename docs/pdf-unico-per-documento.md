# Un documento, un file: censimento e piano

**30/11/2026.** Letto su `origin/main` (`0671ccb17`), con riscontro in produzione
(`email_delivery_log`, `signature_requests`) sul progetto `rsbrguhkodgnqfomrevo`.
Questo giro è di sola analisi: nessuna modifica al codice, nessuna pubblicazione.

## La regola

Il titolare, dopo il caso della fattura senza allegato (30/11): **il PDF che l'utente
scarica dall'app e quello che l'app spedisce — email, WhatsApp, portale cliente, firma —
devono essere lo stesso file, generato da un solo punto.** Non due rese che si somigliano.

Dove il documento è una pagina HTML stampata dal browser, il file *non esiste* finché
qualcuno non preme «Stampa»: non c'è niente da allegare, e il cliente riceve un link o un
riepilogo. È lì che nascono le differenze.

## Come si legge la tabella

Per ogni documento tre domande:

1. **Scarica** — chi fa il file che l'utente porta via, e se è un PDF vero o una pagina HTML.
2. **Spedisce** — quale funzione lo manda, e se allega un file o solo un link/riepilogo.
3. **Coincidono?** — `=` stesso file; `≈` stesso contenuto ma due motori diversi;
   `✗` due rese diverse, o spedizione senza il documento.

Tre modi di fare un PDF convivono nel progetto, e vanno nominati per non confonderli:

- **react-pdf nel browser** (`@react-pdf/renderer`) — i preventivatori, DDT, contratti,
  rendiconti. Fa un file vero, ma lo fa il client.
- **jsPDF nel browser** (computo, documenti operativi, rapportini economici) — idem.
- **pdf-lib sul server** (`generate-quote-pdf`, `genera-pdf-rapportino`, `collaudo-commessa`,
  `genera-verbale-sal-sub`, `_shared/pdfFirmato.ts`, e da oggi `_shared/fatturaPdfAllegato.ts`).
- **HTML + stampa del browser** (`stampaPreventivoNativo` in `src/lib/fotovoltaico/htmlToPdf.ts`):
  SAL, giornale dei lavori, cedolini, fatture importate, fotovoltaico, serramenti (versione web).

Esiste già un **servizio Chromium** che converte quell'HTML in PDF sul server:
`services/preventivi-pdf/` (`PREVENTIVI_PDF_RENDER_URL` + `PREVENTIVI_PDF_TOKEN`), oggi usato
solo dal fotovoltaico in firma (`_shared/fotovoltaicoPdfOriginale.ts`). È il pezzo che
mancherebbe per unificare tutti i documenti HTML — vedi «Il nodo del renderer».

## Il censimento

| Documento | Scarica | Spedisce | Coincidono? |
|---|---|---|---|
| **Fattura / documento fiscale** | `generate-native-pdf` (`formato: "pdf"`) → `_shared/fatturaPdfAllegato.ts`, pdf-lib | `send-documento-email` allega lo stesso file | **=** (sistemato il 30/11, **non ancora su main**) |
| **Fattura importata (XML/PDF di terzi)** | `generate-invoice-pdf` → `{html}`, stampa browser (`AzioniInvioImportata.tsx`) | `send-invoice-email`: allega il PDF di `fatturaPdfAllegato` (fix 30/11) | **=** dopo il fix, **non ancora su main** |
| **Preventivo classico** | `generate-quote-pdf` (pdf-lib) | `send-quote-signature`: `solo_pdf` allega quel PDF; in firma congela `pdf_storage_path` | **=** |
| **Preventivi dei moduli** (bagni, tetti, clima, piscine, pavimenti, elettrico, termoidraulico, ristrutturazione, serramenti) | react-pdf nel browser (`DocumentoEdilePDF`, `useBagniPDF`…) | `quoteBridge` carica *quel* blob su `quote-pdfs`; `generate-quote-pdf` lo restituisce senza rigenerarlo (`source: "modulo:…"`); la firma congela lo stesso | **=** |
| **Preventivo serramenti, versione web** | `sr-genera-pdf` → pagina HTML in storage + link pubblico al cliente | il link, non un allegato. Il PDF scaricato/firmato è quello react-pdf | **✗** due rese dello stesso preventivo |
| **Preventivo fotovoltaico** | `fv-genera-pdf` → HTML in storage, stampato dal browser (`stampaPreventivoNativo`) | firma FEA: `documentoCongelato` converte l'HTML in PDF col servizio Chromium | **≈** stesso contenuto, due motori (browser dell'utente vs Chromium del server) |
| **Preventivo bagni via bot WhatsApp** | `bgn-genera-pdf` (bundle precompilato `_render.mjs`) | lo stesso PDF, mandato dal bot | **=** (ma `_render.mjs` va rigenerato a mano: vedi CLAUDE.md) |
| **Computo metrico** | jsPDF nel browser (`src/lib/computo/preventivoComputoPdf.ts`) | **nessun invio dall'app** | n/d — ma il server non sa fare questo documento |
| **Contratto cliente** | react-pdf (`src/components/contratti/ContrattoClientePDF.tsx`); `genera-contratto-ai` fa solo il testo | via preventivo/firma quando è il preventivo firmato a fare da contratto | n/d / **=** nel caso firma |
| **Contratto di subappalto** | react-pdf (`ContrattoSubappaltoPDF.tsx`) → caricato in `contratti_subappalto.pdf_path` | `fea-richiedi-firma` congela quel file; `fea-pdf-firmato` lo timbra | **=** |
| **ODA / RDO / ordine servizi / rapporto trasporti / lavori in economia** | jsPDF, `src/lib/documentiOperativi/pdf.ts` (`generaPdfOperativo`) | `preparaEmailDocumento` modo «pdf»: carica *quello* blob in `email-attachments` e lo allega (modo «testo» = riepilogo, scelta dell'utente) | **=** |
| **Lavori extra / variante (ODV)** | `variante-commessa`: jsPDF **sul server**, archiviato immutabile con hash in `order-variation-documents` | `invia-odv`: email con **solo il link** di firma; la pagina mostra quel PDF; la firma congela lo stesso file | **=** sul file, **✗** sull'allegato |
| **Rapportino (operativo)** | `genera-pdf-rapportino` (pdf-lib) → `campo-rapportini`, si apre da link firmato | nessun invio diretto al committente (per scelta: al committente va il rendiconto) | **=** |
| **Rapportino, documenti economici** (costi, costi+margine) | jsPDF nel browser, solo download interno | nessun invio | n/d |
| **Rendiconto giornaliero / di periodo al committente** | `generaPdfOperativo` (documenti operativi) | stesso blob allegato dal compositore email | **=** |
| **Rendiconto d'appalto / SAL committente** | react-pdf (`useRendicontoAppaltoPDF`) | `AccettazioneRendiconto` carica quel blob, lo scrive in `appalto_sal.pdf_path`, `fea-richiedi-firma` lo congela | **=** |
| **SAL di commessa (verbale)** | `generate-sal-pdf` → `{html, filename}`, stampa browser | nessuna email: solo link di approvazione (lo dice anche l'interfaccia) | **✗** nessun file da allegare |
| **Verbale SAL subappaltatore** | `genera-verbale-sal-sub` (pdf-lib) → `pdf_url` + zip allegati | si scarica/condivide quel file | **=** |
| **Giornale dei lavori** | `generate-giornale-pdf` → `{html, filename}`, stampa browser | `giornale-invia-dl`: email con link a `/giornale-dl/<token>`; la pagina rigenera l'HTML con `giornale-dl-documento` | **✗** nessun allegato, e due rese HTML (interna e pubblica) |
| **DDT** | react-pdf (`useShipmentDDTPDF` / `ShipmentDDTPDF.tsx`) | nessun invio dall'app (i DDT in arrivo via WhatsApp sono lettura, non invio) | n/d |
| **Ordine (OrdinePDF)** | react-pdf (`useOrdinePDF`) | nessun invio | n/d |
| **POS** | il browser disegna con pdfmake, il server prenota e **conserva l'emissione** (`genera-pos`, `posPdfBrowser.ts`, impronte confrontate) | `InvioPos` **riscarica l'emissione dal server** e la allega | **=** — il modello migliore del progetto |
| **DUVRI** | `genera-duvri` restituisce il documento (dati), stampa dal browser | nessun invio con allegato | **✗** nessun file |
| **Cedolino** | `generate-cedolino-pdf` → `{html, filename}`, stampa browser | nessun invio al dipendente | **✗** nessun file |
| **Verbale di collaudo** | `collaudo-commessa` (pdf-lib) → PDF in storage, firma del cliente inclusa | avviso al cliente (notifica), il file si apre dal portale | **=** |
| **Rendiconto investitori / dossier (Generale)** | react-pdf nel browser → blob | `generale-rendiconto-invia` / `generale-dossier-invia` ricevono *quel* blob in base64, lo archiviano **e** lo allegano | **=** |
| **Copia firmata (FEA, tutti i tipi)** | `fea-pdf-firmato` → timbro + certificato su `_shared/pdfFirmato.ts` | `fea-completa-firma` allega la copia firmata | **=**, salvo il caso FV sotto |

### Riscontro in produzione

- `email_delivery_log` traccia `metadata.allegati` **solo dove la funzione lo scrive**: oggi
  solo `documento_send`. Non è una fonte generale: l'assenza del campo non significa
  «senza allegato». Va esteso (lotto 0 del piano).
- Le tre email `documento_send` di stamattina (30/11, 10:25–10:43) hanno
  `allegati: ["FATTURA_FT-2026-30204.pdf"]`; quelle precedenti, fino al 16/11, nessuno.
  Il fix è vivo in produzione.
- `quote_pdf_semplice` non compare: l'invio «solo PDF» del preventivo non è mai stato usato.
- `signature_requests`: 13 `quote`, 10 `order`, 4 `subappalto`, 2 `odv`. **Zero `fv`**: la
  conversione HTML→PDF del fotovoltaico non è mai stata esercitata in produzione.

## I casi rotti, in ordine di gravità

**1 — Il fix della fattura non è su `main`.**
`_shared/fatturaPdfAllegato.ts`, `_shared/emailDocumentoHtml.ts`, `_shared/emailDocumentoTesto.ts`
e le modifiche a `send-documento-email`, `send-invoice-email`, `generate-native-pdf`,
`src/lib/fatturazione/generatePDF.ts` esistono solo nell'albero locale e nella funzione
pubblicata a mano. Finché non sono su `main`, chiunque toccherà uno di quei file dal
repository ripubblicherà la versione **senza allegato**, e nessun controllo lo dirà.
È la prima cosa da chiudere, prima di qualsiasi altro lotto.

**2 — Serramenti: due documenti per lo stesso preventivo.**
Il cliente che riceve il link di `sr-genera-pdf` legge una pagina HTML; il PDF scaricato e
quello che firma li fa react-pdf (`renderSerramentoBlob`). Due impaginazioni, due vite: una
condizione cambiata in una non si vede nell'altra. È l'unico `✗` su un documento che va al
cliente con due rese.

**3 — Giornale dei lavori: niente allegato, e due HTML.**
`giornale-invia-dl` manda un link a scadenza; la pagina pubblica ricostruisce l'HTML con
`giornale-dl-documento`, che è un *altro* costruttore rispetto a `generate-giornale-pdf` usato
in azienda. La direzione lavori non riceve un file da archiviare, e le due viste possono
divergere.

**4 — Fotovoltaico: stesso contenuto, due motori, mai provato in firma.**
L'utente stampa con il proprio browser (Maps JavaScript caricato, vista satellitare
inclusa); il server converte con Chromium a JavaScript spento, e **rifiuta** il documento se
serve la vista Google. Nessuna firma FV è mai partita in produzione: non sappiamo se
`PREVENTIVI_PDF_RENDER_URL` sia configurato là. Se non lo è, la firma di un preventivo FV
oggi fallisce — e se lo fosse con un servizio vecchio, prima del controllo
`X-EIC-Google-Maps: ready` si sarebbe congelata una pagina con la foto vuota.

**5 — SAL di commessa, cedolino, DUVRI: nessun file esiste.**
Sono i tre documenti puramente HTML senza alcun invio. Non c'è una divergenza *oggi*, ma non
c'è nemmeno niente da allegare: il giorno in cui si chiede «mandalo al cliente» si parte da zero.
Il SAL è il più esposto (va al committente, e si approva da link).

**6 — Lavori extra (ODV): il file c'è, l'email no.**
Il PDF archiviato è buono e immutabile; `invia-odv` manda solo il link di firma. Allegarlo è
un lavoro di mezz'ora e chiude il cerchio.

**7 — Computo e DDT: il server non li sa fare.**
Nessun invio oggi, quindi nessun difetto. Ma sono gli unici documenti importanti che vivono
solo nel browser: se domani servono via email o WhatsApp, servirà il renderer.

## Il piano, a lotti

Il modello è quello della fattura e del POS: **un solo punto che produce i byte, e chi spedisce
riusa quei byte.** Dove il documento nasce nel browser (react-pdf/jsPDF) e il browser lo carica
in storage prima dell'invio, la regola è già rispettata: non si riscrive niente.

**Lotto 0 — Chiudere la fattura e vedere la verità (mezza giornata)**
- ☑ **Fatto il 30/11** — il lavoro sulla fattura è su `main`, in questo stesso commit:
  `_shared/fatturaPdfAllegato.ts`, `_shared/emailDocumentoHtml.ts`,
  `_shared/emailDocumentoTesto.ts`, `send-documento-email/index.ts`,
  `send-invoice-email/index.ts`, `generate-native-pdf/index.ts`,
  `src/lib/fatturazione/generatePDF.ts`, `src/lib/fatturazione/emailDocumentoTesto.ts`.
  Le tre edge erano già pubblicate a mano il giorno stesso; `sendEmailUnified` sta sotto
  `_shared/`, quindi le funzioni che la importano vanno ripubblicate lanciando a mano il
  workflow «Deploy edge functions» con il loro elenco.
- ☑ **Fatto il 30/11** — `metadata.allegati` lo scrive `sendEmailUnified` da sé, per tutti:
  `metadatiRegistro(args)` ricava i nomi da `args.attachments` e li mette su ogni riga di
  registro, comprese quelle degli invii non riusciti (indirizzo non valido, destinatario
  soppresso, crediti finiti, errore del provider). Chi passa già un `allegati` suo vince.
- ☑ **Fatto il 30/11** — `src/test/logic/documentiInviatiConAllegato.test.ts`: per ogni invio
  di un documento a un destinatario esterno, o c'è `attachments`, o c'è scritto lì il motivo
  per cui non c'è (oggi `invia-odv` e `giornale-invia-dl`). Un invio che cambia stato fa cadere
  il test e obbliga ad aggiornare questo documento.

> **Trappola di pubblicazione.** `sendEmailUnified` sta sotto `_shared/`: il job CI «Deploy
> edge functions» guarda solo i file cambiati sotto `supabase/functions/`, quindi una modifica
> lì **non ripubblica** le decine di funzioni che la importano. Perché il tracciamento valga
> per tutti serve lanciare a mano il workflow con l'elenco delle funzioni che mandano email;
> altrimenti il campo comparirà una funzione alla volta, man mano che vengono ripubblicate per
> altri motivi — e il registro resterebbe a metà, cioè ancora non interrogabile.

**Lotto 1 — Serramenti: un documento solo (1–2 giorni)**
Il PDF react-pdf è quello che il cliente firma: è lui il documento. `sr-genera-pdf` resta per
l'anteprima web, ma la pagina pubblica mandata al cliente deve mostrare **il PDF caricato su
`quote-pdfs`** (come fa `quote-sign action=view`), non una seconda impaginazione HTML. In
alternativa, se l'HTML deve restare la forma al cliente, allora è lui a dover diventare il PDF
(lotto 3) e react-pdf va dismesso. Scelta da fare prima di scrivere codice: una delle due muore.

**Lotto 2 — Allegare dove il file esiste già (1 giorno)**
- `invia-odv`: allegare `order_variation_documents.pdf_path`.
- `giornale-invia-dl`: generare e allegare il PDF della pagina firmata (serve il lotto 3,
  oppure, come ponte, il PDF del giornale già prodotto altrove).
- `fea-richiedi-firma`: dove l'invito parte senza il documento, allegare la copia congelata —
  è già un PDF con impronta.

**Lotto 3 — Il renderer HTML→PDF come servizio di tutti (2–4 giorni)**
`services/preventivi-pdf/` fa già esattamente questo. Serve:
- verificarne/configurarne la pubblicazione (`PREVENTIVI_PDF_RENDER_URL`, `PREVENTIVI_PDF_TOKEN`)
  e il caso Google Maps, oggi un rifiuto esplicito;
- generalizzarlo da `fotovoltaicoPdfOriginale` a un `_shared/htmlInPdf.ts` neutro;
- farlo usare dai documenti HTML, in quest'ordine di utilità: giornale dei lavori, SAL di
  commessa, cedolino, DUVRI, fattura importata (anteprima da XML).
Da quel momento ogni «Salva PDF» di un documento HTML chiede il file **al server** e l'invio
allega lo stesso file: una resa, un motore.

**Lotto 4 — Fotovoltaico: una resa sola (1–2 giorni, dopo il lotto 3)**
«Scarica PDF» del FV deve chiedere il PDF al renderer, non stampare col browser dell'utente.
Finché la vista satellitare richiede JavaScript, è il renderer che va messo in grado di
prepararla (è un Chromium: basta abilitare Maps per quelle origini e attendere le immagini),
altrimenti resteranno per sempre due documenti diversi — e sarà quello del cliente, non quello
dell'utente, a mancare della foto.

**Lotto 5 — Computo e DDT quando servono (1 giorno ciascuno, su richiesta)**
Il blob jsPDF/react-pdf esiste: basta caricarlo in `email-attachments` prima dell'invio, come
fanno i documenti operativi e il POS. Non serve riscrivere il generatore sul server.

## Due regole da scrivere in CLAUDE.md quando il piano parte

1. **Un documento, un generatore.** Chi aggiunge un invio di un documento al cliente non crea
   una seconda resa: carica in storage il file che l'utente scarica, o lo chiede al server che
   lo sa fare. Un «riepilogo HTML» al posto del documento è una scelta da scrivere, non un
   ripiego silenzioso.
2. **Un invio senza allegato lo dice il registro.** `metadata.allegati` su ogni invio, e un
   test che lo pretenda per i documenti destinati al cliente. Il caso della fattura è rimasto
   invisibile per mesi perché nessuna query poteva vederlo.
