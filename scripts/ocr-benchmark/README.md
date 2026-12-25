# Banco OCR locale

Esegue gli helper del gestionale: firma/conversione file, testo nativo PDF,
prompt DDT, normalizzazione e `leggiDocumentoVerificato` con eventuale seconda
lettura mirata. Non crea analisi nel database, non scala crediti aziendali e non
richiede una funzione temporanea in produzione. I provider possono comunque
addebitare le chiamate al titolare della chiave.

## Manifesto

Manifesti e originali reali devono restare in `.tmp`, esclusa da Git. Esempio
di contratto, con SHA-256 reale da calcolare sul file:

```json
{
  "models": ["ID-esatto-del-modello-nel-catalogo"],
  "documents": [{
    "id": "ddt-001",
    "path": "originali/ddt.pdf",
    "sha256": "<SHA-256 reale: 64 caratteri esadecimali>",
    "origineAnnotazioni": "Come e da chi è stato controllato l'originale",
    "revisioneUmana": false,
    "annotazioni": [{
      "percorso": "righe_merce.0.quantita",
      "atteso": 12.5,
      "confronto": "numero",
      "critico": true
    }]
  }]
}
```

Il percorso del documento è relativo al manifesto, oppure assoluto. Non usa
URL remoti. Verifica hash, contenuto, dimensione massima 18 MiB e numero reale
di pagine (massimo dieci per documento nel banco) prima del primo invio.
JPG/JPEG, PNG, WebP, HEIC/HEIF e BMP seguono gli helper di preparazione esistenti;
PDF digitali usano il testo nativo quando disponibile.

Confronti: `esatto` per codici/numeri documento, `numero` per quantità,
`unita` per sinonimi dimensionalmente equivalenti, `testo` per spazi e Unicode.
`coppie` riceve una riga intera e confronta principale più alternative contro
un elenco esplicito di `{quantita,unita_misura}`, indipendentemente dall'ordine.
Non converte pallet in pezzi e non confonde m, m² e m³. Un campo mancante non
equivale a un null confermato. Non annotare dati dubbi come verità certa.

## Preparazione senza chiamate

Dal worktree, con dipendenze Deno già disponibili:

```sh
DENO_NO_PACKAGE_JSON=1 deno run --no-config --node-modules-dir=none \
  --cached-only --no-lock --allow-read=. scripts/ocr-benchmark/esegui.ts \
  --manifest=.tmp/corpus/manifest.json
```

Senza `--execute` non legge chiavi, non chiama il provider e non scrive ricevute.
L'eventuale avviso PDF.js su `Path2D` riguarda il rendering: il banco estrae testo,
non usa il canvas per renderizzare i PDF.

## Esecuzione esplicita

Configurare `OPENROUTER_API_KEY` soltanto nell'ambiente o in `.env.ocr.local`,
esclusa da Git, senza incollarla in chat o nei comandi. Usare una chiave dedicata
con limite di spesa del provider quando occorre un tetto economico rigido.

```sh
DENO_NO_PACKAGE_JSON=1 deno run --no-config --node-modules-dir=none \
  --cached-only --no-lock --env-file=.env.ocr.local \
  --allow-env=OPENROUTER_API_KEY --allow-read=. --allow-write=.tmp \
  --allow-net=openrouter.ai scripts/ocr-benchmark/esegui.ts \
  --manifest=.tmp/corpus/manifest.json --execute \
  --out=.tmp/corpus/risultati --max-documents=6 --max-calls=12 \
  --budget-usd=5 --riserva-usd=0.50
```

Non installare dipendenze o rimuovere `--cached-only` senza verificare cosa
manca. L'esecuzione verifica il catalogo OpenRouter: un modello inesistente
ferma la prova e non viene sostituito automaticamente.

## Costi, resume e limiti

- Chiamate sequenziali, massimo dichiarato, includendo le seconde letture.
- Prima di ogni invio viene scritto un record `started` privato. Un tentativo
  incerto/interrotto non viene ripetuto automaticamente al riavvio.
- Un timeout o costo mancante rimane **ignoto**, non zero; sospende nuovi invii.
- La riserva per chiamata è prudenziale, non una garanzia tariffaria o un hard
  cap. Il budget locale usa le ricevute note; il limite del provider è distinto.
- Un documento non provato per budget non diventa un errore OCR e resta
  eseguibile a un successivo resume quando consentito. Le letture già avviate
  richiedono riconciliazione, non una cancellazione indiscriminata delle ricevute.
- Impronta cache: SHA dell'originale, modello, versione, prompt e hash dei
  sorgenti principali della pipeline. Le annotazioni vengono rivalutate al resume.
- Ricevute con permessi privati; nessun contenuto documentale nel registro di
  spesa o nell'output console. La cartella `.tmp` resta comunque materiale sensibile.

Il lock locale impedisce due esecuzioni sulla stessa cartella. Dopo un arresto
forzato non rimuoverlo prima di aver verificato il processo e le richieste incerte.
Non lanciare prove parallele in cartelle diverse per aggirare il budget.

## Cosa misura

`summary.json` separa costi noti e ignoti e metriche per campo/criticità. Senza
annotazioni l'accuratezza è `null`, non 100%. Un confronto fra due modelli misura
concordanza, non accuratezza. Annotazioni Codex post hoc su casi problematici non
sono un campione casuale o una validazione umana indipendente.

Sono conservati prima/seconda risposta, provenienza, versione e risultato della
revisione. Il tempo misurato è quello del banco, non upload→registrazione in app.
Il banco non prova da solo RLS, mobile, carico, correttezza contabile o qualità
delle associazioni del gestionale.

Riferimenti del protocollo provider:
[PDF](https://openrouter.ai/docs/guides/overview/multimodal/pdfs),
[Usage accounting](https://github.com/OpenRouterTeam/docs/blob/main/cookbook/administration/usage-accounting.mdx).

## Qualità in produzione

`qualita-bolle.sql` confronta, mese per mese, le righe lette dall'AI con quelle registrate dopo il controllo di una
persona. È di sola lettura e restituisce solo percentuali: un calo dopo una modifica al lettore si vede qui.
