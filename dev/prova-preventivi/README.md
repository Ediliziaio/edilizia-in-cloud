# Prova locale dei preventivi

Dalla radice del progetto esegui questi comandi.

```sh
bun scripts/prepara-prova-preventivi.tsx
bun scripts/qa-full-serramenti.tsx dev/prova-preventivi/.esempi finestre --disegni
cp dev/prova-preventivi/.esempi/serramenti-finestre.pdf dev/prova-preventivi/EIC-TEST-finestre.pdf
node_modules/.bin/vite --config vite.prova-preventivi.config.ts
```

Apri [la prova locale](http://127.0.0.1:8136/). Usa esempi dimostrativi e conserva le preferenze nella sessione della scheda. Entrambi gli interruttori partono spenti. Il gestionale usa invece la libreria dei modelli aziendali per conservare le preferenze di ogni settore.

Per controllare il confronto, abilita un settore per volta e apri il relativo riepilogo. La scheda Serramenti contiene due viste della stessa finestra. Per verificare gli estratti apri **Pagine e verifiche** e poi **Crea estratto PDF**. Nel Fotovoltaico seleziona un formato e premi **Mostra estratto**. La versione tecnica può includere prezzi. Per la firma simulata resta valido il documento completo.

I file di esempio sono generati localmente e richiedono Bun, Poppler e le dipendenze del progetto. Le immagini del configuratore usano il componente SVG originale e la conversione in PNG tramite Sharp.
