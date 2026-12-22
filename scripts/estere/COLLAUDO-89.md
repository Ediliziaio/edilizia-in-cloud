# Fatture estere — collaudo locale del 21 dicembre

Replica temporanea di Demo Azienda 2 con due amministratori Supabase Auth distinti. Chromium e WebKit hanno letto lo ZIP autorizzato e l’indice OCR locale. Il database di collaudo è stato rimosso. Nessun invio al provider o allo SdI.

| Verifica | Esito |
|---|---|
| Archivio | 249 file, 246 impronte distinte |
| Coppie | 19 ricevute da 38 file, 44.423,37 € |
| Servizi | 70 PDF, 35 per operatore, 7.557,16 € |
| Registro | 89 ricevute, 108 allegati, 89 bozze, 51.980,53 € di originali |
| Bozze | 77 TD17, 6 TD18, 6 TD19 con scelte fiscali simulate |
| Controlli | 89 XML validi sullo schema locale 1.2.2 con destinatario demo, zero debiti aggiuntivi sulle integrazioni |
| Ripresa | Conflitto su revisione, risposta persa dopo scrittura, riapertura con errore 503 e recupero dei medesimi 19 identificativi |
| Suite mirata | 550 test su 49 file, TypeScript ed ESLint sui sei file controllati |

Il riconoscimento automatico legge le intestazioni supportate nei PDF Drutex e Meta Ireland. Compila i dati delle ricevute, senza aggiornare la rubrica aziendale. Per le coppie richiede una sede coerente nel lotto. Le decisioni fiscali sono simulate, incluso il tipo di operazione delle 19 coppie. La validità XSD non certifica la classificazione né l’accettazione da parte dello SdI.

## Righe ancora sospese

L’app raggruppa i 141 file rimanenti in 51 per anticipi e cambi, 38 per possibili duplicati, 27 da separare e 25 per altre verifiche. La classificazione non elimina file. Per il dettaglio consultare Collaudo-211.csv, prodotto da riscontro211.py dopo riesame.py. Le tre copie identiche sono già conteggiate.

Restano da verificare separatamente i ruoli non amministrativi, le rettifiche e compensazioni contabili, le ripartizioni per cantiere e gli esiti simulati del provider. Nessuna autorizzazione alla pubblicazione o alla trasmissione reale.
