# Centro fatture estere · verifica locale

Il collaudo usa il componente in una pagina di test con due sessioni autenticate, Chromium e WebKit. Il database temporaneo deriva dal solo schema con dati simulati. Alcune estensioni e ruoli di produzione non sono stati replicati.

- 249 file analizzati localmente. Entrambi i browser hanno esportato le stesse 141 impronte da verificare. La classificazione non equivale alla conferma contabile.
- TEST-150 in guida-ubl.mjs. Due conferme concorrenti, una ricevuta, un costo, una bozza e due allegati. I due collegamenti aprono la stessa bozza.
- TEST-146 in guida-riparto.mjs. Riparto 600 e 400 euro. IVA di 132 e 40 euro. Totale bozza 1.172 euro con costo unico di 1.000 euro.
- Stati SdI AT, NS, RC e MC simulati nel database e osservati via Realtime. Nessuna trasmissione.
- 212 test automatici superati in 22 file. Controlli di larghezza a 390, 768 e 1366 pixel.

## Verifiche ancora aperte

Provare la navigazione completa con i permessi applicativi, verificare manualmente i documenti ambigui e collaudare la riconciliazione bancaria di anticipi, rettifiche e saldi in valuta. Ripetere i test su uno schema locale con tutte le estensioni. Per ripetere i casi di creazione usare una base demo pulita o nuovi numeri documento.
