# Qualità dei PDF generati

**30/11/2026.** Capitolo che segue [il censimento](pdf-unico-per-documento.md): quello dice *quale*
file parte, questo dice *se quel file è giusto*. Tenuto a parte perché il censimento è in
pubblicazione in un'altra sessione; va fuso lì dentro appena quel file è su `main`.

Metodo: per ogni documento che il **server** sa generare, il generatore vero è stato eseguito
in locale (`deno run` sui moduli di `origin/main`, commit `0f87400c2`) con **dati veri di Demo
Azienda 2** (`d2000000-0000-4000-a000-000000000002`) letti dal database di produzione, e il PDF
è stato **guardato**, pagina per pagina, oltre che letto come testo (`pdftotext`) per i caratteri.
Nessuna modifica al codice, niente pubblicato.

## Esito, documento per documento

| Documento | Generatore | Dati usati | Esito |
|---|---|---|---|
| **Ordine fornitore (ODA)** | `documentiOperativi/pdf.ts`, jsPDF | ODA-DEMO-CFO-MIX-02, 9 righe, 29.755,80 € | **pulito** |
| **Richiesta d'offerta (RDO)** | stesso motore | DEMO-RDO-DEMO-2026-N045, 6 capitoli a corpo | **pulito** |
| **Rapportino giornaliero** | `genera-pdf-rapportino/render.ts`, pdf-lib | rapportino del 14/04/2025, 3 presenze, 4 materiali | **pulito** |
| **Verbale SAL subappaltatore** | `_shared/verbaleSalSubPdf.ts`, pdfmake | verbale COLLAUDO-MISURE-2710, SAL n. 1 | **pulito** |
| **Lavori extra / variante (ODV)** | `variante-commessa/_render.mjs`, jsPDF | OdV #2 su DEMO-2025-046, 1.400 € su 83.234,40 € | **pulito**, con una sbavatura tipografica |
| **Preventivo classico** | `_shared/preventivoRenderer.mjs`, react-pdf | OFF-2026-008, 30 righe, 10.987,50 € | **quattro difetti** |

Caratteri: nessun «?» in nessuno dei sei documenti. Le lettere accentate, «m²», «grès», «·»,
«€», le virgolette «» e l'apostrofo tipografico «’» escono tutti corretti — il difetto visto
sulla fattura (meno tipografico U+2212 e spazi stretti fuori WinAnsi) non si ripete qui, perché
questi generatori non usano `euroConSegno`.

Totali: verificati a mano su tutti e sei. ODA 24.390 + 5.365,80 = 29.755,80 ✓ · preventivo
somma righe 9.006,15 = `subtotal` del database ✓ · ODV 83.234,40 + 1.400 = 84.634,40, IVA 308,
differenza 1.708 ✓ · verbale SAL 500 − 25 = 475 e contratto 1.000 − 500 = 500 residuo ✓.

## I difetti, in ordine di gravità

### 1. Il preventivo stampa una validità che nessuno ha scelto — in media 428 giorni invece di 30 — ☑ **corretto il 30/11**

`src/components/preventivi/pdf/adattatoreGenerico.ts:69` ricava i giorni di validità come
differenza fra `expires_at` e `created_at`, invece di leggere `quotes.validity_days`:

```ts
default_validita_giorni: q.expires_at && q.created_at
  ? Math.max(0, Math.round((Date.parse(str(q.expires_at)) - Date.parse(str(q.created_at))) / 86400000))
  : null,
```

Quel numero finisce sotto il totale, nel documento che il cliente firma:
«IVA 22% inclusa · **offerta valida 86 giorni**» (OFF-2026-008: creata il 28/09, scadenza
spostata al 23/12 da un salvataggio successivo). Nel database quel preventivo dice
`validity_days = 30`.

Non è un caso isolato: `expires_at` viene riscritto a ogni invio e a ogni rinnovo, mentre
`validity_days` resta quello scelto. In produzione, su 1.105 preventivi non cestinati,
**192 stamperebbero una validità diversa da quella impostata, in media 428 giorni contro 30**.

Un preventivo che dichiara al cliente 428 giorni di validità è un impegno che l'impresa non ha
preso. È il difetto più serio trovato, ed è una riga di codice: leggere `validity_days`, e
usare la differenza solo quando quel campo è vuoto.

