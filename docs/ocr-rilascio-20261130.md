# OCR: rilascio del 30 novembre 2026

La richiesta successiva all'audit autorizza riallineamento a main, pubblicazione in
produzione e prove dall'interfaccia live. Le prove si fermano alla revisione:
nessuna conferma di registrazioni contabili, DDT o movimenti di magazzino.
Gli audit precedenti descrivono lo stato osservato prima di questo rilascio.

## Modifiche incluse

- Quantità e unità: conservazione dei valori originali, proposte e indici sorgente;
  segnalazione di pagine mancanti, versioni discordanti, quantità alternative,
  note logistiche e documenti che non sono DDT merce. Nessuna conversione
  commerciale o correzione silenziosa dei valori.
- Analisi simultanee: presa in carico atomica per azienda e SHA completo,
  aggiornamenti vincolati a versione e token di generazione, attesa 202 e
  recupero finale di sola lettura. Un esito incerto non autorizza un nuovo addebito.
- PDF misti: proposta e verifica dei confini fisici; blocco del parser sull'intero
  fascicolo ambiguo; copie PDF preparabili dopo conferma, con provenienza e hash,
  senza caricamenti o importazioni automatiche dei documenti figli.
- Foto: controllo qualità atteso prima dell'invio, originale conservato e copia
  di lettura distinta per i formati che richiedono conversione; retry che riusa
  gli upload già completati nella sessione.
- Sicurezza: file e dimensioni verificati sui byte, ranking circoscritto alle
  entità dell'azienda, cache letta con JWT/RLS dell'utente; divieto di avviare
  nuove analisi per utenti bloccati, solo campo o sola lettura. Migrazione
  restrittiva per INSERT/UPDATE/DELETE diretti del registro analisi.
- Hash completi anche per estratti conto, rapportini e scontrini: differenze in
  fondo al file o al testo non vengono scambiate per lo stesso documento.
- UI: nessuna copia PDF obsoleta dopo cambio documento; conferme tardive
  invalidate, righe nulle gestite e metadati interni esclusi dai dati estratti.
  Modello mostrato soltanto quando disponibile; eliminato il falso costo totale
  ricavato dal costo della sola classificazione.
- Metriche: numero fisico delle pagine persistito quando determinato dal server,
  durata disponibile anche dalla cache e costo del classificatore esplicitamente
  distinto dal costo complessivo del documento.

## Modello

Gli ingressi OCR aggiornati usano `anthropic/claude-haiku-5.5` tramite lo stesso
router del gestionale, con credito, budget e registri esistenti. La scelta è
esplicita: nessun fallback silenzioso ad altri modelli e nessun aumento dei budget.
Le chiavi della cache sono distinte dalle precedenti letture con altri modelli.
Le analisi già concluse e conservate vengono recuperate senza una nuova spesa.

I task condivisi con planimetria, voce e altre AI non vengono cambiati globalmente:
Haiku è applicato ai soli chiamanti OCR. La migrazione aggiorna nove task OCR
dedicati preservando abilitazione, parametri e limiti. Non inserisce prezzi
inventati nel catalogo modelli. Il lettore legacy diretto `parse-matrix-image`
resta un percorso separato: non è dichiarato migrato al nuovo wrapper.

## Verifiche e pubblicazione

La suite ripetibile `npm run test:ocr` usa il manifest
`scripts/ocr-benchmark/test-manifest.json`; il relativo job CI è necessario per
il deploy delle funzioni. Sono inoltre previste verifica TypeScript del progetto,
build di produzione, controlli Deno e prove SQL isolate dei permessi/concorrenza.
Il dry-run del database elenca soltanto le due migrazioni OCR di questo rilascio.
Il verbale delle prove live viene completato dopo la distribuzione.

## Collaudo dal gestionale live

Verificati in Demo Azienda 2: DDT PDF di due pagine con quantità italiane,
fattura con sconto, CMR senza prezzi, fascicolo DDT/fattura, foto inclinata e
HEIC. Le foto di una sola pagina segnalano la seconda pagina mancante. Il PDF
misto propone pagine 1–2 e 3, impedisce la lettura verticale dell'intero fascicolo
e prepara copie soltanto dopo conferma. Nessuna registrazione contabile o di
magazzino viene confermata dalle prove.

La ripetizione del DDT recupera lo stesso job senza nuove chiamate AI. Il collaudo
ha rilevato che il DTO della cache ometteva riepilogo, motivazione e azione di
revisione: ora vengono conservati insieme all'analisi. Per le letture precedenti,
la revisione usa i soli valori estratti già presenti e non riavvia l'OCR. I
fascicoli misti restano bloccati anche quando recuperati dalla cache.

## Limiti mantenuti espliciti

Questa pubblicazione non certifica accuratezza OCR al 100%, non crea una nuova
estrazione specialistica completa per ogni famiglia del master e non trasforma
un confronto tra modelli in una misura di correttezza. Noleggi, FIR/pesature e
righe tributarie F24 richiedono ulteriori schemi e corpus verificati. Non sono
abilitati import automatici dei PDF figli, recovery di addebiti incerti,
riconciliazioni contabili automatiche o un apprendimento senza conferma umana.