**Corretto il 30/11/2026.** `adattatoreGenerico.ts` legge `validity_days` e ricade sulla
differenza fra le due date solo per i preventivi vecchi che quel campo non ce l'hanno. Il
bundle `_shared/preventivoRenderer.mjs` è stato rigenerato (`npm run build:preventivi`) da un
albero allineato a `origin/main`: senza, la correzione varrebbe nel browser e non nel PDF che
parte al cliente da `generate-quote-pdf`. Il bundle del bagno non cambia (stesso md5).
Riprovato sullo stesso preventivo OFF-2026-008: «offerta valida **30** giorni», e con
`validity_days` vuoto si torna agli 86 di prima. Guardia:
`src/test/logic/validitaPreventivoStampata.test.ts` (5 test), che controlla anche che il bundle
porti la correzione fino al server.

### 2. Ogni riga del preventivo appare due volte

Nel documento il titolo della riga è `name` e sotto, in grigio, `description`. Quando i due
campi contengono la stessa stringa — come fanno i preventivi creati dal bot WhatsApp e da
Silvio — la voce è stampata due volte di fila:

```
Demolizione pavimenti e rivestimenti bagno      mq   23   19,00 €   437,00 €
Demolizione pavimenti e rivestimenti bagno
```

Succede per 22 delle 30 righe di OFF-2026-008. In produzione sono 84 righe su 2.273, su 4
preventivi: poche, ma tutte in documenti che vanno al cliente. Rimedio: non stampare la
descrizione estesa quando, ripulita, coincide col nome della riga.

### 3. «presso .» — l'indirizzo che non c'è resta come buco nel contratto

Articolo 1 delle condizioni contrattuali, stampato così com'è quando il cliente non ha indirizzo:

> Demo Azienda 2 S.r.l. (di seguito «l'Impresa») si impegna a eseguire i lavori e le forniture
> descritti nel preventivo OFF-2026-008 del 28/09/2026 per Lorenzo Bassi (di seguito «il
> Committente»), **presso .**

Il preventivo firmato è il contratto: il luogo dei lavori lasciato vuoto va detto («presso il
luogo indicato dal Committente»), oppure la frase va chiusa senza quel «presso» monco.

### 4. Due date diverse per lo stesso documento

La copertina e la testata di ogni pagina portano **30 novembre 2026**, cioè il giorno in cui il
PDF è stato generato; l'articolo 1 delle condizioni dice «preventivo OFF-2026-008 **del
28/09/2026**», la data vera. Due date nello stesso foglio, su un documento che diventa
contratto. La data del documento dovrebbe essere una sola — quella del preventivo — con la data
di stampa semmai relegata al piè.

### 5. ODV: lo spazio prima di «=» sparisce dopo il simbolo €

Nel dettaglio economico dei lavori extra si legge «1 fisso x 1.400,00 **€=** 1.400,00 €». Il
testo dentro il PDF è corretto (`pdftotext` restituisce «€ = €»): a mancare è lo spazio nel
disegno, perché la metrica del simbolo € nel font standard di jsPDF è più larga del glifo.
Estetico, non sostanziale, ma si vede.

## Cosa conviene sistemare per primo

1. ~~**La validità del preventivo** (difetto 1).~~ **Fatta il 30/11**, col test di guardia e il
   bundle rigenerato.
2. **Le righe doppie** (difetto 2) e **«presso .»** (difetto 3): entrambi piccoli, entrambi
   visibili al cliente, entrambi nello stesso file di adattamento.
3. **Le due date** (difetto 4): decisione prima che codice — quale data è *la* data del
   preventivo.
4. **Lo spazio dopo €** (difetto 5): quando si tocca quel renderer per altro.

## Quello che questo giro non ha potuto controllare

- **Il logo e il colore d'accento**: Demo Azienda 2 non ha logo (`logo_url` è vuoto) e tiene
  `scala_logo` a 100 con allineamento a sinistra. Il caso che interessa — Impresa Vulcano a
  250% e centrato — va provato sull'azienda vera, non su Demo 2.
- **I documenti che nascono solo nel browser** (contratto cliente e di subappalto, DDT, ordine,
  computo, rendiconti, dossier, POS): il server non li sa generare, quindi non sono
  riproducibili con questo metodo. Per loro serve un giro dentro l'app.
- **I documenti HTML** (SAL di commessa, giornale dei lavori, cedolino, fattura importata,
  fotovoltaico, serramenti versione web): non producono un file, quindi non c'è un PDF da
  guardare finché non si fa il lotto 3 del piano.
- **Rapporto trasporti, lavori in economia e ordine servizi**: stesso motore di ODA e RDO,
  risultato pulito su quelli, ma hanno colonne proprie (ore, km) che qui non sono state
  esercitate.
